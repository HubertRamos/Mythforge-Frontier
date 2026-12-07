import { fbm2D, gradientNoise2D, hashSeed, mulberry32, smoothstep } from './prng';
import { WORLD_HALF_SIZE } from './worldConfig';

export interface TectonicLobe {
  x: number;
  z: number;
  rx: number;
  rz: number;
  cosRot: number;
  sinRot: number;
  weight: number;
}

export interface PolylineCurve {
  points: readonly { x: number; z: number }[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  intensity: number;
}

export interface VolcanicHotspot {
  x: number;
  z: number;
  radius: number;
  calderaRadius: number;
  peakHeight: number;
  isSubmarine: boolean;
}

export interface ArchipelagoIsland {
  x: number;
  z: number;
  rx: number;
  rz: number;
  cosRot: number;
  sinRot: number;
  peakHeight: number;
  isVolcanic: boolean;
}

export interface ArchipelagoDescriptor {
  id: string;
  name: string;
  centerX: number;
  centerZ: number;
  boundingRadius: number;
  islands: readonly ArchipelagoIsland[];
}

export interface ContinentDescriptor {
  id: string;
  index: number;
  name: string;
  archetype: 'heartland' | 'crescent_arc' | 'highland_rift' | 'volcanic_bastion' | 'boreal_fjord';
  centerX: number;
  centerZ: number;
  baseScale: number;
  boundingRadius: number;
  /** Positive tectonic lobes building irregular asymmetric landmass */
  lobes: readonly TectonicLobe[];
  /** Negative gulf/inland-sea lobes carving deep bays, fjords, and inland seas */
  gulfs: readonly TectonicLobe[];
  /** Primary cordillera mountain spines anchored inside the continent */
  mountainSpines: readonly PolylineCurve[];
  /** Continental rift / drainage valley spines */
  riftValleys: readonly PolylineCurve[];
  /** Broad elevated plateau center */
  plateauCenter: { x: number; z: number; rx: number; rz: number; strength: number };
  /** Estimated representative peak coordinate for camera presets */
  landmarkPeak: { x: number; z: number };
}

export interface MacroTectonicModel {
  seedString: string;
  seedNum: number;
  continents: readonly ContinentDescriptor[];
  archipelagos: readonly ArchipelagoDescriptor[];
  oceanTrenches: readonly PolylineCurve[];
  midOceanRidges: readonly PolylineCurve[];
  volcanicHotspots: readonly VolcanicHotspot[];
  submarineCanyons: readonly PolylineCurve[];
}

const CONTINENT_NAMES = [
  'Valdris Magna',
  'Kaelthar Arco',
  'Orodun Platô',
  'Ignis Bastion',
  'Skarnhal Fiordes',
];

const ARCHIPELAGO_NAMES = [
  'Arquipélago das Cinzas',
  'Ilhas da Correnteza',
  'Coroa de Basalto',
  'Atóis do Estreito',
  'Espinhaço Submerso',
];

function computeCurveBounds(
  points: readonly { x: number; z: number }[],
  pad: number,
): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return {
    minX: minX - pad,
    maxX: maxX + pad,
    minZ: minZ - pad,
    maxZ: maxZ + pad,
  };
}

export function distanceToPolylineSq(
  px: number,
  pz: number,
  curve: PolylineCurve,
): { distSq: number; t: number } {
  let bestDistSq = Infinity;
  let bestT = 0;
  const pts = curve.points;
  const segCount = Math.max(1, pts.length - 1);

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lenSq = abx * abx + abz * abz;
    let localT = 0;
    if (lenSq > 1e-6) {
      localT = Math.max(0, Math.min(1, ((px - a.x) * abx + (pz - a.z) * abz) / lenSq));
    }
    const cx = a.x + abx * localT;
    const cz = a.z + abz * localT;
    const dx = px - cx;
    const dz = pz - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestT = (i + localT) / segCount;
    }
  }
  return { distSq: bestDistSq, t: bestT };
}

function makeRotatedLobe(
  x: number,
  z: number,
  rx: number,
  rz: number,
  rotRad: number,
  weight: number,
): TectonicLobe {
  return {
    x,
    z,
    rx,
    rz,
    cosRot: Math.cos(rotRad),
    sinRot: Math.sin(rotRad),
    weight,
  };
}

function evalLobeField(px: number, pz: number, lobe: TectonicLobe): number {
  const dx = px - lobe.x;
  const dz = pz - lobe.z;
  const lx = dx * lobe.cosRot + dz * lobe.sinRot;
  const lz = -dx * lobe.sinRot + dz * lobe.cosRot;
  const nx = lx / lobe.rx;
  const nz = lz / lobe.rz;
  const rSq = nx * nx + nz * nz;
  if (rSq >= 1.6) return 0;
  const falloff = Math.max(0, 1 - rSq * 0.72);
  return falloff * falloff * lobe.weight;
}

/**
 * Generates the deterministic 5-continent macro-tectonic blueprint from a world seed.
 * Guarantees 5 asymmetric, non-uniform continents, interconnected oceans, straits,
 * regional seas, archipelagos, oceanic trenches, and mid-ocean ridges.
 */
export function buildMacroTectonicModel(seedString: string): MacroTectonicModel {
  const seedNum = hashSeed(seedString);
  const rng = mulberry32(seedNum);

  const randRange = (min: number, max: number) => min + rng() * (max - min);

  // Global orientation twist so different seeds rotate and rearrange the 5-continent layout naturally
  const globalAngleOffset = randRange(0, Math.PI * 2);

  // 5 asymmetric sector anchors around the 8192x8192 world (kept clear of extreme boundary so oceans surround all 5)
  const sectorDefs: {
    archetype: ContinentDescriptor['archetype'];
    baseRadius: number;
    angleDeg: number;
    radialDist: number;
    scale: number;
  }[] = [
    // 1. Heartland Mega-Continent (largest)
    {
      archetype: 'heartland',
      baseRadius: 1580,
      angleDeg: 215 + randRange(-20, 20),
      radialDist: randRange(1500, 1850),
      scale: randRange(1.18, 1.32),
    },
    // 2. Crescent Tectonic Arc (elongated, encloses regional sea)
    {
      archetype: 'crescent_arc',
      baseRadius: 1220,
      angleDeg: 32 + randRange(-18, 18),
      radialDist: randRange(1650, 2050),
      scale: randRange(0.92, 1.06),
    },
    // 3. Highland Plateau & Rift Continent
    {
      archetype: 'highland_rift',
      baseRadius: 1120,
      angleDeg: 132 + randRange(-18, 18),
      radialDist: randRange(1700, 2100),
      scale: randRange(0.84, 0.98),
    },
    // 4. Compact Volcanic Bastion
    {
      archetype: 'volcanic_bastion',
      baseRadius: 820,
      angleDeg: 318 + randRange(-20, 20),
      radialDist: randRange(1850, 2250),
      scale: randRange(0.58, 0.72),
    },
    // 5. Fragmented Boreal / Fjord Continent (bridges strait near Heartland & Crescent)
    {
      archetype: 'boreal_fjord',
      baseRadius: 940,
      angleDeg: 282 + randRange(-14, 14),
      radialDist: randRange(650, 1150),
      scale: randRange(0.68, 0.82),
    },
  ];

  // Ensure minimum center-to-center spacing so continents never accidentally fuse into 1 blob,
  // while allowing realistic narrow sea straits between neighboring peninsulas!
  const centers: { x: number; z: number }[] = [];
  for (let i = 0; i < sectorDefs.length; i++) {
    const s = sectorDefs[i];
    const ang = (s.angleDeg * Math.PI) / 180 + globalAngleOffset;
    let cx = Math.cos(ang) * s.radialDist;
    let cz = Math.sin(ang) * s.radialDist;

    // Push gently if too close to an already-placed continent
    for (let j = 0; j < centers.length; j++) {
      const other = centers[j];
      const minGap = (s.baseRadius + sectorDefs[j].baseRadius) * 0.78;
      const dx = cx - other.x;
      const dz = cz - other.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d < minGap) {
        const push = minGap - d;
        cx += (dx / d) * push;
        cz += (dz / d) * push;
      }
    }
    // Keep comfortably inside world core bounds
    const maxC = WORLD_HALF_SIZE - s.baseRadius * 0.92;
    cx = Math.max(-maxC, Math.min(maxC, cx));
    cz = Math.max(-maxC, Math.min(maxC, cz));
    centers.push({ x: cx, z: cz });
  }

  const continents: ContinentDescriptor[] = [];
  const volcanicHotspots: VolcanicHotspot[] = [];

  for (let i = 0; i < sectorDefs.length; i++) {
    const def = sectorDefs[i];
    const center = centers[i];
    const mainRot = randRange(0, Math.PI * 2);
    const lobes: TectonicLobe[] = [];
    const gulfs: TectonicLobe[] = [];
    const mountainSpines: PolylineCurve[] = [];
    const riftValleys: PolylineCurve[] = [];

    const R = def.baseRadius;

    if (def.archetype === 'heartland') {
      // Broad asymmetric craton + 3 peninsular lobes + carved eastern gulf
      lobes.push(makeRotatedLobe(center.x, center.z, R * 0.76, R * 0.56, mainRot, 1.05));
      lobes.push(
        makeRotatedLobe(
          center.x + Math.cos(mainRot + 0.5) * R * 0.45,
          center.z + Math.sin(mainRot + 0.5) * R * 0.45,
          R * 0.52,
          R * 0.34,
          mainRot + 0.85,
          0.95,
        ),
      );
      lobes.push(
        makeRotatedLobe(
          center.x - Math.cos(mainRot - 0.6) * R * 0.48,
          center.z - Math.sin(mainRot - 0.6) * R * 0.48,
          R * 0.48,
          R * 0.28,
          mainRot - 0.4,
          0.92,
        ),
      );
      // Long reaching peninsula
      lobes.push(
        makeRotatedLobe(
          center.x + Math.cos(mainRot + 2.1) * R * 0.62,
          center.z + Math.sin(mainRot + 2.1) * R * 0.62,
          R * 0.46,
          R * 0.2,
          mainRot + 2.0,
          0.88,
        ),
      );
      // Deep interior bay / gulf
      gulfs.push(
        makeRotatedLobe(
          center.x + Math.cos(mainRot - 1.35) * R * 0.44,
          center.z + Math.sin(mainRot - 1.35) * R * 0.44,
          R * 0.36,
          R * 0.24,
          mainRot - 0.3,
          1.12,
        ),
      );
    } else if (def.archetype === 'crescent_arc') {
      // Curved tectonic arc enclosing a sheltered regional sea
      const arcSpan = 2.1;
      for (let k = -2; k <= 2; k++) {
        const a = mainRot + (k / 2) * (arcSpan * 0.5);
        const rad = R * 0.42;
        const lx = center.x + Math.cos(a) * rad;
        const lz = center.z + Math.sin(a) * rad;
        lobes.push(
          makeRotatedLobe(lx, lz, R * 0.36, R * 0.22, a + Math.PI * 0.5, k === 0 ? 1.05 : 0.9),
        );
      }
      // Carve sheltered inland sea inside the arc
      gulfs.push(
        makeRotatedLobe(
          center.x - Math.cos(mainRot) * R * 0.14,
          center.z - Math.sin(mainRot) * R * 0.14,
          R * 0.38,
          R * 0.32,
          mainRot,
          1.25,
        ),
      );
    } else if (def.archetype === 'highland_rift') {
      // Broad rifted massif split partially by a deep tectonic bay
      lobes.push(makeRotatedLobe(center.x, center.z, R * 0.68, R * 0.52, mainRot, 1.0));
      lobes.push(
        makeRotatedLobe(
          center.x + Math.cos(mainRot + 1.4) * R * 0.38,
          center.z + Math.sin(mainRot + 1.4) * R * 0.38,
          R * 0.44,
          R * 0.3,
          mainRot + 0.3,
          0.92,
        ),
      );
      lobes.push(
        makeRotatedLobe(
          center.x - Math.cos(mainRot + 0.9) * R * 0.46,
          center.z - Math.sin(mainRot + 0.9) * R * 0.46,
          R * 0.38,
          R * 0.24,
          mainRot - 0.8,
          0.88,
        ),
      );
      gulfs.push(
        makeRotatedLobe(
          center.x + Math.cos(mainRot - 0.4) * R * 0.42,
          center.z + Math.sin(mainRot - 0.4) * R * 0.42,
          R * 0.32,
          R * 0.18,
          mainRot - 0.4,
          1.05,
        ),
      );
    } else if (def.archetype === 'volcanic_bastion') {
      // Compact angular volcanic continent with twin coastal horns
      lobes.push(makeRotatedLobe(center.x, center.z, R * 0.64, R * 0.46, mainRot, 1.02));
      lobes.push(
        makeRotatedLobe(
          center.x + Math.cos(mainRot + 1.9) * R * 0.44,
          center.z + Math.sin(mainRot + 1.9) * R * 0.44,
          R * 0.42,
          R * 0.23,
          mainRot + 1.5,
          0.9,
        ),
      );
      gulfs.push(
        makeRotatedLobe(
          center.x - Math.cos(mainRot + 1.2) * R * 0.36,
          center.z - Math.sin(mainRot + 1.2) * R * 0.36,
          R * 0.26,
          R * 0.18,
          mainRot,
          0.98,
        ),
      );
    } else {
      // Boreal fjord continent: multi-pronged coastlines & deep narrow inlets
      lobes.push(makeRotatedLobe(center.x, center.z, R * 0.56, R * 0.4, mainRot, 0.98));
      for (let p = 0; p < 3; p++) {
        const ang = mainRot + p * 2.05 + randRange(-0.2, 0.2);
        lobes.push(
          makeRotatedLobe(
            center.x + Math.cos(ang) * R * 0.46,
            center.z + Math.sin(ang) * R * 0.46,
            R * 0.42,
            R * 0.18,
            ang,
            0.88,
          ),
        );
      }
      for (let g = 0; g < 2; g++) {
        const ang = mainRot + 1.05 + g * 2.1;
        gulfs.push(
          makeRotatedLobe(
            center.x + Math.cos(ang) * R * 0.38,
            center.z + Math.sin(ang) * R * 0.38,
            R * 0.34,
            R * 0.13,
            ang,
            1.08,
          ),
        );
      }
    }

    // Primary Cordillera Mountain Spine running across the continent's tectonic axis
    const spinePoints: { x: number; z: number }[] = [];
    const spineSteps = 6;
    const spineDir = mainRot + randRange(-0.35, 0.35);
    const perpDir = spineDir + Math.PI * 0.5;
    for (let k = 0; k < spineSteps; k++) {
      const t = k / (spineSteps - 1) - 0.5;
      const along = t * R * 1.08;
      const bend = Math.sin(t * Math.PI * 1.4 + i) * R * 0.16 + randRange(-R * 0.04, R * 0.04);
      spinePoints.push({
        x: center.x + Math.cos(spineDir) * along + Math.cos(perpDir) * bend,
        z: center.z + Math.sin(spineDir) * along + Math.sin(perpDir) * bend,
      });
    }
    const spineWidth = R * (def.archetype === 'heartland' ? 0.24 : 0.22);
    mountainSpines.push({
      points: spinePoints,
      ...computeCurveBounds(spinePoints, spineWidth * 1.5),
      width: spineWidth,
      intensity: def.archetype === 'volcanic_bastion' ? 0.92 : 1.05,
    });

    // Secondary branch mountain range for Heartland and Highland Rift
    if (def.archetype === 'heartland' || def.archetype === 'highland_rift') {
      const branchPoints: { x: number; z: number }[] = [];
      const bAngle = spineDir + 0.95;
      for (let k = 0; k < 4; k++) {
        const t = k / 3;
        branchPoints.push({
          x: spinePoints[2].x + Math.cos(bAngle) * t * R * 0.52,
          z: spinePoints[2].z + Math.sin(bAngle) * t * R * 0.52,
        });
      }
      mountainSpines.push({
        points: branchPoints,
        ...computeCurveBounds(branchPoints, spineWidth * 1.4),
        width: spineWidth * 0.85,
        intensity: 0.85,
      });
    }

    // Continental Rift / Major Pre-Hydrographic Valley Spine
    const valleyPoints: { x: number; z: number }[] = [];
    const valleyAngle = spineDir + Math.PI * 0.45;
    for (let k = 0; k < 5; k++) {
      const t = k / 4 - 0.35;
      const along = t * R * 0.95;
      const curveOffset = Math.cos(t * 2.5) * R * 0.12;
      valleyPoints.push({
        x: center.x + Math.cos(valleyAngle) * along - Math.sin(valleyAngle) * curveOffset,
        z: center.z + Math.sin(valleyAngle) * along + Math.cos(valleyAngle) * curveOffset,
      });
    }
    const valleyWidth = R * 0.14;
    riftValleys.push({
      points: valleyPoints,
      ...computeCurveBounds(valleyPoints, valleyWidth * 1.5),
      width: valleyWidth,
      intensity: def.archetype === 'highland_rift' ? 1.15 : 0.78,
    });

    // Continental volcanic hotspot (strongest on volcanic_bastion and crescent_arc)
    if (def.archetype === 'volcanic_bastion' || def.archetype === 'crescent_arc' || i === 0) {
      const vx = center.x + Math.cos(mainRot + 1.1) * R * 0.28;
      const vz = center.z + Math.sin(mainRot + 1.1) * R * 0.28;
      volcanicHotspots.push({
        x: vx,
        z: vz,
        radius: def.archetype === 'volcanic_bastion' ? 240 : 175,
        calderaRadius: def.archetype === 'volcanic_bastion' ? 42 : 28,
        peakHeight: def.archetype === 'volcanic_bastion' ? 215 : 175,
        isSubmarine: false,
      });
    }

    // Elevated Plateau zone offset from the main mountain spine
    const plateauCenter = {
      x: center.x - Math.cos(perpDir) * R * 0.24,
      z: center.z - Math.sin(perpDir) * R * 0.24,
      rx: R * 0.38,
      rz: R * 0.29,
      strength: def.archetype === 'highland_rift' ? 1.15 : 0.8,
    };

    continents.push({
      id: `continent-${i + 1}`,
      index: i,
      name: CONTINENT_NAMES[i],
      archetype: def.archetype,
      centerX: center.x,
      centerZ: center.z,
      baseScale: def.scale,
      boundingRadius: R * 1.25,
      lobes,
      gulfs,
      mountainSpines,
      riftValleys,
      plateauCenter,
      landmarkPeak: {
        x: spinePoints[Math.floor(spinePoints.length / 2)].x,
        z: spinePoints[Math.floor(spinePoints.length / 2)].z,
      },
    });
  }

  // Generate 5 Archipelago Island Chains distributed in oceanic channels between continents
  const archipelagos: ArchipelagoDescriptor[] = [];
  for (let aIdx = 0; aIdx < 5; aIdx++) {
    const cA = continents[aIdx];
    const cB = continents[(aIdx + 1) % continents.length];
    const midX = (cA.centerX + cB.centerX) * 0.5 + randRange(-280, 280);
    const midZ = (cA.centerZ + cB.centerZ) * 0.5 + randRange(-280, 280);
    const chainAngle = Math.atan2(cB.centerZ - cA.centerZ, cB.centerX - cA.centerX) + Math.PI * 0.42;
    const islandCount = 7 + Math.floor(rng() * 6);
    const islands: ArchipelagoIsland[] = [];
    const chainLength = randRange(520, 860);

    for (let k = 0; k < islandCount; k++) {
      const t = islandCount > 1 ? k / (islandCount - 1) - 0.5 : 0;
      const along = t * chainLength;
      const arcCurve = Math.sin(t * Math.PI) * 140 + randRange(-75, 75);
      const ix = midX + Math.cos(chainAngle) * along - Math.sin(chainAngle) * arcCurve;
      const iz = midZ + Math.sin(chainAngle) * along + Math.cos(chainAngle) * arcCurve;
      const isVolc = rng() > 0.45;
      const rBase = randRange(36, 118) * (1 - Math.abs(t) * 0.35);
      islands.push({
        x: ix,
        z: iz,
        rx: rBase * randRange(0.85, 1.45),
        rz: rBase * randRange(0.7, 1.15),
        cosRot: Math.cos(chainAngle + randRange(-0.8, 0.8)),
        sinRot: Math.sin(chainAngle + randRange(-0.8, 0.8)),
        peakHeight: isVolc ? randRange(24, 68) : randRange(12, 34),
        isVolcanic: isVolc,
      });
    }

    archipelagos.push({
      id: `archipelago-${aIdx + 1}`,
      name: ARCHIPELAGO_NAMES[aIdx],
      centerX: midX,
      centerZ: midZ,
      boundingRadius: chainLength * 0.72 + 160,
      islands,
    });
  }

  // Generate 3 Mid-Ocean Submarine Mountain Ridges snaking between continents
  const midOceanRidges: PolylineCurve[] = [];
  for (let rIdx = 0; rIdx < 3; rIdx++) {
    const startAng = globalAngleOffset + rIdx * ((Math.PI * 2) / 3) + 0.4;
    const pts: { x: number; z: number }[] = [];
    for (let s = 0; s < 7; s++) {
      const t = s / 6;
      const rad = 450 + t * 2850;
      const ang = startAng + Math.sin(t * 3.1 + rIdx) * 0.48;
      pts.push({
        x: Math.cos(ang) * rad,
        z: Math.sin(ang) * rad,
      });
    }
    const w = randRange(180, 260);
    midOceanRidges.push({
      points: pts,
      ...computeCurveBounds(pts, w * 1.6),
      width: w,
      intensity: 1.0,
    });
  }

  // Generate 3 Deep Oceanic Trenches paralleling outer continental & archipelago subduction arcs
  const oceanTrenches: PolylineCurve[] = [];
  for (let tIdx = 0; tIdx < 3; tIdx++) {
    const cont = continents[(tIdx * 2) % continents.length];
    const baseAng = Math.atan2(cont.centerZ, cont.centerX) + (tIdx % 2 === 0 ? 0.55 : -0.65);
    const trenchCenterDist = Math.hypot(cont.centerX, cont.centerZ) + cont.boundingRadius * 0.88;
    const pts: { x: number; z: number }[] = [];
    for (let s = 0; s < 6; s++) {
      const u = s / 5 - 0.5;
      const ang = baseAng + u * 0.78;
      const rad = Math.min(WORLD_HALF_SIZE - 260, trenchCenterDist + Math.sin(u * Math.PI) * 180);
      pts.push({
        x: Math.cos(ang) * rad,
        z: Math.sin(ang) * rad,
      });
    }
    const w = randRange(150, 210);
    oceanTrenches.push({
      points: pts,
      ...computeCurveBounds(pts, w * 1.6),
      width: w,
      intensity: 1.0,
    });
  }

  // Submarine Seamounts & Volcanic Vents along oceanic basins
  for (let sIdx = 0; sIdx < 12; sIdx++) {
    const ang = randRange(0, Math.PI * 2);
    const rad = randRange(400, 3550);
    volcanicHotspots.push({
      x: Math.cos(ang) * rad,
      z: Math.sin(ang) * rad,
      radius: randRange(95, 195),
      calderaRadius: randRange(18, 34),
      peakHeight: randRange(48, 86), // rises from abyssal floor (-90m) up to -15m..-40m
      isSubmarine: true,
    });
  }

  // Submarine Canyons slicing across continental slopes
  const submarineCanyons: PolylineCurve[] = [];
  for (let cIdx = 0; cIdx < continents.length; cIdx++) {
    const cont = continents[cIdx];
    const ang = randRange(0, Math.PI * 2);
    const r0 = cont.boundingRadius * 0.58;
    const r1 = cont.boundingRadius * 1.05;
    const pts = [
      { x: cont.centerX + Math.cos(ang) * r0, z: cont.centerZ + Math.sin(ang) * r0 },
      {
        x: cont.centerX + Math.cos(ang + 0.08) * ((r0 + r1) * 0.5),
        z: cont.centerZ + Math.sin(ang + 0.08) * ((r0 + r1) * 0.5),
      },
      { x: cont.centerX + Math.cos(ang - 0.05) * r1, z: cont.centerZ + Math.sin(ang - 0.05) * r1 },
    ];
    submarineCanyons.push({
      points: pts,
      ...computeCurveBounds(pts, 140),
      width: 85,
      intensity: 1.0,
    });
  }

  return {
    seedString,
    seedNum,
    continents,
    archipelagos,
    oceanTrenches,
    midOceanRidges,
    volcanicHotspots,
    submarineCanyons,
  };
}

/**
 * Evaluates raw continentalness and continent affiliation at (worldX, worldZ).
 * Uses two-stage domain warping + coastal fractal detail so coastlines are organic,
 * asymmetric, and never uniform geometric ovals.
 */
export function evaluateContinentalMask(
  worldX: number,
  worldZ: number,
  model: MacroTectonicModel,
): {
  continentalness: number; // > 0 = land, 0 = coast, < 0 = shelf/ocean
  continentId: string | null;
  continentIndex: number;
  warpedX: number;
  warpedZ: number;
  islandElevationBoost: number;
  islandIsVolcanic: boolean;
} {
  const seed = model.seedNum;

  // Two-stage domain warp creates natural peninsulas, bays, and jagged fjords
  const macroWarpX = fbm2D(worldX * 0.00085, worldZ * 0.00085, seed + 101, 3) * 340;
  const macroWarpZ = fbm2D(worldX * 0.00085, worldZ * 0.00085, seed + 203, 3) * 340;
  const microWarpX = gradientNoise2D(worldX * 0.0032, worldZ * 0.0032, seed + 307) * 95;
  const microWarpZ = gradientNoise2D(worldX * 0.0032, worldZ * 0.0032, seed + 409) * 95;

  const wx = worldX + macroWarpX + microWarpX;
  const wz = worldZ + macroWarpZ + microWarpZ;

  let maxLand = 0;
  let bestContinentId: string | null = null;
  let bestContinentIndex = -1;

  for (let i = 0; i < model.continents.length; i++) {
    const c = model.continents[i];
    const dx = wx - c.centerX;
    const dz = wz - c.centerZ;
    if (dx * dx + dz * dz > c.boundingRadius * c.boundingRadius) {
      continue;
    }

    let field = 0;
    for (let l = 0; l < c.lobes.length; l++) {
      const v = evalLobeField(wx, wz, c.lobes[l]);
      if (v > field) field = v;
    }
    if (field > 0.01) {
      for (let g = 0; g < c.gulfs.length; g++) {
        const gv = evalLobeField(wx, wz, c.gulfs[g]);
        field -= gv * 0.65;
      }
    }

    if (field > maxLand) {
      maxLand = field;
      bestContinentId = c.id;
      bestContinentIndex = c.index;
    }
  }

  // Coastal fractal roughness & fjord breakup
  const coastNoise = fbm2D(worldX * 0.0028, worldZ * 0.0028, seed + 509, 4) * 0.22;
  const microCoastNoise = gradientNoise2D(worldX * 0.011, worldZ * 0.011, seed + 613) * 0.07;

  // Gentle outer basin fade inside world core so outer ocean transitions seamlessly to abyssal horizon
  const edgeDist = Math.max(Math.abs(worldX), Math.abs(worldZ));
  const edgeFade =
    edgeDist > WORLD_HALF_SIZE - 900
      ? smoothstep(WORLD_HALF_SIZE - 900, WORLD_HALF_SIZE - 40, edgeDist) * 0.72
      : 0;

  let continentalness = maxLand - 0.34 + coastNoise + microCoastNoise - edgeFade;

  // Evaluate archipelagos (volcanic & continental fragment island chains between continents)
  let islandElevationBoost = 0;
  let islandIsVolcanic = false;
  for (let a = 0; a < model.archipelagos.length; a++) {
    const arch = model.archipelagos[a];
    const adx = worldX - arch.centerX;
    const adz = worldZ - arch.centerZ;
    if (adx * adx + adz * adz > arch.boundingRadius * arch.boundingRadius) {
      continue;
    }
    for (let k = 0; k < arch.islands.length; k++) {
      const isl = arch.islands[k];
      const idx = wx * 0.25 + worldX * 0.75 - isl.x;
      const idz = wz * 0.25 + worldZ * 0.75 - isl.z;
      const lx = idx * isl.cosRot + idz * isl.sinRot;
      const lz = -idx * isl.sinRot + idz * isl.cosRot;
      const rSq = (lx / isl.rx) * (lx / isl.rx) + (lz / isl.rz) * (lz / isl.rz);
      if (rSq < 2.2) {
        const shelfBoost = Math.max(0, 1 - rSq * 0.52);
        const islandMask = smoothstep(0.32, 0.85, shelfBoost + coastNoise * 0.35);
        if (islandMask > 0.02) {
          continentalness = Math.max(continentalness, -0.05 + islandMask * 0.32);
          const elev = islandMask * isl.peakHeight;
          if (elev > islandElevationBoost) {
            islandElevationBoost = elev;
            islandIsVolcanic = isl.isVolcanic;
          }
        }
      }
    }
  }

  return {
    continentalness,
    continentId: bestContinentId,
    continentIndex: bestContinentIndex,
    warpedX: wx,
    warpedZ: wz,
    islandElevationBoost,
    islandIsVolcanic,
  };
}
