import * as THREE from 'three';
import {
  CHARACTER_HIPS_BASE_Y,
  CHARACTER_SPINE_LOCAL_Y,
  solveTwoBoneArmIkInSpineSpace,
  worldToSpineLocal,
} from '../crafting/armIkSolver';
import { CRAFTING_OPERATIONS } from '../crafting/craftingOperations';
import {
  WORKBENCH_CRAFTABLE_MATERIAL_IDS,
  WorkbenchSessionState,
  WorkbenchStationRecord,
  WorkbenchSupplyEntry,
} from '../crafting/workbenchSession';
import { expDamp } from '../core/math';
import { getItemDefinition } from '../inventory/itemRegistry';
import { CharacterRig } from './characterModel';

export type WorkbenchInteractiveHit =
  | {
      kind: 'supply';
      itemId: string;
      label: string;
      worldPos: THREE.Vector3;
    }
  | {
      kind: 'slot';
      slotIndex: number;
      label: string;
      worldPos: THREE.Vector3;
    }
  | {
      kind: 'execute';
      label: string;
      worldPos: THREE.Vector3;
    }
  | {
      kind: 'output';
      label: string;
      worldPos: THREE.Vector3;
    };

const TRAY_LOCAL_X = -0.53;
const TRAY_LOCAL_Z = 0.08;
const TABLETOP_Y = 0.905;

const TRAY_ITEM_OFFSETS: ReadonlyArray<{ x: number; z: number }> = [
  { x: -0.08, z: -0.13 },
  { x: 0.08, z: -0.11 },
  { x: -0.09, z: 0.03 },
  { x: 0.08, z: 0.04 },
  { x: 0.0, z: 0.16 },
];

const WORK_SLOT_OFFSETS: ReadonlyArray<{ x: number; z: number }> = [
  { x: -0.22, z: 0.11 },
  { x: 0.0, z: 0.12 },
  { x: 0.22, z: 0.11 },
];

const ANVIL_LOCAL = { x: 0.0, y: 0.92, z: -0.14 };
const OUTPUT_LOCAL = { x: 0.54, y: 0.92, z: 0.06 };

const _tmpVec = new THREE.Vector3();
const _localVec = new THREE.Vector3();

function benchLocalToWorld(
  station: WorkbenchStationRecord,
  lx: number,
  ly: number,
  lz: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const c = Math.cos(station.yaw);
  const s = Math.sin(station.yaw);
  out.set(
    station.x + lx * c + lz * s,
    station.y + ly,
    station.z - lx * s + lz * c,
  );
  return out;
}

/**
 * Computes strictly 3rd-person over-the-shoulder / 3-4 camera framing for the physical workbench.
 */
export function computeWorkbenchCameraPose(
  station: WorkbenchStationRecord,
  outPos: THREE.Vector3,
  outLookAt: THREE.Vector3,
): void {
  // Character stands at local (0, 0, +0.78) facing -Z.
  // Camera sits in an unobstructed 3/4 over-the-shoulder angle (+X, +Y, +Z) keeping character in left foreground
  // (head below top HUD) and full tray + 3 work slots + anvil + output pedestal completely clear on screen.
  benchLocalToWorld(station, 2.16, 2.24, 1.76, outPos);
  benchLocalToWorld(station, -0.10, 1.04, 0.20, outLookAt);
}

/**
 * Solves and applies analytical 2-bone arm IK onto `CharacterRig` when crafting on the workbench.
 */
export function applyWorkbenchArmIkToRig(
  rig: CharacterRig,
  station: WorkbenchStationRecord,
  session: WorkbenchSessionState,
  charPos: { x: number; y: number; z: number },
  charYaw: number,
  elapsed: number,
  dt: number,
): void {
  const rightWorld = new THREE.Vector3();
  const leftWorld = new THREE.Vector3();

  let spineRotX = 0.22;
  let spineRotY = 0;
  let headRotX = 0.24;
  let hipsY = CHARACTER_HIPS_BASE_Y - 0.01;

  // Default relaxed left support hand resting near front-left edge of tabletop
  benchLocalToWorld(station, -0.28, TABLETOP_Y + 0.04, 0.26, leftWorld);
  // Default right hand poised near center-right of tabletop
  benchLocalToWorld(station, 0.18, TABLETOP_Y + 0.14, 0.22, rightWorld);

  if (session.phase === 'executing_operation' && session.activeOperation) {
    const opSpec = CRAFTING_OPERATIONS[session.activeOperation];
    const p = session.operationProgress;
    const strikeCycle = p * opSpec.strikeCount * Math.PI * 2;
    const swingUp = Math.max(0, Math.sin(strikeCycle));
    const impactDip = Math.max(0, -Math.sin(strikeCycle));

    // Off-hand physically steadies workpiece near anvil/center slot
    benchLocalToWorld(station, -0.14, TABLETOP_Y + 0.045, -0.02, leftWorld);

    if (session.activeOperation === 'hammer' || session.activeOperation === 'heat' || session.activeOperation === 'assemble') {
      benchLocalToWorld(
        station,
        0.05,
        TABLETOP_Y + 0.07 + swingUp * 0.21 - impactDip * 0.02,
        -0.08 + swingUp * 0.04,
        rightWorld,
      );
      spineRotX = 0.26 + impactDip * 0.08;
      hipsY = CHARACTER_HIPS_BASE_Y - 0.02 - impactDip * 0.015;
    } else if (session.activeOperation === 'cut') {
      const sliceX = Math.sin(strikeCycle) * 0.1;
      benchLocalToWorld(
        station,
        0.04 + sliceX,
        TABLETOP_Y + 0.08 + swingUp * 0.16,
        -0.02,
        rightWorld,
      );
      spineRotX = 0.25 + impactDip * 0.06;
    } else {
      // fit / mix / hold: deliberate circular / pressing motion
      const circX = Math.cos(strikeCycle) * 0.08;
      const circZ = Math.sin(strikeCycle) * 0.07;
      benchLocalToWorld(
        station,
        0.04 + circX,
        TABLETOP_Y + 0.07 + Math.abs(Math.sin(strikeCycle)) * 0.05,
        0.06 + circZ,
        rightWorld,
      );
      spineRotX = 0.24;
    }
    headRotX = 0.28;
  } else if (session.phase === 'output_ready' && session.outputPending) {
    const reachT = Math.min(1, session.handMotion.timer / Math.max(0.05, session.handMotion.duration));
    const ease = 1 - Math.pow(1 - reachT, 2);
    benchLocalToWorld(station, OUTPUT_LOCAL.x - 0.04, TABLETOP_Y + 0.11 + (1 - ease) * 0.08, OUTPUT_LOCAL.z + 0.05, rightWorld);
    benchLocalToWorld(station, -0.26, TABLETOP_Y + 0.04, 0.26, leftWorld);
    spineRotY = -0.18 * ease;
    headRotX = 0.22;
  } else {
    const hm = session.handMotion;
    const tNorm = Math.min(1, hm.timer / Math.max(0.05, hm.duration));
    const arcLift = Math.sin(tNorm * Math.PI) * 0.12;

    if (hm.mode === 'reach_tray' && hm.targetItemId) {
      const idx = Math.max(0, WORKBENCH_CRAFTABLE_MATERIAL_IDS.indexOf(hm.targetItemId));
      const off = TRAY_ITEM_OFFSETS[idx % TRAY_ITEM_OFFSETS.length];
      benchLocalToWorld(
        station,
        TRAY_LOCAL_X + off.x * 0.72,
        TABLETOP_Y + 0.07 + arcLift,
        TRAY_LOCAL_Z + off.z * 0.72,
        rightWorld,
      );
      spineRotY = 0.18;
      headRotX = 0.26;
    } else if (hm.mode === 'place_slot' && hm.targetSlotIndex >= 0) {
      const slOff = WORK_SLOT_OFFSETS[hm.targetSlotIndex % WORK_SLOT_OFFSETS.length];
      benchLocalToWorld(
        station,
        slOff.x,
        TABLETOP_Y + 0.06 + arcLift,
        slOff.z,
        rightWorld,
      );
      spineRotY = -slOff.x * 0.45;
      headRotX = 0.27;
    } else if (session.grabbedItemId) {
      const hoverBob = Math.sin(elapsed * 3.1) * 0.015;
      benchLocalToWorld(station, 0.06, TABLETOP_Y + 0.16 + hoverBob, 0.16, rightWorld);
      spineRotX = 0.21;
    } else {
      const idleBreath = Math.sin(elapsed * 2.2) * 0.01;
      benchLocalToWorld(station, 0.22, TABLETOP_Y + 0.06 + idleBreath, 0.24, rightWorld);
      benchLocalToWorld(station, -0.26, TABLETOP_Y + 0.05 + idleBreath, 0.25, leftWorld);
    }
  }

  // Transform world targets into spine-local coordinates & solve analytical 2-bone IK
  const localRight = worldToSpineLocal(rightWorld, charPos, charYaw, hipsY, spineRotX, spineRotY);
  const localLeft = worldToSpineLocal(leftWorld, charPos, charYaw, hipsY, spineRotX, spineRotY);

  const rightIk = solveTwoBoneArmIkInSpineSpace(1, localRight);
  const leftIk = solveTwoBoneArmIkInSpineSpace(-1, localLeft);

  const blend = 20;
  rig.bodyPivot.rotation.x = expDamp(rig.bodyPivot.rotation.x, 0, blend, dt);
  rig.hips.position.y = expDamp(rig.hips.position.y, hipsY, blend, dt);
  rig.hips.rotation.x = expDamp(rig.hips.rotation.x, 0, blend, dt);
  rig.hips.rotation.z = expDamp(rig.hips.rotation.z, 0, blend, dt);
  rig.spine.rotation.x = expDamp(rig.spine.rotation.x, spineRotX, blend, dt);
  rig.spine.rotation.y = expDamp(rig.spine.rotation.y, spineRotY, blend, dt);
  rig.spine.rotation.z = expDamp(rig.spine.rotation.z, 0, blend, dt);
  rig.headGroup.rotation.x = expDamp(rig.headGroup.rotation.x, headRotX, blend, dt);

  // Legs planted steadily in front of workbench
  rig.hipL.rotation.x = expDamp(rig.hipL.rotation.x, -0.08, blend, dt);
  rig.kneeL.rotation.x = expDamp(rig.kneeL.rotation.x, 0.14, blend, dt);
  rig.hipR.rotation.x = expDamp(rig.hipR.rotation.x, 0.06, blend, dt);
  rig.kneeR.rotation.x = expDamp(rig.kneeR.rotation.x, 0.1, blend, dt);

  rig.shoulderR.rotation.x = expDamp(rig.shoulderR.rotation.x, rightIk.shoulderRotX, blend, dt);
  rig.shoulderR.rotation.y = expDamp(rig.shoulderR.rotation.y, rightIk.shoulderRotY, blend, dt);
  rig.shoulderR.rotation.z = expDamp(rig.shoulderR.rotation.z, rightIk.shoulderRotZ, blend, dt);
  rig.elbowR.rotation.x = expDamp(rig.elbowR.rotation.x, rightIk.elbowRotX, blend, dt);

  rig.shoulderL.rotation.x = expDamp(rig.shoulderL.rotation.x, leftIk.shoulderRotX, blend, dt);
  rig.shoulderL.rotation.y = expDamp(rig.shoulderL.rotation.y, leftIk.shoulderRotY, blend, dt);
  rig.shoulderL.rotation.z = expDamp(rig.shoulderL.rotation.z, leftIk.shoulderRotZ, blend, dt);
  rig.elbowL.rotation.x = expDamp(rig.elbowL.rotation.x, leftIk.elbowRotX, blend, dt);
}

/**
 * Renders physical 3D crafting workbenches (`Bancada de Artesão`), tray material piles,
 * 3 tabletop work slots, interactive forging anvil trigger, output pedestal item,
 * and hand-held crafting prop/tool attached to the hero rig.
 */
export class WorkbenchRenderer {
  private readonly root = new THREE.Group();
  private readonly stationGroup = new THREE.Group();
  private readonly benchMeshGroup = new THREE.Group();
  private readonly interactHitboxes: THREE.Mesh[] = [];

  private readonly trayGroups = new Map<string, { group: THREE.Group; ring: THREE.Mesh; ringMat: THREE.MeshBasicMaterial }>();
  private readonly slotRings: { ring: THREE.Mesh; mat: THREE.MeshBasicMaterial; contentGroup: THREE.Group }[] = [];
  private readonly anvilHighlightRing: THREE.Mesh;
  private readonly anvilHighlightMat: THREE.MeshBasicMaterial;
  private readonly outputPedestalGroup = new THREE.Group();
  private readonly outputGlowRing: THREE.Mesh;
  private readonly outputGlowMat: THREE.MeshBasicMaterial;
  private readonly proximityRing: THREE.Mesh;
  private readonly proximityMat: THREE.MeshBasicMaterial;

  // Hand attachments on CharacterRig.elbowR
  private readonly handAttachmentRoot = new THREE.Group();
  private readonly handMaterialGroup = new THREE.Group();
  private readonly handHammerGroup = new THREE.Group();
  private readonly handHatchetGroup = new THREE.Group();
  private attachedRig: CharacterRig | null = null;

  // Shared geometries & materials
  private readonly disposablesGeo: THREE.BufferGeometry[] = [];
  private readonly disposablesMat: THREE.Material[] = [];

  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly darkWoodMat: THREE.MeshStandardMaterial;
  private readonly ironMat: THREE.MeshStandardMaterial;
  private readonly bronzeMat: THREE.MeshStandardMaterial;
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly coalMat: THREE.MeshStandardMaterial;
  private readonly crystalMat: THREE.MeshStandardMaterial;
  private readonly hitboxMat: THREE.MeshBasicMaterial;

  private readonly plankGeo: THREE.BufferGeometry;
  private readonly stoneChunkGeo: THREE.BufferGeometry;
  private readonly ironOreGeo: THREE.BufferGeometry;
  private readonly coalChunkGeo: THREE.BufferGeometry;
  private readonly crystalShardGeo: THREE.BufferGeometry;

  private activeHoveredTarget: WorkbenchInteractiveHit | null = null;
  private currentStationId: string | null = null;

  constructor(scene: THREE.Scene) {
    this.root.name = 'WorkbenchStationsRoot';

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.disposablesGeo.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      this.disposablesMat.push(m);
      return m;
    };

    this.woodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7c4d2b, roughness: 0.78, metalness: 0.05 }));
    this.darkWoodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b2e1a, roughness: 0.84, metalness: 0.04 }));
    this.ironMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.34, metalness: 0.82 }));
    this.bronzeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc79248, roughness: 0.32, metalness: 0.8 }));
    this.stoneMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.88, metalness: 0.08, flatShading: true }));
    this.coalMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e242d, roughness: 0.55, metalness: 0.25, flatShading: true }));
    this.crystalMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.9,
        roughness: 0.2,
        metalness: 0.3,
        flatShading: true,
      }),
    );
    this.hitboxMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));

    // Material prop geometries
    this.plankGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.032, 0.055));
    this.stoneChunkGeo = trackGeo(new THREE.DodecahedronGeometry(0.048, 0));
    this.ironOreGeo = trackGeo(new THREE.OctahedronGeometry(0.046, 0));
    this.coalChunkGeo = trackGeo(new THREE.DodecahedronGeometry(0.042, 0));
    this.crystalShardGeo = trackGeo(new THREE.ConeGeometry(0.034, 0.11, 5));

    // Build physical workbench architecture
    this.buildBenchFrame(trackGeo, trackMat);
    this.buildInteractiveTray(trackGeo, trackMat);
    this.buildWorkSlots(trackGeo, trackMat);

    // Forging Anvil trigger highlight ring
    this.anvilHighlightMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const anvilRingGeo = trackGeo(new THREE.RingGeometry(0.14, 0.18, 24));
    anvilRingGeo.rotateX(-Math.PI / 2);
    this.anvilHighlightRing = new THREE.Mesh(anvilRingGeo, this.anvilHighlightMat);
    this.anvilHighlightRing.position.set(ANVIL_LOCAL.x, TABLETOP_Y + 0.024, ANVIL_LOCAL.z);
    this.stationGroup.add(this.anvilHighlightRing);

    const anvilHitbox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.38, 0.18, 0.28)), this.hitboxMat);
    anvilHitbox.position.set(ANVIL_LOCAL.x, TABLETOP_Y + 0.07, ANVIL_LOCAL.z);
    anvilHitbox.userData.wbTarget = {
      kind: 'execute',
      label: 'Executar Fabricação na Bancada',
      localPos: new THREE.Vector3(ANVIL_LOCAL.x, TABLETOP_Y + 0.06, ANVIL_LOCAL.z),
    };
    this.stationGroup.add(anvilHitbox);
    this.interactHitboxes.push(anvilHitbox);

    // Output Pedestal
    const pedPad = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.155, 0.025, 16)), this.stoneMat);
    pedPad.position.set(OUTPUT_LOCAL.x, TABLETOP_Y + 0.012, OUTPUT_LOCAL.z);
    pedPad.receiveShadow = true;
    this.benchMeshGroup.add(pedPad);

    const pedRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.145, 0.012, 6, 18)), this.bronzeMat);
    pedRim.rotation.x = Math.PI / 2;
    pedRim.position.set(OUTPUT_LOCAL.x, TABLETOP_Y + 0.025, OUTPUT_LOCAL.z);
    this.benchMeshGroup.add(pedRim);

    this.outputGlowMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const outRingGeo = trackGeo(new THREE.RingGeometry(0.15, 0.19, 24));
    outRingGeo.rotateX(-Math.PI / 2);
    this.outputGlowRing = new THREE.Mesh(outRingGeo, this.outputGlowMat);
    this.outputGlowRing.position.set(OUTPUT_LOCAL.x, TABLETOP_Y + 0.028, OUTPUT_LOCAL.z);
    this.stationGroup.add(this.outputGlowRing);

    this.outputPedestalGroup.position.set(OUTPUT_LOCAL.x, TABLETOP_Y + 0.08, OUTPUT_LOCAL.z);
    this.stationGroup.add(this.outputPedestalGroup);

    const outHitbox = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.19, 0.19, 0.24, 12)), this.hitboxMat);
    outHitbox.position.set(OUTPUT_LOCAL.x, TABLETOP_Y + 0.1, OUTPUT_LOCAL.z);
    outHitbox.userData.wbTarget = {
      kind: 'output',
      label: 'Coletar Item Fabricado',
      localPos: new THREE.Vector3(OUTPUT_LOCAL.x, TABLETOP_Y + 0.08, OUTPUT_LOCAL.z),
    };
    this.stationGroup.add(outHitbox);
    this.interactHitboxes.push(outHitbox);

    // Proximity interact floor indicator
    this.proximityMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const proxGeo = trackGeo(new THREE.RingGeometry(0.95, 1.08, 32));
    proxGeo.rotateX(-Math.PI / 2);
    this.proximityRing = new THREE.Mesh(proxGeo, this.proximityMat);
    this.proximityRing.position.y = 0.05;
    this.stationGroup.add(this.proximityRing);

    this.stationGroup.add(this.benchMeshGroup);
    this.stationGroup.visible = false;
    this.root.add(this.stationGroup);
    scene.add(this.root);

    this.buildHandAttachments(trackGeo, trackMat);
  }

  private buildBenchFrame(
    trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
    _trackMat: <T extends THREE.Material>(m: T) => T,
  ): void {
    // 4 heavy timber legs
    const legGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.84, 0.11));
    const legOffsets: Array<[number, number]> = [
      [-0.66, -0.3],
      [0.66, -0.3],
      [-0.66, 0.3],
      [0.66, 0.3],
    ];
    for (const [lx, lz] of legOffsets) {
      const leg = new THREE.Mesh(legGeo, this.darkWoodMat);
      leg.position.set(lx, 0.42, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      this.benchMeshGroup.add(leg);
    }

    // Lower crossbars & storage shelf
    const shelf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.32, 0.04, 0.6)), this.darkWoodMat);
    shelf.position.set(0, 0.24, 0);
    shelf.receiveShadow = true;
    this.benchMeshGroup.add(shelf);

    // Heavy Tabletop slab (top sits flush at TABLETOP_Y = 0.905)
    const tabletop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.56, 0.07, 0.82)), this.woodMat);
    tabletop.position.set(0, TABLETOP_Y - 0.035, 0);
    tabletop.castShadow = true;
    tabletop.receiveShadow = true;
    this.benchMeshGroup.add(tabletop);

    // Bronze corner brackets
    const bracketGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.08, 0.1));
    for (const [bx, bz] of [
      [-0.74, -0.37],
      [0.74, -0.37],
      [-0.74, 0.37],
      [0.74, 0.37],
    ]) {
      const b = new THREE.Mesh(bracketGeo, this.bronzeMat);
      b.position.set(bx, TABLETOP_Y - 0.035, bz);
      this.benchMeshGroup.add(b);
    }

    // Recessed Iron Forging Anvil Block (top center)
    const anvilBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.035, 0.2)), this.stoneMat);
    anvilBase.position.set(ANVIL_LOCAL.x, TABLETOP_Y + 0.012, ANVIL_LOCAL.z);
    anvilBase.receiveShadow = true;
    this.benchMeshGroup.add(anvilBase);

    const anvilTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.038, 0.14)), this.ironMat);
    anvilTop.position.set(ANVIL_LOCAL.x, TABLETOP_Y + 0.04, ANVIL_LOCAL.z);
    anvilTop.castShadow = true;
    anvilTop.receiveShadow = true;
    this.benchMeshGroup.add(anvilTop);

    // Decorative back-edge tool rest bar
    const toolRack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.04, 0.06)), this.darkWoodMat);
    toolRack.position.set(0.38, TABLETOP_Y + 0.02, -0.34);
    this.benchMeshGroup.add(toolRack);
  }

  private buildInteractiveTray(
    trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
    trackMat: <T extends THREE.Material>(m: T) => T,
  ): void {
    // Wooden tray frame on left side of tabletop
    const trayBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.018, 0.5)), this.darkWoodMat);
    trayBase.position.set(TRAY_LOCAL_X, TABLETOP_Y + 0.008, TRAY_LOCAL_Z);
    trayBase.receiveShadow = true;
    this.benchMeshGroup.add(trayBase);

    const rimFront = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.38, 0.032, 0.025)), this.bronzeMat);
    rimFront.position.set(TRAY_LOCAL_X, TABLETOP_Y + 0.018, TRAY_LOCAL_Z + 0.25);
    this.benchMeshGroup.add(rimFront);

    const trayHitGeo = trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.14, 8));
    const trayRingGeo = trackGeo(new THREE.RingGeometry(0.058, 0.078, 18));
    trayRingGeo.rotateX(-Math.PI / 2);

    WORKBENCH_CRAFTABLE_MATERIAL_IDS.forEach((itemId, idx) => {
      const off = TRAY_ITEM_OFFSETS[idx % TRAY_ITEM_OFFSETS.length];
      const px = TRAY_LOCAL_X + off.x;
      const pz = TRAY_LOCAL_Z + off.z;

      const grp = new THREE.Group();
      grp.position.set(px, TABLETOP_Y + 0.02, pz);
      this.buildMaterialClusterVisual(grp, itemId, 0.9);
      this.stationGroup.add(grp);

      const ringMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const ring = new THREE.Mesh(trayRingGeo, ringMat);
      ring.position.set(px, TABLETOP_Y + 0.021, pz);
      this.stationGroup.add(ring);

      const hitMesh = new THREE.Mesh(trayHitGeo, this.hitboxMat);
      hitMesh.position.set(px, TABLETOP_Y + 0.06, pz);
      const def = getItemDefinition(itemId);
      hitMesh.userData.wbTarget = {
        kind: 'supply',
        itemId,
        label: `Pegar ${def?.name ?? itemId}`,
        localPos: new THREE.Vector3(px, TABLETOP_Y + 0.04, pz),
      };
      this.stationGroup.add(hitMesh);
      this.interactHitboxes.push(hitMesh);

      this.trayGroups.set(itemId, { group: grp, ring, ringMat });
    });
  }

  private buildWorkSlots(
    trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
    trackMat: <T extends THREE.Material>(m: T) => T,
  ): void {
    const slotRingGeo = trackGeo(new THREE.RingGeometry(0.065, 0.092, 22));
    slotRingGeo.rotateX(-Math.PI / 2);
    const slotPadGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.008, 16));
    const slotHitGeo = trackGeo(new THREE.CylinderGeometry(0.098, 0.098, 0.16, 10));

    WORK_SLOT_OFFSETS.forEach((off, idx) => {
      const pad = new THREE.Mesh(slotPadGeo, this.darkWoodMat);
      pad.position.set(off.x, TABLETOP_Y + 0.004, off.z);
      this.benchMeshGroup.add(pad);

      const mat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xf4d799,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const ring = new THREE.Mesh(slotRingGeo, mat);
      ring.position.set(off.x, TABLETOP_Y + 0.012, off.z);
      this.stationGroup.add(ring);

      const contentGroup = new THREE.Group();
      contentGroup.position.set(off.x, TABLETOP_Y + 0.015, off.z);
      this.stationGroup.add(contentGroup);

      const hit = new THREE.Mesh(slotHitGeo, this.hitboxMat);
      hit.position.set(off.x, TABLETOP_Y + 0.06, off.z);
      hit.userData.wbTarget = {
        kind: 'slot',
        slotIndex: idx,
        label: `Encaixe ${idx + 1}`,
        localPos: new THREE.Vector3(off.x, TABLETOP_Y + 0.04, off.z),
      };
      this.stationGroup.add(hit);
      this.interactHitboxes.push(hit);

      this.slotRings.push({ ring, mat, contentGroup });
    });
  }

  private buildHandAttachments(
    trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
    _trackMat: <T extends THREE.Material>(m: T) => T,
  ): void {
    this.handAttachmentRoot.position.set(0, -0.27, 0.035);
    this.handAttachmentRoot.visible = false;

    this.handAttachmentRoot.add(this.handMaterialGroup);

    // Forging hammer
    const hammerHandle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.015, 0.018, 0.34, 8)), this.darkWoodMat);
    hammerHandle.position.set(0, 0.12, 0.02);
    hammerHandle.rotation.x = Math.PI * 0.45;
    this.handHammerGroup.add(hammerHandle);
    const hammerHead = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.075, 0.065, 0.15)), this.ironMat);
    hammerHead.position.set(0, 0.14, 0.25);
    hammerHead.castShadow = true;
    this.handHammerGroup.add(hammerHead);
    this.handHammerGroup.visible = false;
    this.handAttachmentRoot.add(this.handHammerGroup);

    // Carving hatchet
    const hatchetHandle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.014, 0.017, 0.32, 8)), this.woodMat);
    hatchetHandle.position.set(0, 0.12, 0.02);
    hatchetHandle.rotation.x = Math.PI * 0.45;
    this.handHatchetGroup.add(hatchetHandle);
    const hatchetBlade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.02, 0.095, 0.12)), this.ironMat);
    hatchetBlade.position.set(0, 0.13, 0.24);
    hatchetBlade.castShadow = true;
    this.handHatchetGroup.add(hatchetBlade);
    this.handHatchetGroup.visible = false;
    this.handAttachmentRoot.add(this.handHatchetGroup);
  }

  private buildMaterialClusterVisual(target: THREE.Group, itemId: string, scale = 1, count = 1): void {
    const shown = Math.min(3, Math.max(1, count));
    for (let i = 0; i < shown; i++) {
      const stackY = i * 0.032 * scale;
      const rotY = i * 0.65;
      let mesh: THREE.Mesh;
      if (itemId === 'wood_timber') {
        mesh = new THREE.Mesh(this.plankGeo, this.woodMat);
      } else if (itemId === 'raw_iron') {
        mesh = new THREE.Mesh(this.ironOreGeo, this.bronzeMat);
      } else if (itemId === 'coal') {
        mesh = new THREE.Mesh(this.coalChunkGeo, this.coalMat);
      } else if (itemId === 'arcane_shard') {
        mesh = new THREE.Mesh(this.crystalShardGeo, this.crystalMat);
      } else {
        mesh = new THREE.Mesh(this.stoneChunkGeo, this.stoneMat);
      }
      mesh.scale.setScalar(scale);
      mesh.position.set((i % 2 === 0 ? 0 : 0.015) * scale, stackY + 0.02, 0);
      mesh.rotation.y = rotY;
      mesh.castShadow = true;
      target.add(mesh);
    }
  }

  private rebuildSlotContent(slotIdx: number, itemId: string | null, quantity: number): void {
    const slot = this.slotRings[slotIdx];
    if (!slot) return;
    const tag = `${itemId ?? 'empty'}:${quantity}`;
    if (slot.contentGroup.userData.visualTag === tag) return;
    slot.contentGroup.userData.visualTag = tag;
    slot.contentGroup.clear();
    if (itemId && quantity > 0) {
      this.buildMaterialClusterVisual(slot.contentGroup, itemId, 0.95, quantity);
    }
  }

  private rebuildOutputContent(itemId: string | null): void {
    if (this.outputPedestalGroup.userData.visualTag === (itemId ?? 'empty')) return;
    this.outputPedestalGroup.userData.visualTag = itemId ?? 'empty';
    this.outputPedestalGroup.clear();
    if (!itemId) return;

    const def = getItemDefinition(itemId);
    const mat =
      def?.category === 'weapon' ||
      def?.hotbarKind === 'pickaxe' ||
      def?.hotbarKind === 'axe' ||
      def?.hotbarKind === 'shovel'
        ? this.ironMat
        : def?.category === 'armor'
          ? this.bronzeMat
          : def?.category === 'consumable'
            ? this.crystalMat
            : this.woodMat;

    const piece = new THREE.Mesh(this.ironOreGeo, mat);
    piece.scale.set(1.65, 1.35, 2.2);
    piece.castShadow = true;
    this.outputPedestalGroup.add(piece);

    const accent = new THREE.Mesh(this.plankGeo, this.bronzeMat);
    accent.scale.set(1.2, 0.6, 0.8);
    accent.position.y = -0.025;
    this.outputPedestalGroup.add(accent);
  }

  private attachToHeroRig(rig: CharacterRig): void {
    if (this.attachedRig === rig) return;
    if (this.handAttachmentRoot.parent) {
      this.handAttachmentRoot.parent.remove(this.handAttachmentRoot);
    }
    rig.elbowR.add(this.handAttachmentRoot);
    this.attachedRig = rig;
  }

  public getStationWorldMesh(): THREE.Group {
    return this.stationGroup;
  }

  public raycastTarget(raycaster: THREE.Raycaster): WorkbenchInteractiveHit | null {
    if (!this.stationGroup.visible) return null;
    this.stationGroup.updateMatrixWorld(true);
    const hits = raycaster.intersectObjects(this.interactHitboxes, false);
    if (hits.length === 0) {
      this.activeHoveredTarget = null;
      return null;
    }
    const meta = hits[0].object.userData.wbTarget as
      | { kind: 'supply'; itemId: string; label: string; localPos: THREE.Vector3 }
      | { kind: 'slot'; slotIndex: number; label: string; localPos: THREE.Vector3 }
      | { kind: 'execute'; label: string; localPos: THREE.Vector3 }
      | { kind: 'output'; label: string; localPos: THREE.Vector3 }
      | undefined;
    if (!meta) {
      this.activeHoveredTarget = null;
      return null;
    }
    const wp = hits[0].object.getWorldPosition(_tmpVec.clone());
    if (meta.kind === 'supply') {
      this.activeHoveredTarget = { kind: 'supply', itemId: meta.itemId, label: meta.label, worldPos: wp };
    } else if (meta.kind === 'slot') {
      this.activeHoveredTarget = { kind: 'slot', slotIndex: meta.slotIndex, label: meta.label, worldPos: wp };
    } else if (meta.kind === 'execute') {
      this.activeHoveredTarget = { kind: 'execute', label: meta.label, worldPos: wp };
    } else {
      this.activeHoveredTarget = { kind: 'output', label: meta.label, worldPos: wp };
    }
    return this.activeHoveredTarget;
  }

  public getHoveredTarget(): WorkbenchInteractiveHit | null {
    return this.activeHoveredTarget;
  }

  public sync(
    station: WorkbenchStationRecord | null,
    session: WorkbenchSessionState,
    supply: readonly WorkbenchSupplyEntry[],
    playerNear: boolean,
    rig: CharacterRig | null,
    elapsed: number,
  ): void {
    if (!station) {
      this.stationGroup.visible = false;
      this.currentStationId = null;
      if (this.attachedRig) {
        this.handAttachmentRoot.visible = false;
      }
      return;
    }

    this.stationGroup.visible = true;
    this.currentStationId = station.id;
    this.stationGroup.position.set(station.x, station.y, station.z);
    this.stationGroup.rotation.set(0, station.yaw, 0);

    // Proximity floor highlight when nearby & not yet seated
    this.proximityMat.opacity = !session.active && playerNear ? 0.42 + 0.14 * Math.sin(elapsed * 3.8) : 0;

    // Tray supply piles
    const supplyMap = new Map<string, number>();
    for (let i = 0; i < supply.length; i++) {
      supplyMap.set(supply[i].itemId, supply[i].availableCount);
    }
    for (const [itemId, entry] of this.trayGroups.entries()) {
      const avail = supplyMap.get(itemId) ?? 0;
      entry.group.visible = avail > 0;
      const isHovered =
        session.active &&
        this.activeHoveredTarget?.kind === 'supply' &&
        this.activeHoveredTarget.itemId === itemId;
      const isHeld = session.grabbedItemId === itemId;
      entry.ringMat.opacity = isHeld ? 0.88 : isHovered && avail > 0 ? 0.78 : session.active && avail > 0 ? 0.16 : 0;
      entry.ringMat.color.setHex(isHeld ? 0xfde047 : 0x38bdf8);
    }

    // Work slots
    for (let i = 0; i < this.slotRings.length; i++) {
      const sl = session.workSlots[i];
      this.rebuildSlotContent(i, sl?.itemId ?? null, sl?.quantity ?? 0);
      const isHovered =
        session.active &&
        this.activeHoveredTarget?.kind === 'slot' &&
        this.activeHoveredTarget.slotIndex === i;
      const ring = this.slotRings[i];
      if (!session.active) {
        ring.mat.opacity = 0.2;
        ring.mat.color.setHex(0xcbd5e1);
      } else if (isHovered) {
        ring.mat.opacity = 0.92;
        ring.mat.color.setHex(session.grabbedItemId ? 0x34d399 : 0x38bdf8);
      } else if (sl) {
        ring.mat.opacity = 0.65;
        ring.mat.color.setHex(session.matchedRecipe ? 0xfbbf24 : 0xf4d799);
      } else {
        ring.mat.opacity = session.grabbedItemId ? 0.52 : 0.25;
        ring.mat.color.setHex(0xf4d799);
      }
    }

    // Anvil execution trigger highlight
    const canExecute = session.active && Boolean(session.matchedRecipe) && !session.grabbedItemId && session.phase !== 'executing_operation';
    const isAnvilHovered = session.active && this.activeHoveredTarget?.kind === 'execute';
    this.anvilHighlightMat.opacity =
      session.phase === 'executing_operation'
        ? 0.85
        : canExecute
          ? 0.55 + 0.25 * Math.sin(elapsed * 5.2)
          : isAnvilHovered
            ? 0.45
            : 0;
    this.anvilHighlightMat.color.setHex(canExecute || session.phase === 'executing_operation' ? 0xf59e0b : 0x7dd3fc);

    // Output pedestal
    this.rebuildOutputContent(session.outputPending?.itemId ?? null);
    if (session.outputPending) {
      this.outputPedestalGroup.rotation.y = elapsed * 1.3;
      this.outputPedestalGroup.position.y = TABLETOP_Y + 0.095 + Math.sin(elapsed * 3.4) * 0.012;
      this.outputGlowMat.opacity = 0.7 + 0.22 * Math.sin(elapsed * 4.5);
    } else {
      this.outputGlowMat.opacity = 0;
    }

    // Hand attachments on character rig
    if (rig) {
      this.attachToHeroRig(rig);
      if (session.active) {
        // Hide combat/gathering tools while operating the physical workbench
        rig.swordPivot.visible = false;
        rig.bowPivot.visible = false;
        rig.shovelPivot.visible = false;
        rig.pickaxePivot.visible = false;
        rig.axePivot.visible = false;
        rig.levelerPivot.visible = false;
        rig.explosivePivot.visible = false;

        this.handAttachmentRoot.visible = true;
        const heldMatId = session.grabbedItemId;
        if (this.handMaterialGroup.userData.itemId !== (heldMatId ?? 'none')) {
          this.handMaterialGroup.userData.itemId = heldMatId ?? 'none';
          this.handMaterialGroup.clear();
          if (heldMatId) {
            this.buildMaterialClusterVisual(this.handMaterialGroup, heldMatId, 0.92, 1);
          }
        }
        this.handMaterialGroup.visible = Boolean(heldMatId) && session.phase !== 'executing_operation';

        const activeOp = session.phase === 'executing_operation' ? session.activeOperation : null;
        const toolKind = activeOp ? CRAFTING_OPERATIONS[activeOp].toolKind : null;
        this.handHammerGroup.visible = toolKind === 'forging_hammer';
        this.handHatchetGroup.visible = toolKind === 'carving_hatchet';
      } else {
        this.handAttachmentRoot.visible = false;
      }
    }
  }

  public getCurrentStationId(): string | null {
    return this.currentStationId;
  }

  public getAnvilWorldPos(station: WorkbenchStationRecord): THREE.Vector3 {
    return benchLocalToWorld(station, ANVIL_LOCAL.x, ANVIL_LOCAL.y + 0.06, ANVIL_LOCAL.z, _localVec.clone());
  }

  public dispose(): void {
    if (this.handAttachmentRoot.parent) {
      this.handAttachmentRoot.parent.remove(this.handAttachmentRoot);
    }
    this.disposablesGeo.forEach((g) => g.dispose());
    this.disposablesMat.forEach((m) => m.dispose());
    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
  }
}
