import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import { clamp, lerp } from '../core/math';
import { EcosystemType } from './ecosystemGenerator';
import { SEA_LEVEL } from './worldConfig';

export type AtmosphereQualityPreset =
  | 'low'
  | 'balanced'
  | 'high'
  | 'ultra'
  | 'software'
  | 'recovery';
export type DayNightPhase = 'night' | 'dawn' | 'day' | 'dusk';
export type ShadowCasterKind = 'sun' | 'moon' | 'none';

export interface AtmosphereQualityConfig {
  readonly preset: AtmosphereQualityPreset;
  readonly shadowsEnabled: boolean;
  readonly csmCascades: number;
  readonly csmMaxFar: number;
  readonly shadowMapSize: number;
  readonly shadowRadius: number;
  readonly shadowBias: number;
  readonly shadowNormalBias: number;
  readonly shadowFrustumHalfExtent: number;
  readonly shadowDepthRange: number;
  readonly shadowUpdateIntervalMs: number;
  readonly shadowMoveThresholdMeters: number;
  readonly shadowMaxAltitude: number;
  readonly faunaShadowRadius: number;
  readonly environmentIntensity: number;
  readonly indirectFillScale: number;
  readonly ssaoEnabled: boolean;
  readonly ssaoIntensity: number;
  readonly ssaoTaps: number;
  readonly sunRaysEnabled: boolean;
  readonly sunRaysIntensity: number;
  readonly sunRaySteps: number;
  readonly bloomEnabled: boolean;
  readonly bloomIntensity: number;
  readonly bloomResolutionScale: number;
  readonly postProcessScale: number;
  readonly groundMistDensity: number;
  readonly groundMistHeight: number;
  readonly chunkConcealmentMs: number;
  readonly chunkRadius: number;
  readonly vegetationRadiusScale: number;
  readonly lodDistanceScale: number;
  readonly waterReflectionQuality: number;
  readonly maxLocalGpuLights: number;
  readonly lookaheadStrength: number;
}

export const ATMOSPHERE_QUALITY_PRESETS: Record<
  AtmosphereQualityPreset,
  AtmosphereQualityConfig
> = {
  ultra: {
    preset: 'ultra',
    shadowsEnabled: true,
    csmCascades: 3,
    csmMaxFar: 280,
    shadowMapSize: 2048,
    shadowRadius: 3.0,
    shadowBias: -0.00026,
    shadowNormalBias: 0.02,
    shadowFrustumHalfExtent: 72,
    shadowDepthRange: 250,
    shadowUpdateIntervalMs: 16,
    shadowMoveThresholdMeters: 0.14,
    shadowMaxAltitude: 380,
    faunaShadowRadius: 84,
    environmentIntensity: 0.28,
    indirectFillScale: 1.0,
    ssaoEnabled: true,
    ssaoIntensity: 0.78,
    ssaoTaps: 8,
    sunRaysEnabled: true,
    sunRaysIntensity: 0.45,
    sunRaySteps: 10,
    bloomEnabled: true,
    bloomIntensity: 0.2,
    bloomResolutionScale: 0.5,
    postProcessScale: 1.0,
    groundMistDensity: 1.0,
    groundMistHeight: 11.5,
    chunkConcealmentMs: 360,
    chunkRadius: 6,
    vegetationRadiusScale: 1.15,
    lodDistanceScale: 1.15,
    waterReflectionQuality: 1.0,
    maxLocalGpuLights: 6,
    lookaheadStrength: 1.0,
  },
  high: {
    preset: 'high',
    shadowsEnabled: true,
    csmCascades: 3,
    csmMaxFar: 240,
    shadowMapSize: 2048,
    shadowRadius: 2.8,
    shadowBias: -0.00028,
    shadowNormalBias: 0.022,
    shadowFrustumHalfExtent: 64,
    shadowDepthRange: 230,
    shadowUpdateIntervalMs: 24,
    shadowMoveThresholdMeters: 0.18,
    shadowMaxAltitude: 340,
    faunaShadowRadius: 72,
    environmentIntensity: 0.28,
    indirectFillScale: 1.0,
    ssaoEnabled: true,
    ssaoIntensity: 0.72,
    ssaoTaps: 8,
    sunRaysEnabled: true,
    sunRaysIntensity: 0.42,
    sunRaySteps: 8,
    bloomEnabled: true,
    bloomIntensity: 0.18,
    bloomResolutionScale: 0.5,
    postProcessScale: 1.0,
    groundMistDensity: 1.0,
    groundMistHeight: 11.5,
    chunkConcealmentMs: 340,
    chunkRadius: 5,
    vegetationRadiusScale: 1.0,
    lodDistanceScale: 1.0,
    waterReflectionQuality: 1.0,
    maxLocalGpuLights: 6,
    lookaheadStrength: 1.0,
  },
  balanced: {
    preset: 'balanced',
    shadowsEnabled: true,
    csmCascades: 2,
    csmMaxFar: 165,
    shadowMapSize: 1024,
    shadowRadius: 2.3,
    shadowBias: -0.00036,
    shadowNormalBias: 0.028,
    shadowFrustumHalfExtent: 46,
    shadowDepthRange: 190,
    shadowUpdateIntervalMs: 36,
    shadowMoveThresholdMeters: 0.3,
    shadowMaxAltitude: 260,
    faunaShadowRadius: 48,
    environmentIntensity: 0.3,
    indirectFillScale: 0.96,
    ssaoEnabled: true,
    ssaoIntensity: 0.56,
    ssaoTaps: 6,
    sunRaysEnabled: true,
    sunRaysIntensity: 0.32,
    sunRaySteps: 6,
    bloomEnabled: true,
    bloomIntensity: 0.2,
    bloomResolutionScale: 0.5,
    postProcessScale: 0.85,
    groundMistDensity: 0.9,
    groundMistHeight: 10.5,
    chunkConcealmentMs: 300,
    chunkRadius: 4,
    vegetationRadiusScale: 0.94,
    lodDistanceScale: 0.9,
    waterReflectionQuality: 0.8,
    maxLocalGpuLights: 4,
    lookaheadStrength: 0.85,
  },
  low: {
    preset: 'low',
    shadowsEnabled: true,
    csmCascades: 1,
    csmMaxFar: 110,
    shadowMapSize: 1024,
    shadowRadius: 1.8,
    shadowBias: -0.00042,
    shadowNormalBias: 0.032,
    shadowFrustumHalfExtent: 38,
    shadowDepthRange: 150,
    shadowUpdateIntervalMs: 48,
    shadowMoveThresholdMeters: 0.45,
    shadowMaxAltitude: 190,
    faunaShadowRadius: 32,
    environmentIntensity: 0.32,
    indirectFillScale: 0.96,
    ssaoEnabled: false,
    ssaoIntensity: 0,
    ssaoTaps: 4,
    sunRaysEnabled: false,
    sunRaysIntensity: 0,
    sunRaySteps: 5,
    bloomEnabled: true,
    bloomIntensity: 0.16,
    bloomResolutionScale: 0.35,
    postProcessScale: 0.75,
    groundMistDensity: 0.72,
    groundMistHeight: 9.5,
    chunkConcealmentMs: 240,
    chunkRadius: 3,
    vegetationRadiusScale: 0.78,
    lodDistanceScale: 0.78,
    waterReflectionQuality: 0.65,
    maxLocalGpuLights: 2,
    lookaheadStrength: 0.75,
  },
  software: {
    preset: 'software',
    shadowsEnabled: false,
    csmCascades: 0,
    csmMaxFar: 0,
    shadowMapSize: 0,
    shadowRadius: 0,
    shadowBias: -0.0005,
    shadowNormalBias: 0.03,
    shadowFrustumHalfExtent: 0,
    shadowDepthRange: 120,
    shadowUpdateIntervalMs: 9999,
    shadowMoveThresholdMeters: 999,
    shadowMaxAltitude: 0,
    faunaShadowRadius: 0,
    environmentIntensity: 0.38,
    indirectFillScale: 1.05,
    ssaoEnabled: false,
    ssaoIntensity: 0,
    ssaoTaps: 4,
    sunRaysEnabled: false,
    sunRaysIntensity: 0,
    sunRaySteps: 5,
    bloomEnabled: false,
    bloomIntensity: 0,
    bloomResolutionScale: 0.5,
    postProcessScale: 1.0,
    groundMistDensity: 0.82,
    groundMistHeight: 9.5,
    chunkConcealmentMs: 220,
    chunkRadius: 3,
    vegetationRadiusScale: 1.0,
    lodDistanceScale: 1.0,
    waterReflectionQuality: 0.6,
    maxLocalGpuLights: 2,
    lookaheadStrength: 0.75,
  },
  recovery: {
    preset: 'recovery',
    shadowsEnabled: false,
    csmCascades: 0,
    csmMaxFar: 0,
    shadowMapSize: 0,
    shadowRadius: 0,
    shadowBias: -0.0005,
    shadowNormalBias: 0.03,
    shadowFrustumHalfExtent: 0,
    shadowDepthRange: 120,
    shadowUpdateIntervalMs: 9999,
    shadowMoveThresholdMeters: 999,
    shadowMaxAltitude: 0,
    faunaShadowRadius: 0,
    environmentIntensity: 0.44,
    indirectFillScale: 1.15,
    ssaoEnabled: false,
    ssaoIntensity: 0,
    ssaoTaps: 4,
    sunRaysEnabled: false,
    sunRaysIntensity: 0,
    sunRaySteps: 5,
    bloomEnabled: false,
    bloomIntensity: 0,
    bloomResolutionScale: 0.5,
    postProcessScale: 1.0,
    groundMistDensity: 0.35,
    groundMistHeight: 8.5,
    chunkConcealmentMs: 140,
    chunkRadius: 3,
    vegetationRadiusScale: 1.0,
    lodDistanceScale: 1.0,
    waterReflectionQuality: 0.45,
    maxLocalGpuLights: 2,
    lookaheadStrength: 0.8,
  },
};

export interface DayNightConfig {
  readonly defaultTimeOfDay: number;
  readonly dayCycleDurationSeconds: number;
  readonly sunOrbitTiltRad: number;
  readonly minNightAmbientFactor: number;
}

export const DEFAULT_DAY_NIGHT_CONFIG: DayNightConfig = {
  defaultTimeOfDay: 0.37, // Crisp mid-morning (~08:53) for vivid terrain sculpting & readable long shadows
  dayCycleDurationSeconds: 540,
  sunOrbitTiltRad: 0.39,
  minNightAmbientFactor: 0.34,
};

export interface CelestialEventState {
  /** 0 = normal sunlight, 1 = total solar eclipse */
  eclipseStrength: number;
  /** Optional future celestial event tint (e.g. blood moon, astral aurora, eclipse corona) */
  tintHex: number;
  /** 0..1 blend strength of optional celestial event tint */
  tintStrength: number;
}

export interface AtmosphereWaterSample {
  hasWater: boolean;
  depth?: number;
  waterDepth?: number;
  turbidity: number;
  shallowColor: readonly [number, number, number];
  fogColor: readonly [number, number, number];
}

export interface AtmosphereFrameInput {
  elapsed: number;
  timeOfDay: number;
  camX: number;
  camY: number;
  camZ: number;
  focusX: number;
  focusY: number;
  focusZ: number;
  altitudeAboveTerrain: number;
  terrainElevation: number;
  ecosystem: EcosystemType;
  moisture: number;
  temperature: number;
  waterProximity: number;
  underwater: boolean;
  submersionDepth: number;
  waterSample: AtmosphereWaterSample | null;
  confinementScore: number;
  fpBlend: number;
  isRangedAim: boolean;
  isCharacterMode: boolean;
  effectiveVegetationRadius: number;
  effectiveChunkRadius: number;
  undergroundFactor?: number;
  workbenchBlend?: number;
}

export interface AtmosphereFrameOutput {
  timeOfDay: number;
  phase: DayNightPhase;
  solarElevationDeg: number;
  dayFactor: number;
  twilightFactor: number;
  nightFactor: number;
  eclipseStrength: number;
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  moonDirection: THREE.Vector3;
  moonColor: THREE.Color;
  moonIntensity: number;
  hemiSkyColor: THREE.Color;
  hemiGroundColor: THREE.Color;
  hemiIntensity: number;
  rimColor: THREE.Color;
  rimIntensity: number;
  environmentIntensity: number;
  skyColor: THREE.Color;
  horizonColor: THREE.Color;
  /** Distance fog is strictly disabled on land/mountains; enabled only underwater or outer orbital edge (>12km). */
  isUnderwater: boolean;
  distanceFogEnabled: boolean;
  fogColor: THREE.Color;
  fogNear: number;
  fogFar: number;
  /** Terrain-hugging low atmospheric mist parameters (strictly separate from chunk streaming). */
  groundMistIntensity: number;
  groundMistMaxElevation: number;
  groundMistThickness: number;
  groundMistColor: THREE.Color;
  exposure: number;
  activeShadowCaster: ShadowCasterKind;
  shadowStrength: number;
  sunShaftStrength: number;
  workbenchBlend: number;
}

export function createAtmosphereFrameOutput(): AtmosphereFrameOutput {
  return {
    timeOfDay: DEFAULT_DAY_NIGHT_CONFIG.defaultTimeOfDay,
    phase: 'day',
    solarElevationDeg: 45,
    dayFactor: 1,
    twilightFactor: 0,
    nightFactor: 0,
    eclipseStrength: 0,
    sunDirection: new THREE.Vector3(0.55, 0.72, 0.42).normalize(),
    sunColor: new THREE.Color(0xfff1d8),
    sunIntensity: 3.15,
    moonDirection: new THREE.Vector3(-0.55, 0.52, -0.42).normalize(),
    moonColor: new THREE.Color(0x9abde8),
    moonIntensity: 0,
    hemiSkyColor: new THREE.Color(0x9fd0fa),
    hemiGroundColor: new THREE.Color(0x465e39),
    hemiIntensity: 0.62,
    rimColor: new THREE.Color(0x7eb8ee),
    rimIntensity: 0.34,
    environmentIntensity: 0.28,
    skyColor: new THREE.Color(0x7eb8ea),
    horizonColor: new THREE.Color(0xbce0f7),
    isUnderwater: false,
    distanceFogEnabled: false,
    fogColor: new THREE.Color(0x09354d),
    fogNear: 16000,
    fogFar: 32000,
    groundMistIntensity: 0.26,
    groundMistMaxElevation: 26,
    groundMistThickness: 11.5,
    groundMistColor: new THREE.Color(0xc8e4f0),
    exposure: 1.06,
    activeShadowCaster: 'sun',
    shadowStrength: 1,
    sunShaftStrength: 0.4,
    workbenchBlend: 0,
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function normalizeTimeOfDay(t: number): number {
  const mod = t % 1;
  return mod < 0 ? mod + 1 : mod;
}

// Pre-allocated scratch colors/vectors for zero per-frame allocations
const _cDawnSky = new THREE.Color(0xdd8d6c);
const _cDaySky = new THREE.Color(0x6db0ea);
const _cDuskSky = new THREE.Color(0xc96c62);
const _cNightSky = new THREE.Color(0x111b30);
const _cHighOrbitDay = new THREE.Color(0x3f6da0);
const _cHighOrbitNight = new THREE.Color(0x0a1222);
const _cHighOrbit = new THREE.Color();

const _cDawnHorizon = new THREE.Color(0xf4b686);
const _cDayHorizon = new THREE.Color(0xbbe0f8);
const _cDuskHorizon = new THREE.Color(0xe69578);
const _cNightHorizon = new THREE.Color(0x1f3152);

const _cDawnSun = new THREE.Color(0xff9f5c);
const _cDaySun = new THREE.Color(0xfff4de);
const _cDuskSun = new THREE.Color(0xff8c4e);
const _cEclipseCorona = new THREE.Color(0xd99b66);

const _cMoonLight = new THREE.Color(0xa2c2f2);
const _cDayHemiSky = new THREE.Color(0x9fd0f8);
const _cDawnHemiSky = new THREE.Color(0xf2b595);
const _cDuskHemiSky = new THREE.Color(0xd08e92);
const _cNightHemiSky = new THREE.Color(0x364f78);

const _cDayHemiGround = new THREE.Color(0x455c37);
const _cTwilightHemiGround = new THREE.Color(0x352c32);
const _cNightHemiGround = new THREE.Color(0x1a2333);

const _cDayRim = new THREE.Color(0x7eb6ea);
const _cTwilightRim = new THREE.Color(0xb886a6);
const _cNightRim = new THREE.Color(0x48699c);

const _cMistDawn = new THREE.Color(0xebd2c0);
const _cMistDay = new THREE.Color(0xcbe4ef);
const _cMistDusk = new THREE.Color(0xd8b4b4);
const _cMistNight = new THREE.Color(0x3a5275);

const _cBiomeSkyTint = new THREE.Color();
const _cBiomeGroundTint = new THREE.Color();
const _cCelestialTint = new THREE.Color();
const _cWaterShallowTmp = new THREE.Color();
const _cWaterFogTmp = new THREE.Color();
const _cEclipseSky = new THREE.Color(0x282342);
const _cSubHemiSky = new THREE.Color(0x3a4d6b);
const _cSubHemiGround = new THREE.Color(0x232735);
const _cSubFogColor = new THREE.Color(0x101724);

const _tmpRight = new THREE.Vector3();
const _tmpUp = new THREE.Vector3();
const _tmpWorldUp = new THREE.Vector3(0, 1, 0);
const _tmpAltUp = new THREE.Vector3(0, 0, 1);
const _tmpDir = new THREE.Vector3();

/**
 * Evaluates full atmospheric lighting, celestial bodies, terrain-hugging ground mist,
 * and horizon clarity (without distance fog hiding landscapes/mountains) with zero heap allocations.
 */
export function evaluateAtmosphereFrame(
  input: AtmosphereFrameInput,
  quality: AtmosphereQualityConfig,
  celestial: CelestialEventState,
  out: AtmosphereFrameOutput,
): AtmosphereFrameOutput {
  const tod = normalizeTimeOfDay(input.timeOfDay);
  out.timeOfDay = tod;

  // Orbital angle: 0.00 = midnight (-PI/2), 0.25 = dawn (0), 0.50 = noon (+PI/2), 0.75 = dusk (PI)
  const sunAngle = (tod - 0.25) * Math.PI * 2;
  const sinElev = Math.sin(sunAngle);
  const cosAzim = Math.cos(sunAngle);
  const tilt = DEFAULT_DAY_NIGHT_CONFIG.sunOrbitTiltRad;

  const rawSunX = cosAzim * Math.cos(tilt * 0.55);
  const rawSunY = sinElev * Math.cos(tilt);
  const rawSunZ = Math.sin(tilt) * (0.45 + 0.55 * Math.sin(sunAngle * 0.5 + 0.4));

  out.sunDirection.set(rawSunX, rawSunY, rawSunZ).normalize();
  out.solarElevationDeg = THREE.MathUtils.radToDeg(Math.asin(clamp(out.sunDirection.y, -1, 1)));

  // Opposing lunar orbit with gentle inclination so nights remain richly lit
  out.moonDirection
    .set(-rawSunX * 0.85, Math.max(-0.9, -rawSunY * 0.94 + 0.18), -rawSunZ * 0.85 + 0.24)
    .normalize();

  const elev = out.sunDirection.y;
  const eclipse = clamp(celestial.eclipseStrength, 0, 1);
  out.eclipseStrength = eclipse;

  const rawDayFactor = smoothstep(-0.04, 0.28, elev);
  const effectiveDayFactor = rawDayFactor * (1 - eclipse * 0.78);
  const rawNightFactor = smoothstep(0.06, -0.22, elev);
  const eclipseNightBoost = eclipse * 0.45 * rawDayFactor;
  const nightFactor = clamp(rawNightFactor + eclipseNightBoost, 0, 1);
  const twilightFactor = clamp(
    Math.sin(smoothstep(-0.18, 0.26, elev) * Math.PI) + eclipse * 0.35 * rawDayFactor,
    0,
    1,
  );

  out.dayFactor = effectiveDayFactor;
  out.twilightFactor = twilightFactor;
  out.nightFactor = nightFactor;

  if (elev < -0.05) {
    out.phase = 'night';
  } else if (elev < 0.2) {
    out.phase = tod < 0.5 ? 'dawn' : 'dusk';
  } else {
    out.phase = 'day';
  }

  const isMorningHalf = tod < 0.5;
  const twilightColorSky = isMorningHalf ? _cDawnSky : _cDuskSky;
  const twilightColorHorizon = isMorningHalf ? _cDawnHorizon : _cDuskHorizon;
  const twilightColorSun = isMorningHalf ? _cDawnSun : _cDuskSun;
  const twilightColorHemi = isMorningHalf ? _cDawnHemiSky : _cDuskHemiSky;
  const twilightColorMist = isMorningHalf ? _cMistDawn : _cMistDusk;

  const altClamped = clamp(input.terrainElevation / 180, 0, 1);
  const orbitT = clamp((input.camY - 400) / 4200, 0, 1);
  const moisture = clamp(input.moisture, 0, 1);
  const isWetBiome =
    input.ecosystem === 'wetland' ||
    input.ecosystem === 'tropical_forest' ||
    input.waterProximity > 0.35;
  const isAridBiome =
    input.ecosystem === 'arid_scrub' ||
    input.ecosystem === 'savanna' ||
    input.ecosystem === 'coastal_dunes';
  const isVolcanic = input.ecosystem === 'volcanic_barren';
  const isColdBiome =
    input.ecosystem === 'alpine_tundra' ||
    input.ecosystem === 'boreal_taiga' ||
    input.temperature < 0.22;

  // --- Strong Shader-Style Direct Sunlight & Crisp Moonlight ---
  const sunStrength = smoothstep(-0.06, 0.22, elev) * (1 - eclipse * 0.84);
  const noonWarmth = smoothstep(0.06, 0.5, elev);
  out.sunColor.copy(twilightColorSun).lerp(_cDaySun, noonWarmth);
  if (eclipse > 0.01) {
    out.sunColor.lerp(_cEclipseCorona, eclipse * 0.65);
  }
  const altSunBoost = 1 + altClamped * 0.1;
  out.sunIntensity =
    (0.45 + 2.75 * sunStrength) *
    smoothstep(-0.08, 0.08, elev) *
    altSunBoost *
    (1 - eclipse * 0.82);

  if (out.sunDirection.y > 0.02 && out.sunDirection.y < 0.14) {
    out.sunDirection.y = 0.14;
    out.sunDirection.normalize();
  }

  const moonRise = smoothstep(-0.02, 0.24, out.moonDirection.y);
  const moonActive = clamp((1 - rawDayFactor) + eclipse * 0.52 * rawDayFactor, 0, 1) * moonRise;
  out.moonColor.copy(_cMoonLight);
  out.moonIntensity = moonActive * (0.86 + altClamped * 0.14);
  if (out.moonDirection.y > 0.02 && out.moonDirection.y < 0.16) {
    out.moonDirection.y = 0.16;
    out.moonDirection.normalize();
  }

  // --- Controlled Indirect & Bounce Lighting (preserves strong lit-vs-shadow contrast!) ---
  out.hemiSkyColor
    .copy(_cNightHemiSky)
    .lerp(twilightColorHemi, twilightFactor)
    .lerp(_cDayHemiSky, effectiveDayFactor);
  if (isColdBiome) {
    _cBiomeGroundTint.setHex(0x5b768e);
  } else if (isAridBiome) {
    _cBiomeGroundTint.setHex(0x825738);
  } else if (isVolcanic) {
    _cBiomeGroundTint.setHex(0x522e26);
  } else if (isWetBiome) {
    _cBiomeGroundTint.setHex(0x365942);
  } else {
    _cBiomeGroundTint.setHex(0x466337);
  }
  out.hemiGroundColor
    .copy(_cNightHemiGround)
    .lerp(_cTwilightHemiGround, twilightFactor * 0.72)
    .lerp(_cBiomeGroundTint, effectiveDayFactor * 0.92);

  const hemiNightBase = DEFAULT_DAY_NIGHT_CONFIG.minNightAmbientFactor * 1.05; // ~0.36 readable night fill
  const hemiDayLevel = (isColdBiome ? 0.54 : isVolcanic ? 0.55 : 0.60) * quality.indirectFillScale;
  out.hemiIntensity = lerp(hemiNightBase, hemiDayLevel, effectiveDayFactor) + twilightFactor * 0.07;

  out.rimColor
    .copy(_cNightRim)
    .lerp(_cTwilightRim, twilightFactor)
    .lerp(_cDayRim, effectiveDayFactor);
  out.rimIntensity = lerp(0.22, 0.34, effectiveDayFactor) + twilightFactor * 0.08;

  // Lower PMREM environment intensity lets directional shadows carve deep relief while preserving specular reflections
  out.environmentIntensity =
    lerp(0.15, quality.environmentIntensity, effectiveDayFactor) + twilightFactor * 0.04;

  // --- Sky & Horizon Palette ---
  out.skyColor
    .copy(_cNightSky)
    .lerp(twilightColorSky, twilightFactor)
    .lerp(_cDaySky, effectiveDayFactor);
  out.horizonColor
    .copy(_cNightHorizon)
    .lerp(twilightColorHorizon, twilightFactor)
    .lerp(_cDayHorizon, effectiveDayFactor);

  if (eclipse > 0.01) {
    out.skyColor.lerp(_cEclipseSky, eclipse * 0.72 * rawDayFactor);
    out.horizonColor.lerp(_cEclipseSky, eclipse * 0.6 * rawDayFactor);
  }

  if (isVolcanic) {
    _cBiomeSkyTint.setHex(0x5d4442);
    out.horizonColor.lerp(_cBiomeSkyTint, 0.24 * (1 - orbitT * 0.8));
  } else if (isAridBiome) {
    _cBiomeSkyTint.setHex(0xe4ba80);
    out.horizonColor.lerp(_cBiomeSkyTint, 0.18 * effectiveDayFactor * (1 - orbitT * 0.85));
  } else if (isWetBiome) {
    _cBiomeSkyTint.setHex(0x88bac8);
    out.horizonColor.lerp(_cBiomeSkyTint, 0.16 * effectiveDayFactor * (1 - orbitT * 0.85));
  } else if (isColdBiome) {
    _cBiomeSkyTint.setHex(0xc4dff4);
    out.horizonColor.lerp(_cBiomeSkyTint, 0.18 * effectiveDayFactor * (1 - orbitT * 0.85));
  }

  if (celestial.tintStrength > 0.001) {
    _cCelestialTint.setHex(celestial.tintHex);
    const s = clamp(celestial.tintStrength, 0, 1);
    out.skyColor.lerp(_cCelestialTint, s * 0.45);
    out.horizonColor.lerp(_cCelestialTint, s * 0.38);
    out.hemiSkyColor.lerp(_cCelestialTint, s * 0.32);
    out.rimColor.lerp(_cCelestialTint, s * 0.35);
  }

  _cHighOrbit
    .copy(_cHighOrbitNight)
    .lerp(_cHighOrbitDay, clamp(effectiveDayFactor + twilightFactor * 0.35, 0, 1));
  out.skyColor.lerp(_cHighOrbit, orbitT);

  // --- Sun Shaft Strength (dawn / morning / late afternoon golden angles) ---
  const shaftElevWindow =
    smoothstep(4, 14, out.solarElevationDeg) * (1 - smoothstep(48, 72, out.solarElevationDeg));
  out.sunShaftStrength =
    quality.sunRaysEnabled && !input.underwater
      ? shaftElevWindow * (1 - eclipse * 0.85) * quality.sunRaysIntensity * (1 - orbitT * 0.9)
      : 0;

  // --- Active Shadow Caster Selection ---
  if (!quality.shadowsEnabled || input.altitudeAboveTerrain > quality.shadowMaxAltitude || input.underwater) {
    out.activeShadowCaster = 'none';
    out.shadowStrength = 0;
  } else if (elev >= 0.04 && eclipse < 0.85) {
    out.activeShadowCaster = 'sun';
    out.shadowStrength = smoothstep(0.04, 0.16, elev) * (1 - eclipse * 0.65);
  } else if (out.moonDirection.y >= 0.08 && out.moonIntensity > 0.15) {
    out.activeShadowCaster = 'moon';
    out.shadowStrength = smoothstep(0.08, 0.2, out.moonDirection.y) * 0.72;
  } else {
    out.activeShadowCaster = 'none';
    out.shadowStrength = 0;
  }

  // --- Underwater Optical Fog (ONLY inside water volumes) ---
  if (input.underwater && input.waterSample && input.waterSample.hasWater) {
    const depthT = clamp(input.submersionDepth / 38, 0, 1);
    const turb = clamp(input.waterSample.turbidity, 0, 1);
    const caustic =
      1 +
      Math.sin(input.elapsed * 2.5 + input.camX * 0.11) *
        Math.cos(input.elapsed * 2.0 + input.camZ * 0.11) *
        0.12 *
        (1 - depthT);

    _cWaterShallowTmp.setRGB(
      input.waterSample.shallowColor[0] * 0.48,
      input.waterSample.shallowColor[1] * 0.64,
      input.waterSample.shallowColor[2] * 0.74,
    );
    _cWaterFogTmp
      .setRGB(
        input.waterSample.fogColor[0],
        input.waterSample.fogColor[1],
        input.waterSample.fogColor[2],
      )
      .lerp(_cWaterShallowTmp, (1 - depthT) * (1 - turb * 0.65) * 0.56);

    const nightWaterMult = lerp(0.54, 1.0, effectiveDayFactor);
    _cWaterFogTmp.multiplyScalar(nightWaterMult);

    out.skyColor.copy(_cWaterFogTmp);
    out.horizonColor.copy(_cWaterFogTmp);
    out.isUnderwater = true;
    out.distanceFogEnabled = true;
    out.fogColor.copy(_cWaterFogTmp);
    out.fogNear = clamp(6.5 - turb * 3.4 - depthT * 2.4, 2.2, 8.5);
    out.fogFar = clamp((86 - turb * 40 - depthT * 28) * lerp(0.72, 1.0, effectiveDayFactor), 22, 92);

    out.groundMistIntensity = 0;
    out.workbenchBlend = 0;
    const lightAtten = Math.max(0.45, 1.0 - depthT * 0.4 - turb * 0.16);
    out.hemiIntensity = Math.max(0.42, out.hemiIntensity * 1.15) * lightAtten;
    out.sunIntensity = Math.max(0.45, out.sunIntensity * 0.78) * lightAtten * caustic;
    out.exposure = 1.02;
    return out;
  }

  // --- Above Water: NO Distance Fog Hiding Mountains, Trees, or Horizon ---
  const highOrbitEdge = input.altitudeAboveTerrain > 2800;
  out.isUnderwater = false;
  out.distanceFogEnabled = highOrbitEdge;
  out.fogColor.copy(out.horizonColor);
  out.fogNear = highOrbitEdge ? 14000 : 18000;
  out.fogFar = highOrbitEdge ? 31500 : 36000;
  const coldExposureTrim = isColdBiome ? 0.07 * effectiveDayFactor : 0;
  out.exposure = lerp(0.98, 1.06, effectiveDayFactor) + twilightFactor * 0.02 - coldExposureTrim;

  // --- Terrain-Hugging Ground Mist (Valleys, Depressions, River/Lake Margins, Wetlands, Humid Forests) ---
  const confinement = clamp(Math.max(input.confinementScore, input.fpBlend * 0.85), 0, 1);
  const interiorSuppress = 1 - smoothstep(0.32, 0.82, confinement);
  const aerialFade = 1 - smoothstep(260, 520, input.altitudeAboveTerrain);

  const biomeMistWeight = isWetBiome
    ? 1.0
    : input.ecosystem === 'woodland' || input.ecosystem === 'boreal_taiga'
      ? 0.68
      : input.ecosystem === 'grassland'
        ? 0.44
        : isAridBiome
          ? 0.06
          : isVolcanic
            ? 0.18
            : isColdBiome
              ? 0.35
              : 0.38;

  const moistureBoost = 0.38 + moisture * 0.72 + clamp(input.waterProximity, 0, 1) * 0.48;
  const dawnMistBoost = isMorningHalf ? twilightFactor * 0.55 : twilightFactor * 0.32;
  const diurnalMistScale = lerp(0.55, 0.34, effectiveDayFactor) + dawnMistBoost;

  // Cool damp climates hold slightly thicker ground mist than scorching dry basins
  const tempHumidityFactor = clamp(1.12 - Math.max(0, input.temperature - 0.68) * 1.1, 0.35, 1.12);

  out.groundMistIntensity = clamp(
    biomeMistWeight *
      moistureBoost *
      diurnalMistScale *
      tempHumidityFactor *
      quality.groundMistDensity *
      interiorSuppress *
      aerialFade,
    0,
    0.42,
  );
  // Keep mist strictly bounded near low valley/water basins (SEA_LEVEL..+26m) so mountains & peaks stay completely clear!
  out.groundMistMaxElevation =
    SEA_LEVEL + 16 + clamp(input.waterProximity, 0, 1) * 8 + (isWetBiome ? 6 : 0);
  out.groundMistThickness = quality.groundMistHeight * (isWetBiome ? 1.18 : 0.95);

  out.groundMistColor
    .copy(_cMistNight)
    .lerp(twilightColorMist, twilightFactor)
    .lerp(_cMistDay, effectiveDayFactor);
  if (isVolcanic) {
    _cBiomeSkyTint.setHex(0x6d524c);
    out.groundMistColor.lerp(_cBiomeSkyTint, 0.36);
  } else if (isColdBiome) {
    _cBiomeSkyTint.setHex(0xd6eaf8);
    out.groundMistColor.lerp(_cBiomeSkyTint, 0.30);
  }

  // --- Subterranean Depth Atmosphere (smoothly transitions sunlight/mist to deep cavern lighting) ---
  const ug = clamp(input.undergroundFactor ?? 0, 0, 1);
  if (ug > 0.001) {
    const sunFade = 1 - smoothstep(0.08, 0.85, ug) * 0.94;
    const moonFade = 1 - smoothstep(0.08, 0.85, ug) * 0.92;
    out.sunIntensity *= sunFade;
    out.moonIntensity *= moonFade;
    out.sunShaftStrength *= 1 - smoothstep(0.05, 0.65, ug);
    out.groundMistIntensity *= 1 - smoothstep(0.1, 0.75, ug);

    const shadowFade = 1 - smoothstep(0.55, 0.92, ug);
    out.shadowStrength *= shadowFade;
    if (out.shadowStrength < 0.02) {
      out.activeShadowCaster = 'none';
      out.shadowStrength = 0;
    }

    out.hemiSkyColor.lerp(_cSubHemiSky, ug * 0.84);
    out.hemiGroundColor.lerp(_cSubHemiGround, ug * 0.84);
    out.hemiIntensity = lerp(out.hemiIntensity, Math.max(0.48, quality.indirectFillScale * 0.5), ug);
    out.rimIntensity = lerp(out.rimIntensity, 0.14, ug);
    out.environmentIntensity = lerp(
      out.environmentIntensity,
      Math.max(0.24, quality.environmentIntensity * 0.82),
      ug,
    );

    const cavernDarken = smoothstep(0.18, 0.9, ug);
    out.skyColor.lerp(_cSubFogColor, cavernDarken * 0.94);
    out.horizonColor.lerp(_cSubFogColor, cavernDarken * 0.92);

    if (ug > 0.35) {
      const fogBlend = smoothstep(0.35, 1.0, ug);
      out.distanceFogEnabled = true;
      out.fogColor.copy(_cSubFogColor);
      out.fogNear = lerp(95, 28, fogBlend);
      out.fogFar = lerp(240, 108, fogBlend);
    }
  }

  // Visual Recovery Mode guarantees readable ambient + directional illumination and finite exposure
  if (quality.preset === 'recovery') {
    out.hemiIntensity = Math.max(out.hemiIntensity, 0.58);
    if (out.sunIntensity < 1.25 && out.phase !== 'night') {
      out.sunIntensity = 1.45;
    } else if (out.phase === 'night') {
      out.moonIntensity = Math.max(out.moonIntensity, 0.92);
      out.hemiIntensity = Math.max(out.hemiIntensity, 0.48);
    }
    out.environmentIntensity = Math.max(out.environmentIntensity, 0.36);
    out.exposure = Math.max(out.exposure, 1.05);
  }

  // Scoped 1P Workbench & Recipe Book close-up lighting balance (zero impact when workbenchBlend === 0)
  const wb = clamp(input.workbenchBlend ?? 0, 0, 1);
  out.workbenchBlend = wb;
  if (wb > 0.001) {
    const dayWb = wb * smoothstep(0.05, 0.45, effectiveDayFactor);
    out.sunIntensity *= lerp(1.0, 0.56, dayWb);
    out.moonIntensity *= lerp(1.0, 0.92, wb);
    out.hemiIntensity = Math.max(
      out.hemiIntensity * lerp(1.0, 0.88, dayWb),
      lerp(0, 0.38, wb),
    );
    out.rimIntensity *= lerp(1.0, 0.42, wb);
    out.environmentIntensity *= lerp(1.0, 0.45, wb);
    out.sunShaftStrength *= 1 - wb;
    out.exposure = Math.max(0.84, out.exposure - 0.12 * dayWb - 0.02 * wb);
  }

  if (!Number.isFinite(out.exposure)) out.exposure = 1.04;
  if (!Number.isFinite(out.sunIntensity)) out.sunIntensity = 1.5;
  if (!Number.isFinite(out.hemiIntensity)) out.hemiIntensity = 0.5;
  if (!Number.isFinite(out.environmentIntensity)) out.environmentIntensity = 0.3;

  return out;
}

/**
 * Snaps an orthographic shadow camera frustum in light space to exact texel boundaries
 * around `(focusX, focusY, focusZ)` so shadows never shimmer or crawl during camera/player movement.
 */
export function snapShadowCameraToTexelGrid(
  light: THREE.DirectionalLight,
  dirX: number,
  dirY: number,
  dirZ: number,
  focusX: number,
  focusY: number,
  focusZ: number,
  frustumHalfExtent: number,
  shadowDistance: number,
  mapSize: number,
  outSnappedTarget?: THREE.Vector3,
): THREE.Vector3 {
  const targetVec = outSnappedTarget ?? new THREE.Vector3();
  _tmpDir.set(dirX, dirY, dirZ).normalize();

  const refUp = Math.abs(_tmpDir.y) > 0.98 ? _tmpAltUp : _tmpWorldUp;
  _tmpRight.crossVectors(refUp, _tmpDir).normalize();
  _tmpUp.crossVectors(_tmpDir, _tmpRight).normalize();

  const effectiveSize = Math.max(64, mapSize);
  const texelWorld = (frustumHalfExtent * 2) / effectiveSize;

  const projR = focusX * _tmpRight.x + focusY * _tmpRight.y + focusZ * _tmpRight.z;
  const projU = focusX * _tmpUp.x + focusY * _tmpUp.y + focusZ * _tmpUp.z;
  const projD = focusX * _tmpDir.x + focusY * _tmpDir.y + focusZ * _tmpDir.z;

  const snappedR = Math.round(projR / texelWorld) * texelWorld;
  const snappedU = Math.round(projU / texelWorld) * texelWorld;
  const snappedD = Math.round(projD / texelWorld) * texelWorld;

  targetVec.set(
    _tmpRight.x * snappedR + _tmpUp.x * snappedU + _tmpDir.x * snappedD,
    _tmpRight.y * snappedR + _tmpUp.y * snappedU + _tmpDir.y * snappedD,
    _tmpRight.z * snappedR + _tmpUp.z * snappedU + _tmpDir.z * snappedD,
  );

  light.target.position.copy(targetVec);
  light.position.set(
    targetVec.x + _tmpDir.x * shadowDistance,
    targetVec.y + _tmpDir.y * shadowDistance,
    targetVec.z + _tmpDir.z * shadowDistance,
  );

  const cam = light.shadow.camera;
  cam.left = -frustumHalfExtent;
  cam.right = frustumHalfExtent;
  cam.top = frustumHalfExtent;
  cam.bottom = -frustumHalfExtent;
  cam.near = 2;
  cam.far = shadowDistance + frustumHalfExtent * 2.4;
  cam.updateProjectionMatrix();
  light.target.updateMatrixWorld();
  light.updateMatrixWorld();

  return targetVec;
}

/**
 * Safely configures CSM shader injection on any material WITHOUT clobbering existing
 * `onBeforeCompile` or `customProgramCacheKey` hooks (terrain atlas, ocean, wind foliage, etc.).
 */
export function attachCsmSafelyToMaterial(
  csm: CSM | null,
  material: THREE.Material,
): void {
  if (!material) return;

  // Snapshot original material hooks once before any CSM modification
  if (material.userData.__csmBaseCaptured !== true) {
    material.userData.__csmBaseCaptured = true;
    material.userData.__csmBaseCompile = material.onBeforeCompile;
    material.userData.__csmBaseCacheKey = material.customProgramCacheKey;
  }

  const baseCompile = material.userData.__csmBaseCompile as
    | THREE.Material['onBeforeCompile']
    | undefined;
  const baseCacheKey = material.userData.__csmBaseCacheKey as
    | THREE.Material['customProgramCacheKey']
    | undefined;

  if (!csm) {
    if (material.defines) {
      delete material.defines.USE_CSM;
      delete material.defines.CSM_CASCADES;
      delete material.defines.CSM_FADE;
    }
    if (baseCompile) {
      material.onBeforeCompile = baseCompile;
    } else {
      material.onBeforeCompile = () => {};
    }
    if (baseCacheKey) {
      material.customProgramCacheKey = baseCacheKey;
    }
    material.needsUpdate = true;
    return;
  }

  csm.setupMaterial(material);
  const csmCompile = material.onBeforeCompile;

  material.onBeforeCompile = function (shader, renderer) {
    if (baseCompile && baseCompile !== csmCompile) {
      baseCompile.call(this, shader, renderer);
    }
    if (csmCompile) {
      csmCompile.call(this, shader, renderer);
    }
  };

  material.customProgramCacheKey = () => {
    const base = baseCacheKey ? baseCacheKey.call(material) : material.type;
    return `${base}_csm${csm.cascades}`;
  };

  material.needsUpdate = true;
}

export interface AtmosphereStatusSnapshot {
  timeOfDay: number;
  phase: DayNightPhase;
  dayCycleSpeed: number;
  eclipseStrength: number;
  qualityPreset: AtmosphereQualityPreset;
  shadowsEnabled: boolean;
  csmCascades: number;
  activeShadowCaster: ShadowCasterKind;
  distanceFogEnabled: boolean;
  fogNear: number;
  fogFar: number;
  groundMistIntensity: number;
}

/**
 * Stateful scene atmosphere, CSM dynamic lighting, shadow-rig, horizon clarity,
 * and ground mist parameter coordinator.
 */
export class WorldAtmosphereController {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly activeCamera: THREE.PerspectiveCamera | null;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly moonLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly fog: THREE.Fog;

  private csm: CSM | null = null;
  private readonly registeredMaterials = new Set<THREE.Material>();

  private qualityConfig: AtmosphereQualityConfig;
  private timeOfDay: number = DEFAULT_DAY_NIGHT_CONFIG.defaultTimeOfDay;
  private dayCycleSpeed = 1;
  private celestialEvent: CelestialEventState = {
    eclipseStrength: 0,
    tintHex: 0x000000,
    tintStrength: 0,
  };

  private readonly output: AtmosphereFrameOutput = createAtmosphereFrameOutput();
  private readonly _fullInputReuse: AtmosphereFrameInput = {
    elapsed: 0,
    timeOfDay: 0,
    camX: 0,
    camY: 0,
    camZ: 0,
    focusX: 0,
    focusY: 0,
    focusZ: 0,
    altitudeAboveTerrain: 0,
    terrainElevation: 0,
    ecosystem: 'temperate_forest',
    moisture: 0.5,
    temperature: 0.5,
    waterProximity: 0,
    underwater: false,
    submersionDepth: 0,
    waterSample: null,
    confinementScore: 0,
    fpBlend: 0,
    isRangedAim: false,
    isCharacterMode: false,
    effectiveVegetationRadius: 0,
    effectiveChunkRadius: 0,
    undergroundFactor: 0,
    workbenchBlend: 0,
  };
  private readonly _snappedTarget = new THREE.Vector3();
  private readonly _lastShadowTarget = new THREE.Vector3(Number.NaN, Number.NaN, Number.NaN);
  private readonly _lastShadowDir = new THREE.Vector3(0, 1, 0);
  private lastShadowUpdateMs = -9999;
  private lastShadowCaster: ShadowCasterKind = 'none';
  private lastCsmNear = -1;
  private lastCsmFov = -1;
  private lastCsmAspect = -1;
  private lastCsmMaxFar = -1;
  private shadowDirty = true;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    isSoftwareGl: boolean,
    initialPreset?: AtmosphereQualityPreset,
    activeCamera: THREE.PerspectiveCamera | null = null,
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.activeCamera = activeCamera;

    const chosenPreset: AtmosphereQualityPreset =
      initialPreset === 'recovery'
        ? 'recovery'
        : isSoftwareGl
          ? 'software'
          : initialPreset ?? 'high';
    this.qualityConfig = ATMOSPHERE_QUALITY_PRESETS[chosenPreset];

    this.hemiLight = new THREE.HemisphereLight(0x9fd0f8, 0x455c37, 0.62);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4de, 3.15);
    this.sunLight.position.set(120, 160, 80);
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.moonLight = new THREE.DirectionalLight(0xa2c2f2, 0);
    this.moonLight.position.set(-120, 120, -80);
    this.scene.add(this.moonLight);
    this.scene.add(this.moonLight.target);

    this.rimLight = new THREE.DirectionalLight(0x7eb6ea, 0.34);
    this.rimLight.position.set(-2600, 1200, -2400);
    this.scene.add(this.rimLight);

    this.fog = new THREE.Fog(0x09354d, 4, 52);
    this.scene.background = new THREE.Color(0x6db0ea);
    // Above water starts with zero distance fog hiding mountains or landscapes
    this.scene.fog = null;

    this.applyShadowQualitySettings();
  }

  public registerMaterial(material: THREE.Material | null | undefined): void {
    if (!material || this.registeredMaterials.has(material)) return;
    this.registeredMaterials.add(material);
    if (this.csm) {
      attachCsmSafelyToMaterial(this.csm, material);
    }
  }

  public registerObjectMaterials(root: THREE.Object3D | null | undefined): void {
    if (!root) return;
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      if (Array.isArray(mesh.material)) {
        for (let i = 0; i < mesh.material.length; i++) {
          this.registerMaterial(mesh.material[i]);
        }
      } else {
        this.registerMaterial(mesh.material);
      }
    });
  }

  public getTimeOfDay(): number {
    return this.timeOfDay;
  }

  public setTimeOfDay(tod: number): void {
    this.timeOfDay = normalizeTimeOfDay(tod);
    this.shadowDirty = true;
  }

  public getDayCycleSpeed(): number {
    return this.dayCycleSpeed;
  }

  public setDayCycleSpeed(speed: number): void {
    this.dayCycleSpeed = clamp(speed, 0, 240);
  }

  public getEclipseStrength(): number {
    return this.celestialEvent.eclipseStrength;
  }

  public setEclipseStrength(strength: number): void {
    this.celestialEvent.eclipseStrength = clamp(strength, 0, 1);
    this.shadowDirty = true;
  }

  public setCelestialEvent(partial: Partial<CelestialEventState>): void {
    if (partial.eclipseStrength !== undefined) {
      this.celestialEvent.eclipseStrength = clamp(partial.eclipseStrength, 0, 1);
    }
    if (partial.tintHex !== undefined) {
      this.celestialEvent.tintHex = partial.tintHex;
    }
    if (partial.tintStrength !== undefined) {
      this.celestialEvent.tintStrength = clamp(partial.tintStrength, 0, 1);
    }
    this.shadowDirty = true;
  }

  public getQualityConfig(): AtmosphereQualityConfig {
    return this.qualityConfig;
  }

  public setQualityPreset(preset: AtmosphereQualityPreset): void {
    if (this.qualityConfig.preset === preset) return;
    this.qualityConfig = ATMOSPHERE_QUALITY_PRESETS[preset];
    this.applyShadowQualitySettings();
    this.shadowDirty = true;
  }

  public markShadowDirty(): void {
    this.shadowDirty = true;
  }

  public getSnapshot(): AtmosphereStatusSnapshot {
    return {
      timeOfDay: Number(this.timeOfDay.toFixed(4)),
      phase: this.output.phase,
      dayCycleSpeed: this.dayCycleSpeed,
      eclipseStrength: Number(this.celestialEvent.eclipseStrength.toFixed(3)),
      qualityPreset: this.qualityConfig.preset,
      shadowsEnabled: this.renderer.shadowMap.enabled,
      csmCascades: this.csm ? this.csm.cascades : 0,
      activeShadowCaster: this.output.activeShadowCaster,
      distanceFogEnabled: this.output.distanceFogEnabled,
      fogNear: Math.round(this.output.fogNear),
      fogFar: Math.round(this.output.fogFar),
      groundMistIntensity: Number(this.output.groundMistIntensity.toFixed(3)),
    };
  }

  public getLastOutput(): AtmosphereFrameOutput {
    return this.output;
  }

  private configureDirectionalShadow(light: THREE.DirectionalLight, biasScale = 1): void {
    const q = this.qualityConfig;
    if (!q.shadowsEnabled || q.shadowMapSize <= 0) {
      light.castShadow = false;
      return;
    }
    light.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
    light.shadow.bias = q.shadowBias * biasScale;
    light.shadow.normalBias = q.shadowNormalBias * biasScale;
    light.shadow.radius = q.shadowRadius;
    if (light.shadow.map) {
      light.shadow.map.dispose();
      light.shadow.map = null;
    }
  }

  private disposeCsm(): void {
    if (!this.csm) return;
    for (const mat of this.registeredMaterials) {
      attachCsmSafelyToMaterial(null, mat);
    }
    this.csm.remove();
    for (const l of this.csm.lights) {
      l.shadow.map?.dispose();
    }
    this.csm.dispose();
    this.csm = null;
  }

  private applyShadowQualitySettings(): void {
    const q = this.qualityConfig;
    this.disposeCsm();

    this.renderer.shadowMap.enabled = q.shadowsEnabled;
    if (q.shadowsEnabled) {
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.renderer.shadowMap.autoUpdate = false;

      if (this.activeCamera && q.csmCascades > 0) {
        this.sunLight.castShadow = false;
        this.moonLight.castShadow = false;
        this.csm = new CSM({
          camera: this.activeCamera,
          parent: this.scene,
          cascades: q.csmCascades,
          maxFar: q.csmMaxFar,
          mode: 'practical',
          shadowMapSize: q.shadowMapSize,
          shadowBias: q.shadowBias,
          lightDirection: new THREE.Vector3(-0.55, -0.72, -0.42).normalize(),
          lightIntensity: 3.1,
          lightNear: 1,
          lightFar: 1800,
          lightMargin: 180,
        });
        // Keep CSM fade disabled: Three.js CSMShader divides by margin = 0.25 * pow(0.0, 2.0) in cascade 0 when fade=true
        this.csm.fade = false;
        for (let i = 0; i < this.csm.lights.length; i++) {
          const l = this.csm.lights[i];
          const cascadeScale = 1 + i * 0.45;
          l.shadow.bias = q.shadowBias * cascadeScale;
          l.shadow.normalBias = q.shadowNormalBias * cascadeScale;
          l.shadow.radius = q.shadowRadius;
          l.shadow.camera.near = 1;
          l.shadow.camera.far = 1600;
        }
        this.lastCsmNear = this.activeCamera.near;
        this.lastCsmFov = this.activeCamera.fov;
        this.lastCsmAspect = this.activeCamera.aspect;
        this.lastCsmMaxFar = q.csmMaxFar;
        this.activeCamera.updateMatrixWorld();
        this.csm.updateFrustums();

        for (const mat of this.registeredMaterials) {
          attachCsmSafelyToMaterial(this.csm, mat);
        }
      } else {
        this.configureDirectionalShadow(this.sunLight);
        this.configureDirectionalShadow(this.moonLight);
      }
    } else {
      this.sunLight.castShadow = false;
      this.moonLight.castShadow = false;
    }
  }

  public update(
    inputNoTod: Omit<AtmosphereFrameInput, 'timeOfDay'>,
    dt: number,
  ): AtmosphereFrameOutput {
    if (this.dayCycleSpeed > 0 && dt > 0) {
      this.timeOfDay = normalizeTimeOfDay(
        this.timeOfDay + (dt * this.dayCycleSpeed) / DEFAULT_DAY_NIGHT_CONFIG.dayCycleDurationSeconds,
      );
    }

    const fullInput = this._fullInputReuse;
    fullInput.elapsed = inputNoTod.elapsed;
    fullInput.timeOfDay = this.timeOfDay;
    fullInput.camX = inputNoTod.camX;
    fullInput.camY = inputNoTod.camY;
    fullInput.camZ = inputNoTod.camZ;
    fullInput.focusX = inputNoTod.focusX;
    fullInput.focusY = inputNoTod.focusY;
    fullInput.focusZ = inputNoTod.focusZ;
    fullInput.altitudeAboveTerrain = inputNoTod.altitudeAboveTerrain;
    fullInput.terrainElevation = inputNoTod.terrainElevation;
    fullInput.ecosystem = inputNoTod.ecosystem;
    fullInput.moisture = inputNoTod.moisture;
    fullInput.temperature = inputNoTod.temperature;
    fullInput.waterProximity = inputNoTod.waterProximity;
    fullInput.underwater = inputNoTod.underwater;
    fullInput.submersionDepth = inputNoTod.submersionDepth;
    fullInput.waterSample = inputNoTod.waterSample;
    fullInput.confinementScore = inputNoTod.confinementScore;
    fullInput.fpBlend = inputNoTod.fpBlend;
    fullInput.isRangedAim = inputNoTod.isRangedAim;
    fullInput.isCharacterMode = inputNoTod.isCharacterMode;
    fullInput.effectiveVegetationRadius = inputNoTod.effectiveVegetationRadius;
    fullInput.effectiveChunkRadius = inputNoTod.effectiveChunkRadius;
    fullInput.undergroundFactor = inputNoTod.undergroundFactor ?? 0;
    fullInput.workbenchBlend = inputNoTod.workbenchBlend ?? 0;

    evaluateAtmosphereFrame(fullInput, this.qualityConfig, this.celestialEvent, this.output);

    const out = this.output;
    this.hemiLight.color.copy(out.hemiSkyColor);
    this.hemiLight.groundColor.copy(out.hemiGroundColor);
    this.hemiLight.intensity = out.hemiIntensity;

    this.scene.environmentIntensity = out.environmentIntensity;

    this.rimLight.color.copy(out.rimColor);
    this.rimLight.intensity = out.rimIntensity;
    this.rimLight.position.set(
      inputNoTod.focusX - out.sunDirection.x * 2200,
      inputNoTod.focusY + 900,
      inputNoTod.focusZ - out.sunDirection.z * 2200,
    );

    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(out.skyColor);
    }

    // Distance fog ONLY underwater or outer high-orbit ocean skirt; crystal-clear landscapes & mountains above water
    if (out.distanceFogEnabled) {
      this.fog.color.copy(out.fogColor);
      this.fog.near = out.fogNear;
      this.fog.far = out.fogFar;
      if (this.scene.fog !== this.fog) {
        this.scene.fog = this.fog;
      }
    } else if (this.scene.fog !== null) {
      this.scene.fog = null;
    }

    this.renderer.toneMappingExposure = out.exposure;

    const q = this.qualityConfig;
    const nonShadowDist = 2400;

    if (this.csm && q.shadowsEnabled) {
      if (out.activeShadowCaster !== 'none') {
        const isSun = out.activeShadowCaster === 'sun';
        const casterDir = isSun ? out.sunDirection : out.moonDirection;
        const casterColor = isSun ? out.sunColor : out.moonColor;
        const casterIntensity = isSun ? out.sunIntensity : out.moonIntensity;

        // Secondary non-casting directional light remains active while CSM cascades render primary caster
        this.sunLight.castShadow = false;
        this.moonLight.castShadow = false;
        this.sunLight.color.copy(out.sunColor);
        this.sunLight.intensity = isSun ? 0 : out.sunIntensity;
        this.moonLight.color.copy(out.moonColor);
        this.moonLight.intensity = isSun ? out.moonIntensity : 0;

        this.sunLight.target.position.set(inputNoTod.focusX, inputNoTod.focusY, inputNoTod.focusZ);
        this.sunLight.position.set(
          inputNoTod.focusX + out.sunDirection.x * nonShadowDist,
          inputNoTod.focusY + out.sunDirection.y * nonShadowDist,
          inputNoTod.focusZ + out.sunDirection.z * nonShadowDist,
        );
        this.moonLight.target.position.set(inputNoTod.focusX, inputNoTod.focusY, inputNoTod.focusZ);
        this.moonLight.position.set(
          inputNoTod.focusX + out.moonDirection.x * nonShadowDist,
          inputNoTod.focusY + out.moonDirection.y * nonShadowDist,
          inputNoTod.focusZ + out.moonDirection.z * nonShadowDist,
        );

        // CSM lightDirection points FROM light TOWARD scene (-casterDir)
        this.csm.lightDirection.set(-casterDir.x, -casterDir.y, -casterDir.z).normalize();

        // Adapt maxFar slightly in mid-altitude aerial so cascade 2 still reaches terrain cleanly
        const desiredMaxFar = inputNoTod.isCharacterMode
          ? q.csmMaxFar
          : clamp(q.csmMaxFar + inputNoTod.altitudeAboveTerrain * 1.15, q.csmMaxFar, 460);

        if (this.activeCamera) {
          const cam = this.activeCamera;
          if (
            Math.abs(cam.near - this.lastCsmNear) > 0.08 ||
            Math.abs(cam.fov - this.lastCsmFov) > 0.25 ||
            Math.abs(cam.aspect - this.lastCsmAspect) > 0.02 ||
            Math.abs(desiredMaxFar - this.lastCsmMaxFar) > 8
          ) {
            this.csm.maxFar = desiredMaxFar;
            this.csm.updateFrustums();
            this.lastCsmNear = cam.near;
            this.lastCsmFov = cam.fov;
            this.lastCsmAspect = cam.aspect;
            this.lastCsmMaxFar = desiredMaxFar;
            this.shadowDirty = true;
          }
        }

        for (let i = 0; i < this.csm.lights.length; i++) {
          const l = this.csm.lights[i];
          l.castShadow = true;
          l.color.copy(casterColor);
          l.intensity = casterIntensity;
          l.shadow.intensity = clamp(out.shadowStrength, 0, 1);
        }

        this.activeCamera?.updateMatrixWorld();
        this.csm.update();

        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this._snappedTarget.set(inputNoTod.camX, inputNoTod.camY, inputNoTod.camZ);
        const movedSq = Number.isFinite(this._lastShadowTarget.x)
          ? this._lastShadowTarget.distanceToSquared(this._snappedTarget)
          : Infinity;
        const dirDot = this._lastShadowDir.dot(casterDir);
        const casterSwitched = this.lastShadowCaster !== out.activeShadowCaster;

        if (
          this.shadowDirty ||
          casterSwitched ||
          movedSq >= q.shadowMoveThresholdMeters * q.shadowMoveThresholdMeters ||
          dirDot < 0.99992 ||
          nowMs - this.lastShadowUpdateMs >= q.shadowUpdateIntervalMs
        ) {
          this.renderer.shadowMap.needsUpdate = true;
          this._lastShadowTarget.copy(this._snappedTarget);
          this._lastShadowDir.copy(casterDir);
          this.lastShadowCaster = out.activeShadowCaster;
          this.lastShadowUpdateMs = nowMs;
          this.shadowDirty = false;
        }
      } else {
        for (let i = 0; i < this.csm.lights.length; i++) {
          const l = this.csm.lights[i];
          l.castShadow = false;
          l.intensity = 0;
        }
        this.sunLight.castShadow = false;
        this.moonLight.castShadow = false;
        this.sunLight.color.copy(out.sunColor);
        this.sunLight.intensity = out.sunIntensity;
        this.moonLight.color.copy(out.moonColor);
        this.moonLight.intensity = out.moonIntensity;
        this.sunLight.target.position.set(inputNoTod.focusX, inputNoTod.focusY, inputNoTod.focusZ);
        this.sunLight.position.set(
          inputNoTod.focusX + out.sunDirection.x * nonShadowDist,
          inputNoTod.focusY + out.sunDirection.y * nonShadowDist,
          inputNoTod.focusZ + out.sunDirection.z * nonShadowDist,
        );
        this.moonLight.target.position.set(inputNoTod.focusX, inputNoTod.focusY, inputNoTod.focusZ);
        this.moonLight.position.set(
          inputNoTod.focusX + out.moonDirection.x * nonShadowDist,
          inputNoTod.focusY + out.moonDirection.y * nonShadowDist,
          inputNoTod.focusZ + out.moonDirection.z * nonShadowDist,
        );
        this.lastShadowCaster = 'none';
      }
      return out;
    }

    // Fallback single-directional shadow or software path
    this.sunLight.color.copy(out.sunColor);
    this.sunLight.intensity = out.sunIntensity;
    this.moonLight.color.copy(out.moonColor);
    this.moonLight.intensity = out.moonIntensity;

    if (out.activeShadowCaster !== 'sun') {
      this.sunLight.castShadow = false;
      this.sunLight.target.position.set(inputNoTod.focusX, inputNoTod.focusY, inputNoTod.focusZ);
      this.sunLight.position.set(
        inputNoTod.focusX + out.sunDirection.x * nonShadowDist,
        inputNoTod.focusY + out.sunDirection.y * nonShadowDist,
        inputNoTod.focusZ + out.sunDirection.z * nonShadowDist,
      );
    }
    if (out.activeShadowCaster !== 'moon') {
      this.moonLight.castShadow = false;
      this.moonLight.target.position.set(inputNoTod.focusX, inputNoTod.focusY, inputNoTod.focusZ);
      this.moonLight.position.set(
        inputNoTod.focusX + out.moonDirection.x * nonShadowDist,
        inputNoTod.focusY + out.moonDirection.y * nonShadowDist,
        inputNoTod.focusZ + out.moonDirection.z * nonShadowDist,
      );
    }

    if (q.shadowsEnabled && out.activeShadowCaster !== 'none') {
      const casterLight = out.activeShadowCaster === 'sun' ? this.sunLight : this.moonLight;
      const casterDir =
        out.activeShadowCaster === 'sun' ? out.sunDirection : out.moonDirection;
      casterLight.castShadow = true;
      casterLight.shadow.intensity = clamp(out.shadowStrength, 0, 1);

      const shadowDist = Math.max(95, q.shadowDepthRange * 0.58);
      snapShadowCameraToTexelGrid(
        casterLight,
        casterDir.x,
        casterDir.y,
        casterDir.z,
        inputNoTod.focusX,
        inputNoTod.focusY,
        inputNoTod.focusZ,
        q.shadowFrustumHalfExtent,
        shadowDist,
        q.shadowMapSize,
        this._snappedTarget,
      );

      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const movedSq = Number.isFinite(this._lastShadowTarget.x)
        ? this._lastShadowTarget.distanceToSquared(this._snappedTarget)
        : Infinity;
      const dirDot = this._lastShadowDir.dot(casterDir);
      const casterSwitched = this.lastShadowCaster !== out.activeShadowCaster;

      if (
        this.shadowDirty ||
        casterSwitched ||
        movedSq >= q.shadowMoveThresholdMeters * q.shadowMoveThresholdMeters ||
        dirDot < 0.99992 ||
        nowMs - this.lastShadowUpdateMs >= q.shadowUpdateIntervalMs
      ) {
        this.renderer.shadowMap.needsUpdate = true;
        this._lastShadowTarget.copy(this._snappedTarget);
        this._lastShadowDir.copy(casterDir);
        this.lastShadowCaster = out.activeShadowCaster;
        this.lastShadowUpdateMs = nowMs;
        this.shadowDirty = false;
      }
    } else if (this.lastShadowCaster !== 'none') {
      this.sunLight.castShadow = false;
      this.moonLight.castShadow = false;
      this.lastShadowCaster = 'none';
    }

    return out;
  }

  public dispose(): void {
    this.disposeCsm();
    this.registeredMaterials.clear();
    this.sunLight.shadow.map?.dispose();
    this.moonLight.shadow.map?.dispose();
    this.scene.remove(this.hemiLight);
    this.scene.remove(this.sunLight);
    this.scene.remove(this.sunLight.target);
    this.scene.remove(this.moonLight);
    this.scene.remove(this.moonLight.target);
    this.scene.remove(this.rimLight);
  }
}
