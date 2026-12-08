import * as THREE from 'three';
import { WorldGeographicModel } from '../world/worldData';
import { HydrologyLake, HydrologyRiver, HydrologyWaterfall } from '../world/hydrologyGenerator';

import { WorldWaterAtmosphereState } from './worldOceanMaterial';

interface ParticleSlot {
  active: boolean;
  kind: 'mist' | 'splash' | 'bubble' | 'wake';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  baseSize: number;
}

const MAX_AQUATIC_PARTICLES = 320;

/**
 * Renders 3D Inland Water Systems (Rivers, Lakes, Marshes, Waterfalls, Plunge Spray,
 * Swim Wake & Underwater Bubbles) synchronized deterministically with WorldGeographicModel hydrology.
 * Zero per-frame allocations in update().
 */
export class WorldInlandWaterRenderer {
  private readonly scene: THREE.Scene;
  private readonly root = new THREE.Group();
  private readonly uniforms = {
    uTime: { value: 0 },
    uUnderwater: { value: 0 },
    uCamPos: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3(0.4, 0.85, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(0xfff1dc) },
    uSkyColor: { value: new THREE.Color(0x8cc4f6) },
    uHorizonColor: { value: new THREE.Color(0xc2e2ff) },
    uReflectionQuality: { value: 1.0 },
  };

  private riverMesh: THREE.Mesh | null = null;
  private lakeMesh: THREE.Mesh | null = null;
  private waterfallMesh: THREE.Mesh | null = null;
  private plungeFoamMesh: THREE.Mesh | null = null;

  private readonly riverMat: THREE.MeshStandardMaterial;
  private readonly lakeMat: THREE.MeshStandardMaterial;
  private readonly waterfallMat: THREE.MeshStandardMaterial;
  private readonly plungeFoamMat: THREE.MeshStandardMaterial;

  private readonly particles: ParticleSlot[] = [];
  private readonly particlePositions = new Float32Array(MAX_AQUATIC_PARTICLES * 3);
  private readonly particleColors = new Float32Array(MAX_AQUATIC_PARTICLES * 3);
  private readonly particleGeo: THREE.BufferGeometry;
  private readonly particleMat: THREE.PointsMaterial;
  private readonly particlePoints: THREE.Points;
  private particleCursor = 0;

  private waterfalls: readonly HydrologyWaterfall[] = [];
  private mistTimer = 0;
  private bubbleTimer = 0;
  private wakeTimer = 0;

  constructor(world: WorldGeographicModel, scene: THREE.Scene) {
    this.scene = scene;
    this.root.name = 'world-inland-water';
    this.root.userData.cameraIgnore = true;
    this.root.userData.cameraEnvIgnore = true;

    this.riverMat = this.createRiverMaterial();
    this.lakeMat = this.createLakeMaterial();
    this.waterfallMat = this.createWaterfallMaterial();
    this.plungeFoamMat = this.createPlungeFoamMaterial();

    for (let i = 0; i < MAX_AQUATIC_PARTICLES; i++) {
      this.particles.push({
        active: false,
        kind: 'mist',
        x: 0,
        y: -9999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 1,
        baseSize: 1,
      });
      this.particlePositions[i * 3 + 1] = -9999;
    }

    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.particlePositions, 3),
    );
    this.particleGeo.setAttribute(
      'color',
      new THREE.BufferAttribute(this.particleColors, 3),
    );

    this.particleMat = new THREE.PointsMaterial({
      size: 0.72,
      vertexColors: true,
      transparent: true,
      opacity: 0.76,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.particlePoints = new THREE.Points(this.particleGeo, this.particleMat);
    this.particlePoints.frustumCulled = false;
    this.particlePoints.userData.cameraIgnore = true;
    this.particlePoints.userData.cameraEnvIgnore = true;
    this.root.add(this.particlePoints);

    this.rebuild(world);
    this.scene.add(this.root);
  }

  public setAtmosphereState(state: WorldWaterAtmosphereState): void {
    this.uniforms.uCamPos.value.copy(state.cameraPosition);
    this.uniforms.uSunDir.value.copy(state.sunDirection).normalize();
    this.uniforms.uSunColor.value.copy(state.sunColor);
    this.uniforms.uSkyColor.value.copy(state.skyColor);
    this.uniforms.uHorizonColor.value.copy(state.horizonColor);
    if (state.reflectionQuality !== undefined) {
      this.uniforms.uReflectionQuality.value = Math.max(0.1, Math.min(1, state.reflectionQuality));
    }
  }

  public getMaterials(): THREE.MeshStandardMaterial[] {
    return [this.riverMat, this.lakeMat, this.waterfallMat, this.plungeFoamMat];
  }

  public rebuild(world: WorldGeographicModel): void {
    this.clearMeshes();
    const hydro = world.getHydrology();
    this.waterfalls = hydro.waterfalls;

    if (hydro.rivers.length > 0) {
      const geo = this.buildRiversGeometry(hydro.rivers);
      if (geo) {
        this.riverMesh = new THREE.Mesh(geo, this.riverMat);
        this.riverMesh.frustumCulled = false;
        this.riverMesh.renderOrder = 2;
        this.riverMesh.userData.cameraIgnore = true;
        this.riverMesh.userData.cameraEnvIgnore = true;
        this.root.add(this.riverMesh);
      }
    }

    if (hydro.lakes.length > 0) {
      const geo = this.buildLakesGeometry(hydro.lakes);
      if (geo) {
        this.lakeMesh = new THREE.Mesh(geo, this.lakeMat);
        this.lakeMesh.frustumCulled = false;
        this.lakeMesh.renderOrder = 2;
        this.lakeMesh.userData.cameraIgnore = true;
        this.lakeMesh.userData.cameraEnvIgnore = true;
        this.root.add(this.lakeMesh);
      }
    }

    if (hydro.waterfalls.length > 0) {
      const wfGeo = this.buildWaterfallsGeometry(hydro.waterfalls);
      if (wfGeo) {
        this.waterfallMesh = new THREE.Mesh(wfGeo, this.waterfallMat);
        this.waterfallMesh.frustumCulled = false;
        this.waterfallMesh.renderOrder = 3;
        this.waterfallMesh.userData.cameraIgnore = true;
        this.waterfallMesh.userData.cameraEnvIgnore = true;
        this.root.add(this.waterfallMesh);
      }

      const foamGeo = this.buildPlungeFoamGeometry(hydro.waterfalls);
      if (foamGeo) {
        this.plungeFoamMesh = new THREE.Mesh(foamGeo, this.plungeFoamMat);
        this.plungeFoamMesh.frustumCulled = false;
        this.plungeFoamMesh.renderOrder = 3;
        this.plungeFoamMesh.userData.cameraIgnore = true;
        this.plungeFoamMesh.userData.cameraEnvIgnore = true;
        this.root.add(this.plungeFoamMesh);
      }
    }
  }

  public spawnSplash(x: number, surfaceY: number, z: number, intensity = 1): void {
    const count = Math.min(26, Math.max(8, Math.round(10 * intensity)));
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.45;
      const spd = (1.6 + Math.random() * 2.8) * Math.min(1.8, intensity);
      this.emitParticle(
        'splash',
        x + Math.cos(angle) * 0.25,
        surfaceY + 0.08,
        z + Math.sin(angle) * 0.25,
        Math.cos(angle) * spd,
        2.2 + Math.random() * 2.8 * Math.min(1.6, intensity),
        Math.sin(angle) * spd,
        0.48 + Math.random() * 0.35,
        0.78,
        0.92,
        0.98,
      );
    }
  }

  public update(
    elapsed: number,
    dt: number,
    playerPos: { x: number; y: number; z: number } | null,
    camPos: { x: number; y: number; z: number },
    isCamUnderwater: boolean,
    playerSwimming: boolean,
    playerUnderwater: boolean,
    playerSpeed: number,
    playerSurfaceY: number,
  ): void {
    this.uniforms.uTime.value = elapsed;
    this.uniforms.uUnderwater.value = isCamUnderwater ? 1 : 0;

    // 1. Waterfall mist & spray near active observer
    this.mistTimer += dt;
    if (this.mistTimer >= 0.09) {
      this.mistTimer = 0;
      const refX = playerPos ? playerPos.x : camPos.x;
      const refZ = playerPos ? playerPos.z : camPos.z;
      for (let i = 0; i < this.waterfalls.length; i++) {
        const wf = this.waterfalls[i];
        const dx = wf.bottomX - refX;
        const dz = wf.bottomZ - refZ;
        if (dx * dx + dz * dz > 260 * 260) continue;

        const spread = wf.plungeRadius * 0.72;
        const ang = Math.random() * Math.PI * 2;
        const r = Math.random() * spread;
        this.emitParticle(
          'mist',
          wf.bottomX + Math.cos(ang) * r,
          wf.bottomY + 0.2 + Math.random() * 0.8,
          wf.bottomZ + Math.sin(ang) * r,
          wf.dirX * (0.8 + Math.random() * 1.4) + (Math.random() - 0.5) * 1.2,
          1.2 + Math.random() * 2.1,
          wf.dirZ * (0.8 + Math.random() * 1.4) + (Math.random() - 0.5) * 1.2,
          0.95 + Math.random() * 0.65,
          0.86,
          0.94,
          0.99,
        );
      }
    }

    // 2. Swim surface wake & underwater rising air bubbles
    if (playerPos && playerSwimming) {
      if (!playerUnderwater && playerSpeed > 0.35) {
        this.wakeTimer += dt;
        if (this.wakeTimer >= 0.07) {
          this.wakeTimer = 0;
          const a = Math.random() * Math.PI * 2;
          this.emitParticle(
            'wake',
            playerPos.x + Math.cos(a) * 0.42,
            playerSurfaceY + 0.05,
            playerPos.z + Math.sin(a) * 0.42,
            Math.cos(a) * 0.9,
            0.6 + Math.random() * 0.9,
            Math.sin(a) * 0.9,
            0.42 + Math.random() * 0.25,
            0.84,
            0.94,
            0.99,
          );
        }
      }

      if (playerUnderwater || isCamUnderwater) {
        this.bubbleTimer += dt;
        if (this.bubbleTimer >= 0.11) {
          this.bubbleTimer = 0;
          const bx = (playerUnderwater ? playerPos.x : camPos.x) + (Math.random() - 0.5) * 1.2;
          const by = (playerUnderwater ? playerPos.y + 1.35 : camPos.y - 0.6) + (Math.random() - 0.5) * 0.4;
          const bz = (playerUnderwater ? playerPos.z : camPos.z) + (Math.random() - 0.5) * 1.2;
          this.emitParticle(
            'bubble',
            bx,
            by,
            bz,
            (Math.random() - 0.5) * 0.28,
            1.4 + Math.random() * 1.1,
            (Math.random() - 0.5) * 0.28,
            1.35 + Math.random() * 0.8,
            0.78,
            0.95,
            1.0,
          );
        }
      }
    }

    // 3. Step active pooled particles in-place
    let dirty = false;
    for (let i = 0; i < MAX_AQUATIC_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.particlePositions[i * 3 + 1] = -9999;
        continue;
      }

      if (p.kind === 'splash' || p.kind === 'wake') {
        p.vy -= 9.5 * dt;
      } else if (p.kind === 'mist') {
        p.vy -= 1.2 * dt;
        p.vx *= 1 - 0.8 * dt;
        p.vz *= 1 - 0.8 * dt;
      } else if (p.kind === 'bubble') {
        p.vx += Math.sin(elapsed * 5 + i) * 0.35 * dt;
        p.vz += Math.cos(elapsed * 4.5 + i) * 0.35 * dt;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      this.particlePositions[i * 3] = p.x;
      this.particlePositions[i * 3 + 1] = p.y;
      this.particlePositions[i * 3 + 2] = p.z;
    }

    if (dirty) {
      (this.particleGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.particleGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  private emitParticle(
    kind: ParticleSlot['kind'],
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge: number,
    r: number,
    g: number,
    b: number,
  ): void {
    const idx = this.particleCursor;
    this.particleCursor = (this.particleCursor + 1) % MAX_AQUATIC_PARTICLES;
    const slot = this.particles[idx];
    slot.active = true;
    slot.kind = kind;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.age = 0;
    slot.maxAge = maxAge;

    this.particlePositions[idx * 3] = x;
    this.particlePositions[idx * 3 + 1] = y;
    this.particlePositions[idx * 3 + 2] = z;
    this.particleColors[idx * 3] = r;
    this.particleColors[idx * 3 + 1] = g;
    this.particleColors[idx * 3 + 2] = b;
  }

  private buildRiversGeometry(rivers: readonly HydrologyRiver[]): THREE.BufferGeometry | null {
    const positions: number[] = [];
    const normals: number[] = [];
    const flows: number[] = [];
    const edges: number[] = [];
    const turbidities: number[] = [];
    const rapids: number[] = [];
    const dists: number[] = [];
    const indices: number[] = [];
    for (const river of rivers) {
      const segs = river.segments;
      if (segs.length === 0) continue;
      const vertOffset = positions.length / 3;

      let cumDist = 0;
      const ringCount = segs.length + 1;
      for (let i = 0; i < ringCount; i++) {
        const segPrev = segs[Math.max(0, i - 1)];
        const segNext = segs[Math.min(segs.length - 1, i)];
        const segRef = i < segs.length ? segNext : segPrev;

        const px = i === 0 ? segNext.x0 : segPrev.x1;
        const pz = i === 0 ? segNext.z0 : segPrev.z1;
        const py = (i === 0 ? segNext.surfaceY0 : segPrev.surfaceY1) + 0.04;
        const halfW = (i === 0 ? segNext.width0 : segPrev.width1) * 1.16;

        let tx = segPrev.dirX + segNext.dirX;
        let tz = segPrev.dirZ + segNext.dirZ;
        const tLen = Math.hypot(tx, tz) || 1;
        tx /= tLen;
        tz /= tLen;

        // Right-hand bank normal
        const nx = -tz;
        const nz = tx;

        const fx = tx * segRef.flowSpeed;
        const fz = tz * segRef.flowSpeed;
        const turb = segRef.turbidity;
        const rapid = segRef.isRapid || segRef.isWaterfall ? 1 : 0;

        // 3 vertices per cross-section: Left bank, Centerline, Right bank
        const offsets = [-halfW, 0, halfW];
        const edgeVals = [0, 1, 0];
        for (let k = 0; k < 3; k++) {
          positions.push(px + nx * offsets[k], py, pz + nz * offsets[k]);
          normals.push(0, 1, 0);
          flows.push(fx, fz);
          edges.push(edgeVals[k]);
          turbidities.push(turb);
          rapids.push(rapid);
          dists.push(cumDist);
        }

        if (i < segs.length) {
          cumDist += segs[i].length;
        }
      }

      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const r0 = vertOffset + i * 3;
        const r1 = vertOffset + (i + 1) * 3;
        if (s.isWaterfall) {
          // Render upper approach to waterfall lip (0..0.38) and lower tail out of plunge pool (0.54..1.0)
          const lipFrac = 0.38;
          const tailFrac = 0.54;
          const nx = -s.dirZ;
          const nz = s.dirX;
          const topW = s.width0 * (1 - lipFrac) + s.width1 * lipFrac;
          const botW = s.width0 * (1 - tailFrac) + s.width1 * tailFrac;
          const lipIdx = positions.length / 3;
          const offsetsL = [-topW * 1.16, 0, topW * 1.16];
          const edgeVals = [0, 1, 0];
          for (let k = 0; k < 3; k++) {
            positions.push(
              s.x0 + s.dx * lipFrac + nx * offsetsL[k],
              s.surfaceY0 + 0.04,
              s.z0 + s.dz * lipFrac + nz * offsetsL[k],
            );
            normals.push(0, 1, 0);
            flows.push(s.dirX * s.flowSpeed, s.dirZ * s.flowSpeed);
            edges.push(edgeVals[k]);
            turbidities.push(s.turbidity);
            rapids.push(1);
            dists.push(0);
          }
          const tailIdx = positions.length / 3;
          const offsetsB = [-botW * 1.16, 0, botW * 1.16];
          for (let k = 0; k < 3; k++) {
            positions.push(
              s.x0 + s.dx * tailFrac + nx * offsetsB[k],
              s.surfaceY1 + 0.04,
              s.z0 + s.dz * tailFrac + nz * offsetsB[k],
            );
            normals.push(0, 1, 0);
            flows.push(s.dirX * s.flowSpeed, s.dirZ * s.flowSpeed);
            edges.push(edgeVals[k]);
            turbidities.push(s.turbidity);
            rapids.push(1);
            dists.push(s.length * tailFrac);
          }
          // Approach quads (r0 -> lipIdx)
          indices.push(r0, lipIdx, r0 + 1);
          indices.push(r0 + 1, lipIdx, lipIdx + 1);
          indices.push(r0 + 1, lipIdx + 1, r0 + 2);
          indices.push(r0 + 2, lipIdx + 1, lipIdx + 2);
          // Tail quads (tailIdx -> r1)
          indices.push(tailIdx, r1, tailIdx + 1);
          indices.push(tailIdx + 1, r1, r1 + 1);
          indices.push(tailIdx + 1, r1 + 1, tailIdx + 2);
          indices.push(tailIdx + 2, r1 + 1, r1 + 2);
          continue;
        }
        // Left half
        indices.push(r0, r1, r0 + 1);
        indices.push(r0 + 1, r1, r1 + 1);
        // Right half
        indices.push(r0 + 1, r1 + 1, r0 + 2);
        indices.push(r0 + 2, r1 + 1, r1 + 2);
      }
    }

    if (indices.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('aFlow', new THREE.Float32BufferAttribute(flows, 2));
    geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(edges, 1));
    geo.setAttribute('aTurbidity', new THREE.Float32BufferAttribute(turbidities, 1));
    geo.setAttribute('aRapid', new THREE.Float32BufferAttribute(rapids, 1));
    geo.setAttribute('aDistAlong', new THREE.Float32BufferAttribute(dists, 1));
    geo.setIndex(indices);
    return geo;
  }

  private buildLakesGeometry(lakes: readonly HydrologyLake[]): THREE.BufferGeometry | null {
    const positions: number[] = [];
    const normals: number[] = [];
    const depths: number[] = [];
    const turbidities: number[] = [];
    const isMarshes: number[] = [];
    const radials: number[] = [];
    const indices: number[] = [];

    const SLICES = 48;
    const RINGS = 4;
    let vertOffset = 0;

    for (let li = 0; li < lakes.length; li++) {
      const lake = lakes[li];
      const y = lake.surfaceY + 0.04;
      const marshFlag = lake.waterType === 'marsh' ? 1 : 0;

      // Center vertex
      positions.push(lake.centerX, y, lake.centerZ);
      normals.push(0, 1, 0);
      depths.push(lake.maxDepth);
      turbidities.push(lake.turbidity);
      isMarshes.push(marshFlag);
      radials.push(0);

      for (let ring = 1; ring <= RINGS; ring++) {
        const rf = ring / RINGS;
        const depthAtRing = lake.maxDepth * Math.max(0.06, 1 - rf * rf * 0.92);
        for (let s = 0; s < SLICES; s++) {
          const theta = (s / SLICES) * Math.PI * 2;
          const contour = 1.0 + 0.06 * Math.sin(theta * 3 + li * 1.7) + 0.04 * Math.cos(theta * 5 - li);
          const lx = Math.cos(theta) * lake.radiusX * rf * 1.22 * contour;
          const lz = Math.sin(theta) * lake.radiusZ * rf * 1.22 * contour;
          const wx = lake.centerX + lx * lake.cosRot - lz * lake.sinRot;
          const wz = lake.centerZ + lx * lake.sinRot + lz * lake.cosRot;

          positions.push(wx, y, wz);
          normals.push(0, 1, 0);
          depths.push(depthAtRing);
          turbidities.push(lake.turbidity);
          isMarshes.push(marshFlag);
          radials.push(rf);
        }
      }

      // Inner fan
      for (let s = 0; s < SLICES; s++) {
        const nextS = (s + 1) % SLICES;
        indices.push(vertOffset, vertOffset + 1 + nextS, vertOffset + 1 + s);
      }

      // Outer rings
      for (let ring = 1; ring < RINGS; ring++) {
        const ring0 = vertOffset + 1 + (ring - 1) * SLICES;
        const ring1 = vertOffset + 1 + ring * SLICES;
        for (let s = 0; s < SLICES; s++) {
          const nextS = (s + 1) % SLICES;
          indices.push(ring0 + s, ring0 + nextS, ring1 + s);
          indices.push(ring0 + nextS, ring1 + nextS, ring1 + s);
        }
      }

      vertOffset += 1 + RINGS * SLICES;
    }

    if (indices.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depths, 1));
    geo.setAttribute('aTurbidity', new THREE.Float32BufferAttribute(turbidities, 1));
    geo.setAttribute('aIsMarsh', new THREE.Float32BufferAttribute(isMarshes, 1));
    geo.setAttribute('aRadial', new THREE.Float32BufferAttribute(radials, 1));
    geo.setIndex(indices);
    return geo;
  }

  private buildWaterfallsGeometry(waterfalls: readonly HydrologyWaterfall[]): THREE.BufferGeometry | null {
    const positions: number[] = [];
    const normals: number[] = [];
    const falls: number[] = [];
    const across: number[] = [];
    const indices: number[] = [];

    const ROWS = 12;
    const COLS = 7;
    let vertOffset = 0;

    for (const wf of waterfalls) {
      const rx = -wf.dirZ;
      const rz = wf.dirX;
      const spanX = wf.bottomX - wf.topX;
      const spanZ = wf.bottomZ - wf.topZ;
      const horizLen = Math.hypot(spanX, spanZ);
      const nx = horizLen > 1e-4 ? spanX / horizLen : wf.dirX;
      const nz = horizLen > 1e-4 ? spanZ / horizLen : wf.dirZ;

      for (let r = 0; r < ROWS; r++) {
        const v = r / (ROWS - 1);
        // Parabolic water curtain arc: starts flush at river lip (v=0) and leaps clear of cliff face mid-drop
        const forwardT = Math.pow(v, 0.65);
        const dropT = Math.pow(v, 1.55);
        const cliffClearance = Math.sin(v * Math.PI) * 2.1;
        const cx = wf.topX + spanX * forwardT + nx * cliffClearance;
        const cz = wf.topZ + spanZ * forwardT + nz * cliffClearance;
        const cy = wf.topY + 0.06 - (wf.topY - wf.bottomY + 0.7) * dropT;
        const widthAtRow = wf.width * (1.06 + v * 0.34);

        const dydv = -1.55 * Math.pow(Math.max(0.05, v), 0.55) * (wf.topY - wf.bottomY + 0.75);
        const dhdv = 0.62 * Math.pow(Math.max(0.05, v), -0.38) * Math.max(1, horizLen);
        let nrmY = dhdv;
        let nrmH = -dydv;
        const nrmLen = Math.hypot(nrmY, nrmH) || 1;
        nrmY /= nrmLen;
        nrmH /= nrmLen;

        for (let c = 0; c < COLS; c++) {
          const u = (c / (COLS - 1)) * 2 - 1; // -1..+1
          const bowForward = (1 - u * u) * 0.65 * Math.sin(v * Math.PI);
          const wx = cx + rx * (u * widthAtRow) + nx * bowForward;
          const wz = cz + rz * (u * widthAtRow) + nz * bowForward;

          positions.push(wx, cy, wz);
          normals.push(nx * nrmH, nrmY, nz * nrmH);
          falls.push(v);
          across.push(u);
        }
      }

      for (let r = 0; r < ROWS - 1; r++) {
        for (let c = 0; c < COLS - 1; c++) {
          const a = vertOffset + r * COLS + c;
          const b = a + 1;
          const d = a + COLS;
          const e = d + 1;
          indices.push(a, d, b);
          indices.push(b, d, e);
        }
      }

      vertOffset += ROWS * COLS;
    }

    if (indices.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('aFall', new THREE.Float32BufferAttribute(falls, 1));
    geo.setAttribute('aAcross', new THREE.Float32BufferAttribute(across, 1));
    geo.setIndex(indices);
    return geo;
  }

  private buildPlungeFoamGeometry(waterfalls: readonly HydrologyWaterfall[]): THREE.BufferGeometry | null {
    const positions: number[] = [];
    const normals: number[] = [];
    const radials: number[] = [];
    const indices: number[] = [];

    const SLICES = 20;
    let vertOffset = 0;

    for (const wf of waterfalls) {
      const y = wf.bottomY + 0.08;
      positions.push(wf.bottomX, y, wf.bottomZ);
      normals.push(0, 1, 0);
      radials.push(0);

      for (let s = 0; s < SLICES; s++) {
        const a = (s / SLICES) * Math.PI * 2;
        const r = wf.plungeRadius * 0.88;
        positions.push(wf.bottomX + Math.cos(a) * r, y, wf.bottomZ + Math.sin(a) * r);
        normals.push(0, 1, 0);
        radials.push(1);
      }

      for (let s = 0; s < SLICES; s++) {
        const nextS = (s + 1) % SLICES;
        indices.push(vertOffset, vertOffset + 1 + nextS, vertOffset + 1 + s);
      }
      vertOffset += 1 + SLICES;
    }

    if (indices.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('aRadial', new THREE.Float32BufferAttribute(radials, 1));
    geo.setIndex(indices);
    return geo;
  }

  private createRiverMaterial(): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.08,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.uniforms.uUnderwater = this.uniforms.uUnderwater;
      shader.uniforms.uCamPos = this.uniforms.uCamPos;
      shader.uniforms.uSunDir = this.uniforms.uSunDir;
      shader.uniforms.uSunColor = this.uniforms.uSunColor;
      shader.uniforms.uSkyColor = this.uniforms.uSkyColor;
      shader.uniforms.uHorizonColor = this.uniforms.uHorizonColor;
      shader.uniforms.uReflectionQuality = this.uniforms.uReflectionQuality;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec2 aFlow;
          attribute float aEdge;
          attribute float aTurbidity;
          attribute float aRapid;
          attribute float aDistAlong;
          varying vec2 vFlow;
          varying float vEdge;
          varying float vTurbidity;
          varying float vRapid;
          varying float vDistAlong;
          varying vec3 vWorldPos;
          uniform float uTime;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vFlow = aFlow;
          vEdge = aEdge;
          vTurbidity = aTurbidity;
          vRapid = aRapid;
          vDistAlong = aDistAlong;
          float ripple = sin(aDistAlong * 0.45 - uTime * (2.6 + length(aFlow) * 0.8)) * 0.035;
          transformed.y += ripple * aEdge;
          vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec2 vFlow;
          varying float vEdge;
          varying float vTurbidity;
          varying float vRapid;
          varying float vDistAlong;
          varying vec3 vWorldPos;
          uniform float uTime;
          uniform float uUnderwater;
          uniform vec3 uCamPos;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          uniform vec3 uSkyColor;
          uniform vec3 uHorizonColor;
          uniform float uReflectionQuality;`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float speed = length(vFlow);
          float scroll = vDistAlong - uTime * (1.8 + speed * 1.15);
          float streak1 = sin(scroll * 0.85 + sin(vWorldPos.x * 0.35 + vWorldPos.z * 0.28) * 1.4);
          float streak2 = cos(scroll * 1.45 - vEdge * 4.5);
          float currentWave = streak1 * 0.5 + streak2 * 0.5;

          vec3 clearRiver = mix(vec3(0.11, 0.58, 0.63), vec3(0.02, 0.30, 0.47), vEdge);
          vec3 siltyRiver = mix(vec3(0.21, 0.45, 0.34), vec3(0.09, 0.27, 0.24), vEdge);
          vec3 col = mix(clearRiver, siltyRiver, vTurbidity);

          float bankFoam = (1.0 - smoothstep(0.04, 0.32, vEdge)) * smoothstep(0.15, 0.9, streak1 * 0.5 + 0.5);
          float rapidFoam = vRapid * smoothstep(0.1, 0.85, currentWave * 0.5 + 0.5);
          float centerSheen = smoothstep(0.4, 0.95, streak2 * 0.5 + 0.5) * 0.16;
          float foam = clamp(bankFoam * 0.55 + rapidFoam * 0.65, 0.0, 1.0);

          col += vec3(0.055, 0.105, 0.135) * currentWave;
          col = mix(col, vec3(0.90, 0.98, 1.0), foam * (1.0 - uUnderwater * 0.65) + centerSheen * 0.32);
          diffuseColor.rgb = col;

          float edgeFeather = smoothstep(0.0, 0.18, vEdge);
          float alpha = mix(0.45, 0.86, vEdge) * edgeFeather;
          alpha = max(alpha, foam * 0.72 * edgeFeather);
          if (uUnderwater > 0.5) alpha *= 0.48;
          diffuseColor.a = clamp(alpha, 0.08, 0.92);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          float rivCapAmp = (0.07 + vRapid * 0.09) * uReflectionQuality;
          float rw1 = cos(scroll * 1.9 + vWorldPos.x * 0.72);
          float rw2 = sin(scroll * 2.5 - vWorldPos.z * 0.85);
          vec3 riverPertWorld = normalize(vec3((rw1 * 0.6 + rw2 * 0.4) * rivCapAmp, 1.0, (rw2 * 0.6 - rw1 * 0.4) * rivCapAmp));
          normal = normalize((viewMatrix * vec4(riverPertWorld, 0.0)).xyz);`,
        )
        .replace(
          '#include <opaque_fragment>',
          `#include <opaque_fragment>
          if (uUnderwater < 0.5 && uReflectionQuality > 0.02) {
            vec3 camToR = vWorldPos - uCamPos;
            float rDist = length(camToR);
            vec3 V = rDist > 0.001 ? -camToR / rDist : vec3(0.0, 1.0, 0.0);
            vec3 wN = normalize(riverPertWorld);
            float ndotv = max(dot(wN, V), 0.03);
            float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 4.5);
            vec3 reflDir = reflect(-V, wN);
            vec3 skyRefl = mix(uHorizonColor, uSkyColor, smoothstep(0.0, 0.55, max(0.0, reflDir.y)));
            float sunVis = smoothstep(-0.02, 0.16, uSunDir.y);
            float specGlint = pow(max(dot(reflDir, normalize(uSunDir)), 0.0), 110.0) * sunVis;
            float reflMask = (1.0 - foam * 0.85) * edgeFeather * uReflectionQuality;
            gl_FragColor.rgb = mix(gl_FragColor.rgb, skyRefl, clamp(fresnel * 0.62 * reflMask, 0.0, 0.60));
            gl_FragColor.rgb += uSunColor * (specGlint * 1.15) * reflMask;
          }`,
        );
    };
    mat.customProgramCacheKey = () => 'mythforge-river-v2';
    return mat;
  }

  private createLakeMaterial(): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.12,
      metalness: 0.22,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.uniforms.uUnderwater = this.uniforms.uUnderwater;
      shader.uniforms.uCamPos = this.uniforms.uCamPos;
      shader.uniforms.uSunDir = this.uniforms.uSunDir;
      shader.uniforms.uSunColor = this.uniforms.uSunColor;
      shader.uniforms.uSkyColor = this.uniforms.uSkyColor;
      shader.uniforms.uHorizonColor = this.uniforms.uHorizonColor;
      shader.uniforms.uReflectionQuality = this.uniforms.uReflectionQuality;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aDepth;
          attribute float aTurbidity;
          attribute float aIsMarsh;
          attribute float aRadial;
          varying float vDepth;
          varying float vTurbidity;
          varying float vIsMarsh;
          varying float vRadial;
          varying vec3 vWorldPos;
          uniform float uTime;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vDepth = aDepth;
          vTurbidity = aTurbidity;
          vIsMarsh = aIsMarsh;
          vRadial = aRadial;
          vec4 wp = modelMatrix * vec4(transformed, 1.0);
          float amp = (1.0 - aRadial) * 0.04;
          transformed.y += sin(wp.x * 0.16 + uTime * 1.1) * cos(wp.z * 0.14 - uTime * 0.9) * amp;
          vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying float vDepth;
          varying float vTurbidity;
          varying float vIsMarsh;
          varying float vRadial;
          varying vec3 vWorldPos;
          uniform float uTime;
          uniform float uUnderwater;
          uniform vec3 uCamPos;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          uniform vec3 uSkyColor;
          uniform vec3 uHorizonColor;
          uniform float uReflectionQuality;`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float dT = smoothstep(0.4, 9.0, vDepth);
          vec3 lakeShallow = vec3(0.11, 0.61, 0.66);
          vec3 lakeDeep    = vec3(0.02, 0.23, 0.44);
          vec3 marshShallow = vec3(0.17, 0.39, 0.22);
          vec3 marshDeep    = vec3(0.06, 0.20, 0.14);

          vec3 colLake = mix(lakeShallow, lakeDeep, dT);
          colLake = mix(colLake, vec3(0.13, 0.36, 0.30), vTurbidity * 0.38);
          vec3 colMarsh = mix(marshShallow, marshDeep, dT);
          vec3 col = mix(colLake, colMarsh, vIsMarsh);

          float rip = sin(vWorldPos.x * 0.22 + uTime * 1.05) * cos(vWorldPos.z * 0.20 - uTime * 0.85);
          col += vec3(0.020, 0.042, 0.048) * rip * (1.0 - vIsMarsh * 0.5);

          float shoreRing = smoothstep(0.72, 0.88, vRadial) * (1.0 - smoothstep(0.88, 0.98, vRadial));
          float shoreWave = sin(vRadial * 18.0 - uTime * 1.8) * 0.5 + 0.5;
          float foam = shoreRing * smoothstep(0.35, 0.9, shoreWave) * (1.0 - vIsMarsh * 0.75);
          col = mix(col, vec3(0.88, 0.97, 1.0), foam * 0.52 * (1.0 - uUnderwater));

          diffuseColor.rgb = col;
          float outerFade = 1.0 - smoothstep(0.95, 1.0, vRadial);
          float baseAlpha = mix(0.56, 0.86, dT) * outerFade;
          if (uUnderwater > 0.5) baseAlpha *= 0.46;
          diffuseColor.a = clamp(baseAlpha, 0.0, 0.88);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          float lakeAmp = mix(0.04, 0.11, uReflectionQuality) * (1.0 - vIsMarsh * 0.55);
          float lw1 = cos(vWorldPos.x * 0.48 + vWorldPos.z * 0.32 + uTime * 1.65);
          float lw2 = sin(vWorldPos.z * 0.56 - vWorldPos.x * 0.41 - uTime * 1.45);
          vec3 lakePertWorld = normalize(vec3((lw1 * 0.55 + lw2 * 0.45) * lakeAmp, 1.0, (lw2 * 0.55 - lw1 * 0.45) * lakeAmp));
          normal = normalize((viewMatrix * vec4(lakePertWorld, 0.0)).xyz);`,
        )
        .replace(
          '#include <opaque_fragment>',
          `#include <opaque_fragment>
          if (uUnderwater < 0.5 && uReflectionQuality > 0.02) {
            vec3 camToL = vWorldPos - uCamPos;
            float lDist = length(camToL);
            vec3 V = lDist > 0.001 ? -camToL / lDist : vec3(0.0, 1.0, 0.0);
            vec3 wN = normalize(lakePertWorld);
            float ndotv = max(dot(wN, V), 0.03);
            float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 4.7);
            vec3 reflDir = reflect(-V, wN);
            vec3 skyRefl = mix(uHorizonColor, uSkyColor, smoothstep(0.0, 0.55, max(0.0, reflDir.y)));
            float sunVis = smoothstep(-0.02, 0.16, uSunDir.y);
            float specGlint = pow(max(dot(reflDir, normalize(uSunDir)), 0.0), 130.0) * sunVis;
            float reflMask = (1.0 - foam * 0.78) * (1.0 - vIsMarsh * 0.45) * outerFade * uReflectionQuality;
            gl_FragColor.rgb = mix(gl_FragColor.rgb, skyRefl, clamp(fresnel * 0.68 * reflMask, 0.0, 0.64));
            gl_FragColor.rgb += uSunColor * (specGlint * 1.25) * reflMask;
          }`,
        );
    };
    mat.customProgramCacheKey = () => 'mythforge-lake-v2';
    return mat;
  }

  private createWaterfallMaterial(): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.05,
      emissive: 0x265b70,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aFall;
          attribute float aAcross;
          varying float vFall;
          varying float vAcross;
          uniform float uTime;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vFall = aFall;
          vAcross = aAcross;
          float sway = sin(aFall * 9.0 - uTime * 11.0 + aAcross * 3.0) * 0.14 * aFall;
          transformed += normal * sway;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying float vFall;
          varying float vAcross;
          uniform float uTime;`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float flow1 = sin(vFall * 22.0 - uTime * 14.0 + sin(vAcross * 8.0) * 1.4);
          float flow2 = cos(vFall * 36.0 - uTime * 19.5 + vAcross * 14.0);
          float streaks = smoothstep(-0.15, 0.9, flow1 * 0.55 + flow2 * 0.45);
          float crestFoam = 1.0 - smoothstep(0.0, 0.18, vFall);
          float plungeFoam = smoothstep(0.72, 1.0, vFall);
          float edgeFade = 1.0 - smoothstep(0.78, 1.0, abs(vAcross));

          vec3 waterBody = vec3(0.20, 0.76, 0.92);
          vec3 whiteWater = vec3(0.94, 0.99, 1.0);
          float foamMix = clamp(streaks * 0.65 + crestFoam * 0.65 + plungeFoam * 0.85, 0.0, 1.0);
          diffuseColor.rgb = mix(waterBody, whiteWater, foamMix);
          diffuseColor.a = clamp((0.68 + foamMix * 0.28) * edgeFade, 0.12, 0.96);`,
        );
    };
    mat.customProgramCacheKey = () => 'mythforge-waterfall-v1';
    return mat;
  }

  private createPlungeFoamMaterial(): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.3,
      metalness: 0.02,
      emissive: 0x3b6f84,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aRadial;
          varying float vRadial;
          varying vec3 vWorldPos;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vRadial = aRadial;
          vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying float vRadial;
          varying vec3 vWorldPos;
          uniform float uTime;`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float ring = sin(vRadial * 18.0 - uTime * 5.2 + sin(vWorldPos.x * 0.4 + vWorldPos.z * 0.4));
          float churn = smoothstep(-0.1, 0.85, ring);
          float fade = 1.0 - smoothstep(0.35, 1.0, vRadial);
          diffuseColor.rgb = mix(vec3(0.36, 0.85, 0.94), vec3(0.96, 0.99, 1.0), churn * 0.8 + (1.0 - vRadial) * 0.4);
          diffuseColor.a = clamp(fade * (0.48 + churn * 0.44), 0.0, 0.88);`,
        );
    };
    mat.customProgramCacheKey = () => 'mythforge-plungefoam-v1';
    return mat;
  }

  private clearMeshes(): void {
    const disposeMesh = (mesh: THREE.Mesh | null) => {
      if (!mesh) return;
      this.root.remove(mesh);
      mesh.geometry.dispose();
    };
    disposeMesh(this.riverMesh);
    disposeMesh(this.lakeMesh);
    disposeMesh(this.waterfallMesh);
    disposeMesh(this.plungeFoamMesh);
    this.riverMesh = null;
    this.lakeMesh = null;
    this.waterfallMesh = null;
    this.plungeFoamMesh = null;
  }

  public dispose(): void {
    this.clearMeshes();
    this.scene.remove(this.root);
    this.riverMat.dispose();
    this.lakeMat.dispose();
    this.waterfallMat.dispose();
    this.plungeFoamMat.dispose();
    this.particleGeo.dispose();
    this.particleMat.dispose();
  }
}
