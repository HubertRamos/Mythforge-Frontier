import * as THREE from 'three';
import { CharacterAppearanceConfig } from '../character/characterAppearance';
import { clamp, expDamp } from '../core/math';
import { WorldCharacterState } from '../world/worldCharacterPhysics';
import {
  applyArmorVisualState,
  applyCharacterAppearance,
  buildCharacterRig,
  CharacterRig,
} from './characterModel';
import { createProceduralTextures, ProceduralTextureSet } from './materials';

/**
 * Self-contained 3D Articulated Humanoid Visual & Procedural Animator for World Exploration Mode.
 * Reuses `buildCharacterRig` (tunic, hooded cloak, leather bracers/boots, skeletal joints, grounded contact shadow)
 * without instantiating combat VFX/projectile pools.
 */
export class WorldCharacterVisuals {
  private readonly textures: ProceduralTextureSet;
  private readonly rig: CharacterRig;
  private animClock = 0;

  constructor(scene: THREE.Scene, maxAnisotropy: number) {
    this.textures = createProceduralTextures(maxAnisotropy);
    this.rig = buildCharacterRig(this.textures.contactShadow, this.textures.metalBrushBump);

    // Unarmed explorer silhouette: hide combat sword/bow/shield/quiver and keep traveler hood + bracers/boots
    this.rig.swordPivot.visible = false;
    this.rig.bowPivot.visible = false;
    applyArmorVisualState(
      this.rig,
      {
        hasHeadArmor: false,
        hasChestArmor: false,
        hasGlovesArmor: false,
        hasLegsArmor: false,
        hasBootsArmor: false,
        hasOffHandShield: false,
        hasOffHandQuiver: false,
        equippedWeaponId: null,
      },
      false,
    );

    this.rig.root.visible = false;
    scene.add(this.rig.root);
  }

  public setVisible(visible: boolean): void {
    this.rig.root.visible = visible;
  }

  public applyAppearance(appearance: CharacterAppearanceConfig): void {
    applyCharacterAppearance(this.rig, appearance);
  }

  public snapToState(state: WorldCharacterState): void {
    this.rig.root.position.set(state.x, state.visualY, state.z);
    this.rig.root.rotation.set(0, state.yaw, 0);
    this.syncContactShadow(state);
  }

  private syncContactShadow(state: WorldCharacterState): void {
    const heightAboveGround = Math.max(0, state.visualY - state.groundY);
    this.rig.contactShadow.position.y = 0.03 - heightAboveGround;
    const shadowScale = clamp(1 - heightAboveGround * 0.18, 0.45, 1.0);
    const prop = this.rig.bodyScale.proportionScale;
    this.rig.contactShadow.scale.set(shadowScale * prop, shadowScale, shadowScale * prop);
  }

  public update(state: WorldCharacterState, dt: number): void {
    this.animClock += dt;
    const rig = this.rig;

    rig.root.position.set(state.x, state.visualY, state.z);
    rig.root.rotation.set(0, state.yaw, 0);
    this.syncContactShadow(state);

    let bodyScaleX = 1;
    let bodyScaleY = 1;
    let bodyScaleZ = 1;
    let hipsY = 0.9;
    let spineRotX = 0;
    let spineRotY = 0;
    let headRotX = 0;
    let cloakRotX = 0.14;

    let shLX = 0.06;
    let shLZ = 0.12;
    let elLX = -0.28;
    let shRX = 0.06;
    let shRZ = -0.12;
    let elRX = -0.28;

    let hipLX = 0;
    let kneeLX = 0.06;
    let hipRX = 0;
    let kneeRX = 0.06;

    const anim = state.animState;

    if (anim === 'idle') {
      const breath = Math.sin(this.animClock * 2.3);
      hipsY = 0.9 + breath * 0.014;
      spineRotX = 0.02 + breath * 0.018;
      headRotX = -breath * 0.015;
      shLX = 0.06 + breath * 0.025;
      shRX = 0.06 - breath * 0.025;
      elLX = -0.26;
      elRX = -0.26;
      cloakRotX = 0.12 + breath * 0.035;
    } else if (anim === 'walk' || anim === 'run') {
      const isRun = anim === 'run';
      const gaitPhase = state.distanceTraveled * (isRun ? 1.95 : 2.35);
      const swingAmp = isRun ? 0.78 : 0.52;
      const stride = Math.sin(gaitPhase);
      const liftL = Math.max(0, Math.cos(gaitPhase));
      const liftR = Math.max(0, -Math.cos(gaitPhase));

      hipsY = (isRun ? 0.86 : 0.89) + Math.abs(Math.cos(gaitPhase)) * (isRun ? 0.065 : 0.042);
      spineRotX = isRun ? 0.22 : 0.09;
      spineRotY = -stride * (isRun ? 0.14 : 0.08);
      headRotX = -spineRotX * 0.55;
      cloakRotX = (isRun ? 0.52 : 0.28) + Math.sin(gaitPhase * 2) * 0.08;

      hipLX = stride * swingAmp;
      kneeLX = 0.1 + liftL * (isRun ? 0.85 : 0.58);
      hipRX = -stride * swingAmp;
      kneeRX = 0.1 + liftR * (isRun ? 0.85 : 0.58);

      shLX = -stride * swingAmp * (isRun ? 0.92 : 0.72);
      elLX = isRun ? -1.05 - Math.max(0, stride) * 0.3 : -0.38 - Math.max(0, stride) * 0.22;
      shRX = stride * swingAmp * (isRun ? 0.92 : 0.72);
      elRX = isRun ? -1.05 - Math.max(0, -stride) * 0.3 : -0.38 - Math.max(0, -stride) * 0.22;
      shLZ = isRun ? 0.18 : 0.13;
      shRZ = isRun ? -0.18 : -0.13;
    } else if (anim === 'jump') {
      bodyScaleX = 0.93;
      bodyScaleY = 1.1;
      bodyScaleZ = 0.93;
      hipsY = 0.94;
      spineRotX = -0.06;
      headRotX = -0.05;
      hipLX = -0.62;
      kneeLX = 0.98;
      hipRX = 0.24;
      kneeRX = 0.42;
      shLX = -0.62;
      shLZ = 0.42;
      elLX = -0.65;
      shRX = -0.52;
      shRZ = -0.38;
      elRX = -0.58;
      cloakRotX = 0.32;
    } else if (anim === 'fall') {
      hipsY = 0.91;
      spineRotX = 0.15;
      headRotX = 0.08;
      hipLX = -0.26;
      kneeLX = 0.38;
      hipRX = 0.2;
      kneeRX = 0.3;
      shLX = -0.88;
      shLZ = 0.65;
      elLX = -0.42;
      shRX = -0.82;
      shRZ = -0.62;
      elRX = -0.42;
      cloakRotX = 0.78;
    } else {
      // Landing compression
      bodyScaleX = 1.12;
      bodyScaleY = 0.86;
      bodyScaleZ = 1.12;
      hipsY = 0.78;
      spineRotX = 0.24;
      headRotX = -0.1;
      hipLX = -0.44;
      kneeLX = 0.76;
      hipRX = 0.34;
      kneeRX = 0.68;
      shLX = 0.24;
      shLZ = 0.34;
      elLX = -0.52;
      shRX = 0.24;
      shRZ = -0.34;
      elRX = -0.52;
      cloakRotX = 0.26;
    }

    const rate = anim === 'land' ? 26 : 16;
    const targetHipsY = hipsY * (rig.baseHipsY / 0.9);
    const shZSign = rig.modelSource === 'mfs' ? -1 : 1;

    rig.bodyPivot.scale.x = expDamp(
      rig.bodyPivot.scale.x,
      bodyScaleX * rig.bodyScale.proportionScale,
      rate,
      dt,
    );
    rig.bodyPivot.scale.y = expDamp(
      rig.bodyPivot.scale.y,
      bodyScaleY * rig.bodyScale.heightScale,
      rate,
      dt,
    );
    rig.bodyPivot.scale.z = expDamp(
      rig.bodyPivot.scale.z,
      bodyScaleZ * rig.bodyScale.proportionScale,
      rate,
      dt,
    );

    rig.hips.position.y = expDamp(rig.hips.position.y, targetHipsY, rate, dt);
    rig.spine.rotation.x = expDamp(rig.spine.rotation.x, spineRotX, rate, dt);
    rig.spine.rotation.y = expDamp(rig.spine.rotation.y, spineRotY, rate, dt);
    rig.headGroup.rotation.x = expDamp(rig.headGroup.rotation.x, headRotX, rate, dt);
    rig.cloak.rotation.x = expDamp(rig.cloak.rotation.x, cloakRotX, 12, dt);

    rig.shoulderL.rotation.x = expDamp(rig.shoulderL.rotation.x, shLX, rate, dt);
    rig.shoulderL.rotation.z = expDamp(rig.shoulderL.rotation.z, shLZ * shZSign, rate, dt);
    rig.elbowL.rotation.x = expDamp(rig.elbowL.rotation.x, elLX, rate, dt);
    rig.shoulderR.rotation.x = expDamp(rig.shoulderR.rotation.x, shRX, rate, dt);
    rig.shoulderR.rotation.z = expDamp(rig.shoulderR.rotation.z, shRZ * shZSign, rate, dt);
    rig.elbowR.rotation.x = expDamp(rig.elbowR.rotation.x, elRX, rate, dt);

    rig.hipL.rotation.x = expDamp(rig.hipL.rotation.x, hipLX, rate, dt);
    rig.kneeL.rotation.x = expDamp(rig.kneeL.rotation.x, kneeLX, rate, dt);
    rig.hipR.rotation.x = expDamp(rig.hipR.rotation.x, hipRX, rate, dt);
    rig.kneeR.rotation.x = expDamp(rig.kneeR.rotation.x, kneeRX, rate, dt);
  }

  public dispose(): void {
    if (this.rig.root.parent) {
      this.rig.root.parent.remove(this.rig.root);
    }
    this.rig.dispose();
    this.textures.groundAlbedo.dispose();
    this.textures.groundBump.dispose();
    this.textures.stoneAlbedo.dispose();
    this.textures.stoneBump.dispose();
    this.textures.metalBrushBump.dispose();
    this.textures.contactShadow.dispose();
  }
}
