import * as THREE from 'three';

export interface WorldOceanMaterialHandle {
  material: THREE.MeshStandardMaterial;
  uniforms: {
    uTime: { value: number };
    uUnderwater: { value: number };
  };
  setUnderwater: (underwater: boolean) => void;
  update: (elapsed: number) => void;
  dispose: () => void;
}

/**
 * Creates a PBR-extended 3D ocean surface material using `onBeforeCompile`.
 * Uses per-vertex `aDepth` (seaLevel - seabedElevation) for realistic continental-shelf
 * translucency, Beer-Lambert depth absorption, trench darkening, coastal surf foam,
 * and animated wave ripples while preserving Three.js PBR sun specular & fog.
 */
export function createWorldOceanMaterial(): WorldOceanMaterialHandle {
  const uniforms = {
    uTime: { value: 0 },
    uUnderwater: { value: 0 },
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
        uniform float uUnderwater;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float d = max(0.0, vDepth);
        vec3 cShallow = vec3(0.14, 0.64, 0.68);
        vec3 cShelf   = vec3(0.04, 0.37, 0.58);
        vec3 cDeep    = vec3(0.02, 0.14, 0.31);
        vec3 cTrench  = vec3(0.008, 0.035, 0.11);

        float tShelf  = smoothstep(0.0, 20.0, d);
        float tDeep   = smoothstep(20.0, 78.0, d);
        float tTrench = smoothstep(78.0, 160.0, d);

        vec3 waterCol = mix(cShallow, cShelf, tShelf);
        waterCol = mix(waterCol, cDeep, tDeep);
        waterCol = mix(waterCol, cTrench, tTrench);

        // Non-orthogonal diagonal capillary swells (eliminates grid/checker patterns)
        float p1 = dot(vWorldPos.xz, vec2(0.072, 0.061));
        float p2 = dot(vWorldPos.xz, vec2(-0.049, 0.081));
        float shimmer = sin(p1 + uTime * 1.45) * 0.5 + sin(p2 - uTime * 1.15) * 0.5;
        waterCol += vec3(0.014, 0.028, 0.038) * shimmer * (1.0 - tDeep * 0.7);

        // Coastal surf & foam band along natural irregular shorelines
        float foamPhase = sin(vWorldPos.x * 0.055 + vWorldPos.z * 0.047) * 1.8;
        float foamWave = sin(d * 2.2 - uTime * 2.0 + foamPhase);
        float foamBand = (1.0 - smoothstep(0.0, 3.0, d)) * smoothstep(0.2, 0.88, foamWave * 0.5 + 0.5);
        float shoreEdge = 1.0 - smoothstep(0.0, 0.85, d);
        float foam = clamp(foamBand * 0.5 + shoreEdge * 0.45, 0.0, 1.0);
        waterCol = mix(waterCol, vec3(0.86, 0.94, 0.98), foam * (1.0 - uUnderwater));

        diffuseColor.rgb = waterCol;

        // Depth-dependent transparency so continental shelves & submarine ridges stay visible
        float baseAlpha = mix(0.44, 0.95, smoothstep(0.0, 92.0, d));
        baseAlpha = max(baseAlpha, foam * 0.82);
        if (uUnderwater > 0.5) {
          baseAlpha = mix(0.26, 0.52, smoothstep(0.0, 60.0, d));
        }
        diffuseColor.a = clamp(baseAlpha, 0.22, 0.96);`,
      );
  };

  material.customProgramCacheKey = () => 'mythforge-ocean-v1';

  return {
    material,
    uniforms,
    setUnderwater: (underwater: boolean) => {
      uniforms.uUnderwater.value = underwater ? 1 : 0;
    },
    update: (elapsed: number) => {
      uniforms.uTime.value = elapsed;
    },
    dispose: () => {
      material.dispose();
    },
  };
}
