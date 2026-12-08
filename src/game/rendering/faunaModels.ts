import * as THREE from 'three';
import {
  FAUNA_CATALOG,
  FaunaSpeciesDef,
  FaunaSpeciesId,
} from '../fauna/faunaCatalog';
import { FaunaActor } from '../fauna/faunaPopulation';

export interface FaunaRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot?: THREE.Group;
  tailPivot?: THREE.Group;
  wingL?: THREE.Group;
  wingR?: THREE.Group;
  legFL?: THREE.Group;
  legFR?: THREE.Group;
  legBL?: THREE.Group;
  legBR?: THREE.Group;
  baseScale: number;
  baseBodyY: number;
  shadowEligible: boolean;
  castsShadowActive: boolean;
}

interface SpeciesMaterialSet {
  primary: THREE.MeshStandardMaterial;
  secondary: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  emissive: THREE.MeshStandardMaterial;
}

class FaunaResourceCache {
  private readonly geometries = new Map<string, THREE.BufferGeometry>();
  private readonly materials = new Map<string, SpeciesMaterialSet>();

  public getGeo(key: string, factory: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let g = this.geometries.get(key);
    if (!g) {
      g = factory();
      this.geometries.set(key, g);
    }
    return g;
  }

  public getMaterials(species: FaunaSpeciesDef): SpeciesMaterialSet {
    let set = this.materials.get(species.id);
    if (!set) {
      const isScaleOrArmor =
        species.archetype === 'stalker' ||
        species.archetype === 'golem' ||
        species.archetype === 'wyvern';
      const isAquatic = species.domain === 'aquatic';
      const roughPrimary = isAquatic ? 0.36 : isScaleOrArmor ? 0.78 : 0.72;

      set = {
        primary: new THREE.MeshStandardMaterial({
          color: species.primaryColor,
          roughness: roughPrimary,
          metalness: isScaleOrArmor ? 0.14 : 0.04,
        }),
        secondary: new THREE.MeshStandardMaterial({
          color: species.secondaryColor,
          roughness: isAquatic ? 0.32 : 0.74,
          metalness: 0.04,
        }),
        accent: new THREE.MeshStandardMaterial({
          color: species.accentColor,
          roughness: species.archetype === 'golem' ? 0.45 : 0.56,
          metalness: species.archetype === 'stag' ? 0.08 : 0.12,
        }),
        emissive: new THREE.MeshStandardMaterial({
          color: species.emissiveColor || species.accentColor,
          emissive: species.emissiveColor || 0x000000,
          emissiveIntensity: species.emissiveIntensity,
          roughness: 0.28,
          metalness: 0.1,
        }),
      };
      this.materials.set(species.id, set);
    }
    return set;
  }

  public disposeAll(): void {
    for (const g of this.geometries.values()) {
      g.dispose();
    }
    this.geometries.clear();
    for (const m of this.materials.values()) {
      m.primary.dispose();
      m.secondary.dispose();
      m.accent.dispose();
      m.emissive.dispose();
    }
    this.materials.clear();
  }
}

export function createFaunaResourceCache(): FaunaResourceCache {
  return new FaunaResourceCache();
}

function makeLegPivot(
  cache: FaunaResourceCache,
  mat: THREE.Material,
  hoofMat: THREE.Material,
  x: number,
  y: number,
  z: number,
  radiusTop: number,
  radiusBot: number,
  len: number,
): THREE.Group {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  const legGeo = cache.getGeo(
    `leg_${radiusTop}_${radiusBot}_${len}`,
    () => new THREE.CylinderGeometry(radiusTop, radiusBot, len, 6),
  );
  const leg = new THREE.Mesh(legGeo, mat);
  leg.position.y = -len * 0.5;
  pivot.add(leg);

  const hoofGeo = cache.getGeo(
    `hoof_${radiusBot}`,
    () => new THREE.CylinderGeometry(radiusBot * 1.1, radiusBot * 1.25, Math.min(0.14, len * 0.22), 6),
  );
  const hoof = new THREE.Mesh(hoofGeo, hoofMat);
  hoof.position.y = -len + Math.min(0.07, len * 0.11);
  pivot.add(hoof);

  return pivot;
}

/**
 * Builds a composite procedural 3D fauna rig with articulated limbs/wings/tail,
 * shared cached geometries, and grounded bottom-center pivot for terrestrial walkers.
 */
export function buildFaunaRig(
  speciesId: FaunaSpeciesId,
  cache: FaunaResourceCache,
  scale = 1,
): FaunaRig {
  const sp = FAUNA_CATALOG[speciesId];
  const mats = cache.getMaterials(sp);
  const root = new THREE.Group();
  root.name = `Fauna_${speciesId}`;
  root.userData.cameraFadeIgnore = true;
  root.userData.cameraNoFade = true;

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const rig: FaunaRig = {
    root,
    bodyPivot,
    baseScale: scale,
    baseBodyY: 0,
    shadowEligible: sp.domain !== 'aquatic' || sp.radius >= 0.75,
    castsShadowActive: false,
  };

  switch (sp.archetype) {
    case 'stag': {
      const legLen = 0.72;
      bodyPivot.position.y = legLen + 0.14;
      rig.baseBodyY = bodyPivot.position.y;

      const torso = new THREE.Mesh(
        cache.getGeo('stag_torso', () => new THREE.CapsuleGeometry(0.24, 0.72, 4, 8)),
        mats.primary,
      );
      torso.rotation.x = Math.PI * 0.5;
      bodyPivot.add(torso);

      const belly = new THREE.Mesh(
        cache.getGeo('stag_belly', () => new THREE.CapsuleGeometry(0.19, 0.58, 4, 8)),
        mats.secondary,
      );
      belly.rotation.x = Math.PI * 0.5;
      belly.position.set(0, -0.06, 0);
      bodyPivot.add(belly);

      const headPivot = new THREE.Group();
      headPivot.position.set(0, 0.14, 0.44);
      bodyPivot.add(headPivot);
      rig.headPivot = headPivot;

      const neck = new THREE.Mesh(
        cache.getGeo('stag_neck', () => new THREE.CylinderGeometry(0.11, 0.16, 0.46, 7)),
        mats.primary,
      );
      neck.position.set(0, 0.18, 0.08);
      neck.rotation.x = 0.42;
      headPivot.add(neck);

      const head = new THREE.Mesh(
        cache.getGeo('stag_head', () => new THREE.BoxGeometry(0.18, 0.18, 0.34)),
        mats.primary,
      );
      head.position.set(0, 0.42, 0.22);
      headPivot.add(head);

      const antlerGeo = cache.getGeo('stag_antler', () => new THREE.CylinderGeometry(0.018, 0.03, 0.46, 5));
      for (const s of [-1, 1]) {
        const beam = new THREE.Mesh(antlerGeo, mats.accent);
        beam.position.set(s * 0.12, 0.65, 0.16);
        beam.rotation.set(-0.25, 0, -s * 0.42);
        headPivot.add(beam);

        const tine = new THREE.Mesh(
          cache.getGeo('stag_tine', () => new THREE.CylinderGeometry(0.012, 0.02, 0.22, 5)),
          mats.accent,
        );
        tine.position.set(s * 0.2, 0.72, 0.24);
        tine.rotation.set(0.45, 0, -s * 0.15);
        headPivot.add(tine);
      }

      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, 0.08, -0.46);
      const tail = new THREE.Mesh(
        cache.getGeo('stag_tail', () => new THREE.ConeGeometry(0.07, 0.22, 6)),
        mats.secondary,
      );
      tail.rotation.x = -2.1;
      tail.position.set(0, -0.04, -0.08);
      tailPivot.add(tail);
      bodyPivot.add(tailPivot);
      rig.tailPivot = tailPivot;

      rig.legFL = makeLegPivot(cache, mats.primary, mats.accent, -0.15, -0.14, 0.32, 0.065, 0.04, legLen);
      rig.legFR = makeLegPivot(cache, mats.primary, mats.accent, 0.15, -0.14, 0.32, 0.065, 0.04, legLen);
      rig.legBL = makeLegPivot(cache, mats.primary, mats.accent, -0.16, -0.14, -0.32, 0.075, 0.042, legLen);
      rig.legBR = makeLegPivot(cache, mats.primary, mats.accent, 0.16, -0.14, -0.32, 0.075, 0.042, legLen);
      bodyPivot.add(rig.legFL, rig.legFR, rig.legBL, rig.legBR);
      break;
    }

    case 'aurochs': {
      const legLen = 0.62;
      bodyPivot.position.y = legLen + 0.22;
      rig.baseBodyY = bodyPivot.position.y;

      const torso = new THREE.Mesh(
        cache.getGeo('aur_torso', () => new THREE.CapsuleGeometry(0.4, 0.88, 5, 8)),
        mats.primary,
      );
      torso.rotation.x = Math.PI * 0.5;
      bodyPivot.add(torso);

      const hump = new THREE.Mesh(
        cache.getGeo('aur_hump', () => new THREE.SphereGeometry(0.44, 8, 6)),
        mats.secondary,
      );
      hump.position.set(0, 0.18, 0.34);
      bodyPivot.add(hump);

      const headPivot = new THREE.Group();
      headPivot.position.set(0, 0.04, 0.62);
      bodyPivot.add(headPivot);
      rig.headPivot = headPivot;

      const head = new THREE.Mesh(
        cache.getGeo('aur_head', () => new THREE.BoxGeometry(0.38, 0.38, 0.42)),
        mats.secondary,
      );
      head.position.set(0, -0.02, 0.18);
      headPivot.add(head);

      const hornGeo = cache.getGeo('aur_horn', () => new THREE.ConeGeometry(0.065, 0.44, 6));
      for (const s of [-1, 1]) {
        const horn = new THREE.Mesh(hornGeo, mats.accent);
        horn.position.set(s * 0.28, 0.12, 0.26);
        horn.rotation.set(0.55, 0, -s * 1.15);
        headPivot.add(horn);
      }

      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, 0.12, -0.62);
      const tail = new THREE.Mesh(
        cache.getGeo('aur_tail', () => new THREE.CylinderGeometry(0.03, 0.02, 0.52, 5)),
        mats.secondary,
      );
      tail.position.y = -0.24;
      tailPivot.add(tail);
      bodyPivot.add(tailPivot);
      rig.tailPivot = tailPivot;

      rig.legFL = makeLegPivot(cache, mats.secondary, mats.accent, -0.26, -0.22, 0.38, 0.11, 0.08, legLen);
      rig.legFR = makeLegPivot(cache, mats.secondary, mats.accent, 0.26, -0.22, 0.38, 0.11, 0.08, legLen);
      rig.legBL = makeLegPivot(cache, mats.primary, mats.accent, -0.24, -0.22, -0.38, 0.1, 0.075, legLen);
      rig.legBR = makeLegPivot(cache, mats.primary, mats.accent, 0.24, -0.22, -0.38, 0.1, 0.075, legLen);
      bodyPivot.add(rig.legFL, rig.legFR, rig.legBL, rig.legBR);
      break;
    }

    case 'wolf':
    case 'stalker': {
      const isStalker = sp.archetype === 'stalker';
      const legLen = isStalker ? 0.42 : 0.48;
      bodyPivot.position.y = legLen + 0.1;
      rig.baseBodyY = bodyPivot.position.y;

      const torso = new THREE.Mesh(
        cache.getGeo(
          isStalker ? 'stk_torso' : 'wlf_torso',
          () => new THREE.CapsuleGeometry(isStalker ? 0.22 : 0.2, isStalker ? 0.68 : 0.62, 4, 8),
        ),
        mats.primary,
      );
      torso.rotation.x = Math.PI * 0.5;
      bodyPivot.add(torso);

      const ruff = new THREE.Mesh(
        cache.getGeo('wlf_ruff', () => new THREE.SphereGeometry(0.24, 7, 6)),
        mats.secondary,
      );
      ruff.position.set(0, 0.04, 0.25);
      bodyPivot.add(ruff);

      const headPivot = new THREE.Group();
      headPivot.position.set(0, 0.12, 0.42);
      bodyPivot.add(headPivot);
      rig.headPivot = headPivot;

      const skull = new THREE.Mesh(
        cache.getGeo('wlf_skull', () => new THREE.BoxGeometry(0.22, 0.2, 0.26)),
        mats.primary,
      );
      skull.position.set(0, 0.05, 0.12);
      headPivot.add(skull);

      const snout = new THREE.Mesh(
        cache.getGeo('wlf_snout', () => new THREE.ConeGeometry(0.085, 0.22, 6)),
        mats.secondary,
      );
      snout.rotation.x = Math.PI * 0.5;
      snout.position.set(0, 0.01, 0.3);
      headPivot.add(snout);

      for (const s of [-1, 1]) {
        const ear = new THREE.Mesh(
          cache.getGeo('wlf_ear', () => new THREE.ConeGeometry(0.05, 0.14, 4)),
          mats.accent,
        );
        ear.position.set(s * 0.09, 0.19, 0.08);
        headPivot.add(ear);

        const eye = new THREE.Mesh(
          cache.getGeo('wlf_eye', () => new THREE.SphereGeometry(0.025, 5, 5)),
          mats.emissive,
        );
        eye.position.set(s * 0.08, 0.08, 0.23);
        headPivot.add(eye);
      }

      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, 0.05, -0.44);
      const tail = new THREE.Mesh(
        cache.getGeo(
          isStalker ? 'stk_tail' : 'wlf_tail',
          () => new THREE.ConeGeometry(0.08, isStalker ? 0.56 : 0.42, 6),
        ),
        isStalker ? mats.accent : mats.secondary,
      );
      tail.rotation.x = isStalker ? -0.9 : -2.2;
      tail.position.set(0, isStalker ? 0.16 : -0.05, -0.2);
      tailPivot.add(tail);
      bodyPivot.add(tailPivot);
      rig.tailPivot = tailPivot;

      rig.legFL = makeLegPivot(cache, mats.primary, mats.accent, -0.14, -0.1, 0.28, 0.06, 0.04, legLen);
      rig.legFR = makeLegPivot(cache, mats.primary, mats.accent, 0.14, -0.1, 0.28, 0.06, 0.04, legLen);
      rig.legBL = makeLegPivot(cache, mats.primary, mats.accent, -0.14, -0.1, -0.28, 0.065, 0.04, legLen);
      rig.legBR = makeLegPivot(cache, mats.primary, mats.accent, 0.14, -0.1, -0.28, 0.065, 0.04, legLen);
      bodyPivot.add(rig.legFL, rig.legFR, rig.legBL, rig.legBR);
      break;
    }

    case 'toad': {
      bodyPivot.position.y = 0.22;
      rig.baseBodyY = 0.22;

      const body = new THREE.Mesh(
        cache.getGeo('toad_body', () => new THREE.SphereGeometry(0.28, 8, 6)),
        mats.primary,
      );
      body.scale.set(1.1, 0.72, 1.25);
      bodyPivot.add(body);

      const throat = new THREE.Mesh(
        cache.getGeo('toad_throat', () => new THREE.SphereGeometry(0.18, 7, 6)),
        mats.secondary,
      );
      throat.position.set(0, -0.06, 0.16);
      bodyPivot.add(throat);

      for (const s of [-1, 1]) {
        const eye = new THREE.Mesh(
          cache.getGeo('toad_eye', () => new THREE.SphereGeometry(0.065, 6, 5)),
          mats.accent,
        );
        eye.position.set(s * 0.15, 0.16, 0.22);
        bodyPivot.add(eye);
      }

      rig.legFL = makeLegPivot(cache, mats.primary, mats.accent, -0.22, -0.02, 0.16, 0.055, 0.04, 0.2);
      rig.legFR = makeLegPivot(cache, mats.primary, mats.accent, 0.22, -0.02, 0.16, 0.055, 0.04, 0.2);
      rig.legBL = makeLegPivot(cache, mats.secondary, mats.accent, -0.26, -0.04, -0.16, 0.08, 0.05, 0.2);
      rig.legBR = makeLegPivot(cache, mats.secondary, mats.accent, 0.26, -0.04, -0.16, 0.08, 0.05, 0.2);
      bodyPivot.add(rig.legFL, rig.legFR, rig.legBL, rig.legBR);
      break;
    }

    case 'golem': {
      const legLen = 0.92;
      bodyPivot.position.y = legLen + 0.55;
      rig.baseBodyY = bodyPivot.position.y;

      const chest = new THREE.Mesh(
        cache.getGeo('gol_chest', () => new THREE.DodecahedronGeometry(0.68, 0)),
        mats.primary,
      );
      chest.scale.set(1.18, 1.05, 0.85);
      bodyPivot.add(chest);

      const core = new THREE.Mesh(
        cache.getGeo('gol_core', () => new THREE.OctahedronGeometry(0.32, 0)),
        mats.emissive,
      );
      core.position.set(0, 0.02, 0.44);
      bodyPivot.add(core);

      const headPivot = new THREE.Group();
      headPivot.position.set(0, 0.68, 0.12);
      const head = new THREE.Mesh(
        cache.getGeo('gol_head', () => new THREE.BoxGeometry(0.42, 0.42, 0.42)),
        mats.secondary,
      );
      headPivot.add(head);
      const visor = new THREE.Mesh(
        cache.getGeo('gol_visor', () => new THREE.BoxGeometry(0.32, 0.09, 0.06)),
        mats.emissive,
      );
      visor.position.set(0, 0.04, 0.21);
      headPivot.add(visor);
      bodyPivot.add(headPivot);
      rig.headPivot = headPivot;

      // Heavy arms use legFL/legFR pivots while legs use legBL/legBR
      rig.legFL = makeLegPivot(cache, mats.secondary, mats.emissive, -0.78, 0.28, 0.06, 0.22, 0.18, 1.05);
      rig.legFR = makeLegPivot(cache, mats.secondary, mats.emissive, 0.78, 0.28, 0.06, 0.22, 0.18, 1.05);
      rig.legBL = makeLegPivot(cache, mats.primary, mats.secondary, -0.34, -0.55, 0, 0.24, 0.22, legLen);
      rig.legBR = makeLegPivot(cache, mats.primary, mats.secondary, 0.34, -0.55, 0, 0.24, 0.22, legLen);
      bodyPivot.add(rig.legFL, rig.legFR, rig.legBL, rig.legBR);
      break;
    }

    case 'trout':
    case 'reef_fish': {
      const isReef = sp.archetype === 'reef_fish';
      const body = new THREE.Mesh(
        cache.getGeo(
          isReef ? 'rf_body' : 'trt_body',
          () => new THREE.SphereGeometry(isReef ? 0.16 : 0.13, 8, 6),
        ),
        mats.primary,
      );
      body.scale.set(isReef ? 0.62 : 0.72, isReef ? 1.15 : 0.85, isReef ? 1.45 : 2.1);
      bodyPivot.add(body);

      const stripe = new THREE.Mesh(
        cache.getGeo('fish_stripe', () => new THREE.BoxGeometry(0.16, 0.2, 0.12)),
        mats.secondary,
      );
      bodyPivot.add(stripe);

      const dorsal = new THREE.Mesh(
        cache.getGeo('fish_dorsal', () => new THREE.ConeGeometry(0.08, 0.18, 4)),
        mats.accent,
      );
      dorsal.rotation.x = -0.35;
      dorsal.position.set(0, 0.16, -0.02);
      bodyPivot.add(dorsal);

      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, 0, isReef ? -0.22 : -0.26);
      const tailFin = new THREE.Mesh(
        cache.getGeo('fish_tail', () => new THREE.ConeGeometry(0.14, 0.22, 4)),
        mats.accent,
      );
      tailFin.rotation.x = -Math.PI * 0.5;
      tailFin.scale.set(0.35, 1, 1);
      tailFin.position.z = -0.09;
      tailPivot.add(tailFin);
      bodyPivot.add(tailPivot);
      rig.tailPivot = tailPivot;
      break;
    }

    case 'shark': {
      const torso = new THREE.Mesh(
        cache.getGeo('shk_body', () => new THREE.CapsuleGeometry(0.26, 0.92, 5, 8)),
        mats.primary,
      );
      torso.rotation.x = Math.PI * 0.5;
      bodyPivot.add(torso);

      const belly = new THREE.Mesh(
        cache.getGeo('shk_belly', () => new THREE.CapsuleGeometry(0.21, 0.75, 4, 8)),
        mats.secondary,
      );
      belly.rotation.x = Math.PI * 0.5;
      belly.position.set(0, -0.08, 0.04);
      bodyPivot.add(belly);

      const snout = new THREE.Mesh(
        cache.getGeo('shk_snout', () => new THREE.ConeGeometry(0.22, 0.48, 7)),
        mats.primary,
      );
      snout.rotation.x = Math.PI * 0.5;
      snout.position.set(0, 0.02, 0.65);
      bodyPivot.add(snout);

      const dorsal = new THREE.Mesh(
        cache.getGeo('shk_dorsal', () => new THREE.ConeGeometry(0.14, 0.44, 4)),
        mats.accent,
      );
      dorsal.rotation.x = -0.35;
      dorsal.scale.set(0.3, 1, 1);
      dorsal.position.set(0, 0.36, -0.02);
      bodyPivot.add(dorsal);

      for (const s of [-1, 1]) {
        const pec = new THREE.Mesh(
          cache.getGeo('shk_pec', () => new THREE.BoxGeometry(0.42, 0.04, 0.22)),
          mats.primary,
        );
        pec.position.set(s * 0.32, -0.1, 0.18);
        pec.rotation.y = -s * 0.35;
        bodyPivot.add(pec);
      }

      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, 0, -0.62);
      const tailFin = new THREE.Mesh(
        cache.getGeo('shk_tail', () => new THREE.ConeGeometry(0.28, 0.48, 4)),
        mats.accent,
      );
      tailFin.rotation.x = -Math.PI * 0.5;
      tailFin.scale.set(0.25, 1, 1.3);
      tailFin.position.z = -0.22;
      tailPivot.add(tailFin);
      bodyPivot.add(tailPivot);
      rig.tailPivot = tailPivot;
      break;
    }

    case 'abyssal_ray': {
      const core = new THREE.Mesh(
        cache.getGeo('ray_core', () => new THREE.SphereGeometry(0.45, 8, 6)),
        mats.primary,
      );
      core.scale.set(1.1, 0.32, 1.65);
      bodyPivot.add(core);

      const wingGeo = cache.getGeo('ray_wing', () => new THREE.ConeGeometry(0.68, 1.25, 4));
      const wingL = new THREE.Group();
      const wingMeshL = new THREE.Mesh(wingGeo, mats.primary);
      wingMeshL.rotation.z = Math.PI * 0.5;
      wingMeshL.scale.set(0.22, 1, 0.9);
      wingMeshL.position.x = -0.62;
      const tipL = new THREE.Mesh(
        cache.getGeo('ray_tip', () => new THREE.SphereGeometry(0.11, 5, 5)),
        mats.emissive,
      );
      tipL.position.set(-1.12, 0, -0.08);
      wingL.add(wingMeshL, tipL);

      const wingR = new THREE.Group();
      const wingMeshR = new THREE.Mesh(wingGeo, mats.primary);
      wingMeshR.rotation.z = -Math.PI * 0.5;
      wingMeshR.scale.set(0.22, 1, 0.9);
      wingMeshR.position.x = 0.62;
      const tipR = new THREE.Mesh(
        cache.getGeo('ray_tip', () => new THREE.SphereGeometry(0.11, 5, 5)),
        mats.emissive,
      );
      tipR.position.set(1.12, 0, -0.08);
      wingR.add(wingMeshR, tipR);

      bodyPivot.add(wingL, wingR);
      rig.wingL = wingL;
      rig.wingR = wingR;

      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, 0, -0.72);
      const whip = new THREE.Mesh(
        cache.getGeo('ray_tail', () => new THREE.ConeGeometry(0.06, 1.35, 5)),
        mats.emissive,
      );
      whip.rotation.x = -Math.PI * 0.5;
      whip.position.z = -0.66;
      tailPivot.add(whip);
      bodyPivot.add(tailPivot);
      rig.tailPivot = tailPivot;
      break;
    }

    case 'songbird':
    case 'gull':
    case 'eagle': {
      const sizeMul = sp.archetype === 'songbird' ? 0.65 : sp.archetype === 'gull' ? 1.0 : 1.38;
      bodyPivot.position.y = 0.22 * sizeMul;
      rig.baseBodyY = bodyPivot.position.y;

      const body = new THREE.Mesh(
        cache.getGeo('bird_body', () => new THREE.SphereGeometry(0.16, 8, 6)),
        mats.primary,
      );
      body.scale.set(0.85 * sizeMul, 0.78 * sizeMul, 1.55 * sizeMul);
      bodyPivot.add(body);

      const headPivot = new THREE.Group();
      headPivot.position.set(0, 0.08 * sizeMul, 0.22 * sizeMul);
      const head = new THREE.Mesh(
        cache.getGeo('bird_head', () => new THREE.SphereGeometry(0.1, 7, 6)),
        sp.archetype === 'eagle' ? mats.secondary : mats.primary,
      );
      head.scale.setScalar(sizeMul);
      const beak = new THREE.Mesh(
        cache.getGeo('bird_beak', () => new THREE.ConeGeometry(0.045, 0.14, 5)),
        mats.accent,
      );
      beak.rotation.x = Math.PI * 0.5;
      beak.scale.setScalar(sizeMul);
      beak.position.set(0, -0.01 * sizeMul, 0.12 * sizeMul);
      headPivot.add(head, beak);
      bodyPivot.add(headPivot);
      rig.headPivot = headPivot;

      const wingSpan = 0.62 * sizeMul;
      const wingChord = 0.26 * sizeMul;
      const wingGeo = cache.getGeo('bird_wing', () => new THREE.BoxGeometry(1, 0.04, 1));

      const wingL = new THREE.Group();
      wingL.position.set(-0.1 * sizeMul, 0.04 * sizeMul, 0.04 * sizeMul);
      const wMeshL = new THREE.Mesh(wingGeo, mats.secondary);
      wMeshL.scale.set(wingSpan, 1, wingChord);
      wMeshL.position.x = -wingSpan * 0.5;
      wingL.add(wMeshL);

      const wingR = new THREE.Group();
      wingR.position.set(0.1 * sizeMul, 0.04 * sizeMul, 0.04 * sizeMul);
      const wMeshR = new THREE.Mesh(wingGeo, mats.secondary);
      wMeshR.scale.set(wingSpan, 1, wingChord);
      wMeshR.position.x = wingSpan * 0.5;
      wingR.add(wMeshR);

      bodyPivot.add(wingL, wingR);
      rig.wingL = wingL;
      rig.wingR = wingR;

      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, 0.02 * sizeMul, -0.24 * sizeMul);
      const tailFan = new THREE.Mesh(
        cache.getGeo('bird_tail', () => new THREE.BoxGeometry(0.22, 0.03, 0.26)),
        mats.primary,
      );
      tailFan.scale.setScalar(sizeMul);
      tailFan.position.z = -0.12 * sizeMul;
      tailPivot.add(tailFan);
      bodyPivot.add(tailPivot);
      rig.tailPivot = tailPivot;
      break;
    }

    case 'wyvern': {
      bodyPivot.position.y = 0.55;
      rig.baseBodyY = 0.55;

      const torso = new THREE.Mesh(
        cache.getGeo('wyv_torso', () => new THREE.CapsuleGeometry(0.26, 0.96, 5, 8)),
        mats.primary,
      );
      torso.rotation.x = Math.PI * 0.5;
      bodyPivot.add(torso);

      const headPivot = new THREE.Group();
      headPivot.position.set(0, 0.12, 0.65);
      const neck = new THREE.Mesh(
        cache.getGeo('wyv_neck', () => new THREE.CylinderGeometry(0.14, 0.2, 0.55, 6)),
        mats.primary,
      );
      neck.rotation.x = 0.6;
      neck.position.set(0, 0.14, 0.18);
      const skull = new THREE.Mesh(
        cache.getGeo('wyv_skull', () => new THREE.ConeGeometry(0.2, 0.48, 6)),
        mats.primary,
      );
      skull.rotation.x = Math.PI * 0.5;
      skull.position.set(0, 0.28, 0.46);
      headPivot.add(neck, skull);
      for (const s of [-1, 1]) {
        const horn = new THREE.Mesh(
          cache.getGeo('wyv_horn', () => new THREE.ConeGeometry(0.05, 0.34, 5)),
          mats.emissive,
        );
        horn.rotation.set(-0.75, 0, -s * 0.35);
        horn.position.set(s * 0.12, 0.4, 0.32);
        headPivot.add(horn);
      }
      bodyPivot.add(headPivot);
      rig.headPivot = headPivot;

      const wingGeo = cache.getGeo('wyv_wing', () => new THREE.ConeGeometry(0.85, 1.85, 4));
      const wingL = new THREE.Group();
      wingL.position.set(-0.22, 0.1, 0.12);
      const wmL = new THREE.Mesh(wingGeo, mats.emissive);
      wmL.rotation.z = Math.PI * 0.5;
      wmL.scale.set(0.18, 1, 0.8);
      wmL.position.x = -0.92;
      wingL.add(wmL);

      const wingR = new THREE.Group();
      wingR.position.set(0.22, 0.1, 0.12);
      const wmR = new THREE.Mesh(wingGeo, mats.emissive);
      wmR.rotation.z = -Math.PI * 0.5;
      wmR.scale.set(0.18, 1, 0.8);
      wmR.position.x = 0.92;
      wingR.add(wmR);

      bodyPivot.add(wingL, wingR);
      rig.wingL = wingL;
      rig.wingR = wingR;

      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, 0.04, -0.62);
      const tail = new THREE.Mesh(
        cache.getGeo('wyv_tail', () => new THREE.ConeGeometry(0.16, 1.35, 6)),
        mats.accent,
      );
      tail.rotation.x = -Math.PI * 0.5;
      tail.position.z = -0.66;
      tailPivot.add(tail);
      bodyPivot.add(tailPivot);
      rig.tailPivot = tailPivot;
      break;
    }
  }

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
    }
  });
  root.scale.setScalar(scale);
  return rig;
}

/**
 * Applies smooth procedural animation (walk stride, gallop, forage dip, tail swim, wing flap/perch, KO collapse)
 * onto a `FaunaRig` without allocating temporary vectors or materials.
 */
export function updateFaunaRigAnimation(rig: FaunaRig, actor: FaunaActor, elapsed: number): void {
  rig.root.position.set(actor.x, actor.y, actor.z);

  if (!actor.alive) {
    const koAlpha = Math.min(1, (2.6 - actor.koTimer) * 2.5);
    rig.root.rotation.set(0, actor.yaw, koAlpha * Math.PI * 0.46);
    rig.bodyPivot.position.y = rig.baseBodyY * (1 - koAlpha * 0.68);
    rig.root.scale.setScalar(rig.baseScale * Math.max(0.15, Math.min(1, actor.koTimer * 0.6)));
    return;
  }

  const recoilScale = actor.hitFlashTimer > 0 ? 1 + Math.sin(actor.hitFlashTimer * 32) * 0.1 : 1;
  rig.root.scale.setScalar(rig.baseScale * recoilScale);
  rig.root.rotation.set(actor.pitch, actor.yaw, actor.bank);

  const phase = actor.animPhase;
  const speed = Math.hypot(actor.vx, actor.vz);

  if (actor.domain === 'terrestrial') {
    const moving = speed > 0.25 || actor.state === 'wander' || actor.state === 'flee' || actor.state === 'hunt' || actor.state === 'defend';
    const strideAmp = moving ? (actor.state === 'flee' || actor.state === 'hunt' || actor.state === 'defend' ? 0.62 : 0.42) : 0.04;

    if (actor.speciesId === 'marsh_toad') {
      const hop = moving ? Math.abs(Math.sin(phase * 1.15)) * 0.24 : Math.sin(elapsed * 2 + phase) * 0.015;
      rig.bodyPivot.position.y = rig.baseBodyY + hop;
      if (rig.legBL && rig.legBR) {
        rig.legBL.rotation.x = moving ? -Math.sin(phase * 1.15) * 0.65 : 0;
        rig.legBR.rotation.x = moving ? -Math.sin(phase * 1.15) * 0.65 : 0;
      }
      return;
    }

    if (actor.speciesId === 'ember_golem') {
      // Arms are legFL/legFR, legs are legBL/legBR
      if (rig.legFL && rig.legFR && rig.legBL && rig.legBR) {
        const s = Math.sin(phase);
        rig.legBL.rotation.x = s * strideAmp;
        rig.legBR.rotation.x = -s * strideAmp;
        rig.legFL.rotation.x = -s * strideAmp * 0.85;
        rig.legFR.rotation.x = s * strideAmp * 0.85;
      }
      rig.bodyPivot.position.y = rig.baseBodyY + (moving ? Math.abs(Math.sin(phase)) * 0.08 : Math.sin(elapsed * 2) * 0.02);
      return;
    }

    const s = Math.sin(phase);
    if (rig.legFL && rig.legFR && rig.legBL && rig.legBR) {
      rig.legFL.rotation.x = s * strideAmp;
      rig.legFR.rotation.x = -s * strideAmp;
      rig.legBL.rotation.x = -s * strideAmp;
      rig.legBR.rotation.x = s * strideAmp;
    }
    if (rig.headPivot) {
      rig.headPivot.rotation.x =
        actor.state === 'forage' || actor.state === 'drink'
          ? 0.58 + Math.sin(elapsed * 3.5 + phase) * 0.14
          : Math.sin(elapsed * 1.8 + phase) * 0.06;
    }
    if (rig.tailPivot) {
      rig.tailPivot.rotation.y = Math.sin(elapsed * 4.5 + phase) * 0.25;
    }
    rig.bodyPivot.position.y =
      actor.state === 'rest'
        ? rig.baseBodyY * 0.55
        : rig.baseBodyY + (moving ? Math.abs(Math.cos(phase)) * 0.06 : 0);
    return;
  }

  if (actor.domain === 'aquatic') {
    if (actor.speciesId === 'abyssal_leviathan_ray') {
      const wave = Math.sin(phase * 0.65);
      if (rig.wingL && rig.wingR) {
        rig.wingL.rotation.z = wave * 0.34;
        rig.wingR.rotation.z = -wave * 0.34;
      }
      if (rig.tailPivot) {
        rig.tailPivot.rotation.y = Math.sin(phase * 0.65 - 0.8) * 0.24;
      }
      return;
    }
    if (rig.tailPivot) {
      rig.tailPivot.rotation.y = Math.sin(phase * 1.45) * 0.48;
    }
    rig.bodyPivot.rotation.y = Math.sin(phase * 1.45) * 0.09;
    return;
  }

  // Flying birds & wyvern
  if (actor.state === 'perch') {
    rig.bodyPivot.position.y = rig.baseBodyY * 0.62;
    if (rig.wingL && rig.wingR) {
      rig.wingL.rotation.z = 1.05;
      rig.wingR.rotation.z = -1.05;
    }
    if (rig.headPivot) {
      rig.headPivot.rotation.y = Math.sin(elapsed * 2.1 + actor.animPhase) * 0.45;
    }
    return;
  }

  rig.bodyPivot.position.y = rig.baseBodyY;
  const soarBeat = Math.sin(elapsed * 0.7 + actor.x * 0.05) > 0.35 && actor.state === 'fly';
  const flapAmp = actor.state === 'takeoff' ? 0.82 : soarBeat ? 0.14 : 0.64;
  const flap = Math.sin(phase) * flapAmp;
  if (rig.wingL && rig.wingR) {
    rig.wingL.rotation.z = -flap;
    rig.wingR.rotation.z = flap;
  }
  if (rig.tailPivot) {
    rig.tailPivot.rotation.x = Math.sin(phase * 0.5) * 0.12;
  }
}
