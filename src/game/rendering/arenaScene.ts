import * as THREE from 'three';
import { getTerrainHeightAt } from '../core/math';
import {
  ARENA_BOUNDS,
  ARENA_INTERACTABLES,
  ARENA_OBSTACLES,
  TERRAIN_ZONES,
} from '../world/arenaData';
import { ProceduralTextureSet } from './materials';

export interface ArenaSceneHandles {
  terrainMesh: THREE.Mesh;
  obstacleMeshes: THREE.Object3D[];
  interactableProxies: THREE.Mesh[];
  clickRippleMesh: THREE.Mesh;
  clickRippleMat: THREE.MeshBasicMaterial;
  waystoneCrystal: THREE.Mesh;
  waystoneLight: THREE.PointLight;
  triggerClickRipple: (x: number, y: number, z: number, colorHex: number) => void;
  update: (dt: number, elapsed: number, waystoneActive: boolean) => void;
  dispose: () => void;
}

/**
 * Builds the non-voxel 3D test arena:
 * - Sculpted height-varied ground (courtyard, raised NW terrace + ramp, sunken East basin + ramp)
 * - Natural outer ridge/forest perimeter + horizon FogExp2 (no boxed void wall)
 * - Composite 3+ part pillars, carved rune monoliths, boulders, and Runic Waystone Shrine
 * - Warm key directional sun + cool HemisphereLight fill
 */
export function buildArenaScene(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): ArenaSceneHandles {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const obstacleMeshes: THREE.Object3D[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Sky & horizon fog continuity
  const skyColor = new THREE.Color(0x1f2b38);
  scene.background = skyColor;
  scene.fog = new THREE.FogExp2(0x1f2b38, 0.0175);

  // Warm / cool lighting contrast (1 shadow-casting directional sun + cool hemisphere + subtle rim)
  const hemiLight = new THREE.HemisphereLight(0x8db4d8, 0x2c3626, 0.88);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffe7c2, 2.25);
  sunLight.position.set(16, 26, 14);
  if (!isSoftwareGl) {
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 68;
    const d = 24;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.025;
  }
  scene.add(sunLight);

  const rimLight = new THREE.DirectionalLight(0x74a9db, 0.55);
  rimLight.position.set(-18, 12, -16);
  scene.add(rimLight);

  // 1. Sculpted Continuous Terrain Mesh (playable arena + outer natural hills)
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(86, 86, 96, 96));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  const cGrass = new THREE.Color(0x526b46);
  const cCourtyard = new THREE.Color(0x7c837a);
  const cTerrace = new THREE.Color(0x8b9088);
  const cBasin = new THREE.Color(0x3e5942);
  const cRidge = new THREE.Color(0x3d4739);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    let y = getTerrainHeightAt(x, z, TERRAIN_ZONES);

    const radial = Math.hypot(x, z);
    if (radial > ARENA_BOUNDS.radius + 0.6) {
      const over = radial - (ARENA_BOUNDS.radius + 0.6);
      // Natural rising rim/hills outside playable boundary
      y += Math.min(4.8, over * 0.28 + Math.sin(x * 0.35) * Math.cos(z * 0.35) * 0.55);
    }

    posAttr.setY(i, y);

    if (radial > ARENA_BOUNDS.radius) {
      tmpColor.copy(cRidge);
    } else if (y > 0.2) {
      tmpColor.copy(cTerrace);
    } else if (y < -0.1) {
      tmpColor.copy(cBasin);
    } else if (Math.abs(x) < 6.8 && z > -12 && z < 11) {
      tmpColor.copy(cCourtyard);
    } else {
      tmpColor.copy(cGrass);
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.groundAlbedo,
      bumpMap: textures.groundBump,
      bumpScale: 0.055,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
    }),
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.name = 'ArenaTerrain';
  terrainMesh.userData.cameraNoFade = true;
  scene.add(terrainMesh);

  // Subtle carved stone perimeter curb markers showing clear arena bounds
  const curbMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.stoneAlbedo,
      bumpMap: textures.stoneBump,
      bumpScale: 0.04,
      color: 0xa2a9b0,
      roughness: 0.82,
      metalness: 0.08,
    }),
  );
  const curbGeo = trackGeo(new THREE.BoxGeometry(1.75, 0.38, 0.68));
  const curbCount = 34;
  const curbInst = new THREE.InstancedMesh(curbGeo, curbMat, curbCount);
  curbInst.receiveShadow = true;
  curbInst.castShadow = true;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < curbCount; i++) {
    const angle = (i / curbCount) * Math.PI * 2;
    const rx = Math.sin(angle) * (ARENA_BOUNDS.radius + 0.15);
    const rz = Math.cos(angle) * (ARENA_BOUNDS.radius + 0.15);
    dummy.position.set(rx, getTerrainHeightAt(rx, rz, TERRAIN_ZONES) + 0.12, rz);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(1, 0.85 + (i % 3) * 0.15, 1);
    dummy.updateMatrix();
    curbInst.setMatrixAt(i, dummy.matrix);
  }
  curbInst.computeBoundingSphere();
  curbInst.userData.cameraNoFade = true;
  scene.add(curbInst);

  // Terrace stone retaining trim (non-ramp sides)
  const terraceEdgeGeo = trackGeo(new THREE.BoxGeometry(11.1, 0.78, 0.4));
  const terraceNorthTrim = new THREE.Mesh(terraceEdgeGeo, curbMat);
  terraceNorthTrim.position.set(-7.5, 0.38, -13.4);
  terraceNorthTrim.receiveShadow = true;
  terraceNorthTrim.userData.cameraFadeUnit = true;
  scene.add(terraceNorthTrim);

  // 2. Arena Obstacles (Composite Multi-Part Pillars, Parapet Walls, and Boulders)
  const pillarCapMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x626b75,
      roughness: 0.78,
      metalness: 0.12,
      bumpMap: textures.stoneBump,
      bumpScale: 0.03,
    }),
  );
  const mossTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b6343,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  const boulderMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x666a6e,
      roughness: 0.9,
      metalness: 0.05,
      bumpMap: textures.stoneBump,
      bumpScale: 0.06,
    }),
  );
  const runeAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.15,
      roughness: 0.25,
      metalness: 0.25,
    }),
  );

  for (const obs of ARENA_OBSTACLES) {
    if (obs.id === 'waystone-plinth') continue; // Built as full Waystone Shrine below
    const groundY = getTerrainHeightAt(obs.x, obs.z, TERRAIN_ZONES);

    if (obs.kind === 'circle' && obs.label.includes('Boulder')) {
      // Composite 3-part boulder cluster
      const group = new THREE.Group();
      group.position.set(obs.x, groundY, obs.z);
      group.userData.cameraFadeUnit = true;
      const mainRock = new THREE.Mesh(
        trackGeo(new THREE.DodecahedronGeometry(obs.radius * 0.92, 1)),
        boulderMat,
      );
      mainRock.scale.set(1.05, obs.height / (obs.radius * 1.8), 0.95);
      mainRock.position.y = obs.height * 0.42;
      mainRock.castShadow = true;
      mainRock.receiveShadow = true;
      group.add(mainRock);

      const sideRock = new THREE.Mesh(
        trackGeo(new THREE.DodecahedronGeometry(obs.radius * 0.48, 0)),
        boulderMat,
      );
      sideRock.position.set(obs.radius * 0.52, obs.radius * 0.24, obs.radius * 0.35);
      sideRock.castShadow = true;
      group.add(sideRock);

      const mossCap = new THREE.Mesh(
        trackGeo(new THREE.SphereGeometry(obs.radius * 0.55, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.45)),
        mossTrimMat,
      );
      mossCap.position.y = obs.height * 0.72;
      group.add(mossCap);

      scene.add(group);
      obstacleMeshes.push(group);
    } else if (obs.kind === 'circle') {
      // Composite 4-part Ruined Stone Pillar (plinth + fluted shaft + moss collar + capital)
      const group = new THREE.Group();
      group.position.set(obs.x, groundY, obs.z);
      group.userData.cameraFadeUnit = true;

      const plinth = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(obs.radius * 2.05, 0.42, obs.radius * 2.05)),
        pillarCapMat,
      );
      plinth.position.y = 0.21;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      group.add(plinth);

      const shaft = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(obs.radius * 0.78, obs.radius * 0.86, obs.height - 0.7, 10)),
        curbMat,
      );
      shaft.position.y = 0.42 + (obs.height - 0.7) * 0.5;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      group.add(shaft);

      const cap = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(obs.radius * 1.02, obs.radius * 0.82, 0.34, 8)),
        pillarCapMat,
      );
      cap.position.y = obs.height - 0.17;
      cap.castShadow = true;
      group.add(cap);

      const ringBand = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(obs.radius * 0.8, 0.045, 6, 14)),
        runeAccentMat,
      );
      ringBand.rotation.x = Math.PI / 2;
      ringBand.position.y = obs.height * 0.55;
      group.add(ringBand);

      scene.add(group);
      obstacleMeshes.push(group);
    } else {
      // Composite Carved Parapet / Sanctum Wall segment
      const group = new THREE.Group();
      group.position.set(obs.x, groundY, obs.z);
      group.userData.cameraFadeUnit = true;

      const base = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(obs.halfWidth * 2, obs.height * 0.85, obs.halfDepth * 2)),
        curbMat,
      );
      base.position.y = obs.height * 0.425;
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);

      const coping = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(obs.halfWidth * 2.08, 0.28, obs.halfDepth * 2.15)),
        pillarCapMat,
      );
      coping.position.y = obs.height * 0.88;
      coping.castShadow = true;
      group.add(coping);

      const runeInset = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(obs.halfWidth * 1.1, 0.14, obs.halfDepth * 2.04)),
        runeAccentMat,
      );
      runeInset.position.y = obs.height * 0.5;
      group.add(runeInset);

      scene.add(group);
      obstacleMeshes.push(group);
    }
  }

  // 3. Interactive Runic Waystone Shrine
  const waystoneDef = ARENA_INTERACTABLES[0];
  const wsY = getTerrainHeightAt(waystoneDef.x, waystoneDef.z, TERRAIN_ZONES);
  const wsGroup = new THREE.Group();
  wsGroup.position.set(waystoneDef.x, wsY, waystoneDef.z);
  wsGroup.userData.cameraFadeUnit = true;

  const wsDais = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.15, 1.32, 0.26, 8)),
    pillarCapMat,
  );
  wsDais.position.y = 0.13;
  wsDais.receiveShadow = true;
  wsGroup.add(wsDais);

  const wsPedestal = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.45, 0.64, 1.05, 6)),
    curbMat,
  );
  wsPedestal.position.y = 0.72;
  wsPedestal.castShadow = true;
  wsGroup.add(wsPedestal);

  const waystoneCrystalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 1.6,
      roughness: 0.16,
      metalness: 0.35,
    }),
  );
  const waystoneCrystal = new THREE.Mesh(
    trackGeo(new THREE.OctahedronGeometry(0.36, 0)),
    waystoneCrystalMat,
  );
  waystoneCrystal.scale.set(0.75, 1.45, 0.75);
  waystoneCrystal.position.y = 1.85;
  waystoneCrystal.castShadow = true;
  wsGroup.add(waystoneCrystal);

  const waystoneLight = new THREE.PointLight(0x38bdf8, 2.4, 8.5, 2);
  waystoneLight.position.set(0, 1.9, 0);
  wsGroup.add(waystoneLight);

  // Simplified raycast proxy for clicking the Waystone
  const wsProxy = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.25, 1.25, 2.5, 10)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false })),
  );
  wsProxy.position.y = 1.25;
  wsProxy.userData = {
    targetKind: 'interactable',
    interactableId: waystoneDef.id,
    label: waystoneDef.name,
    cameraIgnore: true,
  };
  wsGroup.add(wsProxy);
  scene.add(wsGroup);
  obstacleMeshes.push(wsDais, wsPedestal, waystoneCrystal);

  // 4. Outer Pine Grove Perimeter (InstancedMesh trunks + layered foliage cones with tint variation)
  const treeCount = 34;
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.34, 2.2, 7));
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x543c2b, roughness: 0.9, metalness: 0.02 }),
  );
  const foliageGeo = trackGeo(new THREE.ConeGeometry(1.55, 3.6, 8));
  const foliageMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.02 }),
  );

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const foliage = new THREE.InstancedMesh(foliageGeo, foliageMat, treeCount);
  trunks.castShadow = true;
  foliage.castShadow = true;
  foliage.receiveShadow = true;

  const treeColor = new THREE.Color();
  for (let i = 0; i < treeCount; i++) {
    const angle = (i / treeCount) * Math.PI * 2 + 0.14;
    const dist = ARENA_BOUNDS.radius + 3.2 + (i % 3) * 2.4;
    const tx = Math.sin(angle) * dist;
    const tz = Math.cos(angle) * dist;
    const ty = getTerrainHeightAt(tx, tz, TERRAIN_ZONES) + 0.7;
    const s = 0.85 + ((i * 17) % 10) * 0.032;

    dummy.position.set(tx, ty + 1.0 * s, tz);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, ty + 3.1 * s, tz);
    dummy.scale.set(s, s * 1.15, s);
    dummy.updateMatrix();
    foliage.setMatrixAt(i, dummy.matrix);

    treeColor.setHSL(0.29 + ((i % 5) - 2) * 0.015, 0.38, 0.24 + (i % 4) * 0.03);
    foliage.setColorAt(i, treeColor);
  }
  trunks.computeBoundingSphere();
  foliage.computeBoundingSphere();
  if (foliage.instanceColor) foliage.instanceColor.needsUpdate = true;
  scene.add(trunks);
  scene.add(foliage);

  // 5. Ground Click Ripple Indicator
  const rippleGeo = trackGeo(new THREE.RingGeometry(0.28, 0.42, 24));
  rippleGeo.rotateX(-Math.PI / 2);
  const clickRippleMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const clickRippleMesh = new THREE.Mesh(rippleGeo, clickRippleMat);
  clickRippleMesh.visible = false;
  clickRippleMesh.renderOrder = 4;
  clickRippleMesh.userData.cameraIgnore = true;
  scene.add(clickRippleMesh);

  let rippleTimer = 0;

  return {
    terrainMesh,
    obstacleMeshes,
    interactableProxies: [wsProxy],
    clickRippleMesh,
    clickRippleMat,
    waystoneCrystal,
    waystoneLight,
    triggerClickRipple: (x: number, y: number, z: number, colorHex: number) => {
      clickRippleMesh.position.set(x, y + 0.05, z);
      clickRippleMesh.scale.setScalar(0.6);
      clickRippleMat.color.setHex(colorHex);
      clickRippleMat.opacity = 0.88;
      clickRippleMesh.visible = true;
      rippleTimer = 0.36;
    },
    update: (dt: number, elapsed: number, waystoneActive: boolean) => {
      waystoneCrystal.rotation.y = elapsed * 1.4;
      waystoneCrystal.position.y = 1.85 + Math.sin(elapsed * 2.5) * 0.1;
      waystoneLight.intensity = waystoneActive ? 3.2 + Math.sin(elapsed * 4) * 0.4 : 1.6;

      if (rippleTimer > 0) {
        rippleTimer = Math.max(0, rippleTimer - dt);
        const progress = 1 - rippleTimer / 0.36;
        clickRippleMesh.scale.setScalar(0.6 + progress * 1.25);
        clickRippleMat.opacity = (1 - progress) * 0.85;
        if (rippleTimer <= 0) {
          clickRippleMesh.visible = false;
        }
      }
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
