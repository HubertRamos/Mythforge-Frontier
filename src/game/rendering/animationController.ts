import * as THREE from 'three';
import { ProjectileWorld } from '../combat/projectileSystem';
import { clamp, expDamp } from '../core/math';
import { SpecialAttackKey } from '../core/types';
import { PlayerCharacter } from '../character/playerCharacter';
import { SENTINEL_ATTACKS, SentinelEnemy } from '../enemies/sentinelEnemy';
import {
  buildCharacterArmorVisualState,
  getEffectiveCombatWeaponDefinition,
  getEquippedItem,
  getEquippedWeaponDefinition,
} from '../equipment/equipmentSystem';
import {
  getActiveBowComboStep,
  getBowComboStepByIndex,
} from '../weapons/bowWeapon';
import {
  getActiveSpecialTiming,
  SPECIAL_ATTACK_SPECS,
} from '../weapons/specialAttacks';
import { getActiveComboStep, SWORD_COMBO_STEPS } from '../weapons/swordWeapon';
import {
  applyArmorVisualState,
  CharacterRig,
  syncRigHeldExternalItem,
} from './characterModel';
import { EnemyRig } from './enemyModel';

interface ParticleSlot {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  color: THREE.Color;
}

const PARTICLE_POOL_SIZE = 96;
const ARROW_POOL_SIZE = 44;
const _dummyMatrix = new THREE.Matrix4();
const _dummyPos = new THREE.Vector3();
const _dummyScale = new THREE.Vector3();
const _dummyQuat = new THREE.Quaternion();
const _flashColor = new THREE.Color(0xffffff);
const _blockColor = new THREE.Color(0x38bdf8);

export class AnimationController {
  private readonly slashMesh: THREE.Mesh;
  private readonly slashMat: THREE.MeshBasicMaterial;
  private readonly thrustMesh: THREE.Mesh;
  private readonly thrustMat: THREE.MeshBasicMaterial;

  // Dash & Special Attack 3D VFX
  private readonly dashTrailGroup: THREE.Group;
  private readonly dashTrailMat: THREE.MeshBasicMaterial;
  private readonly lightningFlashMesh: THREE.Mesh;
  private readonly lightningFlashMat: THREE.MeshBasicMaterial;
  private readonly cleaveArcMesh: THREE.Mesh;
  private readonly cleaveArcMat: THREE.MeshBasicMaterial;
  private readonly ruptureWaveMesh: THREE.Mesh;
  private readonly ruptureWaveMat: THREE.MeshBasicMaterial;

  // Bow Special 3D VFX
  private readonly explosionSphereMesh: THREE.Mesh;
  private readonly explosionSphereMat: THREE.MeshBasicMaterial;
  private readonly explosionRingMesh: THREE.Mesh;
  private readonly explosionRingMat: THREE.MeshBasicMaterial;
  private readonly piercingStreakMesh: THREE.Mesh;
  private readonly piercingStreakMat: THREE.MeshBasicMaterial;
  private readonly rainZonePool: {
    group: THREE.Group;
    outerRing: THREE.Mesh;
    innerDisc: THREE.Mesh;
    outerMat: THREE.MeshBasicMaterial;
    innerMat: THREE.MeshBasicMaterial;
  }[] = [];

  private slashTimer = 0;
  private slashDuration = 0.2;
  private slashDir = 1;
  private thrustTimer = 0;
  private thrustDuration = 0.2;
  private lightningTimer = 0;
  private lightningDuration = 0.16;
  private cleaveTimer = 0;
  private cleaveDuration = 0.24;
  private explosionTimer = 0;
  private explosionDuration = 0.42;
  private explosionTargetRadius = 3.2;
  private piercingTimer = 0;
  private piercingDuration = 0.28;

  private readonly particles: ParticleSlot[] = [];
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly arrowPool: THREE.Group[] = [];
  private readonly arrowTips: THREE.Mesh[] = [];
  private readonly arrowFletches: THREE.Mesh[] = [];
  private readonly arrowGeos: THREE.BufferGeometry[] = [];
  private readonly arrowMats: THREE.Material[] = [];
  private readonly tipStandardMat: THREE.MeshStandardMaterial;
  private readonly tipExplosiveMat: THREE.MeshStandardMaterial;
  private readonly tipPiercingMat: THREE.MeshStandardMaterial;
  private readonly tipRainMat: THREE.MeshStandardMaterial;
  private readonly fletchStandardMat: THREE.MeshBasicMaterial;
  private readonly fletchExplosiveMat: THREE.MeshBasicMaterial;
  private readonly fletchPiercingMat: THREE.MeshBasicMaterial;
  private readonly fletchRainMat: THREE.MeshBasicMaterial;
  private particleCursor = 0;
  private playerIdleTime = 0;
  private enemyIdleTime = 0;
  private lastRigArmorVersion = -1;
  private lastRigShowBow = false;
  private lastRigEquippedItemId: string | null = null;
  private readonly flashingRigs = new WeakSet<object>();

  constructor(scene: THREE.Scene) {
    // 1. Sword Slash Arc VFX (for Attack 1 Horizontal & Attack 2 Diagonal)
    const slashGeo = new THREE.RingGeometry(1.0, 2.38, 24, 1, -Math.PI * 0.44, Math.PI * 0.88);
    slashGeo.rotateX(-Math.PI / 2);
    slashGeo.rotateY(-Math.PI * 0.5);
    this.slashMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.slashMesh = new THREE.Mesh(slashGeo, this.slashMat);
    this.slashMesh.visible = false;
    this.slashMesh.renderOrder = 6;
    this.slashMesh.userData.cameraIgnore = true;
    scene.add(this.slashMesh);

    // 2. Linear Forward Thrust VFX (for Attack 3 Estocada)
    const thrustShape = new THREE.Shape();
    thrustShape.moveTo(0, 0);
    thrustShape.lineTo(0.28, 1.35);
    thrustShape.lineTo(0, 3.25);
    thrustShape.lineTo(-0.28, 1.35);
    thrustShape.closePath();
    const thrustGeo = new THREE.ShapeGeometry(thrustShape);
    thrustGeo.rotateX(Math.PI / 2);
    this.thrustMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.thrustMesh = new THREE.Mesh(thrustGeo, this.thrustMat);
    this.thrustMesh.visible = false;
    this.thrustMesh.renderOrder = 6;
    this.thrustMesh.userData.cameraIgnore = true;
    scene.add(this.thrustMesh);

    // 3. Discrete Dash Speed Streak Fins (Ground & Air Dash)
    this.dashTrailMat = new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.dashTrailGroup = new THREE.Group();
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(0.14, -1.65);
    finShape.lineTo(0, -1.25);
    finShape.lineTo(-0.14, -1.65);
    finShape.closePath();
    const finGeo = new THREE.ShapeGeometry(finShape);
    finGeo.rotateX(-Math.PI / 2);
    const finL = new THREE.Mesh(finGeo, this.dashTrailMat);
    finL.position.set(-0.32, 0.85, -0.2);
    const finR = new THREE.Mesh(finGeo, this.dashTrailMat);
    finR.position.set(0.32, 0.85, -0.2);
    const finC = new THREE.Mesh(finGeo, this.dashTrailMat);
    finC.position.set(0, 1.1, -0.35);
    finC.scale.set(1.2, 1, 1.25);
    this.dashTrailGroup.add(finL, finR, finC);
    this.dashTrailGroup.visible = false;
    this.dashTrailGroup.userData.cameraIgnore = true;
    scene.add(this.dashTrailGroup);

    // 4. Special Z (Corte Relâmpago): razor-sharp electric blade streak
    const flashShape = new THREE.Shape();
    flashShape.moveTo(0, 0);
    flashShape.lineTo(0.34, 1.6);
    flashShape.lineTo(0, 4.35);
    flashShape.lineTo(-0.34, 1.6);
    flashShape.closePath();
    const flashGeo = new THREE.ShapeGeometry(flashShape);
    flashGeo.rotateX(Math.PI / 2);
    this.lightningFlashMat = new THREE.MeshBasicMaterial({
      color: 0xa5f3fc,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.lightningFlashMesh = new THREE.Mesh(flashGeo, this.lightningFlashMat);
    this.lightningFlashMesh.visible = false;
    this.lightningFlashMesh.renderOrder = 7;
    this.lightningFlashMesh.userData.cameraIgnore = true;
    scene.add(this.lightningFlashMesh);

    // 5. Special X (Corte Devastador): wide 240-deg sweeping crescent cleave arc
    const cleaveGeo = new THREE.RingGeometry(1.1, 3.45, 32, 1, -Math.PI * 0.68, Math.PI * 1.36);
    cleaveGeo.rotateX(-Math.PI / 2);
    cleaveGeo.rotateY(-Math.PI * 0.5);
    this.cleaveArcMat = new THREE.MeshBasicMaterial({
      color: 0xfcd34d,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.cleaveArcMesh = new THREE.Mesh(cleaveGeo, this.cleaveArcMat);
    this.cleaveArcMesh.visible = false;
    this.cleaveArcMesh.renderOrder = 7;
    this.cleaveArcMesh.userData.cameraIgnore = true;
    scene.add(this.cleaveArcMesh);

    // 6. Special C (Corte de Ruptura): traveling crescent pressure-wave blade
    const waveGeo = new THREE.RingGeometry(0.68, 1.38, 24, 1, -Math.PI * 0.44, Math.PI * 0.88);
    waveGeo.rotateX(-Math.PI / 2);
    waveGeo.rotateY(-Math.PI * 0.5);
    this.ruptureWaveMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ruptureWaveMesh = new THREE.Mesh(waveGeo, this.ruptureWaveMat);
    this.ruptureWaveMesh.visible = false;
    this.ruptureWaveMesh.renderOrder = 7;
    this.ruptureWaveMesh.userData.cameraIgnore = true;
    scene.add(this.ruptureWaveMesh);

    // 6B. Bow Special Z Explosive Arrow Detonation VFX
    this.explosionSphereMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.explosionSphereMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 18, 14),
      this.explosionSphereMat,
    );
    this.explosionSphereMesh.visible = false;
    this.explosionSphereMesh.renderOrder = 7;
    this.explosionSphereMesh.userData.cameraIgnore = true;
    scene.add(this.explosionSphereMesh);

    const expRingGeo = new THREE.RingGeometry(0.72, 1.0, 32);
    expRingGeo.rotateX(-Math.PI / 2);
    this.explosionRingMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.explosionRingMesh = new THREE.Mesh(expRingGeo, this.explosionRingMat);
    this.explosionRingMesh.visible = false;
    this.explosionRingMesh.renderOrder = 7;
    this.explosionRingMesh.userData.cameraIgnore = true;
    scene.add(this.explosionRingMesh);

    // 6C. Bow Special C Piercing Lance Streak VFX
    const streakGeo = new THREE.ConeGeometry(0.28, 7.2, 10, 1, true);
    streakGeo.rotateX(Math.PI * 0.5);
    streakGeo.translate(0, 0, 3.6);
    this.piercingStreakMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.piercingStreakMesh = new THREE.Mesh(streakGeo, this.piercingStreakMat);
    this.piercingStreakMesh.visible = false;
    this.piercingStreakMesh.renderOrder = 7;
    this.piercingStreakMesh.userData.cameraIgnore = true;
    scene.add(this.piercingStreakMesh);

    // 6D. Bow Special X Arrow Rain Ground Target Zone Indicators
    const rainOuterGeo = new THREE.RingGeometry(0.88, 1.0, 36);
    rainOuterGeo.rotateX(-Math.PI / 2);
    const rainInnerGeo = new THREE.CircleGeometry(0.88, 32);
    rainInnerGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const group = new THREE.Group();
      const outerMat = new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const innerMat = new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const outerRing = new THREE.Mesh(rainOuterGeo, outerMat);
      outerRing.renderOrder = 5;
      const innerDisc = new THREE.Mesh(rainInnerGeo, innerMat);
      innerDisc.renderOrder = 4;
      group.add(outerRing, innerDisc);
      group.visible = false;
      group.userData.cameraIgnore = true;
      scene.add(group);
      this.rainZonePool.push({ group, outerRing, innerDisc, outerMat, innerMat });
    }

    // 7. Zero-GC Pooled Particle Ring Buffer
    const pGeo = new THREE.OctahedronGeometry(0.11, 0);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_POOL_SIZE);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.userData.cameraIgnore = true;

    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles.push({
        active: false,
        life: 0,
        maxLife: 0.4,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        size: 1,
        color: new THREE.Color(0xfbbf24),
      });
      _dummyMatrix.makeTranslation(0, -50, 0);
      this.particleMesh.setMatrixAt(i, _dummyMatrix);
      this.particleMesh.setColorAt(i, this.particles[i].color);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    scene.add(this.particleMesh);

    // 8. Pooled 3D Ranged Arrow Projectiles (distinct visuals per behavior)
    const shaftGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.92, 6);
    shaftGeo.rotateX(Math.PI * 0.5);
    const tipGeo = new THREE.ConeGeometry(0.042, 0.14, 6);
    tipGeo.rotateX(Math.PI * 0.5);
    const fletchGeo = new THREE.BoxGeometry(0.075, 0.012, 0.16);
    const shaftMat = new THREE.MeshStandardMaterial({ color: 0x7c4728, roughness: 0.72 });
    this.tipStandardMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.85, roughness: 0.25 });
    this.tipExplosiveMat = new THREE.MeshStandardMaterial({
      color: 0xfb923c,
      emissive: 0xf97316,
      emissiveIntensity: 1.8,
      roughness: 0.25,
    });
    this.tipPiercingMat = new THREE.MeshStandardMaterial({
      color: 0xa5f3fc,
      emissive: 0x38bdf8,
      emissiveIntensity: 2.0,
      metalness: 0.5,
      roughness: 0.18,
    });
    this.tipRainMat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.9,
      metalness: 0.65,
      roughness: 0.28,
    });

    this.fletchStandardMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    this.fletchExplosiveMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    this.fletchPiercingMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
    this.fletchRainMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });

    this.arrowGeos.push(shaftGeo, tipGeo, fletchGeo);
    this.arrowMats.push(
      shaftMat,
      this.tipStandardMat,
      this.tipExplosiveMat,
      this.tipPiercingMat,
      this.tipRainMat,
      this.fletchStandardMat,
      this.fletchExplosiveMat,
      this.fletchPiercingMat,
      this.fletchRainMat,
    );

    for (let i = 0; i < ARROW_POOL_SIZE; i++) {
      const g = new THREE.Group();
      const shaft = new THREE.Mesh(shaftGeo, shaftMat);
      const tip = new THREE.Mesh(tipGeo, this.tipStandardMat);
      tip.position.z = 0.48;
      const fletch = new THREE.Mesh(fletchGeo, this.fletchStandardMat);
      fletch.position.z = -0.38;
      g.add(shaft, tip, fletch);
      g.visible = false;
      g.userData.cameraIgnore = true;
      scene.add(g);
      this.arrowPool.push(g);
      this.arrowTips.push(tip);
      this.arrowFletches.push(fletch);
    }
  }

  public updateProjectiles(world: ProjectileWorld): void {
    const active = world.projectiles;
    for (let i = 0; i < this.arrowPool.length; i++) {
      const mesh = this.arrowPool[i];
      if (i < active.length && active[i].active) {
        const p = active[i];
        mesh.visible = true;
        mesh.position.set(p.x, p.y, p.z);
        mesh.rotation.set(p.pitch, p.yaw, 0, 'YXZ');

        const tip = this.arrowTips[i];
        const fletch = this.arrowFletches[i];
        if (p.behavior === 'explosive') {
          tip.material = this.tipExplosiveMat;
          fletch.material = this.fletchExplosiveMat;
          mesh.scale.set(1.22, 1.22, 1.12);
        } else if (p.behavior === 'piercing') {
          tip.material = this.tipPiercingMat;
          fletch.material = this.fletchPiercingMat;
          mesh.scale.set(1.28, 1.28, 1.52);
        } else if (p.behavior === 'rain') {
          tip.material = this.tipRainMat;
          fletch.material = this.fletchRainMat;
          mesh.scale.set(0.95, 0.95, 1.05);
        } else {
          tip.material = this.tipStandardMat;
          fletch.material = this.fletchStandardMat;
          mesh.scale.set(1, 1, 1);
        }
      } else {
        mesh.visible = false;
      }
    }
  }

  public triggerExplosionVfx(x: number, y: number, z: number, radius: number): void {
    this.explosionTargetRadius = Math.max(1.5, radius);
    this.explosionDuration = 0.42;
    this.explosionTimer = this.explosionDuration;
    this.explosionSphereMesh.position.set(x, Math.max(0.3, y), z);
    this.explosionSphereMesh.scale.setScalar(0.35);
    this.explosionSphereMesh.visible = true;

    this.explosionRingMesh.position.set(x, Math.max(0.08, y * 0.25 + 0.08), z);
    this.explosionRingMesh.scale.setScalar(0.4);
    this.explosionRingMesh.visible = true;

    this.spawnBurst(x, Math.max(0.4, y), z, 24, 0xf97316, 7.2);
    this.spawnBurst(x, Math.max(0.5, y), z, 12, 0xfde047, 5.4);
  }

  public triggerPiercingStreakVfx(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirY: number,
    dirZ: number,
  ): void {
    const yaw = Math.atan2(dirX, dirZ);
    const horiz = Math.max(0.001, Math.hypot(dirX, dirZ));
    const pitch = -Math.atan2(dirY, horiz);
    this.piercingStreakMesh.position.set(x, y, z);
    this.piercingStreakMesh.rotation.set(pitch, yaw, 0, 'YXZ');
    this.piercingStreakMesh.scale.set(1, 1, 1);
    this.piercingDuration = 0.28;
    this.piercingTimer = this.piercingDuration;
    this.piercingStreakMesh.visible = true;
    this.spawnBurst(x, y, z, 12, 0x67e8f9, 5.2);
  }

  public updateRainZones(
    zones: ReadonlyArray<{ x: number; y: number; z: number; radius: number; alpha?: number }>,
  ): void {
    const pulse = 0.85 + 0.15 * Math.sin(this.playerIdleTime * 10);
    for (let i = 0; i < this.rainZonePool.length; i++) {
      const slot = this.rainZonePool[i];
      if (i < zones.length) {
        const z = zones[i];
        const alpha = z.alpha ?? 1;
        slot.group.visible = true;
        slot.group.position.set(z.x, z.y + 0.06, z.z);
        slot.group.scale.setScalar(z.radius);
        slot.innerDisc.scale.setScalar(0.86 + 0.14 * Math.sin(this.playerIdleTime * 7 + i));
        slot.outerMat.opacity = 0.78 * alpha * pulse;
        slot.innerMat.opacity = 0.2 * alpha;
      } else {
        slot.group.visible = false;
      }
    }
  }

  public triggerSpecialVfx(
    key: SpecialAttackKey,
    x: number,
    y: number,
    z: number,
    yaw: number,
  ): void {
    if (key === 'z') {
      this.lightningFlashMesh.position.set(x, y + 1.02, z);
      this.lightningFlashMesh.rotation.set(0, yaw, 0.06);
      this.lightningFlashMesh.scale.set(1, 1, 1);
      this.lightningDuration = 0.16;
      this.lightningTimer = this.lightningDuration;
      this.lightningFlashMesh.visible = true;
      this.spawnBurst(x, y + 0.9, z, 10, 0xa5f3fc, 5.2);
    } else if (key === 'x') {
      this.cleaveArcMesh.position.set(x, y + 1.05, z);
      this.cleaveArcMesh.rotation.set(0, yaw - 0.5, -0.14);
      this.cleaveArcMesh.scale.set(1, 1, 1);
      this.cleaveArcMat.color.setHex(0xfcd34d);
      this.cleaveDuration = 0.24;
      this.cleaveTimer = this.cleaveDuration;
      this.cleaveArcMesh.visible = true;
      this.spawnBurst(x, y + 1.0, z, 14, 0xfbbf24, 5.6);
    } else {
      // Special C initial cleave arc + shock burst (traveling wave is synced per-frame)
      this.cleaveArcMesh.position.set(x, y + 1.08, z);
      this.cleaveArcMesh.rotation.set(0, yaw, -0.45);
      this.cleaveArcMesh.scale.set(0.95, 0.95, 0.95);
      this.cleaveArcMat.color.setHex(0x38bdf8);
      this.cleaveDuration = 0.22;
      this.cleaveTimer = this.cleaveDuration;
      this.cleaveArcMesh.visible = true;
      this.spawnBurst(x, y + 0.85, z, 18, 0x38bdf8, 6.4);
    }
  }

  public triggerUnarmedVfx(
    kind: 'punch' | 'kick' | 'aerial' | 'counter' | 'special',
    x: number,
    y: number,
    z: number,
    yaw: number,
    stepOrStyle?: number | string,
  ): void {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const px = x + fx * 0.95;
    const pz = z + fz * 0.95;
    if (kind === 'punch') {
      const isHook = stepOrStyle === 4;
      this.spawnBurst(
        px,
        y + 1.18,
        pz,
        isHook ? 8 : 5,
        isHook ? 0xfbbf24 : 0xe2e8f0,
        isHook ? 4.2 : 3.1,
      );
    } else if (kind === 'kick') {
      const isFinisher = stepOrStyle === 5;
      this.spawnBurst(
        px,
        y + 0.92,
        pz,
        isFinisher ? 11 : 7,
        isFinisher ? 0xf59e0b : 0xfef08a,
        isFinisher ? 5.2 : 4.0,
      );
    } else if (kind === 'aerial') {
      this.spawnBurst(px, y + 0.65, pz, 10, 0xfde047, 5.4);
    } else if (kind === 'counter') {
      this.spawnBurst(px, y + 1.15, pz, 14, 0xfef08a, 6.2);
    } else if (stepOrStyle === 'spinning_kick') {
      this.cleaveArcMesh.position.set(x, y + 0.88, z);
      this.cleaveArcMesh.rotation.set(0, yaw - 0.5, 0.08);
      this.cleaveArcMesh.scale.set(0.84, 0.84, 0.84);
      this.cleaveArcMat.color.setHex(0xfde047);
      this.cleaveDuration = 0.22;
      this.cleaveTimer = this.cleaveDuration;
      this.cleaveArcMesh.visible = true;
      this.spawnBurst(x, y + 0.9, z, 14, 0xfbbf24, 5.6);
    } else if (stepOrStyle === 'charged_punch') {
      this.spawnBurst(px, y + 1.15, pz, 18, 0xf97316, 6.8);
    } else {
      this.spawnBurst(px, y + 1.1, pz, 12, 0xfbbf24, 5.4);
    }
  }

  public triggerSlashArc(x: number, y: number, z: number, yaw: number, step: number): void {
    if (step === 3) {
      // Attack 3: Estocada — concentrated forward spear-flash
      this.thrustMesh.position.set(x, y + 1.05, z);
      this.thrustMesh.rotation.set(0, yaw, 0);
      this.thrustMesh.scale.set(1, 1, 1);
      this.thrustDuration = 0.22;
      this.thrustTimer = this.thrustDuration;
      this.thrustMesh.visible = true;
      return;
    }

    this.slashMesh.position.set(x, y + 1.05, z);
    if (step === 1) {
      // Attack 1: crisp flat horizontal sweep
      this.slashMesh.rotation.set(0, yaw, 0.03);
      this.slashMesh.scale.set(1.0, 1.0, 1.0);
      this.slashMat.color.setHex(0xbae6fd);
      this.slashDir = 1;
      this.slashDuration = 0.16;
    } else {
      // Attack 2: wider diagonal sweep
      this.slashMesh.rotation.set(0, yaw, -0.52);
      this.slashMesh.scale.set(1.18, 1.18, 1.18);
      this.slashMat.color.setHex(0x7dd3fc);
      this.slashDir = -1;
      this.slashDuration = 0.2;
    }
    this.slashTimer = this.slashDuration;
    this.slashMesh.visible = true;
  }

  public spawnBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    hexColor: number,
    speedScale = 4.5,
  ): void {
    for (let i = 0; i < count; i++) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;

      const angle = (i / Math.max(1, count)) * Math.PI * 2 + i * 0.71;
      const horiz = (0.4 + ((i * 37) % 10) * 0.08) * speedScale;
      slot.active = true;
      slot.life = 0;
      slot.maxLife = 0.28 + ((i * 19) % 10) * 0.025;
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.vx = Math.cos(angle) * horiz;
      slot.vy = 2.2 + ((i * 13) % 7) * 0.55;
      slot.vz = Math.sin(angle) * horiz;
      slot.size = 0.7 + ((i * 11) % 5) * 0.2;
      slot.color.setHex(hexColor);
      this.particleMesh.setColorAt(
        (this.particleCursor - 1 + PARTICLE_POOL_SIZE) % PARTICLE_POOL_SIZE,
        slot.color,
      );
    }
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  public updateVfx(dt: number): void {
    if (this.slashTimer > 0) {
      this.slashTimer = Math.max(0, this.slashTimer - dt);
      const t = 1 - this.slashTimer / this.slashDuration;
      this.slashMat.opacity = Math.sin(t * Math.PI) * 0.78;
      this.slashMesh.rotation.y += this.slashDir * dt * 8.5;
      if (this.slashTimer <= 0) {
        this.slashMesh.visible = false;
      }
    }

    if (this.thrustTimer > 0) {
      this.thrustTimer = Math.max(0, this.thrustTimer - dt);
      const t = 1 - this.thrustTimer / this.thrustDuration;
      this.thrustMat.opacity = Math.sin(t * Math.PI) * 0.85;
      this.thrustMesh.scale.set(1 - t * 0.25, 1, 0.75 + t * 0.45);
      if (this.thrustTimer <= 0) {
        this.thrustMesh.visible = false;
      }
    }

    if (this.lightningTimer > 0) {
      this.lightningTimer = Math.max(0, this.lightningTimer - dt);
      const t = 1 - this.lightningTimer / this.lightningDuration;
      this.lightningFlashMat.opacity = Math.sin(t * Math.PI) * 0.92;
      this.lightningFlashMesh.scale.set(1.15 - t * 0.55, 1, 0.8 + t * 0.55);
      if (this.lightningTimer <= 0) {
        this.lightningFlashMesh.visible = false;
      }
    }

    if (this.cleaveTimer > 0) {
      this.cleaveTimer = Math.max(0, this.cleaveTimer - dt);
      const t = 1 - this.cleaveTimer / this.cleaveDuration;
      this.cleaveArcMat.opacity = Math.sin(t * Math.PI) * 0.88;
      this.cleaveArcMesh.rotation.y += dt * 11.0;
      const expand = 0.92 + t * 0.34;
      this.cleaveArcMesh.scale.set(expand, expand, expand);
      if (this.cleaveTimer <= 0) {
        this.cleaveArcMesh.visible = false;
      }
    }

    if (this.explosionTimer > 0) {
      this.explosionTimer = Math.max(0, this.explosionTimer - dt);
      const t = 1 - this.explosionTimer / this.explosionDuration;
      const easeOut = 1 - Math.pow(1 - t, 3);
      const sphereScale = 0.35 + easeOut * (this.explosionTargetRadius * 0.72);
      this.explosionSphereMesh.scale.setScalar(sphereScale);
      this.explosionSphereMat.opacity = (1 - t) * 0.65;
      const ringScale = 0.45 + easeOut * this.explosionTargetRadius;
      this.explosionRingMesh.scale.setScalar(ringScale);
      this.explosionRingMat.opacity = (1 - t) * 0.9;
      if (this.explosionTimer <= 0) {
        this.explosionSphereMesh.visible = false;
        this.explosionRingMesh.visible = false;
      }
    }

    if (this.piercingTimer > 0) {
      this.piercingTimer = Math.max(0, this.piercingTimer - dt);
      const t = 1 - this.piercingTimer / this.piercingDuration;
      this.piercingStreakMat.opacity = (1 - t) * 0.85;
      this.piercingStreakMesh.scale.set(1 - t * 0.45, 1 - t * 0.45, 1 + t * 0.65);
      if (this.piercingTimer <= 0) {
        this.piercingStreakMesh.visible = false;
      }
    }

    let anyUpdated = false;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyUpdated = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _dummyMatrix.makeTranslation(0, -50, 0);
        this.particleMesh.setMatrixAt(i, _dummyMatrix);
        continue;
      }
      p.vy -= 14.0 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const scale = p.size * (1 - p.life / p.maxLife);
      _dummyPos.set(p.x, p.y, p.z);
      _dummyScale.set(scale, scale, scale);
      _dummyMatrix.compose(_dummyPos, _dummyQuat, _dummyScale);
      this.particleMesh.setMatrixAt(i, _dummyMatrix);
    }
    if (anyUpdated) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public updatePlayerRig(rig: CharacterRig, player: PlayerCharacter, dt: number): void {
    this.playerIdleTime += dt;
    const mov = player.movement;
    const visualY = mov.visualY ?? mov.y;

    rig.root.position.set(mov.x, visualY, mov.z);
    rig.root.rotation.set(0, mov.yaw, 0);

    // Sync dash speed-streak visual directly with Ground/Air Dash movement
    if (player.state === 'dodge' || player.state === 'airDodge') {
      const dur = player.state === 'airDodge' ? 0.28 : 0.31;
      const p = clamp(mov.dodgeElapsed / dur, 0, 1);
      this.dashTrailGroup.visible = true;
      this.dashTrailGroup.position.set(mov.x, visualY, mov.z);
      this.dashTrailGroup.rotation.set(0, mov.yaw, 0);
      this.dashTrailMat.color.setHex(player.state === 'airDodge' ? 0x38bdf8 : 0xe2e8f0);
      this.dashTrailMat.opacity = (1 - p) * 0.72;
    } else {
      this.dashTrailGroup.visible = false;
    }

    // Sync Special C traveling pressure-wave mesh directly with projectile physics
    const wave = player.special.wave;
    if (wave && wave.active) {
      const progress = clamp(wave.distanceTraveled / wave.maxDistance, 0, 1);
      this.ruptureWaveMesh.visible = true;
      this.ruptureWaveMesh.position.set(wave.x, wave.y, wave.z);
      this.ruptureWaveMesh.rotation.set(0.22, wave.yaw, -0.18);
      const s = 0.85 + progress * 0.65;
      this.ruptureWaveMesh.scale.set(s, s, s);
      this.ruptureWaveMat.opacity = 0.92 * (1 - progress * 0.55);
    } else {
      this.ruptureWaveMesh.visible = false;
    }

    // Contact shadow stays planted on the terrain groundY and scales slightly softer while airborne
    const heightAboveGround = Math.max(0, visualY - mov.groundY);
    rig.contactShadow.position.y = 0.02 - heightAboveGround;
    const shadowScale = clamp(1 - heightAboveGround * 0.22, 0.55, 1.0);
    rig.contactShadow.scale.setScalar(
      player.state === 'death' ? 1.3 : shadowScale,
    );

    // Hit flash & block parry flash feedback (dirty-checked so idle frames touch zero material uniforms)
    const flash = player.hitFlashTimer > 0 ? 0.68 : player.blockFlashTimer > 0 ? 0.55 : 0;
    if (flash > 0) {
      const flashCol = player.blockFlashTimer > 0 && player.hitFlashTimer <= 0 ? _blockColor : _flashColor;
      for (let i = 0; i < rig.hitFlashMaterials.length; i++) {
        const mat = rig.hitFlashMaterials[i];
        mat.emissive.copy(flashCol);
        mat.emissiveIntensity = flash;
      }
      this.flashingRigs.add(rig);
    } else if (this.flashingRigs.has(rig)) {
      for (let i = 0; i < rig.hitFlashMaterials.length; i++) {
        const mat = rig.hitFlashMaterials[i];
        mat.emissive.copy(rig.baseEmissives[i]);
        mat.emissiveIntensity = 0;
      }
      this.flashingRigs.delete(rig);
    }

    let hipsY = 0.9;
    let hipsRotX = 0;
    let hipsRotZ = 0;
    let bodyRotX = 0;
    let bodyScaleX = 1;
    let bodyScaleY = 1;
    let bodyScaleZ = 1;
    let spineRotX = 0;
    let spineRotY = 0;
    let spineRotZ = 0;
    let headRotX = 0;
    let cloakRotX = 0.14;

    let shLX = 0.08;
    let shLY = 0;
    let shLZ = 0.14;
    let elLX = -0.35;

    let shRX = -0.14;
    let shRY = 0;
    let shRZ = -0.22;
    let elRX = -0.42;
    let swordRotX = Math.PI * 0.34;
    let swordRotZ = -0.12;

    let hipLX = 0;
    let hipLZ = 0;
    let kneeLX = 0.04;
    let ankleLX = -0.04;
    let hipRX = 0;
    let hipRZ = 0;
    let kneeRX = 0.04;
    let ankleRX = -0.04;

    const state = player.state;
    const activeItem = getEquippedItem(player.inventory);
    const activeItemId = activeItem?.id ?? null;
    const equippedWeapon = getEquippedWeaponDefinition(player.inventory);
    const showBow = equippedWeapon?.category === 'ranged';
    const showSword = equippedWeapon?.category === 'melee';
    const isBowSpecialActive =
      showBow &&
      player.special.isExecuting &&
      player.special.weaponSet === 'bow' &&
      (state === 'specialZ' || state === 'specialX' || state === 'specialC');
    const bowStepIdx =
      state === 'bowDraw' ? player.bow.currentStepIndex : player.bow.lastShotStepIndex;
    const isMultiDraw = showBow && state === 'bowDraw' && bowStepIdx === 2;

    rig.swordPivot.visible = showSword || activeItem?.kind === 'knife';
    rig.bowPivot.visible = showBow;
    rig.shovelPivot.visible = activeItem?.kind === 'shovel';
    rig.pickaxePivot.visible = activeItem?.kind === 'pickaxe';
    rig.axePivot.visible = activeItem?.kind === 'axe';
    rig.levelerPivot.visible = activeItem?.kind === 'leveling_tool';
    rig.explosivePivot.visible = activeItem?.kind === 'explosive';
    const showExternalHeld = syncRigHeldExternalItem(rig, activeItemId);
    if (
      player.inventory.version !== this.lastRigArmorVersion ||
      showBow !== this.lastRigShowBow ||
      activeItemId !== this.lastRigEquippedItemId
    ) {
      applyArmorVisualState(
        rig,
        buildCharacterArmorVisualState(player.inventory),
        showBow,
        activeItemId,
      );
      this.lastRigArmorVersion = player.inventory.version;
      this.lastRigShowBow = showBow;
      this.lastRigEquippedItemId = activeItemId;
    }

    rig.nockedArrow.visible =
      showBow &&
      (state === 'bowDraw' ||
        (isBowSpecialActive &&
          (player.special.phase === 'windup' || player.special.phase === 'charging')) ||
        state === 'idle' ||
        state === 'walk' ||
        state === 'run');
    rig.nockedArrowLeft.visible = isMultiDraw;
    rig.nockedArrowRight.visible = isMultiDraw;

    const specialBowDraw =
      isBowSpecialActive && player.special.phase === 'charging'
        ? clamp(player.special.chargeRatio, 0.24, 1)
        : isBowSpecialActive && player.special.phase === 'windup'
          ? 0.95
          : 0;
    const bowStringDraw =
      state === 'bowDraw'
        ? clamp(player.bow.chargeRatio, 0.18, 1)
        : specialBowDraw;
    rig.bowString.position.z = bowStringDraw > 0 ? -0.18 - 0.18 * bowStringDraw : -0.18;
    rig.bowString.scale.y = bowStringDraw > 0 ? 1.0 + 0.09 * bowStringDraw : 1.0;

    let bowRollZ = 0;
    if (showBow && ((state === 'bowDraw' && bowStepIdx === 2) || (state === 'bowRelease' && bowStepIdx === 2))) {
      bowRollZ = -0.68;
    }
    rig.bowPivot.rotation.z = expDamp(rig.bowPivot.rotation.z, bowRollZ, 22, dt);

    if (showBow && state === 'bowDraw' && player.bow.currentStepIndex === 1) {
      const c = clamp(player.bow.chargeRatio, 0, 1);
      rig.bowChargeGlowMat.emissive.setHex(c >= 0.96 ? 0xfde047 : 0x38bdf8);
      rig.bowChargeGlowMat.emissiveIntensity = 0.35 + c * 2.4;
    } else if (isBowSpecialActive && player.special.phase === 'charging') {
      const c = clamp(player.special.chargeRatio, 0, 1);
      rig.bowChargeGlowMat.emissive.setHex(player.special.isFullCharge ? 0xfde047 : 0x67e8f9);
      rig.bowChargeGlowMat.emissiveIntensity = 0.65 + c * 3.0;
    } else if (isBowSpecialActive && player.special.phase !== 'recovery') {
      rig.bowChargeGlowMat.emissive.setHex(
        state === 'specialZ' ? 0xf97316 : state === 'specialX' ? 0xfbbf24 : 0x67e8f9,
      );
      rig.bowChargeGlowMat.emissiveIntensity = 2.6;
    } else {
      rig.bowChargeGlowMat.emissiveIntensity = expDamp(
        rig.bowChargeGlowMat.emissiveIntensity,
        0,
        12,
        dt,
      );
    }

    // Sword rune glow ramps brightly while charging Sword special C
    if (showSword && player.special.isExecuting && player.special.weaponSet === 'sword') {
      const spC = player.special;
      if (spC.phase === 'charging') {
        rig.swordRuneMat.emissive.setHex(spC.isFullCharge ? 0xfde047 : 0x38bdf8);
        rig.swordRuneMat.emissiveIntensity = 1.6 + spC.chargeRatio * 3.2;
      } else {
        rig.swordRuneMat.emissive.setHex(0x67e8f9);
        rig.swordRuneMat.emissiveIntensity = 2.8;
      }
    } else {
      rig.swordRuneMat.emissive.setHex(0x22d3ee);
      rig.swordRuneMat.emissiveIntensity = expDamp(rig.swordRuneMat.emissiveIntensity, 1.4, 10, dt);
    }

    // Directional locomotion decomposition in character local space (forward & lateral strafe)
    const fwdX = Math.sin(mov.yaw);
    const fwdZ = Math.cos(mov.yaw);
    const rightX = -fwdZ;
    const rightZ = fwdX;
    const maxSpd = Math.max(0.1, mov.maxMoveSpeed);
    const forwardRatio = clamp((mov.vx * fwdX + mov.vz * fwdZ) / maxSpd, -1, 1);
    const rightRatio = clamp((mov.vx * rightX + mov.vz * rightZ) / maxSpd, -1, 1);
    const gaitDir = forwardRatio < -0.22 ? -1 : 1;
    const isStrafing = Math.abs(rightRatio) > 0.25 && Math.abs(forwardRatio) < 0.7;

    if (state === 'idle') {
      const breath = Math.sin(this.playerIdleTime * 2.4);
      hipsY = 0.9 + breath * 0.012;
      spineRotX = mov.isRooted ? 0.12 : 0.02 + breath * 0.018;
      shLX = 0.04 + breath * 0.025;
      shLZ = 0.14;
      elLX = -0.24;
      if (showSword || showBow) {
        shRX = -0.14 - breath * 0.03;
        shRZ = -0.2;
        elRX = -0.42;
      } else if (showExternalHeld) {
        shRX = -0.34 - breath * 0.02;
        shRZ = -0.16;
        elRX = -0.79;
      } else {
        // Unarmed explorer relaxed idle stance matching reference sheet
        shRX = 0.04 - breath * 0.025;
        shRZ = -0.14;
        elRX = -0.24;
      }
      kneeLX = 0.04;
      ankleLX = -0.04;
      kneeRX = 0.04;
      ankleRX = -0.04;
      cloakRotX = 0.12 + breath * 0.04;
      if (mov.isRooted) {
        hipLX = -0.22;
        kneeLX = 0.35;
        ankleLX = -0.13;
        hipRX = 0.18;
        kneeRX = 0.25;
        ankleRX = -0.2;
        hipsY = 0.84;
        shRX = -0.45;
        elRX = -0.85;
      }
    } else if (state === 'walk' || state === 'run') {
      const isRun = state === 'run';
      const gaitPhase = mov.distanceTraveled * (isRun ? 2.1 : 2.35) * gaitDir;
      const swingAmp = isRun ? 0.78 : 0.54;
      const stride = Math.sin(gaitPhase);
      const liftL = Math.max(0, Math.cos(gaitPhase));
      const liftR = Math.max(0, -Math.cos(gaitPhase));

      hipsY = (isRun ? 0.87 : 0.89) + Math.abs(Math.cos(gaitPhase)) * (isRun ? 0.055 : 0.042);
      spineRotX = (isRun ? 0.21 : 0.1) * gaitDir;
      spineRotY = -stride * (isRun ? 0.14 : 0.1);
      spineRotZ = rightRatio * 0.12;
      cloakRotX = 0.36 + Math.sin(gaitPhase * 2) * 0.08;

      const fwdScale = isStrafing ? 0.48 : 1.0;
      hipLX = stride * swingAmp * fwdScale;
      kneeLX = 0.1 + liftL * (isRun ? 0.78 : 0.58);
      ankleLX = -hipLX * 0.28 - liftL * 0.28;
      hipRX = -stride * swingAmp * fwdScale;
      kneeRX = 0.1 + liftR * (isRun ? 0.78 : 0.58);
      ankleRX = -hipRX * 0.28 - liftR * 0.28;
      if (isStrafing) {
        hipLZ = -Math.sin(gaitPhase) * 0.22 * Math.sign(rightRatio);
        hipRZ = Math.sin(gaitPhase) * 0.22 * Math.sign(rightRatio);
      }

      shLX = -stride * swingAmp * (isRun ? 0.92 : 0.76) * fwdScale;
      elLX = isRun
        ? -1.08 - Math.max(0, stride) * 0.26
        : -0.34 - Math.max(0, stride) * 0.22;
      shLZ = isRun ? 0.17 : 0.14;

      if (showSword || showBow) {
        shRX = stride * swingAmp * 0.45 * fwdScale - 0.22;
        elRX = -0.62;
      } else if (showExternalHeld) {
        shRX = -0.32 + stride * swingAmp * 0.22 * fwdScale;
        elRX = -0.81;
        shRZ = -0.16;
      } else {
        // Symmetric athletic arm swing when unarmed
        shRX = stride * swingAmp * (isRun ? 0.92 : 0.76) * fwdScale;
        elRX = isRun
          ? -1.08 - Math.max(0, -stride) * 0.26
          : -0.34 - Math.max(0, -stride) * 0.22;
        shRZ = isRun ? -0.17 : -0.14;
      }
    } else if (state === 'jump') {
      bodyScaleX = 0.94;
      bodyScaleY = 1.08;
      bodyScaleZ = 0.94;
      hipsY = 0.94;
      spineRotX = -0.08;
      hipLX = -0.58;
      kneeLX = 0.95;
      ankleLX = -0.28;
      hipRX = 0.22;
      kneeRX = 0.38;
      ankleRX = 0.22;
      shLX = -0.58;
      shLZ = 0.44;
      elLX = -0.62;
      shRX = -0.48;
      shRZ = -0.36;
      elRX = -0.54;
      cloakRotX = 0.28;
    } else if (state === 'fall') {
      hipsY = 0.91;
      spineRotX = 0.14;
      hipLX = -0.24;
      kneeLX = 0.35;
      ankleLX = 0.18;
      hipRX = 0.18;
      kneeRX = 0.28;
      ankleRX = 0.24;
      shLX = -0.82;
      shLZ = 0.58;
      elLX = -0.45;
      shRX = -0.72;
      shRZ = -0.54;
      elRX = -0.48;
      cloakRotX = 0.72;
    } else if (state === 'land') {
      bodyScaleX = 1.1;
      bodyScaleY = 0.88;
      bodyScaleZ = 1.1;
      hipsY = 0.78;
      spineRotX = 0.24;
      hipLX = -0.42;
      kneeLX = 0.72;
      ankleLX = -0.26;
      hipRX = 0.32;
      kneeRX = 0.68;
      ankleRX = -0.3;
      shLX = 0.22;
      shLZ = 0.32;
      shRX = 0.18;
      shRZ = -0.32;
      cloakRotX = 0.25;
    } else if (state === 'swimIdle') {
      const bob = Math.sin(this.playerIdleTime * 2.6);
      const scull = Math.sin(this.playerIdleTime * 3.4);
      hipsY = 0.88 + bob * 0.04;
      bodyRotX = 0.18;
      spineRotX = 0.12 + bob * 0.04;
      headRotX = -0.18;
      shLX = -0.35 + scull * 0.22;
      shLZ = 0.55 + Math.cos(this.playerIdleTime * 3.4) * 0.22;
      elLX = -0.68;
      shRX = -0.35 - scull * 0.22;
      shRZ = -0.55 - Math.cos(this.playerIdleTime * 3.4) * 0.22;
      elRX = -0.68;
      hipLX = scull * 0.32;
      kneeLX = 0.35 + Math.max(0, -scull) * 0.32;
      hipRX = -scull * 0.32;
      kneeRX = 0.35 + Math.max(0, scull) * 0.32;
      cloakRotX = 0.34 + Math.sin(this.playerIdleTime * 3.1) * 0.1;
    } else if (state === 'swim') {
      const stroke = mov.distanceTraveled * 1.9 + this.playerIdleTime * 4.4;
      const s = Math.sin(stroke);
      const c = Math.cos(stroke);
      const kick = Math.sin(stroke * 2.0);
      bodyRotX = 0.96;
      hipsY = 0.94 + Math.sin(stroke * 2.0) * 0.03;
      spineRotX = 0.14;
      spineRotY = s * 0.24;
      headRotX = -0.64;
      shLX = -1.35 + s * 1.25;
      shLZ = 0.34 + Math.max(0, c) * 0.38;
      elLX = -0.45 - Math.max(0, -c) * 0.45;
      shRX = -1.35 - s * 1.25;
      shRZ = -0.34 - Math.max(0, -c) * 0.38;
      elRX = -0.45 - Math.max(0, c) * 0.45;
      hipLX = kick * 0.42;
      kneeLX = 0.24 + Math.max(0, -kick) * 0.42;
      hipRX = -kick * 0.42;
      kneeRX = 0.24 + Math.max(0, kick) * 0.42;
      cloakRotX = 0.72 + Math.sin(stroke * 2.0) * 0.14;
    } else if (state === 'diveIdle' || state === 'dive') {
      const active = state === 'dive';
      const stroke = this.playerIdleTime * (active ? 5.6 : 2.5) + mov.distanceTraveled * 1.45;
      const sweep = Math.sin(stroke);
      const kick = Math.sin(stroke * 1.6);
      bodyRotX = 1.26 + mov.water.bodyPitchRad;
      hipsY = 0.92 + Math.cos(stroke) * (active ? 0.04 : 0.02);
      spineRotX = 0.12;
      spineRotY = active ? Math.sin(stroke * 0.5) * 0.14 : 0;
      headRotX = -0.78;
      shLX = -1.25 - Math.max(0, sweep) * (active ? 0.75 : 0.22);
      shLZ = 0.48 + (active ? (1 - sweep) * 0.48 : 0.16);
      elLX = -0.42 - Math.max(0, -sweep) * 0.35;
      shRX = -1.25 - Math.max(0, sweep) * (active ? 0.75 : 0.22);
      shRZ = -0.48 - (active ? (1 - sweep) * 0.48 : 0.16);
      elRX = -0.42 - Math.max(0, -sweep) * 0.35;
      hipLX = kick * (active ? 0.46 : 0.22);
      kneeLX = 0.22 + Math.max(0, -kick) * (active ? 0.44 : 0.18);
      hipRX = -kick * (active ? 0.46 : 0.22);
      kneeRX = 0.22 + Math.max(0, kick) * (active ? 0.44 : 0.18);
      cloakRotX = 0.85 + Math.sin(stroke) * 0.16;
    } else if (state === 'defend') {
      hipsY = 0.84;
      spineRotX = gaitDir < 0 ? -0.06 : 0.14;
      spineRotY = -0.2;
      spineRotZ = rightRatio * 0.14;
      if (showSword) {
        // Clear raised sword ward stance across chest
        shRX = -1.18;
        shRY = 0.65;
        shRZ = 0.18;
        elRX = -1.05;
        swordRotX = 0.34;
        swordRotZ = 0.78;
        shLX = -0.78;
        shLY = -0.48;
        elLX = -1.08;
      } else {
        // Unarmed martial guard matching reference "Defesa" pose
        shRX = -1.12;
        shRY = 0.42;
        shRZ = 0.12;
        elRX = -1.42;
        shLX = -1.04;
        shLY = -0.36;
        shLZ = -0.12;
        elLX = -1.42;
      }
      cloakRotX = 0.2;

      if (mov.speed > 0.35) {
        const g = mov.distanceTraveled * 2.2 * gaitDir;
        const fwdFactor = isStrafing ? 0.45 : 1.0;
        hipLX = Math.sin(g) * 0.42 * fwdFactor;
        kneeLX = 0.24 + Math.max(0, Math.cos(g)) * 0.42;
        ankleLX = -hipLX * 0.25 - 0.15;
        hipRX = -Math.sin(g) * 0.42 * fwdFactor;
        kneeRX = 0.24 + Math.max(0, -Math.cos(g)) * 0.42;
        ankleRX = -hipRX * 0.25 - 0.15;
        if (Math.abs(rightRatio) > 0.22) {
          hipLZ = -Math.sin(g) * 0.24 * Math.sign(rightRatio);
          hipRZ = Math.sin(g) * 0.24 * Math.sign(rightRatio);
        }
      } else {
        hipLX = -0.28;
        kneeLX = 0.42;
        ankleLX = -0.14;
        hipRX = 0.24;
        kneeRX = 0.3;
        ankleRX = -0.22;
      }
    } else if (state === 'dodge') {
      // Ground dash: sleek low sprint-burst lunge with trailing blade
      const p = clamp(mov.dodgeElapsed / 0.31, 0, 1);
      bodyScaleX = 0.9;
      bodyScaleY = 1.06;
      bodyScaleZ = 1.12;
      hipsY = 0.72 + Math.sin(p * Math.PI) * 0.1;
      spineRotX = 0.62;
      spineRotY = -0.18;
      hipLX = -0.82;
      kneeLX = 1.18;
      hipRX = 0.74;
      kneeRX = 0.42;
      shLX = -0.55;
      elLX = -1.1;
      shRX = 0.65;
      elRX = -0.35;
      swordRotX = Math.PI * 0.72;
      cloakRotX = 0.96;
    } else if (state === 'airDodge') {
      // Air dash: aerodynamic horizontal mid-air streak with subtle roll
      const p = clamp(mov.dodgeElapsed / 0.28, 0, 1);
      bodyScaleX = 0.88;
      bodyScaleY = 0.94;
      bodyScaleZ = 1.18;
      hipsY = 0.92;
      bodyRotX = 0.48;
      hipsRotZ = Math.sin(p * Math.PI * 2) * 0.36;
      spineRotX = 0.45;
      hipLX = -0.55;
      kneeLX = 1.05;
      hipRX = 0.62;
      kneeRX = 0.35;
      shLX = 0.55;
      shLZ = 0.35;
      elLX = -0.3;
      shRX = 0.78;
      shRZ = -0.25;
      elRX = -0.22;
      swordRotX = Math.PI * 0.82;
      cloakRotX = 1.15;
    } else if (state === 'dashRecover') {
      // Dash deceleration: planted lead-foot braking stance
      hipsY = 0.78;
      spineRotX = 0.24;
      hipLX = -0.5;
      kneeLX = 0.76;
      hipRX = 0.38;
      kneeRX = 0.48;
      shLX = -0.25;
      elLX = -0.75;
      shRX = 0.22;
      elRX = -0.65;
      cloakRotX = 0.42;
    } else if (state === 'specialZ' || state === 'specialX' || state === 'specialC') {
      const sp = player.special;
      const timing = getActiveSpecialTiming(sp);
      const wDur = timing?.windup ?? 0.2;
      const aDur = timing?.activeDuration ?? 0.15;
      const rDur = timing?.recovery ?? 0.25;
      const p =
        sp.phase === 'windup'
          ? clamp(sp.phaseElapsed / wDur, 0, 1) * 0.3
          : sp.phase === 'active'
            ? 0.3 + clamp(sp.phaseElapsed / aDur, 0, 1) * 0.42
            : 0.72 + clamp(sp.phaseElapsed / rDur, 0, 1) * 0.28;

      if (sp.weaponSet === 'bow') {
        let aimPitchRad = 0;
        const aimDir = sp.aimRayDir ?? player.aimRayDir;
        if (aimDir) {
          aimPitchRad = clamp(Math.asin(clamp(aimDir.y, -0.85, 0.85)), -0.68, 0.72);
        } else if (sp.aimTarget3D) {
          const dx = sp.aimTarget3D.x - mov.x;
          const dy = sp.aimTarget3D.y - (mov.y + 1.44);
          const dz = sp.aimTarget3D.z - mov.z;
          aimPitchRad = clamp(Math.atan2(dy, Math.max(0.25, Math.hypot(dx, dz))), -0.68, 0.72);
        }

        if (state === 'specialZ') {
          // Bow Z — Flecha Explosiva: focused crouching ember draw -> snappy blast release
          const release = sp.phase === 'active' || sp.phase === 'recovery';
          hipsY = 0.82;
          spineRotY = release ? 0.58 : 0.86;
          spineRotX = 0.08 - aimPitchRad * 0.45;
          shLX = -1.48 - aimPitchRad * 0.55;
          shLY = release ? 0.55 : 0.72;
          elLX = -0.14;
          shRX = release ? -1.12 - aimPitchRad * 0.48 : -1.4 - aimPitchRad * 0.52;
          shRY = release ? 0.42 : 0.74;
          shRZ = -0.3;
          elRX = release ? -0.35 : -1.92;
        } else if (state === 'specialX') {
          // Bow X — Chuva de Flechas: skyward arc draw pitching bow steeply upward to loose volley
          const wind = sp.phase === 'windup' ? clamp(sp.phaseElapsed / wDur, 0, 1) : 1;
          const release = sp.phase === 'active' || sp.phase === 'recovery';
          hipsY = 0.88;
          spineRotX = -0.24 * wind;
          spineRotY = 0.68;
          headRotX = -0.38 * wind;
          shLX = -2.25;
          shLY = 0.58;
          elLX = -0.12;
          shRX = release ? -1.88 : -2.18;
          shRY = 0.52;
          shRZ = -0.25;
          elRX = release ? -0.45 : -1.85;
        } else {
          // Bow C — Flecha Perfurante: progressive charge torsion -> high-power lance recoil
          const drawF =
            sp.phase === 'charging'
              ? clamp(sp.chargeRatio, 0.25, 1)
              : sp.phase === 'windup'
                ? 1.0
                : 1;
          const release = sp.phase === 'active' || sp.phase === 'recovery';
          const tremble = sp.phase === 'charging' && sp.isFullCharge ? Math.sin(this.playerIdleTime * 48) * 0.018 : 0;
          hipsY = 0.78 - 0.04 * drawF;
          spineRotY = release ? 0.48 : 0.98 * drawF;
          spineRotX = release ? -0.06 : 0.08 - aimPitchRad * 0.45;
          shLX = -1.52 - aimPitchRad * 0.55 + tremble;
          shLY = 0.76 * drawF;
          elLX = -0.1;
          shRX = release ? -0.96 - aimPitchRad * 0.45 : -1.42 - aimPitchRad * 0.52;
          shRY = release ? 0.3 : 0.84 * drawF;
          shRZ = -0.34;
          elRX = release ? -0.24 : -0.6 - 1.48 * drawF + tremble;
        }

        if (mov.speed > 0.35 && mov.isGrounded) {
          const g = mov.distanceTraveled * 2.1 * gaitDir;
          hipLX = Math.sin(g) * 0.36;
          kneeLX = 0.22 + Math.max(0, Math.cos(g)) * 0.35;
          hipRX = -Math.sin(g) * 0.36;
          kneeRX = 0.22 + Math.max(0, -Math.cos(g)) * 0.35;
        } else {
          hipLX = -0.34;
          kneeLX = 0.46;
          hipRX = 0.3;
          kneeRX = 0.32;
        }
      } else if (sp.weaponSet === 'unarmed' && sp.activeUnarmedSpec) {
        const style = sp.activeUnarmedSpec.animationStyle;
        const wind = p < 0.3 ? p / 0.3 : 1 - clamp((p - 0.3) / 0.2, 0, 1);
        const strike = p < 0.3 ? 0 : clamp((p - 0.3) / 0.32, 0, 1);
        const extend = strike * (1 - clamp((p - 0.72) / 0.28, 0, 0.48));
        if (style === 'powerful_hook') {
          // Gancho Poderoso: crouched coil -> explosive rising uppercut
          hipsY = 0.76 + extend * 0.14;
          spineRotX = 0.26 * wind - 0.16 * extend;
          spineRotY = -0.62 * wind + 0.82 * extend;
          shRX = 0.45 * wind - 2.25 * extend;
          shRY = 0.42 * extend;
          shRZ = 0.22 * extend - 0.12;
          elRX = -1.25;
          shLX = -1.04;
          shLY = -0.32;
          elLX = -1.45;
          hipLX = -0.42;
          kneeLX = 0.54;
          hipRX = 0.32;
          kneeRX = 0.36;
        } else if (style === 'spinning_kick') {
          // Chute Giratório: spinning high roundhouse sweep
          const spin = clamp((p - 0.18) / 0.58, 0, 1);
          hipsY = 0.88;
          spineRotX = -0.14 * extend;
          spineRotY = -0.75 + spin * Math.PI * 1.9;
          spineRotZ = 0.32 * extend;
          hipRX = -1.46 * extend;
          hipRZ = 0.72 * extend;
          kneeRX = 0.16;
          ankleRX = 0.34 * extend;
          hipLX = 0.14;
          kneeLX = 0.22;
          shLX = -0.92;
          shLZ = 0.48;
          elLX = -1.1;
          shRX = -0.85;
          shRZ = -0.48;
          elRX = -1.1;
        } else if (style === 'knee_strike') {
          // Joelhada: rapid close-range knee drive
          hipsY = 0.86 + extend * 0.06;
          spineRotX = 0.22 * wind - 0.18 * extend;
          spineRotY = -0.24 * extend;
          hipRX = -1.68 * extend + 0.35 * wind;
          kneeRX = 1.65 * extend + 0.45 * wind;
          ankleRX = 0.42 * extend;
          hipLX = 0.28 * extend;
          kneeLX = 0.24;
          shLX = -1.18;
          shLY = -0.28;
          elLX = -1.38;
          shRX = -1.18;
          shRY = 0.28;
          elRX = -1.38;
        } else if (style === 'charged_punch') {
          // Soco Carregado: coiled focus charge -> shattering forward cross punch
          if (sp.phase === 'charging') {
            const ch = clamp(0.28 + sp.chargeRatio * 0.72, 0.28, 1);
            const tremble = sp.isFullCharge ? Math.sin(this.playerIdleTime * 48) * 0.024 : 0;
            hipsY = 0.8 - ch * 0.06;
            spineRotX = 0.18 * ch;
            spineRotY = -0.74 * ch;
            shRX = 0.52 * ch + tremble;
            shRZ = -0.18;
            elRX = -1.68 * ch;
            shLX = -1.24;
            shLY = -0.24;
            elLX = -0.82;
            hipLX = -0.44;
            kneeLX = 0.56;
            hipRX = 0.36;
            kneeRX = 0.38;
          } else {
            hipsY = 0.8;
            spineRotX = 0.28 * extend;
            spineRotY = -0.52 * wind + 0.86 * extend;
            shRX = 0.48 * wind - 1.62 * extend;
            shRY = 0.16 * extend;
            shRZ = -0.12;
            elRX = -1.48 * wind - 0.06 * extend;
            shLX = -0.78;
            shLZ = 0.26;
            elLX = -1.36;
            hipLX = -0.52 * extend;
            kneeLX = 0.64 * extend;
            hipRX = 0.44 * extend;
            kneeRX = 0.24;
          }
        } else {
          // Investida Corporal: tucked shoulder tackle lunge
          hipsY = 0.76;
          spineRotX = 0.44;
          spineRotY = -0.58 * (p < 0.3 ? 1 : 0.7);
          spineRotZ = 0.18;
          shRX = -0.82;
          shRY = 0.48;
          shRZ = 0.32;
          elRX = -1.56;
          shLX = -0.74;
          shLZ = 0.28;
          elLX = -1.42;
          hipLX = -0.62;
          kneeLX = 0.84;
          hipRX = 0.56;
          kneeRX = 0.36;
        }
        cloakRotX = 0.68;
      } else if (state === 'specialZ') {
        // Z — Corte Relâmpago: explosive crouched iai blitz slash
        const strike = p < 0.3 ? 0 : clamp((p - 0.3) / 0.35, 0, 1);
        hipsY = p < 0.3 ? 0.68 : 0.76 + strike * 0.08;
        spineRotX = p < 0.3 ? 0.48 : 0.36;
        spineRotY = -0.85 + strike * 1.95;
        hipLX = p < 0.3 ? -0.58 : -0.72;
        kneeLX = 0.95;
        hipRX = p < 0.3 ? 0.46 : 0.68;
        kneeRX = 0.45;
        shRX = -1.48;
        shRY = -1.35 + strike * 2.75;
        shRZ = -0.22;
        elRX = p < 0.3 ? -1.1 : -0.12;
        swordRotX = Math.PI * 0.54;
        swordRotZ = 1.25;
        shLX = 0.42;
        elLX = -0.85;
        cloakRotX = 0.85;
      } else if (state === 'specialX') {
        // X — Corte Devastador: deep wide windup torsion -> massive 240-deg cleave
        const coil = p < 0.3 ? p / 0.3 : 1 - clamp((p - 0.3) / 0.25, 0, 1);
        const sweep = p < 0.3 ? -1.45 * coil : -1.45 + 3.05 * clamp((p - 0.3) / 0.48, 0, 1);
        hipsY = 0.78;
        hipLX = -0.45;
        kneeLX = 0.62;
        hipRX = 0.42;
        kneeRX = 0.34;
        spineRotX = 0.28;
        spineRotY = sweep * 0.78;
        spineRotZ = -0.14;
        shRX = -1.35;
        shRY = sweep;
        shRZ = -0.35;
        elRX = -0.15;
        swordRotX = Math.PI * 0.54;
        swordRotZ = 0.92;
        shLX = -0.65;
        shLY = sweep * 0.4;
        elLX = -0.85;
        cloakRotX = 0.62;
      } else {
        // C — Corte de Ruptura: progressive overhead energy gather -> crushing forward pressure slam
        if (sp.phase === 'charging') {
          const ch = clamp(0.28 + sp.chargeRatio * 0.72, 0.28, 1);
          const tremble = sp.isFullCharge ? Math.sin(this.playerIdleTime * 46) * 0.02 : 0;
          hipsY = 0.86 + ch * 0.08;
          hipLX = -0.28;
          kneeLX = 0.38;
          hipRX = 0.24;
          spineRotX = -0.34 * ch;
          spineRotY = -0.26 * ch;
          shRX = -2.65 * ch + tremble;
          shRY = 0;
          shRZ = -0.06;
          elRX = -0.38;
          swordRotX = Math.PI * 0.36;
          swordRotZ = 0;
          shLX = -2.2 * ch;
          elLX = -0.42;
          cloakRotX = 0.08 + ch * 0.12;
        } else {
          const charge = sp.wasReleasedFromCharge ? 1 : p < 0.3 ? p / 0.3 : 0;
          const slam = p < 0.3 ? 0 : clamp((p - 0.3) / 0.34, 0, 1);
          hipsY = p < 0.3 ? 0.9 + charge * 0.08 : 0.88 - slam * 0.16;
          hipLX = p < 0.3 ? -0.25 : -0.58 * slam;
          kneeLX = p < 0.3 ? 0.32 : 0.82 * slam;
          hipRX = p < 0.3 ? 0.22 : 0.52 * slam;
          spineRotX = p < 0.3 ? -0.34 * charge : -0.34 + 0.84 * slam;
          spineRotY = p < 0.3 ? -0.25 * charge : -0.25 + 0.4 * slam;
          shRX = p < 0.3 ? -2.68 * charge : -2.68 + 3.05 * slam;
          shRY = 0;
          shRZ = -0.06;
          elRX = p < 0.3 ? -0.38 : -0.14;
          swordRotX = Math.PI * 0.36 + slam * 0.28;
          swordRotZ = 0;
          shLX = p < 0.3 ? -2.25 * charge : -2.25 + 2.4 * slam;
          elLX = -0.42;
          cloakRotX = p < 0.3 ? 0.08 : 0.72;
        }
      }
    } else if (state === 'bowDraw' || state === 'bowRelease' || state === 'bowRecover') {
      const stepSpec =
        state === 'bowDraw'
          ? getActiveBowComboStep(player.bow)
          : getBowComboStepByIndex(player.bow.lastShotStepIndex);
      const drawP =
        state === 'bowDraw'
          ? clamp(player.bow.chargeRatio, 0.16, 1)
          : state === 'bowRelease'
            ? 1.0
            : 1 - clamp(player.bow.phaseElapsed / Math.max(0.05, stepSpec.recoveryDuration), 0, 1);

      let aimPitchRad = 0;
      const aimDir = player.bow.aimRayDir ?? player.aimRayDir;
      if (aimDir) {
        aimPitchRad = clamp(Math.asin(clamp(aimDir.y, -0.85, 0.85)), -0.68, 0.72);
      } else if (player.aimTarget3D) {
        const dx = player.aimTarget3D.x - mov.x;
        const dy = player.aimTarget3D.y - (mov.y + 1.44);
        const dz = player.aimTarget3D.z - mov.z;
        const h = Math.max(0.25, Math.hypot(dx, dz));
        aimPitchRad = clamp(Math.atan2(dy, h), -0.68, 0.72);
      }

      const stepKind = stepSpec.kind;
      const tremble =
        stepKind === 'charged' && state === 'bowDraw' && player.bow.chargeRatio >= 0.88
          ? Math.sin(this.playerIdleTime * 46) * 0.015
          : 0;

      if (stepKind === 'charged') {
        // Attack 2 — Disparo Carregado: low braced stance, deep draw torsion, heavy recoil
        hipsY = 0.8;
        spineRotY = 0.88 * drawP;
        spineRotX = (state === 'bowRelease' ? -0.06 : 0.08) - aimPitchRad * 0.45;
        headRotX = -aimPitchRad * 0.35;
        shLX = -1.48 - aimPitchRad * 0.55 + tremble;
        shLY = 0.72 * drawP;
        elLX = -0.12;
        if (state === 'bowRelease') {
          shRX = -0.98 - aimPitchRad * 0.46;
          shRY = 0.34;
          elRX = -0.28;
        } else {
          shRX = -1.4 - aimPitchRad * 0.52;
          shRY = 0.28 + drawP * 0.54;
          shRZ = -0.34;
          elRX = -0.45 - drawP * 1.62 + tremble;
        }
      } else if (stepKind === 'multi') {
        // Attack 3 — Disparo Múltiplo: wide canted fan stance with 3 nocked arrows
        hipsY = 0.84;
        spineRotY = 0.64 * drawP;
        spineRotZ = -0.08 * drawP;
        spineRotX = 0.04 - aimPitchRad * 0.45;
        headRotX = -aimPitchRad * 0.35;
        shLX = -1.44 - aimPitchRad * 0.55;
        shLY = 0.58 * drawP;
        shLZ = 0.26;
        elLX = -0.18;
        if (state === 'bowRelease') {
          shRX = -1.12 - aimPitchRad * 0.48;
          shRY = 0.52;
          elRX = -0.38;
        } else {
          shRX = -1.36 - aimPitchRad * 0.52;
          shRY = 0.24 + drawP * 0.46;
          shRZ = -0.38;
          elRX = -0.42 - drawP * 1.44;
        }
      } else {
        // Attack 1 — Disparo Rápido: upright agile pull and crisp release
        hipsY = 0.88;
        spineRotY = 0.62 * drawP;
        spineRotX = 0.03 - aimPitchRad * 0.45;
        headRotX = -aimPitchRad * 0.35;
        shLX = -1.46 - aimPitchRad * 0.55;
        shLY = 0.56 * drawP;
        elLX = -0.15;
        if (state === 'bowRelease') {
          shRX = -1.18 - aimPitchRad * 0.5;
          shRY = 0.45;
          elRX = -0.46;
        } else {
          shRX = -1.38 - aimPitchRad * 0.52;
          shRY = 0.22 + drawP * 0.42;
          shRZ = -0.3;
          elRX = -0.4 - drawP * 1.32;
        }
      }

      if (!mov.isGrounded) {
        hipLX = -0.44;
        kneeLX = 0.76;
        hipRX = 0.22;
        kneeRX = 0.34;
      } else if (mov.speed > 0.35) {
        const g = mov.distanceTraveled * 2.2 * gaitDir;
        const fwdFactor = isStrafing ? 0.48 : 1.0;
        hipLX = Math.sin(g) * 0.42 * fwdFactor;
        kneeLX = 0.2 + Math.max(0, Math.cos(g)) * 0.38;
        hipRX = -Math.sin(g) * 0.42 * fwdFactor;
        kneeRX = 0.2 + Math.max(0, -Math.cos(g)) * 0.38;
        if (Math.abs(rightRatio) > 0.22) {
          hipLZ = -Math.sin(g) * 0.22 * Math.sign(rightRatio);
          hipRZ = Math.sin(g) * 0.22 * Math.sign(rightRatio);
        }
      } else {
        hipLX = stepKind === 'charged' ? -0.34 : -0.28;
        kneeLX = stepKind === 'charged' ? 0.44 : 0.36;
        hipRX = stepKind === 'charged' ? 0.3 : 0.26;
        kneeRX = stepKind === 'charged' ? 0.34 : 0.28;
      }
    } else if (
      state === 'attack1' ||
      state === 'attack2' ||
      state === 'attack3' ||
      state === 'attack4' ||
      state === 'attack5' ||
      state === 'airAttack' ||
      state === 'counterAttack'
    ) {
      const sw = player.sword;
      const effectiveWeapon = getEffectiveCombatWeaponDefinition(player.inventory);
      const activeStep = getActiveComboStep(
        sw,
        effectiveWeapon?.meleeCombo ?? SWORD_COMBO_STEPS,
      );
      const step = activeStep.step;
      const windupDur = activeStep.windup;
      const activeDur = activeStep.activeDuration;
      const recDur = activeStep.recovery;
      const p =
        sw.phase === 'windup'
          ? clamp(sw.phaseElapsed / windupDur, 0, 1) * 0.3
          : sw.phase === 'active'
            ? 0.3 + clamp(sw.phaseElapsed / activeDur, 0, 1) * 0.45
            : 0.75 + clamp(sw.phaseElapsed / recDur, 0, 1) * 0.25;

      const movingInRecovery = sw.phase === 'recovery' && mov.speed > 0.35;
      if (movingInRecovery && state !== 'airAttack') {
        const gaitPhase = mov.distanceTraveled * 2.35 * gaitDir;
        const stride = Math.sin(gaitPhase);
        const liftL = Math.max(0, Math.cos(gaitPhase));
        const liftR = Math.max(0, -Math.cos(gaitPhase));
        const fwdScale = isStrafing ? 0.5 : 1.0;
        hipsY = 0.86 + Math.abs(Math.cos(gaitPhase)) * 0.04;
        hipLX = stride * 0.52 * fwdScale;
        kneeLX = 0.14 + liftL * 0.55;
        hipRX = -stride * 0.52 * fwdScale;
        kneeRX = 0.14 + liftR * 0.55;
        if (isStrafing) {
          hipLZ = -stride * 0.2 * Math.sign(rightRatio);
          hipRZ = stride * 0.2 * Math.sign(rightRatio);
        }
      } else {
        hipsY = 0.84;
        hipLX = -0.32;
        kneeLX = 0.4;
        hipRX = 0.28;
        kneeRX = 0.24;
      }

      if (!showSword) {
        // Unarmed martial combo (steps 1-5) + aerial descending kick + defensive counter-attack
        const coil = p < 0.3 ? p / 0.3 : 1 - clamp((p - 0.3) / 0.2, 0, 1);
        const strike = p < 0.3 ? 0 : clamp((p - 0.3) / 0.32, 0, 1);
        const extend = strike * (1 - clamp((p - 0.72) / 0.28, 0, 0.48));
        if (state === 'airAttack') {
          // Chute Descendente aéreo
          bodyRotX = 0.28 * extend;
          hipsY = 0.94;
          spineRotX = -0.18 * extend;
          spineRotY = -0.28 * extend;
          hipRX = -1.52 * extend + 0.35 * coil;
          kneeRX = 0.14 + 0.9 * coil;
          ankleRX = 0.38 * extend;
          hipLX = -0.68;
          kneeLX = 1.18;
          ankleLX = -0.25;
          shLX = -0.96;
          shLZ = 0.44;
          elLX = -1.1;
          shRX = -0.78;
          shRZ = -0.44;
          elRX = -1.1;
        } else if (state === 'counterAttack') {
          // Contra-Ataque Corporal: fast counter-palm / cross lunge
          hipsY = 0.81;
          spineRotX = 0.24 * extend;
          spineRotY = -0.46 * coil + 0.72 * extend;
          shRX = -0.52 * coil - 1.58 * extend;
          shRY = 0.22 * extend;
          shRZ = -0.1;
          elRX = -1.45 * coil - 0.06 * extend;
          shLX = -0.98;
          shLY = -0.34;
          shLZ = 0.18;
          elLX = -1.42;
          hipLX = -0.46 * extend;
          kneeLX = 0.58 * extend;
          hipRX = 0.38 * extend;
        } else if (step === 1) {
          spineRotX = 0.16;
          spineRotY = -0.34 * coil + 0.56 * extend;
          shRX = -0.75 * coil - 1.52 * extend;
          shRY = 0.16 * extend;
          shRZ = -0.14;
          elRX = -1.52 * coil - 0.08 * extend;
          shLX = -0.92;
          shLY = -0.25;
          shLZ = 0.16;
          elLX = -1.46;
        } else if (step === 2) {
          spineRotX = 0.18;
          spineRotY = 0.36 * coil - 0.62 * extend;
          shLX = -0.78 * coil - 1.54 * extend;
          shLY = -0.16 * coil - 0.18 * extend;
          shLZ = 0.18 * extend + 0.14;
          elLX = -1.48 * coil - 0.08 * extend;
          shRX = -0.94;
          shRY = 0.24;
          shRZ = -0.16;
          elRX = -1.46;
        } else if (step === 3) {
          // Step 3: Chute Frontal ("Chute")
          if (!movingInRecovery) {
            hipsY = 0.86;
            hipLX = 0.16 * extend - 0.15 * coil;
            kneeLX = 0.14 * extend + 0.25 * coil;
            ankleLX = -0.18 * extend;
            hipRX = 0.38 * coil - 1.54 * extend;
            kneeRX = 1.18 * coil + 0.16 * extend;
            ankleRX = 0.34 * extend;
          }
          spineRotX = 0.08 * coil - 0.18 * extend;
          spineRotY = -0.32 * coil - 0.44 * extend;
          spineRotZ = 0.14 * extend;
          shLX = -1.06;
          shLY = -0.24;
          shLZ = 0.28;
          elLX = -1.48;
          shRX = -0.84;
          shRY = 0.22;
          shRZ = -0.28;
          elRX = -1.36;
        } else if (step === 4) {
          // Step 4: Cotovelada / Gancho curto ascendente
          hipsY = 0.82;
          spineRotX = 0.2 * extend;
          spineRotY = -0.42 * coil + 0.76 * extend;
          shRX = -0.55 * coil - 1.36 * extend;
          shRY = 0.72 * extend;
          shRZ = 0.32 * extend;
          elRX = -1.56;
          shLX = -1.02;
          shLY = -0.28;
          shLZ = 0.16;
          elLX = -1.48;
        } else {
          // Step 5: Chute Lateral Finalizador
          if (!movingInRecovery) {
            hipsY = 0.85;
            hipLX = 0.12 * extend;
            kneeLX = 0.22;
            hipRX = 0.24 * coil - 1.18 * extend;
            hipRZ = 0.98 * extend;
            kneeRX = 1.05 * coil + 0.14 * extend;
            ankleRX = 0.32 * extend;
          }
          spineRotX = -0.12 * extend;
          spineRotY = -0.95 * extend + 0.25 * coil;
          spineRotZ = 0.42 * extend;
          shLX = -0.94;
          shLZ = 0.38;
          elLX = -1.28;
          shRX = -0.82;
          shRZ = -0.38;
          elRX = -1.28;
        }
      } else if (step === 1) {
        // Ataque 1: Corte horizontal rápido (lâmina nivelada horizontalmente)
        const swing = p < 0.3 ? -p / 0.3 : (p - 0.3) / 0.7;
        const arc = p < 0.3 ? -1.25 * (p / 0.3) : -1.25 + 2.65 * clamp(swing, 0, 1);
        spineRotX = 0.18;
        spineRotY = arc * 0.7;
        shRX = -1.42;
        shRY = arc * 0.95;
        shRZ = -0.28;
        elRX = -0.18;
        swordRotX = Math.PI * 0.52;
        swordRotZ = 1.18;
        shLX = 0.32;
        elLX = -0.7;
      } else if (step === 2) {
        // Ataque 2: Corte diagonal amplo (ombro esquerdo alto para baixo-direito)
        const arc = p < 0.3 ? 1.35 * (p / 0.3) : 1.35 - 2.75 * clamp((p - 0.3) / 0.7, 0, 1);
        spineRotX = 0.28;
        spineRotY = arc * 0.75;
        spineRotZ = -0.18;
        shRX = -1.15;
        shRY = arc * 0.95;
        shRZ = -0.62;
        elRX = -0.22;
        swordRotX = Math.PI * 0.54;
        swordRotZ = -0.58;
        shLX = -0.45;
        elLX = -0.65;
      } else {
        // Ataque 3: Estocada linear penetrante à frente!
        const coil = p < 0.3 ? p / 0.3 : 1 - clamp((p - 0.3) / 0.2, 0, 1);
        const thrust = p < 0.3 ? 0 : clamp((p - 0.3) / 0.3, 0, 1);
        const extend = thrust * (1 - clamp((p - 0.72) / 0.28, 0, 0.45));
        if (!movingInRecovery) {
          hipsY = 0.82;
          hipLX = -0.48 * extend;
          kneeLX = 0.55 * extend;
          hipRX = 0.42 * extend;
        }
        spineRotX = 0.32 * extend - 0.1 * coil;
        spineRotY = -0.45 * coil + 0.35 * extend;
        shRX = -0.45 * coil - 1.48 * extend;
        shRY = -0.15 * extend;
        shRZ = -0.05;
        elRX = -1.25 * coil - 0.06 * extend;
        swordRotX = Math.PI * 0.48 + extend * 0.08;
        swordRotZ = 0;
        shLX = -0.35 * extend + 0.3;
        elLX = -0.8;
      }
      cloakRotX = 0.44;
    } else if (state === 'toolWork') {
      const p = clamp(1 - player.toolWorkTimer / Math.max(0.1, player.toolWorkDuration), 0, 1);
      if (player.toolWorkKind === 'tamp') {
        const lift = p < 0.35 ? p / 0.35 : 1 - (p - 0.35) / 0.65;
        hipsY = 0.85 - (1 - lift) * 0.05;
        spineRotX = 0.12 + (1 - lift) * 0.22;
        shRX = -0.85 - lift * 0.95;
        shRY = 0.14;
        shRZ = -0.15;
        elRX = -0.78 + (1 - lift) * 0.35;
        shLX = -0.72 - lift * 0.65;
        shLY = -0.22;
        elLX = -0.82;
      } else if (player.toolWorkKind === 'throw') {
        const wind = p < 0.3 ? p / 0.3 : 1 - (p - 0.3) / 0.7;
        hipsY = 0.88;
        spineRotX = p < 0.3 ? -0.18 * wind : 0.28 * (1 - wind);
        spineRotY = p < 0.3 ? -0.45 * wind : 0.38 * (1 - wind);
        shRX = p < 0.3 ? -2.25 * wind : -0.45;
        shRY = 0.1;
        shRZ = -0.22;
        elRX = p < 0.3 ? -0.45 : -0.18;
        shLX = 0.22;
        elLX = -0.65;
      } else if (player.toolWorkKind === 'chop') {
        // Diagonal two-step lumberjack cleave (windup right-back -> powerful cross-chop forward)
        const wind = p < 0.34 ? p / 0.34 : 1;
        const strike = p < 0.34 ? 0 : clamp((p - 0.34) / 0.42, 0, 1);
        const recov = p < 0.76 ? 0 : clamp((p - 0.76) / 0.24, 0, 1);
        const follow = strike * (1 - recov * 0.45);
        hipsY = 0.85 - follow * 0.05;
        spineRotX = -0.14 * wind + 0.34 * follow;
        spineRotY = -0.52 * wind + 0.88 * follow;
        shRX = -1.35 * wind + 1.15 * follow;
        shRY = -0.45 * wind + 0.95 * follow;
        shRZ = -0.58 * wind + 0.42 * follow;
        elRX = -0.52 + 0.24 * follow;
        shLX = -0.55 - 0.25 * follow;
        shLY = -0.25 + 0.35 * follow;
        elLX = -0.78;
      } else {
        // Overhead-to-forward dig/mine arc
        const arc = p < 0.32 ? -p / 0.32 : -1 + 2.35 * clamp((p - 0.32) / 0.68, 0, 1);
        hipsY = 0.84;
        spineRotX = 0.16 + Math.max(0, arc) * 0.22;
        spineRotY = -0.22 + arc * 0.32;
        shRX = -1.65 + arc * 1.15;
        shRY = -0.18 + arc * 0.24;
        shRZ = -0.25;
        elRX = -0.35;
        shLX = -0.42;
        elLX = -0.72;
      }
      if (mov.speed > 0.35) {
        const g = mov.distanceTraveled * 2.2 * gaitDir;
        hipLX = Math.sin(g) * 0.42;
        kneeLX = 0.18 + Math.max(0, Math.cos(g)) * 0.42;
        hipRX = -Math.sin(g) * 0.42;
        kneeRX = 0.18 + Math.max(0, -Math.cos(g)) * 0.42;
      } else {
        hipLX = -0.28;
        kneeLX = 0.38;
        hipRX = 0.24;
        kneeRX = 0.28;
      }
      cloakRotX = 0.35;
    } else if (state === 'hurt') {
      spineRotX = -0.32;
      headRotX = -0.25;
      shLX = -0.3;
      shLZ = 0.55;
      shRX = -0.3;
      shRZ = -0.55;
      hipsY = 0.85;
    } else if (state === 'death') {
      const p = clamp(player.deathTimer / 0.75, 0, 1);
      const deathTargetY = 0.22 * (rig.baseHipsY / 0.9);
      hipsY = expDamp(rig.hips.position.y, deathTargetY, 8, dt);
      bodyRotX = -p * (Math.PI * 0.48);
      spineRotX = 0.2;
      shLZ = 0.7 * p;
      shRZ = -0.7 * p;
    }

    const blend =
      state === 'dodge' || state === 'airDodge'
        ? 30
        : state.startsWith('special') ||
            state.startsWith('attack') ||
            state === 'airAttack' ||
            state === 'counterAttack' ||
            state === 'defend' ||
            state === 'toolWork'
          ? 28
          : 16;
    const hipsScaleRatio = rig.baseHipsY / 0.9;
    const targetHipsY = state === 'death' ? hipsY : hipsY * hipsScaleRatio;
    const shZSign = rig.modelSource === 'mfs' ? -1 : 1;

    rig.bodyPivot.rotation.x = expDamp(rig.bodyPivot.rotation.x, bodyRotX, blend, dt);
    rig.bodyPivot.scale.x = expDamp(
      rig.bodyPivot.scale.x,
      bodyScaleX * rig.bodyScale.proportionScale,
      18,
      dt,
    );
    rig.bodyPivot.scale.y = expDamp(
      rig.bodyPivot.scale.y,
      bodyScaleY * rig.bodyScale.heightScale,
      18,
      dt,
    );
    rig.bodyPivot.scale.z = expDamp(
      rig.bodyPivot.scale.z,
      bodyScaleZ * rig.bodyScale.proportionScale,
      18,
      dt,
    );

    rig.hips.position.y = expDamp(rig.hips.position.y, targetHipsY, blend, dt);
    rig.hips.rotation.x = expDamp(rig.hips.rotation.x, hipsRotX, 24, dt);
    rig.hips.rotation.z = expDamp(rig.hips.rotation.z, hipsRotZ, 24, dt);
    rig.spine.rotation.x = expDamp(rig.spine.rotation.x, spineRotX, blend, dt);
    rig.spine.rotation.y = expDamp(rig.spine.rotation.y, spineRotY, blend, dt);
    rig.spine.rotation.z = expDamp(rig.spine.rotation.z, spineRotZ, blend, dt);
    rig.headGroup.rotation.x = expDamp(rig.headGroup.rotation.x, headRotX, blend, dt);
    rig.cloak.rotation.x = expDamp(rig.cloak.rotation.x, cloakRotX, 12, dt);

    rig.shoulderL.rotation.x = expDamp(rig.shoulderL.rotation.x, shLX, blend, dt);
    rig.shoulderL.rotation.y = expDamp(rig.shoulderL.rotation.y, shLY, blend, dt);
    rig.shoulderL.rotation.z = expDamp(rig.shoulderL.rotation.z, shLZ * shZSign, blend, dt);
    rig.elbowL.rotation.x = expDamp(rig.elbowL.rotation.x, elLX, blend, dt);

    rig.shoulderR.rotation.x = expDamp(rig.shoulderR.rotation.x, shRX, blend, dt);
    rig.shoulderR.rotation.y = expDamp(rig.shoulderR.rotation.y, shRY, blend, dt);
    rig.shoulderR.rotation.z = expDamp(rig.shoulderR.rotation.z, shRZ * shZSign, blend, dt);
    rig.elbowR.rotation.x = expDamp(rig.elbowR.rotation.x, elRX, blend, dt);
    rig.swordPivot.rotation.x = expDamp(rig.swordPivot.rotation.x, swordRotX, blend, dt);
    rig.swordPivot.rotation.z = expDamp(rig.swordPivot.rotation.z, swordRotZ, blend, dt);

    rig.hipL.rotation.x = expDamp(rig.hipL.rotation.x, hipLX, blend, dt);
    rig.hipL.rotation.z = expDamp(rig.hipL.rotation.z, hipLZ, blend, dt);
    rig.kneeL.rotation.x = expDamp(rig.kneeL.rotation.x, kneeLX, blend, dt);
    rig.ankleL.rotation.x = expDamp(rig.ankleL.rotation.x, ankleLX, blend, dt);
    rig.hipR.rotation.x = expDamp(rig.hipR.rotation.x, hipRX, blend, dt);
    rig.hipR.rotation.z = expDamp(rig.hipR.rotation.z, hipRZ, blend, dt);
    rig.kneeR.rotation.x = expDamp(rig.kneeR.rotation.x, kneeRX, blend, dt);
    rig.ankleR.rotation.x = expDamp(rig.ankleR.rotation.x, ankleRX, blend, dt);
  }

  public updateEnemyRig(rig: EnemyRig, enemy: SentinelEnemy, dt: number): void {
    this.enemyIdleTime += dt;
    rig.root.position.set(enemy.x, enemy.y, enemy.z);
    rig.root.rotation.set(0, enemy.yaw, 0);

    const flash = enemy.hitFlashTimer > 0 ? 0.75 : 0;
    if (flash > 0) {
      for (let i = 0; i < rig.hitFlashMaterials.length; i++) {
        const mat = rig.hitFlashMaterials[i];
        mat.emissive.copy(_flashColor);
        mat.emissiveIntensity = flash;
      }
      this.flashingRigs.add(rig);
    } else if (this.flashingRigs.has(rig)) {
      for (let i = 0; i < rig.hitFlashMaterials.length; i++) {
        const mat = rig.hitFlashMaterials[i];
        mat.emissive.copy(rig.baseEmissives[i]);
        mat.emissiveIntensity = 0;
      }
      this.flashingRigs.delete(rig);
    }

    rig.hitProxy.visible = enemy.state !== 'death';

    if (enemy.isPracticeDummy) {
      if (
        enemy.state === 'idle' &&
        enemy.flinchTimer <= 0 &&
        flash === 0 &&
        rig.root.userData._settledPose === true
      ) {
        return;
      }

      let dRotX = 0;
      let dRotY = 0;
      let dY = 0;
      if (enemy.state === 'death') {
        const p = enemy.deathProgress;
        dY = -p * 0.55;
        dRotX = -p * (Math.PI * 0.45);
        rig.root.userData._settledPose = false;
      } else if (enemy.flinchTimer > 0) {
        const f = clamp(enemy.flinchTimer / Math.max(0.05, enemy.flinchDuration), 0, 1);
        dRotX = -Math.sin(f * Math.PI) * 0.28;
        dRotY = Math.sin(f * Math.PI * 2) * 0.16;
        rig.root.userData._settledPose = false;
      } else {
        rig.root.userData._settledPose = false;
      }

      rig.bodyPivot.position.y = expDamp(rig.bodyPivot.position.y, dY, 18, dt);
      rig.bodyPivot.rotation.x = expDamp(rig.bodyPivot.rotation.x, dRotX, 18, dt);
      rig.torso.rotation.y = expDamp(rig.torso.rotation.y, dRotY, 18, dt);

      if (
        enemy.state === 'idle' &&
        enemy.flinchTimer <= 0 &&
        flash === 0 &&
        Math.abs(rig.bodyPivot.position.y) < 0.001 &&
        Math.abs(rig.bodyPivot.rotation.x) < 0.001 &&
        Math.abs(rig.torso.rotation.y) < 0.001
      ) {
        rig.bodyPivot.position.y = 0;
        rig.bodyPivot.rotation.x = 0;
        rig.torso.rotation.y = 0;
        rig.root.userData._settledPose = true;
      }
      return;
    }

    const isHeavy = enemy.attackType === 'heavy';
    if (enemy.state === 'windup') {
      const pulse = 0.45 + 0.35 * Math.sin(this.enemyIdleTime * (isHeavy ? 26 : 18));
      rig.telegraphMat.color.setHex(isHeavy ? 0xff2e1a : 0xf59e0b);
      rig.telegraphMat.opacity = pulse;
      rig.telegraphRing.scale.setScalar(isHeavy ? 1.24 : 0.96);
      rig.eyeSlitMat.emissiveIntensity = isHeavy ? 3.8 : 2.8;
    } else if (enemy.state === 'attack') {
      rig.telegraphMat.opacity = 0.68;
      rig.eyeSlitMat.emissiveIntensity = 2.8;
    } else {
      rig.telegraphMat.opacity = expDamp(rig.telegraphMat.opacity, 0, 14, dt);
      rig.eyeSlitMat.emissiveIntensity = enemy.state === 'death' ? 0.1 : 1.6;
    }

    let hipsY = 1.0;
    let bodyRotX = 0;
    let torsoRotX = 0.14;
    let torsoRotY = 0;
    let shLX = 0.1;
    let shLZ = 0.18;
    let elLX = -0.4;
    let shRX = -0.2;
    let shRY = 0;
    let shRZ = -0.18;
    let elRX = -0.55;
    let hipLX = 0;
    let kneeLX = 0.1;
    let hipRX = 0;
    let kneeRX = 0.1;

    if (enemy.state === 'idle') {
      const breath = Math.sin(this.enemyIdleTime * 1.9);
      hipsY = 1.0 + breath * 0.02;
      torsoRotX = 0.14 + breath * 0.03;
      shRX = -0.22 - breath * 0.04;
    } else if (enemy.state === 'chase' || enemy.state === 'strafe') {
      const gait = enemy.distanceTraveled * 1.9;
      const s = Math.sin(gait);
      const isStrafe = enemy.state === 'strafe';
      hipsY = 0.98 + Math.abs(Math.cos(gait)) * 0.05;
      torsoRotX = isStrafe ? 0.18 : 0.24;
      torsoRotY = isStrafe ? enemy.strafeDir * 0.25 : -s * 0.12;
      hipLX = s * 0.54;
      kneeLX = 0.15 + Math.max(0, Math.cos(gait)) * 0.5;
      hipRX = -s * 0.54;
      kneeRX = 0.15 + Math.max(0, -Math.cos(gait)) * 0.5;
      shLX = isStrafe ? -0.45 : -s * 0.45;
      shRX = isStrafe ? -0.55 : s * 0.35 - 0.25;
    } else if (enemy.state === 'retreat') {
      hipsY = 0.92;
      torsoRotX = -0.12;
      shLX = -0.6;
      shRX = -0.4;
      hipLX = -0.35;
      kneeLX = 0.45;
      hipRX = 0.25;
      kneeRX = 0.3;
    } else if (enemy.state === 'windup') {
      const spec = SENTINEL_ATTACKS[enemy.attackType];
      const p = clamp(1 - enemy.stateTimer / spec.windupDuration, 0, 1);
      if (isHeavy) {
        // Heavy overhead telegraph: draw cleaver towering above head
        hipsY = 0.98 + p * 0.12;
        torsoRotX = 0.05 - p * 0.42;
        torsoRotY = -0.35 * p;
        shRX = -2.65 * p;
        shRZ = -0.4 * p;
        elRX = -0.12;
        shLX = -0.65 * p;
      } else {
        // Quick attack telegraph: crisp horizontal side-draw
        hipsY = 0.94;
        torsoRotX = 0.22;
        torsoRotY = -0.65 * p;
        shRX = -1.05 * p;
        shRY = -1.25 * p;
        shRZ = -0.55;
        elRX = -0.35;
      }
      hipLX = -0.25;
      kneeLX = 0.32;
    } else if (enemy.state === 'attack') {
      const spec = SENTINEL_ATTACKS[enemy.attackType];
      const p = clamp(1 - enemy.stateTimer / spec.activeDuration, 0, 1);
      hipsY = 0.88;
      if (isHeavy) {
        torsoRotX = -0.25 + p * 0.78;
        torsoRotY = -0.3 + p * 0.85;
        shRX = -2.1 + p * 2.55;
      } else {
        torsoRotX = 0.24;
        torsoRotY = -0.65 + p * 1.45;
        shRX = -1.15;
        shRY = -1.15 + p * 2.35;
      }
      elRX = -0.2;
      hipLX = -0.35;
      kneeLX = 0.45;
    } else if (enemy.state === 'recover') {
      torsoRotX = 0.35;
      shRX = 0.35;
      elRX = -0.45;
      hipsY = 0.94;
    } else if (enemy.state === 'hurt') {
      torsoRotX = -0.34;
      shLZ = 0.55;
      shRZ = -0.55;
      hipsY = 0.93;
    } else if (enemy.state === 'death') {
      const p = enemy.deathProgress;
      hipsY = 1.0 - p * 0.78;
      bodyRotX = -p * (Math.PI * 0.48);
      shLZ = 0.85 * p;
      shRZ = -0.85 * p;
      rig.contactShadow.scale.setScalar(1 + p * 0.35);
    }

    // Subtle non-stagger physical recoil tilt when struck without breaking hyperarmor/poise
    if (enemy.flinchTimer > 0 && enemy.state !== 'hurt' && enemy.state !== 'death') {
      const flinchFrac = clamp(enemy.flinchTimer / Math.max(0.05, enemy.flinchDuration), 0, 1);
      torsoRotX -= 0.24 * flinchFrac;
      torsoRotY += 0.14 * flinchFrac;
    }

    const blend = enemy.state === 'attack' ? 28 : 14;
    rig.bodyPivot.rotation.x = expDamp(rig.bodyPivot.rotation.x, bodyRotX, 10, dt);
    rig.hips.position.y = expDamp(rig.hips.position.y, hipsY, blend, dt);
    rig.torso.rotation.x = expDamp(rig.torso.rotation.x, torsoRotX, blend, dt);
    rig.torso.rotation.y = expDamp(rig.torso.rotation.y, torsoRotY, blend, dt);

    rig.shoulderL.rotation.x = expDamp(rig.shoulderL.rotation.x, shLX, blend, dt);
    rig.shoulderL.rotation.z = expDamp(rig.shoulderL.rotation.z, shLZ, blend, dt);
    rig.elbowL.rotation.x = expDamp(rig.elbowL.rotation.x, elLX, blend, dt);

    rig.shoulderR.rotation.x = expDamp(rig.shoulderR.rotation.x, shRX, blend, dt);
    rig.shoulderR.rotation.y = expDamp(rig.shoulderR.rotation.y, shRY, blend, dt);
    rig.shoulderR.rotation.z = expDamp(rig.shoulderR.rotation.z, shRZ, blend, dt);
    rig.elbowR.rotation.x = expDamp(rig.elbowR.rotation.x, elRX, blend, dt);

    rig.hipL.rotation.x = expDamp(rig.hipL.rotation.x, hipLX, blend, dt);
    rig.kneeL.rotation.x = expDamp(rig.kneeL.rotation.x, kneeLX, blend, dt);
    rig.hipR.rotation.x = expDamp(rig.hipR.rotation.x, hipRX, blend, dt);
    rig.kneeR.rotation.x = expDamp(rig.kneeR.rotation.x, kneeRX, blend, dt);
  }

  public dispose(): void {
    this.slashMesh.geometry.dispose();
    this.slashMat.dispose();
    this.thrustMesh.geometry.dispose();
    this.thrustMat.dispose();
    this.dashTrailGroup.children.forEach((child) => {
      if ((child as THREE.Mesh).geometry) (child as THREE.Mesh).geometry.dispose();
    });
    this.dashTrailMat.dispose();
    this.lightningFlashMesh.geometry.dispose();
    this.lightningFlashMat.dispose();
    this.cleaveArcMesh.geometry.dispose();
    this.cleaveArcMat.dispose();
    this.ruptureWaveMesh.geometry.dispose();
    this.ruptureWaveMat.dispose();
    this.explosionSphereMesh.geometry.dispose();
    this.explosionSphereMat.dispose();
    this.explosionRingMesh.geometry.dispose();
    this.explosionRingMat.dispose();
    this.piercingStreakMesh.geometry.dispose();
    this.piercingStreakMat.dispose();
    this.rainZonePool.forEach((slot) => {
      slot.outerRing.geometry.dispose();
      slot.innerDisc.geometry.dispose();
      slot.outerMat.dispose();
      slot.innerMat.dispose();
    });
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.arrowGeos.forEach((g) => g.dispose());
    this.arrowMats.forEach((m) => m.dispose());
  }
}
