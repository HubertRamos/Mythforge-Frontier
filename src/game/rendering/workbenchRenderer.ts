import * as THREE from 'three';
import {
  CHARACTER_HIPS_BASE_Y,
  solveTwoBoneArmIkInSpineSpace,
  worldToSpineLocal,
} from '../crafting/armIkSolver';
import { CRAFTING_OPERATIONS, getWorkbenchRecipeById } from '../crafting/craftingOperations';
import {
  ALL_CRAFTING_STATION_TYPES,
  CraftingStationType,
  DEFAULT_WORKBENCH_STATION_TYPE,
  getCraftingStationDef,
} from '../crafting/craftingStations';
import { StationRecipeBookSnapshot } from '../crafting/stationRecipeBook';
import {
  isSlotIndexActiveForStation,
  WORKBENCH_GRID_COLS,
  WorkbenchSessionState,
  WorkbenchStationRecord,
} from '../crafting/workbenchSession';
import { expDamp } from '../core/math';
import { getItemDefinition } from '../inventory/itemRegistry';
import { CharacterRig } from './characterModel';
import {
  animateCraftingStationStructure,
  buildCraftingStationStructureGroup,
  CraftingStationAnimHandles,
  CraftingStationPalette,
  createStationExtendedPalette,
} from './craftingStationModels';
import {
  BOOK_OPEN_LOCAL,
  BOOK_REST_LOCAL,
  BookSubTargetMeta,
  PhysicalRecipeBook3D,
} from './physicalRecipeBook3d';

export type WorkbenchInteractiveHit =
  | {
      kind: 'recipe_book';
      label: string;
      worldPos: THREE.Vector3;
    }
  | {
      kind: 'book_prev_page';
      label: string;
      worldPos: THREE.Vector3;
    }
  | {
      kind: 'book_next_page';
      label: string;
      worldPos: THREE.Vector3;
    }
  | {
      kind: 'book_select_recipe';
      label: string;
      worldPos: THREE.Vector3;
    }
  | {
      kind: 'book_close';
      label: string;
      worldPos: THREE.Vector3;
    }
  | {
      kind: 'book_category_tab';
      categoryLabel: string;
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

const TABLETOP_Y = 0.905;
const BOOK_LOCAL = BOOK_REST_LOCAL;

const GRID_COL_X: readonly number[] = [-0.175, 0.0, 0.175];
const GRID_ROW_Z: readonly number[] = [-0.165, 0.0, 0.165];

export const WORK_SLOT_OFFSETS: ReadonlyArray<{ x: number; z: number }> = Array.from(
  { length: 9 },
  (_, idx) => ({
    x: GRID_COL_X[idx % WORKBENCH_GRID_COLS],
    z: GRID_ROW_Z[Math.floor(idx / WORKBENCH_GRID_COLS)],
  }),
);

const ANVIL_LOCAL = { x: 0.50, y: 0.92, z: -0.15 };
const OUTPUT_LOCAL = { x: 0.50, y: 0.92, z: 0.18 };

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
 * Computes strictly 1st-person eye-height camera framing for the physical 3×3 workbench.
 * Gently shifts focus toward the raised 3D Recipe Book as `bookOpenBlend` approaches 1.
 */
export function computeWorkbenchCameraPose(
  station: WorkbenchStationRecord,
  outPos: THREE.Vector3,
  outLookAt: THREE.Vector3,
  bookOpenBlend = 0,
): void {
  const b = Math.max(0, Math.min(1, bookOpenBlend));
  const s = b * b * (3 - 2 * b);
  benchLocalToWorld(
    station,
    0.0,
    THREE.MathUtils.lerp(1.58, 1.388, s),
    THREE.MathUtils.lerp(0.62, 0.555, s),
    outPos,
  );
  benchLocalToWorld(
    station,
    0.0,
    THREE.MathUtils.lerp(TABLETOP_Y + 0.01, TABLETOP_Y + 0.24, s),
    THREE.MathUtils.lerp(-0.02, 0.315, s),
    outLookAt,
  );
}

/**
 * Solves and applies analytical 2-bone arm IK onto `CharacterRig` when crafting on the 3×3 workbench.
 * Lowered arm/hand framing keeps resting, manipulation, carry, and tool poses clear of center view
 * while preserving full 1:1 anatomical arm scale, IK reach, and hand-item alignment.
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
  // Note: CharacterRig faces +Z in local space with shoulderR at +X and shoulderL at -X.
  // When turned toward the bench (stand.yaw = station.yaw + PI), shoulderR sits on screen-LEFT (lx < 0)
  // and shoulderL sits on screen-RIGHT (lx > 0). Solving each shoulder to its matching side prevents arm crossing.
  const screenRightWorld = new THREE.Vector3();
  const screenLeftWorld = new THREE.Vector3();

  let spineRotX = 0.14;
  let spineRotY = 0;
  let headRotX = 0.36;
  let hipsY = CHARACTER_HIPS_BASE_Y - 0.08;

  // Lowered 1P foreground resting corners clearly framing the central tabletop
  benchLocalToWorld(station, -0.34, TABLETOP_Y + 0.042, 0.28, screenLeftWorld);
  benchLocalToWorld(station, 0.32, TABLETOP_Y + 0.044, 0.28, screenRightWorld);

  if (session.phase === 'executing_operation' && session.activeOperation) {
    const opSpec = CRAFTING_OPERATIONS[session.activeOperation];
    const p = session.operationProgress;
    const strikeCycle = p * opSpec.strikeCount * Math.PI * 2;
    const swingUp = Math.max(0, Math.sin(strikeCycle));
    const impactDip = Math.max(0, -Math.sin(strikeCycle));

    if (opSpec.twoHanded) {
      benchLocalToWorld(station, -0.17, TABLETOP_Y + 0.052, 0.10, screenLeftWorld);
    } else {
      benchLocalToWorld(station, -0.34, TABLETOP_Y + 0.042, 0.28, screenLeftWorld);
    }

    if (
      session.activeOperation === 'hammer' ||
      session.activeOperation === 'heat' ||
      session.activeOperation === 'assemble'
    ) {
      benchLocalToWorld(
        station,
        0.05,
        TABLETOP_Y + 0.062 + swingUp * 0.09 - impactDip * 0.01,
        0.05 + swingUp * 0.03,
        screenRightWorld,
      );
      spineRotX = 0.18 + impactDip * 0.04;
      hipsY = CHARACTER_HIPS_BASE_Y - 0.085 - impactDip * 0.01;
    } else if (session.activeOperation === 'cut') {
      const sliceX = Math.sin(strikeCycle) * 0.075;
      benchLocalToWorld(
        station,
        0.05 + sliceX,
        TABLETOP_Y + 0.064 + swingUp * 0.08,
        0.07,
        screenRightWorld,
      );
      spineRotX = 0.17 + impactDip * 0.03;
    } else if (session.activeOperation === 'sew') {
      const stitchZ = Math.sin(strikeCycle) * 0.06;
      const stitchLift = Math.abs(Math.cos(strikeCycle)) * 0.06;
      benchLocalToWorld(
        station,
        0.05 + Math.cos(strikeCycle) * 0.04,
        TABLETOP_Y + 0.06 + stitchLift,
        0.08 + stitchZ,
        screenRightWorld,
      );
      benchLocalToWorld(station, -0.16, TABLETOP_Y + 0.052, 0.10 - stitchZ * 0.25, screenLeftWorld);
      spineRotX = 0.16;
    } else {
      const circX = Math.cos(strikeCycle) * 0.065;
      const circZ = Math.sin(strikeCycle) * 0.055;
      benchLocalToWorld(
        station,
        0.05 + circX,
        TABLETOP_Y + 0.058 + Math.abs(Math.sin(strikeCycle)) * 0.035,
        0.09 + circZ,
        screenRightWorld,
      );
      spineRotX = 0.16;
    }
    headRotX = 0.36;
  } else if (session.phase === 'output_ready' && session.outputPending) {
    const reachT = Math.min(1, session.handMotion.timer / Math.max(0.05, session.handMotion.duration));
    const ease = 1 - Math.pow(1 - reachT, 2);
    benchLocalToWorld(
      station,
      OUTPUT_LOCAL.x - 0.06,
      TABLETOP_Y + 0.068 + (1 - ease) * 0.045,
      OUTPUT_LOCAL.z + 0.04,
      screenRightWorld,
    );
    benchLocalToWorld(station, -0.34, TABLETOP_Y + 0.042, 0.28, screenLeftWorld);
    spineRotY = -0.14 * ease;
    headRotX = 0.34;
  } else {
    const hm = session.handMotion;
    const tNorm = Math.min(1, hm.timer / Math.max(0.05, hm.duration));
    const arcLift = Math.sin(tNorm * Math.PI) * 0.068;

    if (hm.mode === 'reach_hotbar' && hm.targetItemId) {
      // Smoothly brings withdrawn hotbar material up into lower-right foreground carry pose
      benchLocalToWorld(
        station,
        0.24,
        TABLETOP_Y + 0.048 + arcLift * 0.55,
        0.28,
        screenRightWorld,
      );
      benchLocalToWorld(station, -0.34, TABLETOP_Y + 0.042, 0.28, screenLeftWorld);
      spineRotX = 0.14;
      headRotX = 0.36;
    } else if (hm.mode === 'open_book') {
      // Left hand lifts book from rest cradle to lower-outer reading support; right hand opens cover cleanly
      benchLocalToWorld(
        station,
        THREE.MathUtils.lerp(BOOK_LOCAL.x + 0.08, BOOK_OPEN_LOCAL.x - 0.365, tNorm),
        TABLETOP_Y + 0.070 + arcLift * 0.45,
        THREE.MathUtils.lerp(BOOK_LOCAL.z + 0.10, BOOK_OPEN_LOCAL.z + 0.115, tNorm),
        screenLeftWorld,
      );
      benchLocalToWorld(
        station,
        THREE.MathUtils.lerp(-0.05, BOOK_OPEN_LOCAL.x + 0.365, tNorm),
        TABLETOP_Y + 0.105 + Math.sin(tNorm * Math.PI) * 0.075,
        THREE.MathUtils.lerp(BOOK_OPEN_LOCAL.z + 0.02, BOOK_OPEN_LOCAL.z + 0.115, tNorm),
        screenRightWorld,
      );
      spineRotY = 0.04 * (1 - tNorm);
      spineRotX = 0.15;
      headRotX = 0.34;
    } else if (hm.mode === 'close_book') {
      benchLocalToWorld(
        station,
        THREE.MathUtils.lerp(BOOK_OPEN_LOCAL.x - 0.365, BOOK_LOCAL.x + 0.12, tNorm),
        TABLETOP_Y + 0.070 + arcLift * 0.35,
        THREE.MathUtils.lerp(BOOK_OPEN_LOCAL.z + 0.115, BOOK_LOCAL.z + 0.10, tNorm),
        screenLeftWorld,
      );
      benchLocalToWorld(
        station,
        THREE.MathUtils.lerp(BOOK_OPEN_LOCAL.x + 0.365, 0.32, tNorm),
        TABLETOP_Y + 0.070 + Math.sin(tNorm * Math.PI) * 0.05,
        THREE.MathUtils.lerp(BOOK_OPEN_LOCAL.z + 0.115, 0.28, tNorm),
        screenRightWorld,
      );
      spineRotY = 0.0;
      spineRotX = 0.14;
      headRotX = 0.35;
    } else if (hm.mode === 'turn_page_next') {
      // Left hand supports outer-lower edge clear of text; right hand sweeps page across lower margin
      const sweepX = THREE.MathUtils.lerp(BOOK_OPEN_LOCAL.x + 0.24, BOOK_OPEN_LOCAL.x - 0.14, tNorm);
      const sweepY = BOOK_OPEN_LOCAL.y - 0.095 + Math.sin(tNorm * Math.PI) * 0.095;
      const sweepZ = BOOK_OPEN_LOCAL.z + 0.115 - Math.sin(tNorm * Math.PI) * 0.03;
      benchLocalToWorld(
        station,
        BOOK_OPEN_LOCAL.x - 0.365,
        TABLETOP_Y + 0.070,
        BOOK_OPEN_LOCAL.z + 0.115,
        screenLeftWorld,
      );
      benchLocalToWorld(station, sweepX, sweepY, sweepZ, screenRightWorld);
      spineRotY = 0.0;
      spineRotX = 0.15;
      headRotX = 0.34;
    } else if (hm.mode === 'turn_page_prev') {
      // Left hand supports outer-lower edge clear of text; right hand turns page back along lower margin
      const sweepX = THREE.MathUtils.lerp(BOOK_OPEN_LOCAL.x - 0.14, BOOK_OPEN_LOCAL.x + 0.24, tNorm);
      const sweepY = BOOK_OPEN_LOCAL.y - 0.095 + Math.sin(tNorm * Math.PI) * 0.095;
      const sweepZ = BOOK_OPEN_LOCAL.z + 0.115 - Math.sin(tNorm * Math.PI) * 0.03;
      benchLocalToWorld(
        station,
        BOOK_OPEN_LOCAL.x - 0.365,
        TABLETOP_Y + 0.070,
        BOOK_OPEN_LOCAL.z + 0.115,
        screenLeftWorld,
      );
      benchLocalToWorld(station, sweepX, sweepY, sweepZ, screenRightWorld);
      spineRotY = 0.0;
      spineRotX = 0.15;
      headRotX = 0.34;
    } else if (hm.mode === 'select_book_recipe') {
      // Right hand lightly taps the selected guide seal on the upper-left spread while left supports cover
      const tapDip = Math.sin(tNorm * Math.PI) * 0.045;
      benchLocalToWorld(
        station,
        BOOK_OPEN_LOCAL.x - 0.365,
        TABLETOP_Y + 0.070,
        BOOK_OPEN_LOCAL.z + 0.115,
        screenLeftWorld,
      );
      benchLocalToWorld(
        station,
        BOOK_OPEN_LOCAL.x - 0.06,
        BOOK_OPEN_LOCAL.y + 0.045 - tapDip,
        BOOK_OPEN_LOCAL.z + 0.03,
        screenRightWorld,
      );
      spineRotY = 0.02;
      spineRotX = 0.15;
      headRotX = 0.34;
    } else if (hm.mode === 'place_slot' && hm.targetSlotIndex >= 0) {
      const slOff = WORK_SLOT_OFFSETS[hm.targetSlotIndex % WORK_SLOT_OFFSETS.length];
      benchLocalToWorld(
        station,
        slOff.x,
        TABLETOP_Y + 0.056 + arcLift * 0.65,
        slOff.z,
        screenRightWorld,
      );
      benchLocalToWorld(station, -0.34, TABLETOP_Y + 0.042, 0.28, screenLeftWorld);
      spineRotY = -slOff.x * 0.55;
      spineRotX = slOff.z < -0.05 ? 0.22 : 0.16;
      headRotX = 0.36;
    } else if (session.grabbedItemId) {
      const hoverBob = Math.sin(elapsed * 3.1) * 0.007;
      benchLocalToWorld(station, 0.24, TABLETOP_Y + 0.068 + hoverBob, 0.26, screenRightWorld);
      benchLocalToWorld(station, -0.34, TABLETOP_Y + 0.042, 0.28, screenLeftWorld);
      spineRotX = 0.14;
    } else if (session.book.open && session.book.openBlend > 0.25) {
      // Two-handed consultation stance cradling outer lower edges cleanly outside printed page surfaces
      const readBob = Math.sin(elapsed * 2.0) * 0.003;
      benchLocalToWorld(
        station,
        BOOK_OPEN_LOCAL.x - 0.365,
        TABLETOP_Y + 0.070 + readBob,
        BOOK_OPEN_LOCAL.z + 0.115,
        screenLeftWorld,
      );
      benchLocalToWorld(
        station,
        BOOK_OPEN_LOCAL.x + 0.365,
        TABLETOP_Y + 0.070 + readBob,
        BOOK_OPEN_LOCAL.z + 0.115,
        screenRightWorld,
      );
      spineRotY = 0.0;
      spineRotX = 0.14;
      headRotX = 0.34;
    } else {
      const idleBreath = Math.sin(elapsed * 2.2) * 0.005;
      benchLocalToWorld(station, 0.32, TABLETOP_Y + 0.044 + idleBreath, 0.28, screenRightWorld);
      benchLocalToWorld(station, -0.34, TABLETOP_Y + 0.042 + idleBreath, 0.28, screenLeftWorld);
    }
  }

  // Clamp hand target heights cleanly above tabletop so arms/hands never intersect the wood slab
  const minSafeHandY = station.y + TABLETOP_Y + 0.038;
  if (screenRightWorld.y < minSafeHandY) screenRightWorld.y = minSafeHandY;
  if (screenLeftWorld.y < minSafeHandY) screenLeftWorld.y = minSafeHandY;

  // Transform world targets into spine-local coordinates & solve analytical 2-bone IK
  const localScreenLeft = worldToSpineLocal(screenLeftWorld, charPos, charYaw, hipsY, spineRotX, spineRotY);
  const localScreenRight = worldToSpineLocal(screenRightWorld, charPos, charYaw, hipsY, spineRotX, spineRotY);

  const screenLeftIk = solveTwoBoneArmIkInSpineSpace(1, localScreenLeft);
  const screenRightIk = solveTwoBoneArmIkInSpineSpace(-1, localScreenRight);

  const blend = 20;
  rig.bodyPivot.rotation.x = expDamp(rig.bodyPivot.rotation.x, 0, blend, dt);
  rig.hips.position.y = expDamp(rig.hips.position.y, hipsY * (rig.baseHipsY / 0.9), blend, dt);
  rig.hips.rotation.x = expDamp(rig.hips.rotation.x, 0, blend, dt);
  rig.hips.rotation.z = expDamp(rig.hips.rotation.z, 0, blend, dt);
  rig.spine.rotation.x = expDamp(rig.spine.rotation.x, spineRotX, blend, dt);
  rig.spine.rotation.y = expDamp(rig.spine.rotation.y, spineRotY, blend, dt);
  rig.spine.rotation.z = expDamp(rig.spine.rotation.z, 0, blend, dt);
  rig.headGroup.rotation.x = expDamp(rig.headGroup.rotation.x, headRotX, blend, dt);

  // Legs planted steadily in front of workbench
  rig.hipL.rotation.x = expDamp(rig.hipL.rotation.x, -0.06, blend, dt);
  rig.kneeL.rotation.x = expDamp(rig.kneeL.rotation.x, 0.12, blend, dt);
  rig.hipR.rotation.x = expDamp(rig.hipR.rotation.x, 0.05, blend, dt);
  rig.kneeR.rotation.x = expDamp(rig.kneeR.rotation.x, 0.09, blend, dt);

  // shoulderR sits on screen-left in 1P workbench stance; shoulderL sits on screen-right
  rig.shoulderR.rotation.x = expDamp(rig.shoulderR.rotation.x, screenLeftIk.shoulderRotX, blend, dt);
  rig.shoulderR.rotation.y = expDamp(rig.shoulderR.rotation.y, screenLeftIk.shoulderRotY, blend, dt);
  rig.shoulderR.rotation.z = expDamp(rig.shoulderR.rotation.z, screenLeftIk.shoulderRotZ, blend, dt);
  rig.elbowR.rotation.x = expDamp(rig.elbowR.rotation.x, screenLeftIk.elbowRotX, blend, dt);

  rig.shoulderL.rotation.x = expDamp(rig.shoulderL.rotation.x, screenRightIk.shoulderRotX, blend, dt);
  rig.shoulderL.rotation.y = expDamp(rig.shoulderL.rotation.y, screenRightIk.shoulderRotY, blend, dt);
  rig.shoulderL.rotation.z = expDamp(rig.shoulderL.rotation.z, screenRightIk.shoulderRotZ, blend, dt);
  rig.elbowL.rotation.x = expDamp(rig.elbowL.rotation.x, screenRightIk.elbowRotX, blend, dt);
}

/**
 * Renders physical 3D crafting workbenches (`Bancada de Artesão`) with:
 * - Physical open 3D medieval/fantasy Recipe Book on the left tabletop surface
 * - Central physical 3×3 tabletop grid (9 interactive work pads + 3D models per cell)
 * - Right-rear forging anvil execution trigger
 * - Right-front output pedestal
 * - Hand-held crafting prop/tool attached to the hero rig
 */
export class WorkbenchRenderer {
  private readonly root = new THREE.Group();
  private readonly stationGroup = new THREE.Group();
  private readonly staticStationsGroup = new THREE.Group();
  private readonly benchMeshGroup = new THREE.Group();
  private readonly interactHitboxes: THREE.Mesh[] = [];
  private readonly staticStationModels = new Map<
    string,
    { group: THREE.Group; stationType: CraftingStationType; anim: CraftingStationAnimHandles }
  >();
  private readonly stationStructureGroups = new Map<
    CraftingStationType,
    { group: THREE.Group; anim: CraftingStationAnimHandles }
  >();
  private readonly staticBookCoverMats = new Map<CraftingStationType, THREE.MeshStandardMaterial>();

  private readonly physicalBook: PhysicalRecipeBook3D;
  private readonly recipeBookHighlightRing: THREE.Mesh;
  private readonly recipeBookHighlightMat: THREE.MeshBasicMaterial;
  private bookIsOpenInScene = false;

  private readonly slotRings: {
    pad: THREE.Mesh;
    ring: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    guideRing: THREE.Mesh;
    guideMat: THREE.MeshBasicMaterial;
    contentGroup: THREE.Group;
    hit: THREE.Mesh;
  }[] = [];
  private readonly executeHitbox: THREE.Mesh;
  private readonly anvilHighlightRing: THREE.Mesh;
  private readonly anvilHighlightMat: THREE.MeshBasicMaterial;
  private readonly outputPedestalGroup = new THREE.Group();
  private readonly outputGlowRing: THREE.Mesh;
  private readonly outputGlowMat: THREE.MeshBasicMaterial;
  private readonly proximityRing: THREE.Mesh;
  private readonly proximityMat: THREE.MeshBasicMaterial;

  // Hand attachments on screen-right workbench arm (CharacterRig.elbowL)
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
  private readonly copperMat: THREE.MeshStandardMaterial;
  private readonly goldMat: THREE.MeshStandardMaterial;
  private readonly silverMat: THREE.MeshStandardMaterial;
  private readonly herbMat: THREE.MeshStandardMaterial;
  private readonly leatherMat: THREE.MeshStandardMaterial;
  private readonly emberMat: THREE.MeshStandardMaterial;
  private readonly hitboxMat: THREE.MeshBasicMaterial;
  private readonly stationPalette: CraftingStationPalette;

  private readonly plankGeo: THREE.BufferGeometry;
  private readonly stoneChunkGeo: THREE.BufferGeometry;
  private readonly ironOreGeo: THREE.BufferGeometry;
  private readonly coalChunkGeo: THREE.BufferGeometry;
  private readonly crystalShardGeo: THREE.BufferGeometry;
  private readonly staticBookCoverGeo: THREE.BufferGeometry;
  private readonly staticBookPagesGeo: THREE.BufferGeometry;

  private activeHoveredTarget: WorkbenchInteractiveHit | null = null;
  private currentStationId: string | null = null;
  private activeStationType: CraftingStationType = DEFAULT_WORKBENCH_STATION_TYPE;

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

    this.woodMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7c4d2b,
        roughness: 0.86,
        metalness: 0.02,
        envMapIntensity: 0.26,
      }),
    );
    this.darkWoodMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4b2e1a,
        roughness: 0.90,
        metalness: 0.02,
        envMapIntensity: 0.22,
      }),
    );
    this.ironMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x6f7c8c,
        roughness: 0.48,
        metalness: 0.74,
        envMapIntensity: 0.48,
      }),
    );
    this.bronzeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xb37f3b,
        roughness: 0.46,
        metalness: 0.70,
        envMapIntensity: 0.44,
      }),
    );
    this.stoneMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x6b7280,
        roughness: 0.92,
        metalness: 0.04,
        envMapIntensity: 0.22,
        flatShading: true,
      }),
    );
    this.coalMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e242d,
        roughness: 0.74,
        metalness: 0.10,
        envMapIntensity: 0.28,
        flatShading: true,
      }),
    );
    this.crystalMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2ca4dc,
        emissive: 0x0369a1,
        emissiveIntensity: 0.42,
        roughness: 0.30,
        metalness: 0.25,
        envMapIntensity: 0.45,
        flatShading: true,
      }),
    );
    this.copperMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xc2653b,
        roughness: 0.45,
        metalness: 0.72,
        envMapIntensity: 0.46,
      }),
    );
    this.goldMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xeab308,
        roughness: 0.34,
        metalness: 0.82,
        envMapIntensity: 0.55,
      }),
    );
    this.silverMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd1d5db,
        roughness: 0.35,
        metalness: 0.80,
        envMapIntensity: 0.52,
      }),
    );
    this.herbMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2e8b57,
        roughness: 0.86,
        metalness: 0.02,
        envMapIntensity: 0.24,
      }),
    );
    this.leatherMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8b4c22,
        roughness: 0.84,
        metalness: 0.04,
        envMapIntensity: 0.25,
      }),
    );
    this.emberMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xea580c,
        emissive: 0x9a3412,
        emissiveIntensity: 0.36,
        roughness: 0.42,
        metalness: 0.18,
        envMapIntensity: 0.28,
        flatShading: true,
      }),
    );
    this.hitboxMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));
    this.stationPalette = createStationExtendedPalette(
      {
        woodMat: this.woodMat,
        darkWoodMat: this.darkWoodMat,
        ironMat: this.ironMat,
        bronzeMat: this.bronzeMat,
        stoneMat: this.stoneMat,
        coalMat: this.coalMat,
        crystalMat: this.crystalMat,
        copperMat: this.copperMat,
        goldMat: this.goldMat,
        silverMat: this.silverMat,
        herbMat: this.herbMat,
        leatherMat: this.leatherMat,
        emberMat: this.emberMat,
      },
      trackMat,
    );

    // Material prop geometries
    this.plankGeo = trackGeo(new THREE.BoxGeometry(0.10, 0.028, 0.05));
    this.stoneChunkGeo = trackGeo(new THREE.DodecahedronGeometry(0.042, 0));
    this.ironOreGeo = trackGeo(new THREE.OctahedronGeometry(0.042, 0));
    this.coalChunkGeo = trackGeo(new THREE.DodecahedronGeometry(0.038, 0));
    this.crystalShardGeo = trackGeo(new THREE.ConeGeometry(0.03, 0.095, 5));
    this.staticBookCoverGeo = trackGeo(new THREE.BoxGeometry(0.228, 0.034, 0.292));
    this.staticBookPagesGeo = trackGeo(new THREE.BoxGeometry(0.208, 0.022, 0.272));

    // Build all 7 distinct physical station architectures
    this.buildStationStructures(trackGeo);

    // Articulated physical 3D Recipe Book (permanently replaces left tray)
    this.physicalBook = new PhysicalRecipeBook3D(this.darkWoodMat, this.bronzeMat, this.hitboxMat);
    this.benchMeshGroup.add(this.physicalBook.cradleGroup);
    this.stationGroup.add(this.physicalBook.assemblyGroup);
    this.stationGroup.add(this.physicalBook.closedHitbox);
    this.interactHitboxes.push(this.physicalBook.closedHitbox);

    this.recipeBookHighlightMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const bookRingGeo = trackGeo(new THREE.RingGeometry(0.175, 0.215, 28));
    bookRingGeo.rotateX(-Math.PI / 2);
    this.recipeBookHighlightRing = new THREE.Mesh(bookRingGeo, this.recipeBookHighlightMat);
    this.recipeBookHighlightRing.position.set(BOOK_LOCAL.x, TABLETOP_Y + 0.015, BOOK_LOCAL.z);
    this.stationGroup.add(this.recipeBookHighlightRing);

    this.buildWorkSlots(trackGeo, trackMat);

    // Forging Anvil / Station Execution trigger highlight ring (back-right)
    this.anvilHighlightMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const anvilRingGeo = trackGeo(new THREE.RingGeometry(0.11, 0.145, 24));
    anvilRingGeo.rotateX(-Math.PI / 2);
    this.anvilHighlightRing = new THREE.Mesh(anvilRingGeo, this.anvilHighlightMat);
    this.anvilHighlightRing.position.set(ANVIL_LOCAL.x, TABLETOP_Y + 0.024, ANVIL_LOCAL.z);
    this.stationGroup.add(this.anvilHighlightRing);

    this.executeHitbox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.30, 0.18, 0.24)), this.hitboxMat);
    this.executeHitbox.position.set(ANVIL_LOCAL.x, TABLETOP_Y + 0.07, ANVIL_LOCAL.z);
    this.executeHitbox.userData.wbTarget = {
      kind: 'execute',
      label: 'Executar Fabricação na Bigorna',
      localPos: new THREE.Vector3(ANVIL_LOCAL.x, TABLETOP_Y + 0.06, ANVIL_LOCAL.z),
    };
    this.stationGroup.add(this.executeHitbox);
    this.interactHitboxes.push(this.executeHitbox);

    // Output Pedestal (front-right; visual base pad is built per station in craftingStationModels.ts)

    this.outputGlowMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const outRingGeo = trackGeo(new THREE.RingGeometry(0.125, 0.16, 24));
    outRingGeo.rotateX(-Math.PI / 2);
    this.outputGlowRing = new THREE.Mesh(outRingGeo, this.outputGlowMat);
    this.outputGlowRing.position.set(OUTPUT_LOCAL.x, TABLETOP_Y + 0.026, OUTPUT_LOCAL.z);
    this.stationGroup.add(this.outputGlowRing);

    this.outputPedestalGroup.position.set(OUTPUT_LOCAL.x, TABLETOP_Y + 0.075, OUTPUT_LOCAL.z);
    this.stationGroup.add(this.outputPedestalGroup);

    const outHitbox = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.155, 0.155, 0.22, 12)), this.hitboxMat);
    outHitbox.position.set(OUTPUT_LOCAL.x, TABLETOP_Y + 0.095, OUTPUT_LOCAL.z);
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
    this.root.add(this.staticStationsGroup);
    scene.add(this.root);

    this.buildHandAttachments(trackGeo, trackMat);
  }

  private buildStationStructures(
    trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  ): void {
    for (const stType of ALL_CRAFTING_STATION_TYPES) {
      const built = buildCraftingStationStructureGroup(stType, this.stationPalette, trackGeo);
      built.group.visible = stType === this.activeStationType;
      this.benchMeshGroup.add(built.group);
      this.stationStructureGroups.set(stType, built);
    }
  }

  private getStaticBookCoverMat(stationType: CraftingStationType): THREE.MeshStandardMaterial {
    const existing = this.staticBookCoverMats.get(stationType);
    if (existing) return existing;
    const def = getCraftingStationDef(stationType);
    const mat = new THREE.MeshStandardMaterial({
      color: def.bookTheme.coverColorHex,
      roughness: 0.78,
      metalness: 0.12,
      envMapIntensity: 0.28,
    });
    this.disposablesMat.push(mat);
    this.staticBookCoverMats.set(stationType, mat);
    return mat;
  }

  private getOrCreateStaticStationModel(
    station: WorkbenchStationRecord,
  ): { group: THREE.Group; stationType: CraftingStationType; anim: CraftingStationAnimHandles } {
    const stType = station.stationType ?? DEFAULT_WORKBENCH_STATION_TYPE;
    const existing = this.staticStationModels.get(station.id);
    if (existing && existing.stationType === stType) {
      return existing;
    }
    if (existing) {
      this.staticStationsGroup.remove(existing.group);
      this.staticStationModels.delete(station.id);
    }

    const group = new THREE.Group();
    group.name = `StaticStation_${station.id}`;

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.disposablesGeo.push(g);
      return g;
    };
    const built = buildCraftingStationStructureGroup(stType, this.stationPalette, trackGeo);
    group.add(built.group);

    // Closed station-colored tome resting on left pedestal/edge
    const coverMesh = new THREE.Mesh(this.staticBookCoverGeo, this.getStaticBookCoverMat(stType));
    coverMesh.position.set(BOOK_LOCAL.x, TABLETOP_Y + 0.022, BOOK_LOCAL.z);
    coverMesh.castShadow = true;
    coverMesh.receiveShadow = true;
    group.add(coverMesh);

    const pagesMesh = new THREE.Mesh(this.staticBookPagesGeo, this.stationPalette.linenMat);
    pagesMesh.position.set(BOOK_LOCAL.x + 0.004, TABLETOP_Y + 0.022, BOOK_LOCAL.z);
    group.add(pagesMesh);

    this.staticStationsGroup.add(group);
    const record = { group, stationType: stType, anim: built.anim };
    this.staticStationModels.set(station.id, record);
    return record;
  }

  private buildWorkSlots(
    trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
    trackMat: <T extends THREE.Material>(m: T) => T,
  ): void {
    const slotRingGeo = trackGeo(new THREE.RingGeometry(0.052, 0.072, 22));
    slotRingGeo.rotateX(-Math.PI / 2);
    const guideRingGeo = trackGeo(new THREE.RingGeometry(0.032, 0.046, 18));
    guideRingGeo.rotateX(-Math.PI / 2);
    const slotPadGeo = trackGeo(new THREE.BoxGeometry(0.132, 0.007, 0.128));
    const slotHitGeo = trackGeo(new THREE.BoxGeometry(0.155, 0.14, 0.148));

    WORK_SLOT_OFFSETS.forEach((off, idx) => {
      const row = Math.floor(idx / WORKBENCH_GRID_COLS) + 1;
      const col = (idx % WORKBENCH_GRID_COLS) + 1;

      const pad = new THREE.Mesh(slotPadGeo, this.woodMat);
      pad.position.set(off.x, TABLETOP_Y + 0.006, off.z);
      pad.receiveShadow = true;
      this.benchMeshGroup.add(pad);

      const mat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xd9b878,
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const ring = new THREE.Mesh(slotRingGeo, mat);
      ring.position.set(off.x, TABLETOP_Y + 0.012, off.z);
      this.stationGroup.add(ring);

      const guideMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const guideRing = new THREE.Mesh(guideRingGeo, guideMat);
      guideRing.position.set(off.x, TABLETOP_Y + 0.013, off.z);
      this.stationGroup.add(guideRing);

      const contentGroup = new THREE.Group();
      contentGroup.position.set(off.x, TABLETOP_Y + 0.015, off.z);
      this.stationGroup.add(contentGroup);

      const hit = new THREE.Mesh(slotHitGeo, this.hitboxMat);
      hit.position.set(off.x, TABLETOP_Y + 0.06, off.z);
      hit.userData.wbTarget = {
        kind: 'slot',
        slotIndex: idx,
        label: `Ponto [${row},${col}]`,
        localPos: new THREE.Vector3(off.x, TABLETOP_Y + 0.04, off.z),
      };
      this.stationGroup.add(hit);
      this.interactHitboxes.push(hit);

      this.slotRings.push({ pad, ring, mat, guideRing, guideMat, contentGroup, hit });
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
    const hammerHandle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.015, 0.018, 0.32, 8)), this.darkWoodMat);
    hammerHandle.position.set(0, 0.11, 0.02);
    hammerHandle.rotation.x = Math.PI * 0.45;
    hammerHandle.castShadow = true;
    hammerHandle.receiveShadow = true;
    this.handHammerGroup.add(hammerHandle);
    const hammerHead = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.07, 0.06, 0.14)), this.ironMat);
    hammerHead.position.set(0, 0.13, 0.23);
    hammerHead.castShadow = true;
    hammerHead.receiveShadow = true;
    this.handHammerGroup.add(hammerHead);
    this.handHammerGroup.visible = false;
    this.handAttachmentRoot.add(this.handHammerGroup);

    // Carving hatchet
    const hatchetHandle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.014, 0.017, 0.30, 8)), this.woodMat);
    hatchetHandle.position.set(0, 0.11, 0.02);
    hatchetHandle.rotation.x = Math.PI * 0.45;
    hatchetHandle.castShadow = true;
    hatchetHandle.receiveShadow = true;
    this.handHatchetGroup.add(hatchetHandle);
    const hatchetBlade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.02, 0.09, 0.11)), this.ironMat);
    hatchetBlade.position.set(0, 0.12, 0.22);
    hatchetBlade.castShadow = true;
    hatchetBlade.receiveShadow = true;
    this.handHatchetGroup.add(hatchetBlade);
    this.handHatchetGroup.visible = false;
    this.handAttachmentRoot.add(this.handHatchetGroup);
  }

  private buildMaterialClusterVisual(target: THREE.Group, itemId: string, scale = 1, count = 1): void {
    const shown = Math.min(3, Math.max(1, count));
    for (let i = 0; i < shown; i++) {
      const stackY = i * 0.028 * scale;
      const rotY = i * 0.65;
      let mesh: THREE.Mesh;
      if (
        itemId === 'wood_timber' ||
        itemId === 'wood_twigs' ||
        itemId === 'tree_bark' ||
        itemId === 'dry_thatch'
      ) {
        mesh = new THREE.Mesh(this.plankGeo, itemId === 'tree_bark' ? this.darkWoodMat : this.woodMat);
      } else if (
        itemId === 'copper_ingot' ||
        itemId === 'bronze_ingot' ||
        itemId === 'iron_ingot' ||
        itemId === 'silver_ingot' ||
        itemId === 'gold_ingot' ||
        itemId === 'runesteel_ingot'
      ) {
        const ingotMat =
          itemId === 'copper_ingot'
            ? this.copperMat
            : itemId === 'bronze_ingot'
              ? this.bronzeMat
              : itemId === 'silver_ingot'
                ? this.silverMat
                : itemId === 'gold_ingot'
                  ? this.goldMat
                  : itemId === 'runesteel_ingot'
                    ? this.crystalMat
                    : this.ironMat;
        mesh = new THREE.Mesh(this.plankGeo, ingotMat);
      } else if (
        itemId === 'raw_iron' ||
        itemId === 'raw_copper' ||
        itemId === 'raw_tin' ||
        itemId === 'raw_silver' ||
        itemId === 'raw_gold'
      ) {
        const oreMat =
          itemId === 'raw_copper'
            ? this.copperMat
            : itemId === 'raw_silver'
              ? this.silverMat
              : itemId === 'raw_gold'
                ? this.goldMat
                : itemId === 'raw_tin'
                  ? this.ironMat
                  : this.bronzeMat;
        mesh = new THREE.Mesh(this.ironOreGeo, oreMat);
      } else if (itemId === 'coal') {
        mesh = new THREE.Mesh(this.coalChunkGeo, this.coalMat);
      } else if (
        itemId === 'arcane_shard' ||
        itemId === 'raw_quartz' ||
        itemId === 'abyssal_crystal' ||
        itemId === 'ancient_relic_fragment'
      ) {
        mesh = new THREE.Mesh(
          this.crystalShardGeo,
          itemId === 'raw_quartz' ? this.silverMat : this.crystalMat,
        );
      } else if (
        itemId === 'ember_core' ||
        itemId === 'sulfur' ||
        itemId === 'amber_fossil' ||
        itemId === 'tree_resin'
      ) {
        mesh = new THREE.Mesh(
          this.stoneChunkGeo,
          itemId === 'sulfur' ? this.goldMat : this.emberMat,
        );
      } else if (
        itemId === 'plant_fiber' ||
        itemId === 'vine_rope' ||
        itemId === 'plant_cordage' ||
        itemId === 'medicinal_herb' ||
        itemId === 'sea_kelp' ||
        itemId === 'aquatic_lotus' ||
        itemId === 'wild_berries' ||
        itemId === 'wild_seeds' ||
        itemId === 'wild_mushroom'
      ) {
        mesh = new THREE.Mesh(
          this.stoneChunkGeo,
          itemId === 'plant_cordage' ? this.woodMat : itemId === 'wild_berries' ? this.emberMat : this.herbMat,
        );
      } else if (
        itemId === 'raw_hide' ||
        itemId === 'tanned_leather' ||
        itemId === 'raw_meat' ||
        itemId === 'animal_tendon'
      ) {
        mesh = new THREE.Mesh(
          this.plankGeo,
          itemId === 'raw_meat' ? this.emberMat : this.leatherMat,
        );
      } else {
        mesh = new THREE.Mesh(this.stoneChunkGeo, this.stoneMat);
      }
      mesh.scale.setScalar(scale);
      mesh.position.set((i % 2 === 0 ? 0 : 0.012) * scale, stackY + 0.018, 0);
      mesh.rotation.y = rotY;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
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
      this.buildMaterialClusterVisual(slot.contentGroup, itemId, 0.88, quantity);
    }
  }

  private rebuildOutputContent(itemId: string | null): void {
    if (this.outputPedestalGroup.userData.visualTag === (itemId ?? 'empty')) return;
    this.outputPedestalGroup.userData.visualTag = itemId ?? 'empty';
    this.outputPedestalGroup.clear();
    if (!itemId) return;

    const def = getItemDefinition(itemId);
    const mat =
      itemId === 'copper_ingot'
        ? this.copperMat
        : itemId === 'bronze_ingot'
          ? this.bronzeMat
          : itemId === 'silver_ingot'
            ? this.silverMat
            : itemId === 'gold_ingot'
              ? this.goldMat
              : itemId === 'runesteel_ingot'
                ? this.crystalMat
                : itemId === 'iron_ingot'
                  ? this.ironMat
                  : itemId === 'tanned_leather'
                    ? this.leatherMat
                    : def?.category === 'weapon' ||
                        def?.hotbarKind === 'pickaxe' ||
                        def?.hotbarKind === 'axe' ||
                        def?.hotbarKind === 'shovel' ||
                        def?.hotbarKind === 'knife'
                      ? this.ironMat
                      : def?.category === 'armor' || def?.category === 'accessory'
                        ? this.bronzeMat
                        : def?.category === 'consumable'
                          ? this.crystalMat
                          : this.woodMat;

    const piece = new THREE.Mesh(this.ironOreGeo, mat);
    piece.scale.set(1.5, 1.25, 2.0);
    piece.castShadow = true;
    piece.receiveShadow = true;
    this.outputPedestalGroup.add(piece);

    const accent = new THREE.Mesh(this.plankGeo, this.bronzeMat);
    accent.scale.set(1.1, 0.55, 0.75);
    accent.position.y = -0.022;
    accent.castShadow = true;
    accent.receiveShadow = true;
    this.outputPedestalGroup.add(accent);
  }

  private attachToHeroRig(rig: CharacterRig): void {
    if (this.attachedRig === rig) return;
    if (this.handAttachmentRoot.parent) {
      this.handAttachmentRoot.parent.remove(this.handAttachmentRoot);
    }
    rig.elbowL.add(this.handAttachmentRoot);
    this.attachedRig = rig;
  }

  public getStationWorldMesh(): THREE.Group {
    return this.stationGroup;
  }

  public getStationMeshById(stationId: string): THREE.Object3D | null {
    if (this.currentStationId === stationId && this.stationGroup.visible) {
      return this.stationGroup;
    }
    return this.staticStationModels.get(stationId)?.group ?? this.stationGroup;
  }

  public getRecipeBookWorldPos(station: WorkbenchStationRecord): THREE.Vector3 {
    return benchLocalToWorld(station, BOOK_LOCAL.x, TABLETOP_Y + 0.05, BOOK_LOCAL.z, _localVec.clone());
  }

  public getInteractiveTargetsMeta(): ReadonlyArray<{ kind: WorkbenchInteractiveHit['kind']; label: string }> {
    return this.interactHitboxes
      .map((m) => m.userData.wbTarget as { kind: WorkbenchInteractiveHit['kind']; label: string; slotIndex?: number } | undefined)
      .filter((t): t is { kind: WorkbenchInteractiveHit['kind']; label: string; slotIndex?: number } =>
        Boolean(t) && (t!.kind !== 'slot' || isSlotIndexActiveForStation(t!.slotIndex ?? -1, this.activeStationType)),
      );
  }

  public raycastTarget(raycaster: THREE.Raycaster): WorkbenchInteractiveHit | null {
    if (!this.stationGroup.visible) return null;
    this.stationGroup.updateMatrixWorld(true);

    if (this.bookIsOpenInScene) {
      const bookHits = raycaster.intersectObjects(this.physicalBook.openHitboxes, false);
      if (bookHits.length > 0) {
        const meta = bookHits[0].object.userData.wbBookTarget as BookSubTargetMeta | undefined;
        if (meta) {
          const wp = bookHits[0].object.getWorldPosition(_tmpVec.clone());
          if (meta.kind === 'book_category_tab') {
            this.activeHoveredTarget = {
              kind: 'book_category_tab',
              categoryLabel: meta.categoryLabel,
              label: meta.label,
              worldPos: wp,
            };
          } else {
            this.activeHoveredTarget = { kind: meta.kind, label: meta.label, worldPos: wp };
          }
          return this.activeHoveredTarget;
        }
      }
    }

    const activeHitboxes = this.interactHitboxes.filter((h) => {
      if (this.bookIsOpenInScene && h === this.physicalBook.closedHitbox) return false;
      const meta = h.userData.wbTarget as { kind?: string; slotIndex?: number } | undefined;
      if (meta?.kind === 'slot') {
        return isSlotIndexActiveForStation(meta.slotIndex ?? -1, this.activeStationType);
      }
      return true;
    });
    const hits = raycaster.intersectObjects(activeHitboxes, false);
    if (hits.length === 0) {
      this.activeHoveredTarget = null;
      return null;
    }
    const meta = hits[0].object.userData.wbTarget as
      | { kind: 'recipe_book'; label: string; localPos: THREE.Vector3 }
      | { kind: 'slot'; slotIndex: number; label: string; localPos: THREE.Vector3 }
      | { kind: 'execute'; label: string; localPos: THREE.Vector3 }
      | { kind: 'output'; label: string; localPos: THREE.Vector3 }
      | undefined;
    if (!meta) {
      this.activeHoveredTarget = null;
      return null;
    }
    const wp = hits[0].object.getWorldPosition(_tmpVec.clone());
    if (meta.kind === 'recipe_book') {
      this.activeHoveredTarget = { kind: 'recipe_book', label: meta.label, worldPos: wp };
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

  private getExecuteLabelForStation(stationType: CraftingStationType): string {
    switch (stationType) {
      case 'campfire':
        return 'Assar / Preparar na Fogueira';
      case 'forge_hearth':
        return 'Fundir / Temperar na Forja';
      case 'alchemy_table':
        return 'Destilar na Mesa de Alquimia';
      case 'carpentry_bench':
        return 'Entalhar na Carpintaria';
      case 'tailoring_loom':
        return 'Costurar / Trançar no Tear';
      case 'engineering_bench':
        return 'Montar na Engenharia';
      case 'workbench_3x3':
      default:
        return 'Executar Fabricação na Bigorna';
    }
  }

  public sync(
    station: WorkbenchStationRecord | null,
    session: WorkbenchSessionState,
    playerNear: boolean,
    rig: CharacterRig | null,
    elapsed: number,
    recipeBookSnapshot?: StationRecipeBookSnapshot | null,
    allStations?: readonly WorkbenchStationRecord[],
    campfireLitById?: ReadonlyMap<string, boolean>,
  ): void {
    // Render static meshes for starter/camp stations; player-built stations are rendered by BuildingManager
    // unless currently active in the interactive 3D workbench session.
    const seenIds = new Set<string>();
    if (allStations) {
      for (let idx = 0; idx < allStations.length; idx++) {
        const st = allStations[idx];
        if (st.managedByBuildingManager) continue;
        seenIds.add(st.id);
        const staticModel = this.getOrCreateStaticStationModel(st);
        const isActiveHere = Boolean(station && st.id === station.id);
        staticModel.group.visible = !isActiveHere;
        if (!isActiveHere) {
          staticModel.group.position.set(st.x, st.y, st.z);
          staticModel.group.rotation.set(0, st.yaw, 0);
          const lit = campfireLitById ? (campfireLitById.get(st.id) ?? true) : true;
          animateCraftingStationStructure(staticModel.anim, elapsed, idx * 1.13, lit);
        }
      }
    }
    for (const [id, entry] of this.staticStationModels.entries()) {
      if (!seenIds.has(id)) {
        entry.group.visible = false;
      }
    }

    if (!station) {
      this.stationGroup.visible = false;
      this.currentStationId = null;
      this.bookIsOpenInScene = false;
      if (this.attachedRig) {
        this.handAttachmentRoot.visible = false;
      }
      return;
    }

    // For player-built stations not actively seated, keep interactive overlay hidden so BuildingManager mesh shows
    if (station.managedByBuildingManager && !session.active) {
      this.stationGroup.visible = false;
      this.currentStationId = station.id;
      this.bookIsOpenInScene = false;
      if (this.attachedRig) {
        this.handAttachmentRoot.visible = false;
      }
      return;
    }

    this.stationGroup.visible = true;
    this.currentStationId = station.id;
    this.activeStationType = station.stationType ?? session.stationType ?? DEFAULT_WORKBENCH_STATION_TYPE;
    this.stationGroup.position.set(station.x, station.y, station.z);
    this.stationGroup.rotation.set(0, station.yaw, 0);
    this.bookIsOpenInScene = session.active && session.book.open;

    const activeStationLit =
      this.activeStationType !== 'campfire' ||
      !campfireLitById ||
      (campfireLitById.get(station.id) ?? true);

    for (const [stType, built] of this.stationStructureGroups.entries()) {
      const isMatch = stType === this.activeStationType;
      built.group.visible = isMatch;
      if (isMatch) {
        animateCraftingStationStructure(built.anim, elapsed, 0, activeStationLit);
      }
    }
    const execTarget = this.executeHitbox.userData.wbTarget as { label?: string } | undefined;
    if (execTarget) {
      execTarget.label = this.getExecuteLabelForStation(this.activeStationType);
    }

    // Proximity floor highlight when nearby & not yet seated
    this.proximityMat.opacity = !session.active && playerNear ? 0.42 + 0.14 * Math.sin(elapsed * 3.8) : 0;

    // Physical 3D Recipe Book articulation & texture refresh
    const stationDef = getCraftingStationDef(this.activeStationType);
    this.physicalBook.sync(stationDef, session.book, recipeBookSnapshot ?? null, elapsed);

    const isBookHovered = session.active && this.activeHoveredTarget?.kind === 'recipe_book';
    this.recipeBookHighlightMat.opacity = session.book.open
      ? 0
      : isBookHovered
        ? 0.55
        : session.active
          ? 0.14 + 0.05 * Math.sin(elapsed * 2.6)
          : 0;
    this.recipeBookHighlightMat.color.setHex(0x38bdf8);

    const guideRecipe = session.book.selectedGuideRecipeId
      ? getWorkbenchRecipeById(session.book.selectedGuideRecipeId)
      : null;

    // Work slots preserve full 3×3 layout on all stations; campfire hides opaque wood pad so fire glows under grate
    for (let i = 0; i < this.slotRings.length; i++) {
      const slotActive = isSlotIndexActiveForStation(i, this.activeStationType);
      const ring = this.slotRings[i];
      ring.pad.visible = slotActive && this.activeStationType !== 'campfire';
      ring.ring.visible = slotActive;
      ring.contentGroup.visible = slotActive;
      ring.hit.visible = slotActive;

      if (!slotActive) {
        ring.guideRing.visible = false;
        ring.guideMat.opacity = 0;
        this.rebuildSlotContent(i, null, 0);
        continue;
      }

      ring.guideRing.visible = true;
      const sl = session.workSlots[i];
      this.rebuildSlotContent(i, sl?.itemId ?? null, sl?.quantity ?? 0);
      const isHovered =
        session.active &&
        this.activeHoveredTarget?.kind === 'slot' &&
        this.activeHoveredTarget.slotIndex === i;
      if (!session.active) {
        ring.mat.opacity = 0.16;
        ring.mat.color.setHex(0xb8c4d4);
      } else if (isHovered) {
        ring.mat.opacity = 0.74;
        ring.mat.color.setHex(session.grabbedItemId ? 0x34d399 : 0x38bdf8);
      } else if (sl) {
        ring.mat.opacity = 0.54;
        ring.mat.color.setHex(session.matchedRecipe ? 0xeab308 : 0xd9b878);
      } else {
        ring.mat.opacity = session.grabbedItemId ? 0.38 : 0.20;
        ring.mat.color.setHex(0xd9b878);
      }

      const expectedGuideItemId = guideRecipe?.pattern3x3[i] ?? null;
      if (session.active && expectedGuideItemId && (!sl || sl.itemId !== expectedGuideItemId)) {
        ring.guideMat.opacity = 0.34 + 0.14 * Math.sin(elapsed * 3.2 + i * 0.4);
        ring.guideMat.color.setHex(sl ? 0xf87171 : 0x38bdf8);
      } else {
        ring.guideMat.opacity = 0;
      }
    }

    // Anvil execution trigger highlight
    const canExecute =
      session.active &&
      Boolean(session.matchedRecipe) &&
      !session.grabbedItemId &&
      session.phase !== 'executing_operation';
    const isAnvilHovered = session.active && this.activeHoveredTarget?.kind === 'execute';
    this.anvilHighlightMat.opacity =
      session.phase === 'executing_operation'
        ? 0.65
        : canExecute
          ? 0.42 + 0.18 * Math.sin(elapsed * 5.2)
          : isAnvilHovered
            ? 0.34
            : 0;
    this.anvilHighlightMat.color.setHex(
      canExecute || session.phase === 'executing_operation' ? 0xeab308 : 0x7dd3fc,
    );

    // Output pedestal
    this.rebuildOutputContent(session.outputPending?.itemId ?? null);
    if (session.outputPending) {
      this.outputPedestalGroup.rotation.y = elapsed * 1.3;
      this.outputPedestalGroup.position.y = TABLETOP_Y + 0.088 + Math.sin(elapsed * 3.4) * 0.01;
      this.outputGlowMat.opacity = 0.52 + 0.16 * Math.sin(elapsed * 4.5);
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
            this.buildMaterialClusterVisual(this.handMaterialGroup, heldMatId, 0.85, 1);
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

  public getStationStructureGroup(stationType: CraftingStationType): THREE.Group | undefined {
    return this.stationStructureGroups.get(stationType)?.group;
  }

  public getAnvilWorldPos(station: WorkbenchStationRecord): THREE.Vector3 {
    return benchLocalToWorld(station, ANVIL_LOCAL.x, ANVIL_LOCAL.y + 0.06, ANVIL_LOCAL.z, _localVec.clone());
  }

  public getMaterials(): THREE.Material[] {
    const mats: THREE.Material[] = [];
    for (const m of this.disposablesMat) {
      if (m instanceof THREE.MeshStandardMaterial) mats.push(m);
    }
    for (const m of this.physicalBook.getMaterials()) {
      mats.push(m);
    }
    return mats;
  }

  public dispose(): void {
    if (this.handAttachmentRoot.parent) {
      this.handAttachmentRoot.parent.remove(this.handAttachmentRoot);
    }
    this.physicalBook.dispose();
    this.disposablesGeo.forEach((g) => g.dispose());
    this.disposablesMat.forEach((m) => m.dispose());
    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
  }
}
