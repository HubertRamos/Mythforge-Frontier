import * as THREE from 'three';
import { getTerrainHeightAt } from '../core/math';
import {
  ARENA_BOUNDS,
  ARENA_INTERACTABLES,
  ARENA_OBSTACLES,
  ARENA_TEST_ZONES,
  TERRAIN_ZONES,
} from '../world/arenaData';
import { ProceduralTextureSet } from './materials';

export interface ArenaSceneHandles {
  terrainMesh: THREE.Mesh;
  obstacleMeshes: THREE.Object3D[];
  interactableProxies: THREE.Mesh[];
  clickRippleMesh: THREE.Mesh;
  clickRippleMat: THREE.MeshBasicMaterial;
  waystoneGroup: THREE.Group;
  waystoneCrystal: THREE.Mesh;
  waystoneLight: THREE.PointLight;
  triggerClickRipple: (x: number, y: number, z: number, colorHex: number) => void;
  update: (
    dt: number,
    elapsed: number,
    waystoneActive: boolean,
    shadowFocusX?: number,
    shadowFocusZ?: number,
  ) => void;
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
  const sharedGeoMap = new Map<string, THREE.BufferGeometry>();
  const materials: THREE.Material[] = [];
  const disposableTextures: THREE.Texture[] = [];
  const obstacleMeshes: THREE.Object3D[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const getSharedGeo = <T extends THREE.BufferGeometry>(key: string, create: () => T): T => {
    const existing = sharedGeoMap.get(key);
    if (existing) return existing as T;
    const built = trackGeo(create());
    sharedGeoMap.set(key, built);
    return built;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Sky & horizon fog continuity
  const skyColor = new THREE.Color(0x1f2b38);
  scene.background = skyColor;
  scene.fog = new THREE.FogExp2(0x1f2b38, 0.0058);

  // Warm / cool lighting contrast (1 shadow-casting directional sun + cool hemisphere + subtle rim)
  const hemiLight = new THREE.HemisphereLight(0x8db4d8, 0x2c3626, 0.88);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffe7c2, 2.25);
  sunLight.position.set(18, 30, 16);
  if (!isSoftwareGl) {
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 96;
    const d = 32;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.025;
  }
  scene.add(sunLight);
  scene.add(sunLight.target);

  const rimLight = new THREE.DirectionalLight(0x74a9db, 0.55);
  rimLight.position.set(-18, 12, -16);
  scene.add(rimLight);

  // 1. Sculpted Continuous Terrain Mesh (playable 145m-radius arena + outer natural hills)
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(360, 360, 128, 128));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  const cGrass = new THREE.Color(0x526b46);
  const cCourtyard = new THREE.Color(0x7c837a);
  const cTerrace = new THREE.Color(0x8b9088);
  const cBasin = new THREE.Color(0x3e5942);
  const cRidge = new THREE.Color(0x3d4739);
  const cPath = new THREE.Color(0x74766b);
  const cBuildPad = new THREE.Color(0x7c7464);
  const tmpColor = new THREE.Color();

  const isOnPathSegment = (px: number, pz: number, ax: number, az: number, bx: number, bz: number, halfW: number): boolean => {
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-4) return false;
    const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
    const cx = ax + abx * t;
    const cz = az + abz * t;
    return Math.hypot(px - cx, pz - cz) <= halfW;
  };

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    let y = getTerrainHeightAt(x, z, TERRAIN_ZONES);

    const radial = Math.hypot(x, z);
    if (radial > ARENA_BOUNDS.radius + 1.0) {
      const over = radial - (ARENA_BOUNDS.radius + 1.0);
      // Natural rising rim/hills outside playable boundary
      y += Math.min(5.5, over * 0.28 + Math.sin(x * 0.25) * Math.cos(z * 0.25) * 0.65);
    }

    posAttr.setY(i, y);

    const onConnectorPath =
      isOnPathSegment(x, z, 11, 0, 34, -4, 2.3) || // East -> Area A
      isOnPathSegment(x, z, 0, -14, 0, -34, 2.3) || // North -> Area B
      isOnPathSegment(x, z, -11, 2, -32, 6, 2.3) || // West -> Area C
      isOnPathSegment(x, z, 10, 10, 24, 22, 2.1) || // SE -> Area D
      isOnPathSegment(x, z, -12, -12, -26, -26, 2.1) || // NW -> Area E
      isOnPathSegment(x, z, 0, 12, -3, 49, 2.6) || // South -> Area F Vila Demonstrativa avenue
      isOnPathSegment(x, z, -36, 49, 34, 49, 2.4) || // Area F Vila Demonstrativa promenade
      isOnPathSegment(x, z, 10, -10, 28, -19, 2.6) || // NE -> Commercial District approach
      isOnPathSegment(x, z, 28, -19, 44, -22, 3.0) || // Commercial Center South entrance road
      isOnPathSegment(x, z, 44, -56, 44, -64, 3.2); // Commercial Plaza -> Castle Gatehouse avenue

    const inBuildPad = x >= -48.5 && x <= -23.5 && z >= -6.5 && z <= 18.5;
    const inVillagePlaza = x >= -42.0 && x <= 44.0 && z >= 49.0 && z <= 73.0;
    const inCitadelPlaza = x >= 23.0 && x <= 66.0 && z >= -111.0 && z <= -21.0;

    if (radial > ARENA_BOUNDS.radius) {
      tmpColor.copy(cRidge);
    } else if (inBuildPad || inCitadelPlaza || inVillagePlaza) {
      tmpColor.copy(cBuildPad);
    } else if (y > 0.2) {
      tmpColor.copy(cTerrace);
    } else if (y < -0.1) {
      tmpColor.copy(cBasin);
    } else if (Math.abs(x) < 6.8 && z > -12 && z < 11) {
      tmpColor.copy(cCourtyard);
    } else if (onConnectorPath) {
      tmpColor.copy(cPath);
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
  terrainMesh.userData.cameraEnvIgnore = true;
  scene.add(terrainMesh);

  // Subtle carved stone perimeter curb markers showing clear arena bounds (outer perimeter, no shadow cast)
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
  const curbGeo = trackGeo(new THREE.BoxGeometry(2.3, 0.42, 0.78));
  const curbCount = 128;
  const curbInst = new THREE.InstancedMesh(curbGeo, curbMat, curbCount);
  curbInst.receiveShadow = true;
  curbInst.castShadow = false;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < curbCount; i++) {
    const angle = (i / curbCount) * Math.PI * 2;
    const rx = Math.sin(angle) * (ARENA_BOUNDS.radius + 0.15);
    const rz = Math.cos(angle) * (ARENA_BOUNDS.radius + 0.15);
    dummy.position.set(rx, getTerrainHeightAt(rx, rz, TERRAIN_ZONES) + 0.14, rz);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(1, 0.85 + (i % 3) * 0.15, 1);
    dummy.updateMatrix();
    curbInst.setMatrixAt(i, dummy.matrix);
  }
  curbInst.computeBoundingSphere();
  curbInst.userData.cameraNoFade = true;
  curbInst.userData.cameraEnvIgnore = true;
  curbInst.userData.cameraIgnore = true;
  scene.add(curbInst);

  // Terrace stone retaining trim (courtyard + outer test zone edge signposts)
  const terraceEdgeGeo = trackGeo(new THREE.BoxGeometry(11.1, 0.78, 0.4));
  const terraceNorthTrim = new THREE.Mesh(terraceEdgeGeo, curbMat);
  terraceNorthTrim.position.set(-7.5, 0.38, -13.4);
  terraceNorthTrim.receiveShadow = true;
  terraceNorthTrim.userData.cameraFadeUnit = true;
  scene.add(terraceNorthTrim);

  // Subtle carved zone beacons at the threshold of Areas A–F (shared post & gem geometries)
  const beaconPostGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.24, 1.5, 8));
  const beaconGemGeo = trackGeo(new THREE.OctahedronGeometry(0.24, 0));
  for (let zIdx = 1; zIdx < ARENA_TEST_ZONES.length; zIdx++) {
    const zone = ARENA_TEST_ZONES[zIdx];
    if (zone.code === 'AREA_G') continue;
    const dirLen = Math.max(1, Math.hypot(zone.centerX, zone.centerZ));
    const entryDist = Math.max(16, dirLen - zone.radius * 0.65);
    const mx = (zone.centerX / dirLen) * entryDist;
    const mz = (zone.centerZ / dirLen) * entryDist;
    const my = getTerrainHeightAt(mx, mz, TERRAIN_ZONES);
    const beaconGroup = new THREE.Group();
    beaconGroup.position.set(mx + (zone.centerZ / dirLen) * 2.8, my, mz - (zone.centerX / dirLen) * 2.8);
    beaconGroup.userData.cameraFadeUnit = true;

    const post = new THREE.Mesh(beaconPostGeo, curbMat);
    post.position.y = 0.75;
    post.castShadow = true;
    beaconGroup.add(post);

    const gemMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: zone.accentHex,
        emissive: zone.accentHex,
        emissiveIntensity: 1.25,
        roughness: 0.25,
        metalness: 0.3,
      }),
    );
    const gem = new THREE.Mesh(beaconGemGeo, gemMat);
    gem.position.y = 1.72;
    beaconGroup.add(gem);
    scene.add(beaconGroup);
  }

  // Carved village signposts identifying the 3 modular showcase houses in Área F
  const signPostGeo = trackGeo(new THREE.BoxGeometry(0.14, 1.42, 0.14));
  const signBoardGeo = trackGeo(new THREE.BoxGeometry(2.25, 0.72, 0.1));
  const signPlateGeo = trackGeo(new THREE.PlaneGeometry(2.12, 0.6));
  const signWoodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c3a20, roughness: 0.85, metalness: 0.04 }),
  );
  const showcaseSigns: { title: string; sub: string; accent: string; x: number; z: number; yaw?: number }[] = [
    { title: 'CASA 1 · SIMPLES', sub: 'Residência 4×3 · Cômodos e Varanda', accent: '#d99b4e', x: -34.5, z: 47.6 },
    { title: 'CASA 2 · INTERMEDIÁRIA', sub: 'Volumes em L · Anexo · Pórtico', accent: '#ea7b46', x: -5.5, z: 48.2 },
    { title: 'CASA 3 · SOFISTICADA', sub: 'Solar 2 Pav. · Alas e Sacadas', accent: '#60b6f7', x: 27.5, z: 46.2 },
    { title: 'LANTERNA DE BRONZE', sub: 'Salão Nobre · Oficina · Torreta', accent: '#f59e0b', x: -3.2, z: 77.2 },
    { title: 'CENTRO COMERCIAL', sub: 'Ruas · 5 Lojas · Taverna e Guilda', accent: '#fbbf24', x: 39.2, z: -19.2, yaw: -0.35 },
    { title: 'CIDADELA REAL', sub: 'Fortaleza Monumental · Múltiplas Alas', accent: '#38bdf8', x: 39.5, z: -60.2, yaw: 0 },
  ];
  for (const s of showcaseSigns) {
    const sy = getTerrainHeightAt(s.x, s.z, TERRAIN_ZONES);
    const sg = new THREE.Group();
    sg.position.set(s.x, sy, s.z);
    sg.rotation.y = s.yaw ?? Math.PI; // default faces North (-Z); override supported
    sg.userData.cameraFadeUnit = true;

    const pL = new THREE.Mesh(signPostGeo, signWoodMat);
    pL.position.set(-0.88, 0.71, 0);
    pL.castShadow = true;
    sg.add(pL);

    const pR = new THREE.Mesh(signPostGeo, signWoodMat);
    pR.position.set(0.88, 0.71, 0);
    pR.castShadow = true;
    sg.add(pR);

    const board = new THREE.Mesh(signBoardGeo, signWoodMat);
    board.position.set(0, 1.18, 0);
    board.castShadow = true;
    sg.add(board);

    const cvs = document.createElement('canvas');
    cvs.width = 512;
    cvs.height = 148;
    const ctx2d = cvs.getContext('2d');
    if (ctx2d) {
      ctx2d.fillStyle = '#141b26';
      ctx2d.fillRect(0, 0, cvs.width, cvs.height);
      ctx2d.strokeStyle = s.accent;
      ctx2d.lineWidth = 6;
      ctx2d.strokeRect(8, 8, cvs.width - 16, cvs.height - 16);
      ctx2d.fillStyle = '#f8f3ea';
      ctx2d.font = 'bold 28px Georgia, serif';
      ctx2d.textAlign = 'center';
      ctx2d.fillText(s.title, cvs.width / 2, 64, cvs.width - 44);
      ctx2d.fillStyle = s.accent;
      ctx2d.font = 'bold 21px system-ui, sans-serif';
      ctx2d.fillText(s.sub, cvs.width / 2, 110, cvs.width - 44);
    }
    const tex = new THREE.CanvasTexture(cvs);
    tex.colorSpace = THREE.SRGBColorSpace;
    disposableTextures.push(tex);
    const plateMat = trackMat(
      new THREE.MeshBasicMaterial({ map: tex }),
    );
    const plate = new THREE.Mesh(signPlateGeo, plateMat);
    plate.position.set(0, 1.18, 0.056);
    sg.add(plate);
    scene.add(sg);
  }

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
      // Composite 3-part boulder cluster (shared geometry per radius)
      const rKey = obs.radius.toFixed(2);
      const group = new THREE.Group();
      group.position.set(obs.x, groundY, obs.z);
      group.userData.cameraFadeUnit = true;
      const mainRock = new THREE.Mesh(
        getSharedGeo(`boulder_main_${rKey}`, () => new THREE.DodecahedronGeometry(obs.radius * 0.92, 1)),
        boulderMat,
      );
      mainRock.scale.set(1.05, obs.height / (obs.radius * 1.8), 0.95);
      mainRock.position.y = obs.height * 0.42;
      mainRock.castShadow = true;
      mainRock.receiveShadow = true;
      group.add(mainRock);

      const sideRock = new THREE.Mesh(
        getSharedGeo(`boulder_side_${rKey}`, () => new THREE.DodecahedronGeometry(obs.radius * 0.48, 0)),
        boulderMat,
      );
      sideRock.position.set(obs.radius * 0.52, obs.radius * 0.24, obs.radius * 0.35);
      sideRock.castShadow = true;
      group.add(sideRock);

      const mossCap = new THREE.Mesh(
        getSharedGeo(
          `boulder_moss_${rKey}`,
          () => new THREE.SphereGeometry(obs.radius * 0.55, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.45),
        ),
        mossTrimMat,
      );
      mossCap.position.y = obs.height * 0.72;
      group.add(mossCap);

      scene.add(group);
      obstacleMeshes.push(group);
    } else if (obs.kind === 'circle') {
      // Composite 4-part Ruined Stone Pillar (shared geometry per dimensions)
      const pKey = `${obs.radius.toFixed(2)}_${obs.height.toFixed(2)}`;
      const rKey = obs.radius.toFixed(2);
      const group = new THREE.Group();
      group.position.set(obs.x, groundY, obs.z);
      group.userData.cameraFadeUnit = true;

      const plinth = new THREE.Mesh(
        getSharedGeo(`pillar_plinth_${rKey}`, () => new THREE.BoxGeometry(obs.radius * 2.05, 0.42, obs.radius * 2.05)),
        pillarCapMat,
      );
      plinth.position.y = 0.21;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      group.add(plinth);

      const shaft = new THREE.Mesh(
        getSharedGeo(
          `pillar_shaft_${pKey}`,
          () => new THREE.CylinderGeometry(obs.radius * 0.78, obs.radius * 0.86, obs.height - 0.7, 10),
        ),
        curbMat,
      );
      shaft.position.y = 0.42 + (obs.height - 0.7) * 0.5;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      group.add(shaft);

      const cap = new THREE.Mesh(
        getSharedGeo(`pillar_cap_${rKey}`, () => new THREE.CylinderGeometry(obs.radius * 1.02, obs.radius * 0.82, 0.34, 8)),
        pillarCapMat,
      );
      cap.position.y = obs.height - 0.17;
      cap.castShadow = true;
      group.add(cap);

      const ringBand = new THREE.Mesh(
        getSharedGeo(`pillar_ring_${rKey}`, () => new THREE.TorusGeometry(obs.radius * 0.8, 0.045, 6, 14)),
        runeAccentMat,
      );
      ringBand.rotation.x = Math.PI / 2;
      ringBand.position.y = obs.height * 0.55;
      group.add(ringBand);

      scene.add(group);
      obstacleMeshes.push(group);
    } else {
      // Composite Carved Parapet / Sanctum Wall segment (shared geometry per dimensions)
      const wKey = `${obs.halfWidth.toFixed(2)}_${obs.halfDepth.toFixed(2)}_${obs.height.toFixed(2)}`;
      const group = new THREE.Group();
      group.position.set(obs.x, groundY, obs.z);
      group.userData.cameraFadeUnit = true;

      const base = new THREE.Mesh(
        getSharedGeo(`wall_base_${wKey}`, () => new THREE.BoxGeometry(obs.halfWidth * 2, obs.height * 0.85, obs.halfDepth * 2)),
        curbMat,
      );
      base.position.y = obs.height * 0.425;
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);

      const coping = new THREE.Mesh(
        getSharedGeo(`wall_coping_${wKey}`, () => new THREE.BoxGeometry(obs.halfWidth * 2.08, 0.28, obs.halfDepth * 2.15)),
        pillarCapMat,
      );
      coping.position.y = obs.height * 0.88;
      coping.castShadow = true;
      group.add(coping);

      const runeInset = new THREE.Mesh(
        getSharedGeo(`wall_rune_${wKey}`, () => new THREE.BoxGeometry(obs.halfWidth * 1.1, 0.14, obs.halfDepth * 2.04)),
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
  wsGroup.name = 'ArenaWaystoneGroup';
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

  // 4. Outer Pine Grove Perimeter (InstancedMesh trunks + layered foliage cones outside playable radius)
  const treeCount = 128;
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.38, 2.4, 7));
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x543c2b, roughness: 0.9, metalness: 0.02 }),
  );
  const foliageGeo = trackGeo(new THREE.ConeGeometry(1.75, 4.0, 8));
  const foliageMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.02 }),
  );

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const foliage = new THREE.InstancedMesh(foliageGeo, foliageMat, treeCount);
  // Outer forest ring sits outside playable bounds: exclude from shadow map & camera occlusion rays
  trunks.castShadow = false;
  foliage.castShadow = false;
  foliage.receiveShadow = false;
  trunks.userData.cameraIgnore = true;
  trunks.userData.cameraEnvIgnore = true;
  foliage.userData.cameraIgnore = true;
  foliage.userData.cameraEnvIgnore = true;

  const treeColor = new THREE.Color();
  for (let i = 0; i < treeCount; i++) {
    const angle = (i / treeCount) * Math.PI * 2 + 0.14;
    const dist = ARENA_BOUNDS.radius + 4.4 + (i % 4) * 3.0;
    const tx = Math.sin(angle) * dist;
    const tz = Math.cos(angle) * dist;
    const ty = getTerrainHeightAt(tx, tz, TERRAIN_ZONES) + 0.9;
    const s = 0.9 + ((i * 17) % 10) * 0.036;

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
    waystoneGroup: wsGroup,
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
    update: (
      dt: number,
      elapsed: number,
      waystoneActive: boolean,
      shadowFocusX = 0,
      shadowFocusZ = 0,
    ) => {
      if (!isSoftwareGl) {
        // Texel-snap directional shadow frustum to keep shadows crisp across Areas A-G without swimming
        const texel = 64 / 1024;
        const sx = Math.round(shadowFocusX / texel) * texel;
        const sz = Math.round(shadowFocusZ / texel) * texel;
        sunLight.target.position.set(sx, 0, sz);
        sunLight.position.set(sx + 18, 30, sz + 16);
        sunLight.target.updateMatrixWorld();
      }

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
      disposableTextures.forEach((t) => t.dispose());
    },
  };
}
