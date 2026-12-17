#!/usr/bin/env node
/**
 * Generates authentic MYTHFORGE_MFS v1.4.0 articulated 3D voxel creature models
 * for all living species in MYTHFORGE FRONTIER and updates asset-catalog.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT_DIR = process.cwd();

function makeMat(id, name, roughness = 0.78, metalness = 0.04, opts = {}) {
  return {
    id,
    name,
    roughness,
    metalness,
    opacity: opts.opacity ?? 1,
    emissive: opts.emissive ?? '#000000',
    emissiveIntensity: opts.emissiveIntensity ?? 0,
  };
}

class CreatureMfsBuilder {
  constructor(spec) {
    this.spec = spec;
    this.voxels = [];
    this.groups = [];
    this.joints = [];
    this.materials = new Map();
    this.anchors = [];
    this.colliders = [];
    this._idx = 0;
  }

  addMaterial(mat) {
    this.materials.set(mat.id, mat);
    return this;
  }

  addJoint({
    id,
    name,
    parentJointId = null,
    componentId,
    role,
    pivot,
    enabledAxes = { x: true, y: true, z: true },
    rotationLimits = { x: { min: -75, max: 75 }, y: { min: -60, max: 60 }, z: { min: -45, max: 45 } },
  }) {
    const cid = componentId ?? id;
    const grpId = `grp_${cid}`;
    this.groups.push({
      id: grpId,
      name,
      parentId: parentJointId ? `grp_${parentJointId}` : null,
      visible: true,
      locked: false,
      role: role ?? id,
      jointComponentId: cid,
    });
    this.joints.push({
      id,
      name,
      parentJointId,
      componentId: cid,
      pivot,
      orientation: { x: 0, y: 0, z: 0 },
      enabledAxes,
      rotationLimits,
    });
    return cid;
  }

  box(componentId, x, y, z, w, h, d, color, materialId = 'mat_fur') {
    this.voxels.push({
      id: `vox_${this.spec.visualId}_${++this._idx}`,
      x,
      y,
      z,
      w,
      h,
      d,
      color,
      materialId,
      groupId: `grp_${componentId}`,
      layerId: 'layer_main',
      jointComponentId: componentId,
    });
    return this;
  }

  addAnchor(id, kind, label, position, parentComponentId) {
    this.anchors.push({
      id,
      kind,
      label,
      position,
      rotation: { x: 0, y: 0, z: 0 },
      direction: { x: 0, y: 0, z: 1 },
      parentComponentId,
    });
  }

  addCollider(id, shape, center, size) {
    this.colliders.push({ id, shape, center, size });
  }

  toDocument() {
    const rootJointId = this.joints[0]?.id ?? null;
    return {
      format: 'MYTHFORGE_MFS',
      version: '1.4.0',
      projectId: `mfs-creature-${this.spec.speciesId}`,
      projectName: this.spec.name,
      assetType: 'creature',
      voxelUnit: 1,
      spatialUnit: {
        baseUnitCm: this.spec.baseUnitCm ?? 6.5,
        label: `${this.spec.baseUnitCm ?? 6.5} cm`,
      },
      createdAt: '2026-12-16T00:00:00.000Z',
      updatedAt: '2026-12-16T00:00:00.000Z',
      transform: {
        origin: { x: 0, y: 0, z: 0 },
        pivot: { x: 0, y: 0, z: 0 },
        orientation: { x: 0, y: 0, z: 0 },
        scale: 1,
      },
      voxels: this.voxels,
      metadata: {
        targetGame: 'MYTHFORGE FRONTIER',
        symmetryX: true,
        materials: Array.from(this.materials.values()),
        layers: [{ id: 'layer_main', name: 'Principal', visible: true, locked: false }],
        groups: this.groups,
        joints: this.joints,
        skeleton: {
          rootJointId,
          joints: this.joints,
        },
        anchors: this.anchors,
        colliders: this.colliders,
        animations: [
          { id: 'idle', name: 'Idle', loop: true },
          { id: 'walk', name: 'Walk', loop: true },
          { id: 'run', name: 'Run', loop: true },
          { id: 'forage', name: 'Forage', loop: true },
          { id: 'rest', name: 'Rest', loop: true },
        ],
        categoryData: {
          speciesId: this.spec.speciesId,
          rigProfile: this.spec.rigProfile,
          domain: this.spec.domain,
          prepareJoints: true,
        },
      },
    };
  }
}

function buildDeerSpec() {
  const b = new CreatureMfsBuilder({
    speciesId: 'meadow_stag',
    name: 'Cervo dos Prados',
    visualId: 'cervo',
    subcategory: 'herbivores',
    relPath: 'creatures/herbivores/deer/cervo.mfs',
    baseUnitCm: 6.5,
    targetHeightMeters: 1.56,
    rigProfile: 'quadruped_cervid_v1',
    domain: 'terrestrial',
  });
  b.addMaterial(makeMat('mat_fur', 'Pelagem Cervo', 0.82, 0.03));
  b.addMaterial(makeMat('mat_belly', 'Ventre Claro', 0.84, 0.02));
  b.addMaterial(makeMat('mat_keratin', 'Cascos e Galhada', 0.58, 0.08));
  b.addMaterial(makeMat('mat_eyes', 'Olhos', 0.22, 0.12));

  b.addJoint({ id: 'pelvis', name: 'Pelve', parentJointId: null, role: 'pelvis', pivot: { x: 0, y: 11, z: -4 } });
  b.addJoint({ id: 'torso', name: 'Tronco', parentJointId: 'pelvis', role: 'torso', pivot: { x: 0, y: 12, z: 0 } });
  b.addJoint({ id: 'neck', name: 'Pescoço', parentJointId: 'torso', role: 'neck', pivot: { x: 0, y: 13, z: 4 } });
  b.addJoint({ id: 'head', name: 'Cabeça', parentJointId: 'neck', role: 'head', pivot: { x: 0, y: 18, z: 7 } });
  b.addJoint({ id: 'jaw', name: 'Mandíbula', parentJointId: 'head', role: 'jaw', pivot: { x: 0, y: 18, z: 9 } });
  b.addJoint({ id: 'ear_l', name: 'Orelha Esq', parentJointId: 'head', role: 'ear_l', pivot: { x: -2, y: 21, z: 6 } });
  b.addJoint({ id: 'ear_r', name: 'Orelha Dir', parentJointId: 'head', role: 'ear_r', pivot: { x: 2, y: 21, z: 6 } });
  b.addJoint({ id: 'antler_l', name: 'Galhada Esq', parentJointId: 'head', role: 'antler_l', pivot: { x: -2, y: 22, z: 6 } });
  b.addJoint({ id: 'antler_r', name: 'Galhada Dir', parentJointId: 'head', role: 'antler_r', pivot: { x: 2, y: 22, z: 6 } });
  b.addJoint({ id: 'tail', name: 'Cauda', parentJointId: 'pelvis', role: 'tail', pivot: { x: 0, y: 12, z: -7 } });

  b.addJoint({ id: 'upper_leg_fl', name: 'Ombro Diant Esq', parentJointId: 'torso', role: 'upper_leg_fl', pivot: { x: -2, y: 10, z: 4 } });
  b.addJoint({ id: 'lower_leg_fl', name: 'Canela Diant Esq', parentJointId: 'upper_leg_fl', role: 'lower_leg_fl', pivot: { x: -2, y: 5, z: 4 } });
  b.addJoint({ id: 'upper_leg_fr', name: 'Ombro Diant Dir', parentJointId: 'torso', role: 'upper_leg_fr', pivot: { x: 2, y: 10, z: 4 } });
  b.addJoint({ id: 'lower_leg_fr', name: 'Canela Diant Dir', parentJointId: 'upper_leg_fr', role: 'lower_leg_fr', pivot: { x: 2, y: 5, z: 4 } });

  b.addJoint({ id: 'upper_leg_bl', name: 'Coxa Tras Esq', parentJointId: 'pelvis', role: 'upper_leg_bl', pivot: { x: -2, y: 10, z: -5 } });
  b.addJoint({ id: 'lower_leg_bl', name: 'Jarrete Tras Esq', parentJointId: 'upper_leg_bl', role: 'lower_leg_bl', pivot: { x: -2, y: 5, z: -5 } });
  b.addJoint({ id: 'upper_leg_br', name: 'Coxa Tras Dir', parentJointId: 'pelvis', role: 'upper_leg_br', pivot: { x: 2, y: 10, z: -5 } });
  b.addJoint({ id: 'lower_leg_br', name: 'Jarrete Tras Dir', parentJointId: 'upper_leg_br', role: 'lower_leg_br', pivot: { x: 2, y: 5, z: -5 } });

  // Pelvis & rump
  b.box('pelvis', -3, 9, -7, 6, 5, 5, '#8f5d38', 'mat_fur');
  b.box('pelvis', -2, 10, -8, 4, 3, 1, '#e8dcc8', 'mat_belly');
  // Torso & chest
  b.box('torso', -3, 9, -2, 6, 5, 7, '#9c6b43', 'mat_fur');
  b.box('torso', -2, 14, -3, 4, 1, 7, '#7c4f2e', 'mat_fur'); // dorsal ridge
  b.box('torso', -2, 8, -2, 4, 1, 6, '#e2ceb2', 'mat_belly'); // underbelly
  b.box('torso', -2, 10, 5, 4, 4, 1, '#b5845a', 'mat_fur'); // chest
  // Neck
  b.box('neck', -2, 12, 3, 4, 5, 3, '#9c6b43', 'mat_fur');
  b.box('neck', -1, 16, 4, 2, 3, 3, '#8f5d38', 'mat_fur');
  b.box('neck', -1, 13, 6, 2, 4, 1, '#e6d5bc', 'mat_belly');
  // Head & muzzle
  b.box('head', -2, 18, 5, 4, 4, 4, '#9c6b43', 'mat_fur');
  b.box('head', -1, 18, 9, 2, 2, 3, '#8a5834', 'mat_fur');
  b.box('head', -1, 19, 11, 2, 1, 1, '#261b14', 'mat_eyes'); // nose
  b.box('head', -2, 20, 7, 1, 1, 1, '#111827', 'mat_eyes'); // eye L
  b.box('head', 1, 20, 7, 1, 1, 1, '#111827', 'mat_eyes'); // eye R
  b.box('jaw', -1, 17, 9, 2, 1, 2, '#d8c2a6', 'mat_belly');
  // Ears
  b.box('ear_l', -3, 21, 5, 1, 2, 2, '#855331', 'mat_fur');
  b.box('ear_r', 2, 21, 5, 1, 2, 2, '#855331', 'mat_fur');
  // Branched antlers
  b.box('antler_l', -2, 22, 6, 1, 2, 1, '#d6c3a5', 'mat_keratin');
  b.box('antler_l', -3, 23, 5, 1, 3, 1, '#e5d7be', 'mat_keratin');
  b.box('antler_l', -4, 25, 6, 1, 2, 1, '#efe4cf', 'mat_keratin');
  b.box('antler_l', -2, 24, 7, 1, 2, 1, '#efe4cf', 'mat_keratin');
  b.box('antler_r', 1, 22, 6, 1, 2, 1, '#d6c3a5', 'mat_keratin');
  b.box('antler_r', 2, 23, 5, 1, 3, 1, '#e5d7be', 'mat_keratin');
  b.box('antler_r', 3, 25, 6, 1, 2, 1, '#efe4cf', 'mat_keratin');
  b.box('antler_r', 1, 24, 7, 1, 2, 1, '#efe4cf', 'mat_keratin');
  // Tail
  b.box('tail', -1, 11, -9, 2, 2, 2, '#f1e7d6', 'mat_belly');
  // 4 articulated 2-segment legs
  for (const [up, lo, x] of [
    ['upper_leg_fl', 'lower_leg_fl', -3],
    ['upper_leg_fr', 'lower_leg_fr', 1],
  ]) {
    b.box(up, x, 5, 3, 2, 5, 2, '#96653f', 'mat_fur');
    b.box(lo, x, 1, 3, 2, 4, 2, '#855532', 'mat_fur');
    b.box(lo, x, 0, 3, 2, 1, 2, '#2d241e', 'mat_keratin');
  }
  for (const [up, lo, x] of [
    ['upper_leg_bl', 'lower_leg_bl', -3],
    ['upper_leg_br', 'lower_leg_br', 1],
  ]) {
    b.box(up, x, 5, -6, 2, 5, 3, '#8f5d38', 'mat_fur');
    b.box(lo, x, 1, -6, 2, 4, 2, '#7d4f2e', 'mat_fur');
    b.box(lo, x, 0, -6, 2, 1, 2, '#2d241e', 'mat_keratin');
  }

  b.addAnchor('anchor_eyes', 'sensor', 'Olhos', { x: 0, y: 20, z: 8 }, 'head');
  b.addAnchor('anchor_mouth', 'socket', 'Focinho', { x: 0, y: 18, z: 12 }, 'head');
  b.addCollider('col_body', 'capsule', { x: 0, y: 12, z: 0 }, { x: 7, y: 24, z: 16 });
  return b;
}

function buildBoarSpec() {
  const b = new CreatureMfsBuilder({
    speciesId: 'wild_boar',
    name: 'Javali Bravio',
    visualId: 'javali',
    subcategory: 'herbivores',
    relPath: 'creatures/herbivores/boar/javali.mfs',
    baseUnitCm: 6.2,
    targetHeightMeters: 0.9,
    rigProfile: 'quadruped_boar_v1',
    domain: 'terrestrial',
  });
  b.addMaterial(makeMat('mat_fur', 'Cerdas Javali', 0.86, 0.03));
  b.addMaterial(makeMat('mat_skin', 'Focinho', 0.65, 0.05));
  b.addMaterial(makeMat('mat_keratin', 'Presas e Cascos', 0.45, 0.1));
  b.addMaterial(makeMat('mat_eyes', 'Olhos', 0.2, 0.1));

  b.addJoint({ id: 'pelvis', name: 'Pelve', parentJointId: null, role: 'pelvis', pivot: { x: 0, y: 6, z: -4 } });
  b.addJoint({ id: 'torso', name: 'Tronco', parentJointId: 'pelvis', role: 'torso', pivot: { x: 0, y: 7, z: 0 } });
  b.addJoint({ id: 'head', name: 'Cabeça', parentJointId: 'torso', role: 'head', pivot: { x: 0, y: 7, z: 5 } });
  b.addJoint({ id: 'jaw', name: 'Mandíbula', parentJointId: 'head', role: 'jaw', pivot: { x: 0, y: 5, z: 8 } });
  b.addJoint({ id: 'ear_l', name: 'Orelha Esq', parentJointId: 'head', role: 'ear_l', pivot: { x: -3, y: 10, z: 6 } });
  b.addJoint({ id: 'ear_r', name: 'Orelha Dir', parentJointId: 'head', role: 'ear_r', pivot: { x: 3, y: 10, z: 6 } });
  b.addJoint({ id: 'tail', name: 'Cauda', parentJointId: 'pelvis', role: 'tail', pivot: { x: 0, y: 8, z: -7 } });
  b.addJoint({ id: 'upper_leg_fl', name: 'Pata Diant Esq', parentJointId: 'torso', role: 'upper_leg_fl', pivot: { x: -3, y: 5, z: 3 } });
  b.addJoint({ id: 'upper_leg_fr', name: 'Pata Diant Dir', parentJointId: 'torso', role: 'upper_leg_fr', pivot: { x: 3, y: 5, z: 3 } });
  b.addJoint({ id: 'upper_leg_bl', name: 'Pata Tras Esq', parentJointId: 'pelvis', role: 'upper_leg_bl', pivot: { x: -3, y: 5, z: -4 } });
  b.addJoint({ id: 'upper_leg_br', name: 'Pata Tras Dir', parentJointId: 'pelvis', role: 'upper_leg_br', pivot: { x: 3, y: 5, z: -4 } });

  // Heavy stocky body
  b.box('pelvis', -4, 4, -7, 8, 6, 5, '#4c382c', 'mat_fur');
  b.box('torso', -4, 4, -2, 8, 7, 7, '#584133', 'mat_fur');
  b.box('torso', -2, 11, -3, 4, 2, 7, '#30231b', 'mat_fur'); // bristled crest
  b.box('torso', -3, 3, -1, 6, 1, 5, '#735847', 'mat_fur'); // belly
  // Head, disc snout & curved tusks
  b.box('head', -3, 5, 5, 6, 5, 4, '#543d2f', 'mat_fur');
  b.box('head', -1, 10, 5, 2, 2, 3, '#2b1e17', 'mat_fur'); // head crest
  b.box('head', -2, 5, 9, 4, 3, 2, '#9d6c63', 'mat_skin'); // snout
  b.box('head', -3, 8, 7, 1, 1, 1, '#111827', 'mat_eyes');
  b.box('head', 2, 8, 7, 1, 1, 1, '#111827', 'mat_eyes');
  b.box('jaw', -2, 4, 8, 4, 1, 2, '#7d544c', 'mat_skin');
  // Ivory tusks
  b.box('jaw', -3, 5, 9, 1, 2, 1, '#f3ebd8', 'mat_keratin');
  b.box('jaw', -3, 7, 10, 1, 1, 1, '#faf6ec', 'mat_keratin');
  b.box('jaw', 2, 5, 9, 1, 2, 1, '#f3ebd8', 'mat_keratin');
  b.box('jaw', 2, 7, 10, 1, 1, 1, '#faf6ec', 'mat_keratin');
  // Ears & tail
  b.box('ear_l', -4, 9, 5, 1, 2, 2, '#3d2c22', 'mat_fur');
  b.box('ear_r', 3, 9, 5, 1, 2, 2, '#3d2c22', 'mat_fur');
  b.box('tail', -1, 7, -9, 2, 1, 2, '#3a2920', 'mat_fur');
  b.box('tail', 0, 6, -10, 1, 1, 1, '#261b14', 'mat_fur');
  // 4 stout legs
  for (const [leg, x, z] of [
    ['upper_leg_fl', -4, 2],
    ['upper_leg_fr', 2, 2],
    ['upper_leg_bl', -4, -6],
    ['upper_leg_br', 2, -6],
  ]) {
    b.box(leg, x, 1, z, 2, 4, 2, '#453227', 'mat_fur');
    b.box(leg, x, 0, z, 2, 1, 2, '#1f1916', 'mat_keratin');
  }

  b.addAnchor('anchor_eyes', 'sensor', 'Olhos', { x: 0, y: 8, z: 8 }, 'head');
  b.addAnchor('anchor_mouth', 'socket', 'Presas', { x: 0, y: 6, z: 11 }, 'jaw');
  b.addCollider('col_body', 'capsule', { x: 0, y: 6, z: 0 }, { x: 9, y: 13, z: 16 });
  return b;
}

function buildHareSpec() {
  const b = new CreatureMfsBuilder({
    speciesId: 'meadow_hare',
    name: 'Lebre Silvestre',
    visualId: 'lebre',
    subcategory: 'herbivores',
    relPath: 'creatures/herbivores/hare/lebre.mfs',
    baseUnitCm: 4.5,
    targetHeightMeters: 0.54,
    rigProfile: 'quadruped_leporid_v1',
    domain: 'terrestrial',
  });
  b.addMaterial(makeMat('mat_fur', 'Pelagem Lebre', 0.85, 0.02));
  b.addMaterial(makeMat('mat_belly', 'Ventre e Cauda', 0.86, 0.02));
  b.addMaterial(makeMat('mat_eyes', 'Olhos e Focinho', 0.2, 0.1));

  b.addJoint({ id: 'pelvis', name: 'Pelve', parentJointId: null, role: 'pelvis', pivot: { x: 0, y: 3, z: -2 } });
  b.addJoint({ id: 'torso', name: 'Tronco', parentJointId: 'pelvis', role: 'torso', pivot: { x: 0, y: 4, z: 0 } });
  b.addJoint({ id: 'head', name: 'Cabeça', parentJointId: 'torso', role: 'head', pivot: { x: 0, y: 5, z: 3 } });
  b.addJoint({ id: 'ear_l', name: 'Orelha Esq', parentJointId: 'head', role: 'ear_l', pivot: { x: -1, y: 8, z: 3 } });
  b.addJoint({ id: 'ear_r', name: 'Orelha Dir', parentJointId: 'head', role: 'ear_r', pivot: { x: 1, y: 8, z: 3 } });
  b.addJoint({ id: 'tail', name: 'Cauda', parentJointId: 'pelvis', role: 'tail', pivot: { x: 0, y: 4, z: -4 } });
  b.addJoint({ id: 'upper_leg_fl', name: 'Pata Diant Esq', parentJointId: 'torso', role: 'upper_leg_fl', pivot: { x: -2, y: 3, z: 2 } });
  b.addJoint({ id: 'upper_leg_fr', name: 'Pata Diant Dir', parentJointId: 'torso', role: 'upper_leg_fr', pivot: { x: 2, y: 3, z: 2 } });
  b.addJoint({ id: 'upper_leg_bl', name: 'Pata Tras Esq', parentJointId: 'pelvis', role: 'upper_leg_bl', pivot: { x: -2, y: 3, z: -2 } });
  b.addJoint({ id: 'upper_leg_br', name: 'Pata Tras Dir', parentJointId: 'pelvis', role: 'upper_leg_br', pivot: { x: 2, y: 3, z: -2 } });

  b.box('pelvis', -2, 2, -4, 4, 4, 4, '#a67f58', 'mat_fur');
  b.box('torso', -2, 2, 0, 4, 4, 4, '#b58d63', 'mat_fur');
  b.box('torso', -1, 2, 0, 2, 1, 3, '#eadcc9', 'mat_belly');
  b.box('head', -2, 4, 2, 4, 4, 3, '#b89066', 'mat_fur');
  b.box('head', -1, 4, 5, 2, 2, 1, '#e8d7c3', 'mat_belly');
  b.box('head', -1, 5, 6, 1, 1, 1, '#d97777', 'mat_eyes');
  b.box('head', -2, 6, 4, 1, 1, 1, '#111827', 'mat_eyes');
  b.box('head', 1, 6, 4, 1, 1, 1, '#111827', 'mat_eyes');
  // Long expressive ears
  b.box('ear_l', -2, 8, 2, 1, 4, 2, '#9e754d', 'mat_fur');
  b.box('ear_l', -2, 11, 2, 1, 1, 1, '#3b2b1e', 'mat_fur');
  b.box('ear_r', 1, 8, 2, 1, 4, 2, '#9e754d', 'mat_fur');
  b.box('ear_r', 1, 11, 2, 1, 1, 1, '#3b2b1e', 'mat_fur');
  // Fluffy white tail
  b.box('tail', -1, 3, -6, 2, 2, 2, '#f8fafc', 'mat_belly');
  // Forelegs & muscular hindlegs
  b.box('upper_leg_fl', -2, 0, 2, 1, 3, 1, '#9c734b', 'mat_fur');
  b.box('upper_leg_fr', 1, 0, 2, 1, 3, 1, '#9c734b', 'mat_fur');
  b.box('upper_leg_bl', -3, 1, -3, 1, 3, 3, '#8f6742', 'mat_fur');
  b.box('upper_leg_bl', -3, 0, -2, 1, 1, 3, '#decbb3', 'mat_belly');
  b.box('upper_leg_br', 2, 1, -3, 1, 3, 3, '#8f6742', 'mat_fur');
  b.box('upper_leg_br', 2, 0, -2, 1, 1, 3, '#decbb3', 'mat_belly');

  b.addAnchor('anchor_eyes', 'sensor', 'Olhos', { x: 0, y: 6, z: 5 }, 'head');
  b.addCollider('col_body', 'capsule', { x: 0, y: 4, z: 0 }, { x: 5, y: 10, z: 10 });
  return b;
}

function buildWolfSpec() {
  const b = new CreatureMfsBuilder({
    speciesId: 'timber_wolf',
    name: 'Lobo da Mata',
    visualId: 'lobo',
    subcategory: 'predators',
    relPath: 'creatures/predators/wolf/lobo.mfs',
    baseUnitCm: 6.2,
    targetHeightMeters: 0.96,
    rigProfile: 'quadruped_canid_v1',
    domain: 'terrestrial',
  });
  b.addMaterial(makeMat('mat_fur', 'Pelagem Lobo', 0.8, 0.04));
  b.addMaterial(makeMat('mat_ruff', 'Juba e Ventre', 0.84, 0.03));
  b.addMaterial(makeMat('mat_keratin', 'Garras e Dentes', 0.42, 0.1));
  b.addMaterial(makeMat('mat_eyes', 'Olhos Âmbar', 0.18, 0.1, { emissive: '#f59e0b', emissiveIntensity: 0.35 }));

  b.addJoint({ id: 'pelvis', name: 'Pelve', parentJointId: null, role: 'pelvis', pivot: { x: 0, y: 7, z: -4 } });
  b.addJoint({ id: 'torso', name: 'Tronco', parentJointId: 'pelvis', role: 'torso', pivot: { x: 0, y: 8, z: 0 } });
  b.addJoint({ id: 'neck', name: 'Pescoço', parentJointId: 'torso', role: 'neck', pivot: { x: 0, y: 9, z: 4 } });
  b.addJoint({ id: 'head', name: 'Cabeça', parentJointId: 'neck', role: 'head', pivot: { x: 0, y: 10, z: 6 } });
  b.addJoint({ id: 'jaw', name: 'Mandíbula', parentJointId: 'head', role: 'jaw', pivot: { x: 0, y: 9, z: 8 } });
  b.addJoint({ id: 'ear_l', name: 'Orelha Esq', parentJointId: 'head', role: 'ear_l', pivot: { x: -2, y: 13, z: 6 } });
  b.addJoint({ id: 'ear_r', name: 'Orelha Dir', parentJointId: 'head', role: 'ear_r', pivot: { x: 2, y: 13, z: 6 } });
  b.addJoint({ id: 'tail', name: 'Cauda', parentJointId: 'pelvis', role: 'tail', pivot: { x: 0, y: 8, z: -7 } });

  b.addJoint({ id: 'upper_leg_fl', name: 'Ombro Diant Esq', parentJointId: 'torso', role: 'upper_leg_fl', pivot: { x: -2, y: 7, z: 3 } });
  b.addJoint({ id: 'lower_leg_fl', name: 'Pata Diant Esq', parentJointId: 'upper_leg_fl', role: 'lower_leg_fl', pivot: { x: -2, y: 3, z: 3 } });
  b.addJoint({ id: 'upper_leg_fr', name: 'Ombro Diant Dir', parentJointId: 'torso', role: 'upper_leg_fr', pivot: { x: 2, y: 7, z: 3 } });
  b.addJoint({ id: 'lower_leg_fr', name: 'Pata Diant Dir', parentJointId: 'upper_leg_fr', role: 'lower_leg_fr', pivot: { x: 2, y: 3, z: 3 } });
  b.addJoint({ id: 'upper_leg_bl', name: 'Coxa Tras Esq', parentJointId: 'pelvis', role: 'upper_leg_bl', pivot: { x: -2, y: 7, z: -5 } });
  b.addJoint({ id: 'lower_leg_bl', name: 'Pata Tras Esq', parentJointId: 'upper_leg_bl', role: 'lower_leg_bl', pivot: { x: -2, y: 3, z: -5 } });
  b.addJoint({ id: 'upper_leg_br', name: 'Coxa Tras Dir', parentJointId: 'pelvis', role: 'upper_leg_br', pivot: { x: 2, y: 7, z: -5 } });
  b.addJoint({ id: 'lower_leg_br', name: 'Pata Tras Dir', parentJointId: 'upper_leg_br', role: 'lower_leg_br', pivot: { x: 2, y: 3, z: -5 } });

  b.box('pelvis', -3, 6, -7, 6, 4, 5, '#596068', 'mat_fur');
  b.box('torso', -3, 6, -2, 6, 5, 6, '#676e77', 'mat_fur');
  b.box('torso', -2, 11, -3, 4, 1, 7, '#3f454d', 'mat_fur');
  b.box('torso', -2, 5, -2, 4, 1, 6, '#bcc2c9', 'mat_ruff');
  b.box('neck', -3, 7, 3, 6, 5, 3, '#9aa2ab', 'mat_ruff'); // chest ruff
  b.box('head', -2, 9, 5, 4, 4, 4, '#676e77', 'mat_fur');
  b.box('head', -1, 10, 9, 2, 2, 3, '#8d959e', 'mat_ruff');
  b.box('head', -1, 11, 11, 2, 1, 1, '#1f2937', 'mat_keratin'); // nose
  b.box('head', -2, 11, 8, 1, 1, 1, '#fbbf24', 'mat_eyes');
  b.box('head', 1, 11, 8, 1, 1, 1, '#fbbf24', 'mat_eyes');
  b.box('jaw', -1, 9, 9, 2, 1, 3, '#cbd2d9', 'mat_ruff');
  b.box('ear_l', -2, 13, 5, 1, 2, 1, '#3f454d', 'mat_fur');
  b.box('ear_r', 1, 13, 5, 1, 2, 1, '#3f454d', 'mat_fur');
  // Bushy tail
  b.box('tail', -1, 7, -10, 2, 2, 3, '#525861', 'mat_fur');
  b.box('tail', -1, 6, -13, 2, 2, 3, '#aeb5bd', 'mat_ruff');
  // Legs
  for (const [up, lo, x, z] of [
    ['upper_leg_fl', 'lower_leg_fl', -3, 2],
    ['upper_leg_fr', 'lower_leg_fr', 1, 2],
    ['upper_leg_bl', 'lower_leg_bl', -3, -6],
    ['upper_leg_br', 'lower_leg_br', 1, -6],
  ]) {
    b.box(up, x, 3, z, 2, 3, 2, '#626972', 'mat_fur');
    b.box(lo, x, 1, z, 2, 2, 2, '#8b939c', 'mat_ruff');
    b.box(lo, x, 0, z, 2, 1, 2, '#2d3138', 'mat_keratin');
  }

  b.addAnchor('anchor_eyes', 'sensor', 'Olhos', { x: 0, y: 11, z: 8 }, 'head');
  b.addAnchor('anchor_mouth', 'socket', 'Presas', { x: 0, y: 10, z: 12 }, 'jaw');
  b.addCollider('col_body', 'capsule', { x: 0, y: 8, z: 0 }, { x: 7, y: 15, z: 18 });
  return b;
}

function buildBearSpec() {
  const b = new CreatureMfsBuilder({
    speciesId: 'brown_bear',
    name: 'Urso Pardo',
    visualId: 'urso',
    subcategory: 'predators',
    relPath: 'creatures/predators/bear/urso.mfs',
    baseUnitCm: 7.4,
    targetHeightMeters: 1.48,
    rigProfile: 'quadruped_ursid_v1',
    domain: 'terrestrial',
  });
  b.addMaterial(makeMat('mat_fur', 'Pelagem Urso', 0.88, 0.02));
  b.addMaterial(makeMat('mat_muzzle', 'Focinho Claro', 0.78, 0.03));
  b.addMaterial(makeMat('mat_keratin', 'Garras', 0.42, 0.1));
  b.addMaterial(makeMat('mat_eyes', 'Olhos', 0.18, 0.1));

  b.addJoint({ id: 'pelvis', name: 'Pelve', parentJointId: null, role: 'pelvis', pivot: { x: 0, y: 9, z: -5 } });
  b.addJoint({ id: 'torso', name: 'Tronco', parentJointId: 'pelvis', role: 'torso', pivot: { x: 0, y: 10, z: 0 } });
  b.addJoint({ id: 'neck', name: 'Pescoço', parentJointId: 'torso', role: 'neck', pivot: { x: 0, y: 12, z: 6 } });
  b.addJoint({ id: 'head', name: 'Cabeça', parentJointId: 'neck', role: 'head', pivot: { x: 0, y: 12, z: 8 } });
  b.addJoint({ id: 'jaw', name: 'Mandíbula', parentJointId: 'head', role: 'jaw', pivot: { x: 0, y: 10, z: 11 } });
  b.addJoint({ id: 'ear_l', name: 'Orelha Esq', parentJointId: 'head', role: 'ear_l', pivot: { x: -3, y: 16, z: 9 } });
  b.addJoint({ id: 'ear_r', name: 'Orelha Dir', parentJointId: 'head', role: 'ear_r', pivot: { x: 3, y: 16, z: 9 } });
  b.addJoint({ id: 'tail', name: 'Cauda', parentJointId: 'pelvis', role: 'tail', pivot: { x: 0, y: 11, z: -9 } });

  b.addJoint({ id: 'upper_leg_fl', name: 'Braço Diant Esq', parentJointId: 'torso', role: 'upper_leg_fl', pivot: { x: -4, y: 8, z: 5 } });
  b.addJoint({ id: 'lower_leg_fl', name: 'Pata Diant Esq', parentJointId: 'upper_leg_fl', role: 'lower_leg_fl', pivot: { x: -4, y: 4, z: 5 } });
  b.addJoint({ id: 'upper_leg_fr', name: 'Braço Diant Dir', parentJointId: 'torso', role: 'upper_leg_fr', pivot: { x: 4, y: 8, z: 5 } });
  b.addJoint({ id: 'lower_leg_fr', name: 'Pata Diant Dir', parentJointId: 'upper_leg_fr', role: 'lower_leg_fr', pivot: { x: 4, y: 4, z: 5 } });
  b.addJoint({ id: 'upper_leg_bl', name: 'Coxa Tras Esq', parentJointId: 'pelvis', role: 'upper_leg_bl', pivot: { x: -4, y: 8, z: -6 } });
  b.addJoint({ id: 'lower_leg_bl', name: 'Pata Tras Esq', parentJointId: 'upper_leg_bl', role: 'lower_leg_bl', pivot: { x: -4, y: 4, z: -6 } });
  b.addJoint({ id: 'upper_leg_br', name: 'Coxa Tras Dir', parentJointId: 'pelvis', role: 'upper_leg_br', pivot: { x: 4, y: 8, z: -6 } });
  b.addJoint({ id: 'lower_leg_br', name: 'Pata Tras Dir', parentJointId: 'upper_leg_br', role: 'lower_leg_br', pivot: { x: 4, y: 4, z: -6 } });

  // Massive torso + shoulder hump
  b.box('pelvis', -5, 7, -9, 10, 7, 6, '#573722', 'mat_fur');
  b.box('torso', -5, 7, -3, 10, 8, 9, '#613e26', 'mat_fur');
  b.box('torso', -4, 15, 0, 8, 2, 6, '#4c2f1c', 'mat_fur'); // shoulder hump
  b.box('torso', -4, 6, -2, 8, 1, 7, '#754c30', 'mat_fur');
  b.box('neck', -4, 9, 6, 8, 6, 3, '#573722', 'mat_fur');
  // Broad head & muzzle
  b.box('head', -3, 10, 8, 6, 6, 5, '#613e26', 'mat_fur');
  b.box('head', -2, 11, 13, 4, 2, 2, '#9c7453', 'mat_muzzle');
  b.box('head', -1, 12, 15, 2, 1, 1, '#1c1512', 'mat_eyes'); // nose
  b.box('head', -3, 14, 11, 1, 1, 1, '#111827', 'mat_eyes');
  b.box('head', 2, 14, 11, 1, 1, 1, '#111827', 'mat_eyes');
  b.box('jaw', -2, 10, 12, 4, 1, 3, '#845d3f', 'mat_muzzle');
  b.box('ear_l', -4, 15, 9, 2, 2, 1, '#472c1a', 'mat_fur');
  b.box('ear_r', 2, 15, 9, 2, 2, 1, '#472c1a', 'mat_fur');
  b.box('tail', -1, 10, -10, 2, 2, 2, '#472c1a', 'mat_fur');

  for (const [up, lo, x, z] of [
    ['upper_leg_fl', 'lower_leg_fl', -5, 4],
    ['upper_leg_fr', 'lower_leg_fr', 2, 4],
    ['upper_leg_bl', 'lower_leg_bl', -5, -7],
    ['upper_leg_br', 'lower_leg_br', 2, -7],
  ]) {
    b.box(up, x, 4, z, 3, 4, 3, '#573722', 'mat_fur');
    b.box(lo, x, 1, z, 3, 3, 3, '#4c2f1c', 'mat_fur');
    b.box(lo, x, 0, z + 1, 3, 1, 2, '#1f1916', 'mat_keratin');
  }

  b.addAnchor('anchor_eyes', 'sensor', 'Olhos', { x: 0, y: 14, z: 12 }, 'head');
  b.addAnchor('anchor_mouth', 'socket', 'Boca', { x: 0, y: 11, z: 15 }, 'jaw');
  b.addCollider('col_body', 'capsule', { x: 0, y: 9, z: 0 }, { x: 11, y: 19, z: 22 });
  return b;
}

function buildEagleSpec() {
  const b = new CreatureMfsBuilder({
    speciesId: 'highland_eagle',
    name: 'Águia das Cordilheiras',
    visualId: 'aguia',
    subcategory: 'predators',
    relPath: 'creatures/predators/birds/eagle/aguia.mfs',
    baseUnitCm: 5.5,
    targetHeightMeters: 0.66,
    rigProfile: 'avian_raptor_v1',
    domain: 'flying',
  });
  b.addMaterial(makeMat('mat_plumage', 'Plumagem Águia', 0.78, 0.03));
  b.addMaterial(makeMat('mat_white', 'Plumagem Branca', 0.8, 0.02));
  b.addMaterial(makeMat('mat_keratin', 'Bico e Garras', 0.45, 0.12));
  b.addMaterial(makeMat('mat_eyes', 'Olhos Dourados', 0.18, 0.12));

  b.addJoint({ id: 'torso', name: 'Tronco', parentJointId: null, role: 'torso', pivot: { x: 0, y: 5, z: 0 } });
  b.addJoint({ id: 'neck', name: 'Pescoço', parentJointId: 'torso', role: 'neck', pivot: { x: 0, y: 6, z: 4 } });
  b.addJoint({ id: 'head', name: 'Cabeça', parentJointId: 'neck', role: 'head', pivot: { x: 0, y: 7, z: 6 } });
  b.addJoint({ id: 'jaw', name: 'Bico Inferior', parentJointId: 'head', role: 'jaw', pivot: { x: 0, y: 7, z: 9 } });
  b.addJoint({ id: 'tail', name: 'Cauda Leque', parentJointId: 'torso', role: 'tail', pivot: { x: 0, y: 5, z: -5 } });

  b.addJoint({ id: 'wing_inner_l', name: 'Asa Int Esq', parentJointId: 'torso', role: 'wing_inner_l', pivot: { x: -2, y: 6, z: 1 } });
  b.addJoint({ id: 'wing_outer_l', name: 'Asa Ext Esq', parentJointId: 'wing_inner_l', role: 'wing_outer_l', pivot: { x: -9, y: 6, z: 1 } });
  b.addJoint({ id: 'wing_inner_r', name: 'Asa Int Dir', parentJointId: 'torso', role: 'wing_inner_r', pivot: { x: 2, y: 6, z: 1 } });
  b.addJoint({ id: 'wing_outer_r', name: 'Asa Ext Dir', parentJointId: 'wing_inner_r', role: 'wing_outer_r', pivot: { x: 9, y: 6, z: 1 } });

  b.addJoint({ id: 'leg_l', name: 'Garra Esq', parentJointId: 'torso', role: 'leg_l', pivot: { x: -1, y: 4, z: 0 } });
  b.addJoint({ id: 'leg_r', name: 'Garra Dir', parentJointId: 'torso', role: 'leg_r', pivot: { x: 1, y: 4, z: 0 } });

  // Streamlined raptor body
  b.box('torso', -2, 3, -5, 4, 4, 9, '#5c3c24', 'mat_plumage');
  b.box('torso', -1, 4, -4, 2, 4, 7, '#4a2e1a', 'mat_plumage');
  b.box('torso', -1, 2, -2, 2, 1, 5, '#785032', 'mat_plumage');
  // White head & neck
  b.box('neck', -2, 5, 3, 4, 3, 3, '#e2e8f0', 'mat_white');
  b.box('head', -2, 6, 5, 4, 4, 4, '#f8fafc', 'mat_white');
  b.box('head', -2, 8, 7, 1, 1, 1, '#f59e0b', 'mat_eyes');
  b.box('head', 1, 8, 7, 1, 1, 1, '#f59e0b', 'mat_eyes');
  // Hooked golden beak
  b.box('head', -1, 7, 9, 2, 2, 2, '#fbbf24', 'mat_keratin');
  b.box('head', -1, 6, 10, 2, 1, 1, '#d97706', 'mat_keratin');
  b.box('jaw', -1, 6, 8, 2, 1, 2, '#f59e0b', 'mat_keratin');
  // White tail fan
  b.box('tail', -3, 5, -9, 6, 1, 4, '#f1f5f9', 'mat_white');
  b.box('tail', -2, 5, -10, 4, 1, 1, '#cbd5e1', 'mat_white');
  // Wide articulated wings (total span 32 voxels)
  b.box('wing_inner_l', -9, 6, -2, 7, 1, 5, '#5c3c24', 'mat_plumage');
  b.box('wing_inner_l', -9, 5, -3, 7, 1, 2, '#7c5333', 'mat_plumage');
  b.box('wing_outer_l', -16, 6, -2, 7, 1, 4, '#3d2514', 'mat_plumage');
  b.box('wing_outer_l', -18, 6, -3, 2, 1, 2, '#29180d', 'mat_plumage');
  b.box('wing_inner_r', 2, 6, -2, 7, 1, 5, '#5c3c24', 'mat_plumage');
  b.box('wing_inner_r', 2, 5, -3, 7, 1, 2, '#7c5333', 'mat_plumage');
  b.box('wing_outer_r', 9, 6, -2, 7, 1, 4, '#3d2514', 'mat_plumage');
  b.box('wing_outer_r', 16, 6, -3, 2, 1, 2, '#29180d', 'mat_plumage');
  // Talons
  b.box('leg_l', -2, 1, 0, 1, 3, 1, '#5c3c24', 'mat_plumage');
  b.box('leg_l', -2, 0, 0, 1, 1, 2, '#f59e0b', 'mat_keratin');
  b.box('leg_r', 1, 1, 0, 1, 3, 1, '#5c3c24', 'mat_plumage');
  b.box('leg_r', 1, 0, 0, 1, 1, 2, '#f59e0b', 'mat_keratin');

  b.addAnchor('anchor_eyes', 'sensor', 'Olhos', { x: 0, y: 8, z: 8 }, 'head');
  b.addAnchor('anchor_beak', 'socket', 'Bico', { x: 0, y: 7, z: 11 }, 'head');
  b.addCollider('col_body', 'capsule', { x: 0, y: 5, z: 0 }, { x: 8, y: 10, z: 16 });
  return b;
}

// Secondary world species so 100% of world fauna uses real .mfs voxel models
function buildGenericQuadruped({ speciesId, name, visualId, subcategory, relPath, colors, heightMeters, hasHorns = false, tailLong = true, rigProfile = 'quadruped_v1' }) {
  const b = new CreatureMfsBuilder({
    speciesId, name, visualId, subcategory, relPath,
    baseUnitCm: 7, targetHeightMeters: heightMeters, rigProfile, domain: 'terrestrial',
  });
  b.addMaterial(makeMat('mat_fur', name, 0.8, 0.05));
  b.addMaterial(makeMat('mat_accent', 'Detalhes', 0.55, 0.1));
  b.addMaterial(makeMat('mat_eyes', 'Olhos', 0.2, 0.1, { emissive: colors.emissive ?? '#000000', emissiveIntensity: colors.emissive ? 0.5 : 0 }));
  b.addJoint({ id: 'pelvis', name: 'Pelve', parentJointId: null, role: 'pelvis', pivot: { x: 0, y: 8, z: -4 } });
  b.addJoint({ id: 'torso', name: 'Tronco', parentJointId: 'pelvis', role: 'torso', pivot: { x: 0, y: 9, z: 0 } });
  b.addJoint({ id: 'head', name: 'Cabeça', parentJointId: 'torso', role: 'head', pivot: { x: 0, y: 10, z: 6 } });
  b.addJoint({ id: 'tail', name: 'Cauda', parentJointId: 'pelvis', role: 'tail', pivot: { x: 0, y: 9, z: -7 } });
  b.addJoint({ id: 'upper_leg_fl', name: 'Pata DE', parentJointId: 'torso', role: 'upper_leg_fl', pivot: { x: -3, y: 7, z: 4 } });
  b.addJoint({ id: 'upper_leg_fr', name: 'Pata DD', parentJointId: 'torso', role: 'upper_leg_fr', pivot: { x: 3, y: 7, z: 4 } });
  b.addJoint({ id: 'upper_leg_bl', name: 'Pata TE', parentJointId: 'pelvis', role: 'upper_leg_bl', pivot: { x: -3, y: 7, z: -5 } });
  b.addJoint({ id: 'upper_leg_br', name: 'Pata TD', parentJointId: 'pelvis', role: 'upper_leg_br', pivot: { x: 3, y: 7, z: -5 } });
  b.box('pelvis', -4, 6, -7, 8, 6, 5, colors.primary, 'mat_fur');
  b.box('torso', -4, 6, -2, 8, 7, 7, colors.primary, 'mat_fur');
  b.box('torso', -3, 12, 1, 6, 2, 5, colors.secondary, 'mat_fur');
  b.box('head', -3, 8, 5, 6, 5, 5, colors.secondary, 'mat_fur');
  b.box('head', -2, 11, 9, 1, 1, 1, colors.emissive || '#111827', 'mat_eyes');
  b.box('head', 1, 11, 9, 1, 1, 1, colors.emissive || '#111827', 'mat_eyes');
  if (hasHorns) {
    b.box('head', -5, 12, 7, 2, 2, 2, colors.accent, 'mat_accent');
    b.box('head', 3, 12, 7, 2, 2, 2, colors.accent, 'mat_accent');
  }
  b.box('tail', -1, 8, tailLong ? -12 : -9, 2, 2, tailLong ? 5 : 2, colors.secondary, 'mat_fur');
  for (const [leg, x, z] of [['upper_leg_fl', -4, 3], ['upper_leg_fr', 2, 3], ['upper_leg_bl', -4, -6], ['upper_leg_br', 2, -6]]) {
    b.box(leg, x, 1, z, 2, 6, 2, colors.secondary, 'mat_fur');
    b.box(leg, x, 0, z, 2, 1, 2, colors.accent, 'mat_accent');
  }
  b.addCollider('col_body', 'capsule', { x: 0, y: 7, z: 0 }, { x: 9, y: 14, z: 18 });
  return b;
}

function buildToadSpec() {
  const b = new CreatureMfsBuilder({
    speciesId: 'marsh_toad', name: 'Sapo dos Pântanos', visualId: 'sapo_pantano',
    subcategory: 'amphibians', relPath: 'creatures/amphibians/toad/sapo_pantano.mfs',
    baseUnitCm: 5.5, targetHeightMeters: 0.44, rigProfile: 'amphibian_toad_v1', domain: 'terrestrial',
  });
  b.addMaterial(makeMat('mat_skin', 'Pele Anfíbia', 0.55, 0.04));
  b.addMaterial(makeMat('mat_eyes', 'Olhos', 0.2, 0.1));
  b.addJoint({ id: 'torso', name: 'Corpo', parentJointId: null, role: 'torso', pivot: { x: 0, y: 3, z: 0 } });
  b.addJoint({ id: 'upper_leg_fl', name: 'Pata DE', parentJointId: 'torso', role: 'upper_leg_fl', pivot: { x: -3, y: 2, z: 2 } });
  b.addJoint({ id: 'upper_leg_fr', name: 'Pata DD', parentJointId: 'torso', role: 'upper_leg_fr', pivot: { x: 3, y: 2, z: 2 } });
  b.addJoint({ id: 'upper_leg_bl', name: 'Pata TE', parentJointId: 'torso', role: 'upper_leg_bl', pivot: { x: -3, y: 2, z: -2 } });
  b.addJoint({ id: 'upper_leg_br', name: 'Pata TD', parentJointId: 'torso', role: 'upper_leg_br', pivot: { x: 3, y: 2, z: -2 } });
  b.box('torso', -3, 1, -3, 6, 4, 6, '#4b6e3c', 'mat_skin');
  b.box('torso', -2, 1, 1, 4, 2, 3, '#99a966', 'mat_skin');
  b.box('torso', -2, 5, 2, 1, 2, 2, '#2e4526', 'mat_eyes');
  b.box('torso', 1, 5, 2, 1, 2, 2, '#2e4526', 'mat_eyes');
  b.box('upper_leg_fl', -4, 0, 2, 1, 2, 2, '#4b6e3c', 'mat_skin');
  b.box('upper_leg_fr', 3, 0, 2, 1, 2, 2, '#4b6e3c', 'mat_skin');
  b.box('upper_leg_bl', -4, 0, -4, 2, 3, 3, '#99a966', 'mat_skin');
  b.box('upper_leg_br', 2, 0, -4, 2, 3, 3, '#99a966', 'mat_skin');
  b.addCollider('col_body', 'capsule', { x: 0, y: 3, z: 0 }, { x: 8, y: 7, z: 8 });
  return b;
}

function buildGolemSpec() {
  const b = new CreatureMfsBuilder({
    speciesId: 'ember_golem', name: 'Colosso Ígneo', visualId: 'colosso_igneo',
    subcategory: 'extraordinary', relPath: 'creatures/extraordinary/golem/colosso_igneo.mfs',
    baseUnitCm: 8.5, targetHeightMeters: 2.35, rigProfile: 'biped_golem_v1', domain: 'terrestrial',
  });
  b.addMaterial(makeMat('mat_rock', 'Basalto', 0.86, 0.12));
  b.addMaterial(makeMat('mat_ember', 'Brasa Ígnea', 0.3, 0.1, { emissive: '#ff5a12', emissiveIntensity: 1.0 }));
  b.addJoint({ id: 'pelvis', name: 'Pelve', parentJointId: null, role: 'pelvis', pivot: { x: 0, y: 10, z: 0 } });
  b.addJoint({ id: 'torso', name: 'Tórax', parentJointId: 'pelvis', role: 'torso', pivot: { x: 0, y: 13, z: 0 } });
  b.addJoint({ id: 'head', name: 'Cabeça', parentJointId: 'torso', role: 'head', pivot: { x: 0, y: 22, z: 0 } });
  b.addJoint({ id: 'upper_leg_fl', name: 'Braço Esq', parentJointId: 'torso', role: 'upper_leg_fl', pivot: { x: -7, y: 20, z: 0 } });
  b.addJoint({ id: 'upper_leg_fr', name: 'Braço Dir', parentJointId: 'torso', role: 'upper_leg_fr', pivot: { x: 7, y: 20, z: 0 } });
  b.addJoint({ id: 'upper_leg_bl', name: 'Perna Esq', parentJointId: 'pelvis', role: 'upper_leg_bl', pivot: { x: -3, y: 9, z: 0 } });
  b.addJoint({ id: 'upper_leg_br', name: 'Perna Dir', parentJointId: 'pelvis', role: 'upper_leg_br', pivot: { x: 3, y: 9, z: 0 } });
  b.box('pelvis', -4, 9, -3, 8, 4, 6, '#2b272a', 'mat_rock');
  b.box('torso', -6, 13, -4, 12, 9, 8, '#363034', 'mat_rock');
  b.box('torso', -2, 16, 4, 4, 4, 1, '#ff6a1a', 'mat_ember');
  b.box('head', -3, 22, -3, 6, 5, 6, '#453b3e', 'mat_rock');
  b.box('head', -2, 24, 3, 4, 1, 1, '#ff6a1a', 'mat_ember');
  b.box('upper_leg_fl', -9, 10, -2, 3, 11, 4, '#453b3e', 'mat_rock');
  b.box('upper_leg_fl', -9, 8, -2, 3, 2, 4, '#ff6a1a', 'mat_ember');
  b.box('upper_leg_fr', 6, 10, -2, 3, 11, 4, '#453b3e', 'mat_rock');
  b.box('upper_leg_fr', 6, 8, -2, 3, 2, 4, '#ff6a1a', 'mat_ember');
  b.box('upper_leg_bl', -5, 0, -2, 4, 9, 4, '#2b272a', 'mat_rock');
  b.box('upper_leg_br', 1, 0, -2, 4, 9, 4, '#2b272a', 'mat_rock');
  b.addCollider('col_body', 'capsule', { x: 0, y: 13, z: 0 }, { x: 14, y: 27, z: 10 });
  return b;
}

function buildFishSpec({ speciesId, name, visualId, relPath, colors, heightMeters, isShark = false }) {
  const b = new CreatureMfsBuilder({
    speciesId, name, visualId, subcategory: 'aquatic', relPath,
    baseUnitCm: isShark ? 7 : 4, targetHeightMeters: heightMeters, rigProfile: 'aquatic_fish_v1', domain: 'aquatic',
  });
  b.addMaterial(makeMat('mat_scale', 'Escamas', 0.35, 0.08));
  b.addMaterial(makeMat('mat_fin', 'Nadadeiras', 0.4, 0.05));
  b.addJoint({ id: 'torso', name: 'Corpo', parentJointId: null, role: 'torso', pivot: { x: 0, y: 2, z: 0 } });
  b.addJoint({ id: 'tail', name: 'Cauda', parentJointId: 'torso', role: 'tail', pivot: { x: 0, y: 2, z: isShark ? -6 : -3 } });
  if (isShark) {
    b.box('torso', -3, 1, -6, 6, 4, 12, colors.primary, 'mat_scale');
    b.box('torso', -2, 0, -5, 4, 1, 10, colors.secondary, 'mat_scale');
    b.box('torso', -2, 2, 6, 4, 2, 4, colors.primary, 'mat_scale');
    b.box('torso', -1, 5, -1, 2, 4, 3, colors.accent, 'mat_fin');
    b.box('torso', -6, 1, 1, 3, 1, 3, colors.primary, 'mat_fin');
    b.box('torso', 3, 1, 1, 3, 1, 3, colors.primary, 'mat_fin');
    b.box('tail', -1, 1, -11, 2, 4, 5, colors.accent, 'mat_fin');
  } else {
    b.box('torso', -1, 1, -3, 2, 3, 6, colors.primary, 'mat_scale');
    b.box('torso', -1, 0, -2, 2, 1, 4, colors.secondary, 'mat_scale');
    b.box('torso', 0, 4, -1, 1, 2, 2, colors.accent, 'mat_fin');
    b.box('tail', 0, 1, -6, 1, 3, 3, colors.accent, 'mat_fin');
  }
  b.addCollider('col_body', 'capsule', { x: 0, y: 2, z: 0 }, { x: 6, y: 5, z: 12 });
  return b;
}

function buildRaySpec() {
  const b = new CreatureMfsBuilder({
    speciesId: 'abyssal_leviathan_ray', name: 'Arraia Abissal', visualId: 'arraia_abissal',
    subcategory: 'aquatic', relPath: 'creatures/aquatic/abyssal-ray/arraia_abissal.mfs',
    baseUnitCm: 8, targetHeightMeters: 0.56, rigProfile: 'aquatic_ray_v1', domain: 'aquatic',
  });
  b.addMaterial(makeMat('mat_body', 'Couro Abissal', 0.36, 0.08));
  b.addMaterial(makeMat('mat_glow', 'Bioluminescência', 0.25, 0.1, { emissive: '#06b6d4', emissiveIntensity: 0.9 }));
  b.addJoint({ id: 'torso', name: 'Corpo', parentJointId: null, role: 'torso', pivot: { x: 0, y: 2, z: 0 } });
  b.addJoint({ id: 'wing_inner_l', name: 'Asa Esq', parentJointId: 'torso', role: 'wing_inner_l', pivot: { x: -3, y: 2, z: 0 } });
  b.addJoint({ id: 'wing_inner_r', name: 'Asa Dir', parentJointId: 'torso', role: 'wing_inner_r', pivot: { x: 3, y: 2, z: 0 } });
  b.addJoint({ id: 'tail', name: 'Cauda', parentJointId: 'torso', role: 'tail', pivot: { x: 0, y: 2, z: -5 } });
  b.box('torso', -3, 1, -5, 6, 3, 11, '#162942', 'mat_body');
  b.box('torso', -2, 4, 2, 1, 1, 2, '#22d3ee', 'mat_glow');
  b.box('torso', 1, 4, 2, 1, 1, 2, '#22d3ee', 'mat_glow');
  b.box('wing_inner_l', -11, 1, -3, 8, 1, 7, '#0f1a2b', 'mat_body');
  b.box('wing_inner_l', -12, 1, -2, 1, 1, 4, '#22d3ee', 'mat_glow');
  b.box('wing_inner_r', 3, 1, -3, 8, 1, 7, '#0f1a2b', 'mat_body');
  b.box('wing_inner_r', 11, 1, -2, 1, 1, 4, '#22d3ee', 'mat_glow');
  b.box('tail', -1, 1, -13, 2, 1, 8, '#22d3ee', 'mat_glow');
  b.addCollider('col_body', 'capsule', { x: 0, y: 2, z: 0 }, { x: 16, y: 5, z: 14 });
  return b;
}

function buildGenericBirdSpec({ speciesId, name, visualId, subcategory, relPath, colors, heightMeters, isWyvern = false }) {
  const b = new CreatureMfsBuilder({
    speciesId, name, visualId, subcategory, relPath,
    baseUnitCm: isWyvern ? 7.5 : 4.2, targetHeightMeters: heightMeters, rigProfile: isWyvern ? 'avian_wyvern_v1' : 'avian_bird_v1', domain: 'flying',
  });
  b.addMaterial(makeMat('mat_plumage', 'Plumagem', 0.72, 0.05));
  b.addMaterial(makeMat('mat_accent', 'Detalhes', 0.45, 0.1, { emissive: colors.emissive ?? '#000000', emissiveIntensity: colors.emissive ? 0.8 : 0 }));
  b.addJoint({ id: 'torso', name: 'Tronco', parentJointId: null, role: 'torso', pivot: { x: 0, y: 3, z: 0 } });
  b.addJoint({ id: 'head', name: 'Cabeça', parentJointId: 'torso', role: 'head', pivot: { x: 0, y: 4, z: 4 } });
  b.addJoint({ id: 'tail', name: 'Cauda', parentJointId: 'torso', role: 'tail', pivot: { x: 0, y: 3, z: -4 } });
  b.addJoint({ id: 'wing_inner_l', name: 'Asa Int Esq', parentJointId: 'torso', role: 'wing_inner_l', pivot: { x: -2, y: 4, z: 0 } });
  b.addJoint({ id: 'wing_outer_l', name: 'Asa Ext Esq', parentJointId: 'wing_inner_l', role: 'wing_outer_l', pivot: { x: -6, y: 4, z: 0 } });
  b.addJoint({ id: 'wing_inner_r', name: 'Asa Int Dir', parentJointId: 'torso', role: 'wing_inner_r', pivot: { x: 2, y: 4, z: 0 } });
  b.addJoint({ id: 'wing_outer_r', name: 'Asa Ext Dir', parentJointId: 'wing_inner_r', role: 'wing_outer_r', pivot: { x: 6, y: 4, z: 0 } });

  b.box('torso', -2, 1, -4, 4, 3, 8, colors.primary, 'mat_plumage');
  b.box('head', -1, 3, 4, 3, 3, 3, colors.secondary, 'mat_plumage');
  b.box('head', 0, 3, 7, 1, 1, 2, colors.accent, 'mat_accent');
  if (isWyvern) {
    b.box('head', -2, 6, 4, 1, 2, 1, colors.accent, 'mat_accent');
    b.box('head', 1, 6, 4, 1, 2, 1, colors.accent, 'mat_accent');
  }
  b.box('tail', -2, 3, -8, 4, 1, 4, colors.primary, 'mat_plumage');
  b.box('wing_inner_l', -6, 4, -2, 4, 1, 4, colors.secondary, 'mat_plumage');
  b.box('wing_outer_l', -11, 4, -2, 5, 1, 3, colors.accent, 'mat_accent');
  b.box('wing_inner_r', 2, 4, -2, 4, 1, 4, colors.secondary, 'mat_plumage');
  b.box('wing_outer_r', 6, 4, -2, 5, 1, 3, colors.accent, 'mat_accent');
  b.addCollider('col_body', 'capsule', { x: 0, y: 3, z: 0 }, { x: 8, y: 6, z: 12 });
  return b;
}

const SPECS = [
  buildDeerSpec(),
  buildBoarSpec(),
  buildHareSpec(),
  buildWolfSpec(),
  buildBearSpec(),
  buildEagleSpec(),
  buildGenericQuadruped({
    speciesId: 'highland_aurochs', name: 'Auroque das Terras Altas', visualId: 'auroque',
    subcategory: 'herbivores', relPath: 'creatures/herbivores/aurochs/auroque.mfs',
    colors: { primary: '#4b3629', secondary: '#2c2019', accent: '#e6dcc8' }, heightMeters: 1.68, hasHorns: true,
  }),
  buildGenericQuadruped({
    speciesId: 'dune_stalker', name: 'Predador das Dunas', visualId: 'predador_dunas',
    subcategory: 'predators', relPath: 'creatures/predators/stalker/predador_dunas.mfs',
    colors: { primary: '#b8844c', secondary: '#694225', accent: '#3b2414', emissive: '#ef4444' }, heightMeters: 0.85, hasHorns: false,
  }),
  buildToadSpec(),
  buildGolemSpec(),
  buildFishSpec({
    speciesId: 'river_trout', name: 'Truta Fluvial', visualId: 'truta',
    relPath: 'creatures/aquatic/trout/truta.mfs',
    colors: { primary: '#5c7d7c', secondary: '#c9d6d0', accent: '#d98a5b' }, heightMeters: 0.3,
  }),
  buildFishSpec({
    speciesId: 'coral_reef_fish', name: 'Peixe-Coral', visualId: 'peixe_coral',
    relPath: 'creatures/aquatic/reef-fish/peixe_coral.mfs',
    colors: { primary: '#f59e0b', secondary: '#fef3c7', accent: '#0ea5e9' }, heightMeters: 0.28,
  }),
  buildFishSpec({
    speciesId: 'reef_shark', name: 'Tubarão dos Recifes', visualId: 'tubarao',
    relPath: 'creatures/aquatic/shark/tubarao.mfs',
    colors: { primary: '#4c6273', secondary: '#d9e4ec', accent: '#2e3f4d' }, heightMeters: 0.62, isShark: true,
  }),
  buildRaySpec(),
  buildGenericBirdSpec({
    speciesId: 'forest_songbird', name: 'Pássaro Canoro', visualId: 'passaro_canoro',
    subcategory: 'birds', relPath: 'creatures/birds/songbird/passaro_canoro.mfs',
    colors: { primary: '#3b82f6', secondary: '#fef08a', accent: '#1e3a8a' }, heightMeters: 0.26,
  }),
  buildGenericBirdSpec({
    speciesId: 'coastal_gull', name: 'Gaivota Costeira', visualId: 'gaivota',
    subcategory: 'birds', relPath: 'creatures/birds/gull/gaivota.mfs',
    colors: { primary: '#f1f5f9', secondary: '#94a3b8', accent: '#f59e0b' }, heightMeters: 0.32,
  }),
  buildGenericBirdSpec({
    speciesId: 'aether_wyvern', name: 'Serpe Etérea', visualId: 'serpe_eterea',
    subcategory: 'extraordinary', relPath: 'creatures/extraordinary/wyvern/serpe_eterea.mfs',
    colors: { primary: '#1e293b', secondary: '#38bdf8', accent: '#a855f7', emissive: '#38bdf8' }, heightMeters: 0.95, isWyvern: true,
  }),
];

async function run() {
  const { parseMfsText } = await import(
    pathToFileURL(path.resolve(ROOT_DIR, 'src/game/assets/mfsParser.ts')).href
  );

  const catalogPath = path.resolve(ROOT_DIR, 'public/assets/models/asset-catalog.json');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const registryRecords = [];

  for (const builder of SPECS) {
    const doc = builder.toDocument();
    const outPath = path.resolve(ROOT_DIR, 'public/assets/models', builder.spec.relPath);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const json = `${JSON.stringify(doc, null, 2)}\n`;
    fs.writeFileSync(outPath, json, 'utf8');

    const parsed = parseMfsText(json);
    const publicPath = `/assets/models/${builder.spec.relPath}`;
    const assetId = `creature_${builder.spec.speciesId}`;
    const record = {
      id: assetId,
      name: builder.spec.name,
      category: 'creatures',
      subcategory: builder.spec.subcategory,
      visualId: builder.spec.visualId,
      originalPath: publicPath,
      convertedPath: publicPath,
      sourceFormat: 'MYTHFORGE_MFS',
      convertedFormat: 'MFS_RIG',
      sourceSchemaVersion: parsed.version,
      dimensions: {
        voxels: {
          width: parsed.boundsVoxels.width,
          height: parsed.boundsVoxels.height,
          depth: parsed.boundsVoxels.depth,
        },
        meters: parsed.dimensionsMeters,
        voxelSizeMeters: parsed.voxelSizeMeters,
        baseUnitCm: parsed.baseUnitCm,
        unitVoxelCount: parsed.expandedVoxels.length,
        sourceEntryCount: parsed.sourceBoxCount,
      },
      scale: {
        native: 1,
        hand: 1,
        worldDrop: 1,
        preview: 1,
      },
      orientationDeg: { x: 0, y: 0, z: 0 },
      pivotMode: 'bottom-center',
      materials: parsed.materialIds,
      palette: parsed.paletteHex,
      importDate: '2026-12-16',
      version: '1.0.0',
      status: 'integrated',
      notes: `Modelo voxel 3D articulado oficial (.mfs v1.4.0) da espécie ${builder.spec.speciesId} (${parsed.joints.length} juntas, ${parsed.expandedVoxels.length} voxels).`,
    };

    const existingIdx = catalog.assets.findIndex((a) => a.id === assetId);
    if (existingIdx >= 0) catalog.assets[existingIdx] = record;
    else catalog.assets.push(record);
    registryRecords.push(record);
  }

  fs.writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  console.log(`Generated ${SPECS.length} MFS creature models and updated asset-catalog.json`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
