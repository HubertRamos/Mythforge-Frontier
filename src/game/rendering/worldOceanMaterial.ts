import * as THREE from 'three';

export interface WorldWaterAtmosphereState {
  cameraPosition: THREE.Vector3;
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  skyColor: THREE.Color;
  horizonColor: THREE.Color;
  reflectionQuality?: number;
}

export interface WorldOceanMaterialHandle {
  material: THREE.MeshStandardMaterial;
  uniforms: {
    uTime: { value: number };
    uUnderwater: { value: number };
    uCamPos: { value: THREE.Vector3 };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uSkyColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uReflectionQuality: { value: number };
  };
  setUnderwater: (underwater: boolean) => void;
  setAtmosphereState: (state: WorldWaterAtmosphereState) => void;
  getMaterials: () => THREE.MeshStandardMaterial[];
  update: (elapsed: number) => void;
  dispose: () => void;
}

/**
 * Creates a PBR-extended 3D ocean surface material using `onBeforeCompile`.
 * Uses per-vertex `aDepth` (seaLevel - seabedElevation) for realistic continental-shelf
 * translucency, Beer-Lambert depth absorption, trench darkening, coastal surf foam,
 * capillary micro-normals, Schlick Fresnel sky reflections, and sun/moon specular glitter.
 */
export function createWorldOceanMaterial(): WorldOceanMaterialHandle {
  const uniforms = {
    uTime: { value: 0 },
    uUnderwater: { value: 0 },
    uCamPos: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3(0.4, 0.85, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(0xfff1dc) },
    uSkyColor: { value: new THREE.Color(0x8cc4f6) },
    uHorizonColor: { value: new THREE.Color(0xc2e2ff) },
    uReflectionQuality: { value: 1.0 },
  };

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.14,
    metalness: 0.22,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uUnderwater = uniforms.uUnderwater;
    shader.uniforms.uCamPos = uniforms.uCamPos;
    shader.uniforms.uSunDir = uniforms.uSunDir;
    shader.uniforms.uSunColor = uniforms.uSunColor;
    shader.uniforms.uSkyColor = uniforms.uSkyColor;
    shader.uniforms.uHorizonColor = uniforms.uHorizonColor;
    shader.uniforms.uReflectionQuality = uniforms.uReflectionQuality;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aDepth;
        varying float vDepth;
        varying vec3 vWorldPos;
        uniform float uTime;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vDepth = aDepth;
        vec4 wpTmp = modelMatrix * vec4(transformed, 1.0);
        float waveAmp = clamp(aDepth * 0.08, 0.0, 0.45);
        float w1 = sin(wpTmp.x * 0.045 + uTime * 1.15) * cos(wpTmp.z * 0.038 + uTime * 0.9);
        float w2 = sin((wpTmp.x + wpTmp.z) * 0.095 - uTime * 1.65);
        transformed.y += (w1 * 0.65 + w2 * 0.35) * waveAmp;
        vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vDepth;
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
        vec3 camToSurf = vWorldPos - uCamPos;
        float oceanCamDist = length(camToSurf);
        float d = max(0.0, vDepth);
        float lagoonShift = sin(vWorldPos.x * 0.0018 + vWorldPos.z * 0.0014) * 0.5 + 0.5;
        float arcticMask = smoothstep(550.0, 1450.0, vWorldPos.x) * smoothstep(-320.0, -980.0, vWorldPos.z);
        float volcanicSeaMask = smoothstep(1450.0, 2250.0, vWorldPos.x) * smoothstep(380.0, 980.0, vWorldPos.z);

        vec3 cShallowBase = mix(vec3(0.08, 0.74, 0.70), vec3(0.12, 0.82, 0.82), lagoonShift);
        vec3 cShallowArctic = vec3(0.16, 0.60, 0.78);
        vec3 cShallowVolc = vec3(0.10, 0.42, 0.45);
        vec3 cShallow = mix(cShallowBase, cShallowArctic, arcticMask);
        cShallow = mix(cShallow, cShallowVolc, volcanicSeaMask);

        vec3 cShelf   = mix(vec3(0.02, 0.46, 0.72), vec3(0.04, 0.38, 0.62), arcticMask);
        cShelf        = mix(cShelf, vec3(0.03, 0.25, 0.34), volcanicSeaMask);
        vec3 cDeep    = mix(vec3(0.012, 0.17, 0.40), vec3(0.014, 0.14, 0.32), arcticMask);
        cDeep         = mix(cDeep, vec3(0.012, 0.10, 0.20), volcanicSeaMask);
        vec3 cTrench  = vec3(0.008, 0.075, 0.23);

        float tShelf  = smoothstep(0.0, 20.0, d);
        float tDeep   = smoothstep(20.0, 78.0, d);
        float tTrench = smoothstep(95.0, 185.0, d);

        vec3 waterCol = mix(cShallow, cShelf, tShelf);
        waterCol = mix(waterCol, cDeep, tDeep);
        waterCol = mix(waterCol, cTrench, tTrench);

        // Non-orthogonal diagonal capillary swells (attenuated over distance to prevent far striping)
        float shimmerDistFade = 1.0 - smoothstep(140.0, 520.0, oceanCamDist);
        if (shimmerDistFade > 0.005) {
          float p1 = dot(vWorldPos.xz, vec2(0.072, 0.061));
          float p2 = dot(vWorldPos.xz, vec2(-0.049, 0.081));
          float shimmer = sin(p1 + uTime * 1.45) * 0.5 + sin(p2 - uTime * 1.15) * 0.5;
          waterCol += vec3(0.014, 0.032, 0.042) * shimmer * shimmerDistFade * (1.0 - tDeep * 0.65);
        }

        // Coastal surf & foam band along natural irregular shorelines
        float foamPhase = sin(vWorldPos.x * 0.055 + vWorldPos.z * 0.047) * 1.8;
        float foamWave = sin(d * 2.2 - uTime * 2.0 + foamPhase);
        float foamBand = (1.0 - smoothstep(0.0, 3.0, d)) * smoothstep(0.2, 0.88, foamWave * 0.5 + 0.5);
        float shoreEdge = 1.0 - smoothstep(0.0, 0.85, d);
        float foam = clamp(foamBand * 0.52 + shoreEdge * 0.46, 0.0, 1.0);
        waterCol = mix(waterCol, vec3(0.90, 0.98, 1.0), foam * (1.0 - uUnderwater));

        diffuseColor.rgb = waterCol;

        // Depth-dependent transparency so continental shelves & submarine ridges stay visible
        float baseAlpha = mix(0.42, 0.96, smoothstep(0.0, 62.0, d));
        baseAlpha = max(baseAlpha, foam * 0.84);
        if (uUnderwater > 0.5) {
          baseAlpha = mix(0.26, 0.52, smoothstep(0.0, 60.0, d));
        }
        diffuseColor.a = clamp(baseAlpha, 0.22, 0.96);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float waveDistFade = 1.0 - smoothstep(140.0, 950.0, oceanCamDist);
        vec3 oceanPertWorld = vec3(0.0, 1.0, 0.0);
        if (waveDistFade > 0.005) {
          float capAmp = mix(0.06, 0.16, uReflectionQuality) * waveDistFade * smoothstep(0.0, 2.2, d);
          float cw1 = cos(dot(vWorldPos.xz, vec2(0.37, 0.29)) + uTime * 2.2);
          float cw2 = sin(dot(vWorldPos.xz, vec2(-0.51, 0.43)) - uTime * 2.7);
          float cw3 = cos(dot(vWorldPos.xz, vec2(0.84, -0.68)) + uTime * 3.5);
          oceanPertWorld = normalize(vec3(
            (cw1 * 0.45 + cw2 * 0.35 + cw3 * 0.2) * capAmp,
            1.0,
            (cw2 * 0.45 - cw1 * 0.3 + cw3 * 0.25) * capAmp
          ));
        }
        normal = normalize((viewMatrix * vec4(oceanPertWorld, 0.0)).xyz);`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        if (uUnderwater < 0.5 && uReflectionQuality > 0.02) {
          vec3 V = oceanCamDist > 0.001 ? -camToSurf / oceanCamDist : vec3(0.0, 1.0, 0.0);
          vec3 wN = oceanPertWorld;
          float ndotv = max(dot(wN, V), 0.02);
          float fresnel = 0.04 + 0.96 * pow(max(1.0 - ndotv, 0.0001), 4.6);
          vec3 reflDir = reflect(-V, wN);
          vec3 skyRefl = mix(uHorizonColor, uSkyColor, smoothstep(0.0, 0.55, max(0.0, reflDir.y)));
          float reflMask = (1.0 - foam * 0.82) * uReflectionQuality;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, skyRefl, clamp(fresnel * 0.72 * reflMask, 0.0, 0.68));
          if (oceanCamDist < 720.0) {
            float sunLen = length(uSunDir);
            vec3 sunN = sunLen > 0.0001 ? uSunDir / sunLen : vec3(0.0, 1.0, 0.0);
            float sunVis = smoothstep(-0.02, 0.16, sunN.y);
            float specBase = max(dot(reflDir, sunN), 0.0001);
            float glintFade = 1.0 - smoothstep(420.0, 620.0, oceanCamDist);
            float specGlint = oceanCamDist < 620.0 ? pow(specBase, 140.0) * sunVis * glintFade : 0.0;
            float specBroad = pow(specBase, 24.0) * sunVis * (1.0 - smoothstep(460.0, 720.0, oceanCamDist));
            gl_FragColor.rgb += uSunColor * (specGlint * 1.45 + specBroad * 0.14) * reflMask;
          }
        }`,
      );
  };

  material.customProgramCacheKey = () => 'mythforge-ocean-v3';

  return {
    material,
    uniforms,
    setUnderwater: (underwater: boolean) => {
      uniforms.uUnderwater.value = underwater ? 1 : 0;
    },
    setAtmosphereState: (state: WorldWaterAtmosphereState) => {
      uniforms.uCamPos.value.copy(state.cameraPosition);
      uniforms.uSunDir.value.copy(state.sunDirection).normalize();
      uniforms.uSunColor.value.copy(state.sunColor);
      uniforms.uSkyColor.value.copy(state.skyColor);
      uniforms.uHorizonColor.value.copy(state.horizonColor);
      if (state.reflectionQuality !== undefined) {
        uniforms.uReflectionQuality.value = Math.max(0.1, Math.min(1, state.reflectionQuality));
      }
    },
    getMaterials: () => [material],
    update: (elapsed: number) => {
      uniforms.uTime.value = elapsed;
    },
    dispose: () => {
      material.dispose();
    },
  };
}
