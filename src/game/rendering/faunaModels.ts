import * as THREE from 'three';
import { ParsedMfsAsset } from '../assets/assetTypes';
import { externalAssetLoader } from '../assets/externalAssetLoader';
import { FAUNA_CATALOG, FaunaSpeciesId } from '../fauna/faunaCatalog';
import { FaunaActor } from '../fauna/faunaPopulation';
import {
  CompiledMfsCreatureTemplate,
  compileMfsCreatureTemplate,
  instantiateMfsCreatureRig,
  MfsCreatureRig,
} from './mfsCreatureRigBuilder';

export type FaunaRig = MfsCreatureRig;

export function getCreatureAssetId(speciesId: FaunaSpeciesId): string {
  return `creature_${speciesId}`;
}

export class FaunaResourceCache {
  private readonly templates = new Map<FaunaSpeciesId, CompiledMfsCreatureTemplate>();

  public hasTemplate(speciesId: FaunaSpeciesId): boolean {
    return this.templates.has(speciesId);
  }

  public getTemplate(speciesId: FaunaSpeciesId): CompiledMfsCreatureTemplate | null {
    const existing = this.templates.get(speciesId);
    if (existing) return existing;

    const parsed = externalAssetLoader.getCachedParsedMfsSync(getCreatureAssetId(speciesId));
    if (!parsed) return null;

    const sp = FAUNA_CATALOG[speciesId];
    const compiled = compileMfsCreatureTemplate(parsed, speciesId, sp.domain);
    this.templates.set(speciesId, compiled);
    return compiled;
  }

  public compileFromParsedMfs(
    speciesId: FaunaSpeciesId,
    parsed: ParsedMfsAsset,
  ): CompiledMfsCreatureTemplate {
    const existing = this.templates.get(speciesId);
    if (existing) return existing;

    const sp = FAUNA_CATALOG[speciesId];
    const compiled = compileMfsCreatureTemplate(parsed, speciesId, sp.domain);
    this.templates.set(speciesId, compiled);
    return compiled;
  }

  public disposeAll(): void {
    for (const template of this.templates.values()) {
      template.dispose();
    }
    this.templates.clear();
  }
}

export function createFaunaResourceCache(): FaunaResourceCache {
  return new FaunaResourceCache();
}

/**
 * Builds an articulated creature rig strictly from its real `.mfs` voxel model.
 * Never falls back to procedural primitive shapes.
 */
export function buildFaunaRigFromMfs(
  speciesId: FaunaSpeciesId,
  parsed: ParsedMfsAsset,
  cache: FaunaResourceCache,
  scale = 1,
): FaunaRig {
  const sp = FAUNA_CATALOG[speciesId];
  const template = cache.compileFromParsedMfs(speciesId, parsed);
  const shadowEligible = sp.domain !== 'aquatic' || sp.radius >= 0.75;
  return instantiateMfsCreatureRig(template, scale, shadowEligible);
}

/**
 * Attempts to instantiate an articulated `.mfs` rig from the already-loaded asset cache.
 * Returns `null` if the `.mfs` file has not finished loading yet.
 */
export function tryBuildFaunaRig(
  speciesId: FaunaSpeciesId,
  cache: FaunaResourceCache,
  scale = 1,
): FaunaRig | null {
  const template = cache.getTemplate(speciesId);
  if (!template) return null;
  const sp = FAUNA_CATALOG[speciesId];
  const shadowEligible = sp.domain !== 'aquatic' || sp.radius >= 0.75;
  return instantiateMfsCreatureRig(template, scale, shadowEligible);
}

export function resetFaunaRigPose(rig: FaunaRig): void {
  rig.root.rotation.set(0, 0, 0);
  rig.bodyPivot.position.set(0, rig.baseBodyY, 0);
  rig.bodyPivot.rotation.set(0, 0, 0);
  for (const [id, joint] of rig.jointsById) {
    joint.rotation.set(0, 0, 0);
    const base = rig.baseOffsetsById.get(id);
    if (base) {
      joint.position.set(base.x, base.y, base.z);
    }
  }
}

/**
 * Drives expressive articulated skeletal animation across all MFS creature species
 * using zero per-frame object allocations.
 */
export function updateFaunaRigAnimation(
  rig: FaunaRig,
  actor: FaunaActor,
  elapsed: number,
): void {
  rig.root.position.set(actor.x, actor.y, actor.z);

  const joints = rig.jointsByRole;

  if (!actor.alive) {
    const koAlpha = Math.min(1, (2.6 - actor.koTimer) * 2.5);
    rig.root.rotation.set(0, actor.yaw, koAlpha * Math.PI * 0.46);
    rig.bodyPivot.position.y = rig.baseBodyY - koAlpha * 0.14;
    rig.root.scale.setScalar(rig.baseScale * Math.max(0.25, Math.min(1, actor.koTimer * 0.6)));
    return;
  }

  const recoilScale = actor.hitFlashTimer > 0 ? 1 + Math.sin(actor.hitFlashTimer * 32) * 0.08 : 1;
  rig.root.scale.setScalar(rig.baseScale * recoilScale);
  rig.root.rotation.set(actor.pitch, actor.yaw, actor.bank);

  const phase = actor.animPhase;
  const speed = Math.hypot(actor.vx, actor.vz);

  const pelvis = joints.pelvis;
  const torso = joints.torso;
  const neck = joints.neck;
  const head = joints.head;
  const jaw = joints.jaw;
  const tail = joints.tail;
  const earL = joints.ear_l;
  const earR = joints.ear_r;

  const upFL = joints.upper_leg_fl;
  const loFL = joints.lower_leg_fl;
  const upFR = joints.upper_leg_fr;
  const loFR = joints.lower_leg_fr;
  const upBL = joints.upper_leg_bl;
  const loBL = joints.lower_leg_bl;
  const upBR = joints.upper_leg_br;
  const loBR = joints.lower_leg_br;

  const wingInL = joints.wing_inner_l;
  const wingOutL = joints.wing_outer_l;
  const wingInR = joints.wing_inner_r;
  const wingOutR = joints.wing_outer_r;
  const legL = joints.leg_l;
  const legR = joints.leg_r;

  // 1. Aquatic Animation (Trout, Reef Fish, Shark, Abyssal Ray)
  if (actor.domain === 'aquatic') {
    if (actor.speciesId === 'abyssal_leviathan_ray') {
      const wave = Math.sin(phase * 0.65);
      if (wingInL) wingInL.rotation.z = wave * 0.34;
      if (wingInR) wingInR.rotation.z = -wave * 0.34;
      if (tail) tail.rotation.y = Math.sin(phase * 0.65 - 0.8) * 0.24;
      rig.bodyPivot.rotation.set(0, 0, 0);
      return;
    }
    if (tail) {
      tail.rotation.y = Math.sin(phase * 1.45) * 0.48;
    }
    if (torso) {
      torso.rotation.y = Math.sin(phase * 1.45 - 0.4) * 0.1;
    }
    rig.bodyPivot.position.y = rig.baseBodyY;
    return;
  }

  // 2. Flying Animation (Eagle, Songbird, Gull, Wyvern)
  if (actor.domain === 'flying') {
    if (actor.state === 'perch') {
      rig.bodyPivot.position.y = rig.baseBodyY;
      if (torso) torso.rotation.x = -0.18;
      if (wingInL) wingInL.rotation.set(0.15, 0.25, 1.12);
      if (wingOutL) wingOutL.rotation.z = -0.75;
      if (wingInR) wingInR.rotation.set(0.15, -0.25, -1.12);
      if (wingOutR) wingOutR.rotation.z = 0.75;
      if (head) {
        head.rotation.y = Math.sin(elapsed * 2.0 + phase * 0.2) * 0.48;
        head.rotation.x = 0.14;
      }
      if (neck) neck.rotation.x = 0.1;
      if (tail) tail.rotation.x = -0.24;
      if (legL) legL.rotation.x = 0;
      if (legR) legR.rotation.x = 0;
      return;
    }

    const isDiving = actor.state === 'dive';
    const isAttacking = actor.state === 'defend' || actor.state === 'hunt';
    const soarBeat =
      !isDiving &&
      !isAttacking &&
      actor.state === 'fly' &&
      Math.sin(elapsed * 0.65 + actor.homeX * 0.05) > 0.3;

    if (isDiving) {
      // Swept-back falcon stoop posture
      if (torso) torso.rotation.x = 0.18;
      if (wingInL) wingInL.rotation.set(0, 0.62, 0.42);
      if (wingOutL) wingOutL.rotation.z = 0.45;
      if (wingInR) wingInR.rotation.set(0, -0.62, -0.42);
      if (wingOutR) wingOutR.rotation.z = -0.45;
      if (legL) legL.rotation.x = 0.65;
      if (legR) legR.rotation.x = 0.65;
      if (tail) tail.rotation.x = -0.15;
    } else {
      const flapAmp =
        actor.state === 'takeoff'
          ? 0.82
          : isAttacking
            ? 0.72
            : soarBeat
              ? 0.09
              : 0.56;
      const flap = Math.sin(phase) * flapAmp;
      const outerLag = Math.sin(phase - 0.55) * flapAmp * 0.65;

      if (torso) torso.rotation.x = actor.state === 'takeoff' ? -0.18 : 0.04;
      if (wingInL) wingInL.rotation.set(0, 0, -flap);
      if (wingOutL) wingOutL.rotation.z = -outerLag;
      if (wingInR) wingInR.rotation.set(0, 0, flap);
      if (wingOutR) wingOutR.rotation.z = outerLag;

      // Talons reach forward on strike/landing, tucked in cruise flight
      const talonAngle =
        isAttacking || actor.state === 'land' ? 0.55 + Math.sin(elapsed * 8) * 0.15 : -0.65;
      if (legL) legL.rotation.x = talonAngle;
      if (legR) legR.rotation.x = talonAngle;
      if (tail) tail.rotation.x = Math.sin(phase * 0.5) * 0.12;
    }

    if (head) {
      head.rotation.y = isDiving ? 0 : Math.sin(elapsed * 1.4 + phase * 0.15) * 0.16;
      head.rotation.x = isDiving ? -0.2 : 0;
    }
    if (jaw) {
      jaw.rotation.x = isAttacking ? 0.25 : 0;
    }
    return;
  }

  // 3. Terrestrial Animation
  if (actor.speciesId === 'marsh_toad') {
    const moving = speed > 0.2 || actor.state === 'wander' || actor.state === 'flee';
    const hop = moving ? Math.abs(Math.sin(phase * 1.15)) * 0.22 : Math.sin(elapsed * 2 + phase) * 0.012;
    rig.bodyPivot.position.y = rig.baseBodyY + hop;
    if (upBL) upBL.rotation.x = moving ? -Math.sin(phase * 1.15) * 0.65 : 0;
    if (upBR) upBR.rotation.x = moving ? -Math.sin(phase * 1.15) * 0.65 : 0;
    if (upFL) upFL.rotation.x = moving ? Math.sin(phase * 1.15) * 0.35 : 0;
    if (upFR) upFR.rotation.x = moving ? Math.sin(phase * 1.15) * 0.35 : 0;
    return;
  }

  if (actor.speciesId === 'ember_golem') {
    const moving =
      speed > 0.25 ||
      actor.state === 'wander' ||
      actor.state === 'hunt' ||
      actor.state === 'defend';
    const stride = moving ? 0.45 : 0.03;
    const s = Math.sin(phase);
    if (upBL) upBL.rotation.x = s * stride;
    if (upBR) upBR.rotation.x = -s * stride;
    if (upFL) upFL.rotation.x = -s * stride * 0.85;
    if (upFR) upFR.rotation.x = s * stride * 0.85;
    if (torso) torso.rotation.y = s * (moving ? 0.08 : 0.02);
    rig.bodyPivot.position.y =
      rig.baseBodyY + (moving ? Math.abs(Math.sin(phase)) * 0.06 : Math.sin(elapsed * 2) * 0.015);
    return;
  }

  // Quadrupeds: Cervo, Javali, Lebre, Lobo, Urso, Auroque, Predador das Dunas
  const fastState =
    actor.state === 'flee' || actor.state === 'hunt' || actor.state === 'defend';
  const moving =
    speed > 0.25 ||
    actor.state === 'wander' ||
    actor.state === 'investigate' ||
    actor.state === 'drink' ||
    fastState;
  const isResting = actor.state === 'rest';
  const isForaging = actor.state === 'forage';
  const isDrinking = actor.state === 'drink' && !moving;
  const isAlert = actor.state === 'alert' || actor.state === 'investigate';

  const isHare = actor.speciesId === 'meadow_hare';
  const isBoar = actor.speciesId === 'wild_boar';
  const isBear = actor.speciesId === 'brown_bear';
  const isWolf = actor.speciesId === 'timber_wolf';

  if (isResting) {
    // Lie down on ground cleanly while breathing softly
    const crouchDrop = isHare ? 0.06 : isBoar ? 0.14 : isBear ? 0.26 : 0.28;
    rig.bodyPivot.position.y = rig.baseBodyY - crouchDrop;
    const breath = Math.sin(elapsed * 1.8 + phase) * 0.03;
    if (torso) torso.rotation.x = breath;
    if (upFL) upFL.rotation.x = -0.85;
    if (loFL) loFL.rotation.x = 1.25;
    if (upFR) upFR.rotation.x = -0.85;
    if (loFR) loFR.rotation.x = 1.25;
    if (upBL) upBL.rotation.x = 0.75;
    if (loBL) loBL.rotation.x = -1.1;
    if (upBR) upBR.rotation.x = 0.75;
    if (loBR) loBR.rotation.x = -1.1;
    if (head) {
      head.rotation.x = 0.22 + Math.sin(elapsed * 1.1) * 0.04;
      head.rotation.y = Math.sin(elapsed * 0.6 + phase) * 0.18;
    }
    if (neck) neck.rotation.x = 0.18;
    return;
  }

  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const strideAmp = moving ? (fastState ? 0.68 : 0.42) : 0.02;

  if (isHare && moving) {
    // Bounding rabbit gallop: front pair vs hind pair synchronized bounce
    const hop = Math.abs(Math.sin(phase)) * 0.14;
    rig.bodyPivot.position.y = rig.baseBodyY + hop;
    if (pelvis) pelvis.rotation.x = s * 0.24;
    if (upFL) upFL.rotation.x = s * 0.72;
    if (upFR) upFR.rotation.x = s * 0.72;
    if (upBL) upBL.rotation.x = -s * 0.85;
    if (upBR) upBR.rotation.x = -s * 0.85;
  } else if (fastState && moving) {
    // Quadruped bounding gallop with realistic knee/hock flexion
    if (upFL) upFL.rotation.x = Math.sin(phase) * strideAmp;
    if (upFR) upFR.rotation.x = Math.sin(phase + 0.55) * strideAmp;
    if (upBL) upBL.rotation.x = Math.sin(phase + Math.PI) * strideAmp;
    if (upBR) upBR.rotation.x = Math.sin(phase + Math.PI + 0.55) * strideAmp;

    if (loFL) loFL.rotation.x = Math.max(0, -Math.cos(phase)) * 0.55;
    if (loFR) loFR.rotation.x = Math.max(0, -Math.cos(phase + 0.55)) * 0.55;
    if (loBL) loBL.rotation.x = -Math.max(0, Math.cos(phase + Math.PI)) * 0.45;
    if (loBR) loBR.rotation.x = -Math.max(0, Math.cos(phase + Math.PI + 0.55)) * 0.45;

    rig.bodyPivot.position.y = rig.baseBodyY + Math.abs(c) * (isBear ? 0.07 : 0.09);
    if (torso) torso.rotation.x = s * 0.09;
  } else {
    // Diagonal trot / walk or calm stance
    if (upFL) upFL.rotation.x = s * strideAmp;
    if (upFR) upFR.rotation.x = -s * strideAmp;
    if (upBL) upBL.rotation.x = -s * strideAmp;
    if (upBR) upBR.rotation.x = s * strideAmp;

    if (loFL) loFL.rotation.x = moving ? Math.max(0, -c) * 0.38 : 0;
    if (loFR) loFR.rotation.x = moving ? Math.max(0, c) * 0.38 : 0;
    if (loBL) loBL.rotation.x = moving ? -Math.max(0, c) * 0.3 : 0;
    if (loBR) loBR.rotation.x = moving ? -Math.max(0, -c) * 0.3 : 0;

    rig.bodyPivot.position.y = rig.baseBodyY + (moving ? Math.abs(c) * 0.035 : 0);
    if (torso) torso.rotation.x = 0;
  }

  // Bear defensive rear / swipe motion on attack cooldown window
  if (isBear && actor.state === 'defend' && actor.attackCooldown > 1.35) {
    const swipe = Math.sin((1.8 - actor.attackCooldown) * 14);
    if (torso) torso.rotation.x = -0.38;
    if (upFR) upFR.rotation.x = -0.95 + swipe * 0.45;
  } else if (isBoar && actor.state === 'defend') {
    if (torso) torso.rotation.x = 0.14;
  }

  // Neck & Head posture by behavioral state
  const dipAmount = isForaging || isDrinking ? 0.56 : isBoar && actor.state === 'defend' ? 0.36 : 0;
  if (neck) {
    neck.rotation.x =
      dipAmount > 0
        ? dipAmount * 0.65 + Math.sin(elapsed * 3.2 + phase) * 0.08
        : isWolf && actor.state === 'hunt'
          ? 0.22
          : isAlert
            ? -0.18
            : Math.sin(elapsed * 1.6 + phase) * 0.03;
  }
  if (head) {
    head.rotation.x =
      dipAmount > 0
        ? dipAmount * 0.55 + Math.sin(elapsed * 4.4 + phase) * 0.14
        : isAlert
          ? -0.08
          : Math.sin(elapsed * 1.8 + phase) * 0.05;
    head.rotation.y = isAlert
      ? Math.sin(elapsed * 3.0 + phase) * 0.34
      : isForaging
        ? Math.sin(elapsed * 2.1) * 0.18
        : Math.sin(elapsed * 0.9 + phase) * 0.06;
  }
  if (jaw) {
    jaw.rotation.x =
      actor.state === 'hunt' || actor.state === 'defend'
        ? 0.22 + Math.max(0, Math.sin(elapsed * 6.5)) * 0.25
        : isForaging
          ? Math.max(0, Math.sin(elapsed * 5.2)) * 0.14
          : 0;
  }
  if (earL && earR) {
    const earTwitch = isAlert ? 0.22 : Math.sin(elapsed * 4.5 + phase) > 0.88 ? 0.25 : 0;
    earL.rotation.x = earTwitch;
    earR.rotation.x = earTwitch;
  }
  if (tail) {
    tail.rotation.y = Math.sin(elapsed * (fastState ? 8.5 : 3.8) + phase) * (isAlert ? 0.08 : 0.26);
    tail.rotation.x = actor.state === 'flee' && actor.speciesId === 'meadow_stag' ? -0.45 : 0;
  }
}
