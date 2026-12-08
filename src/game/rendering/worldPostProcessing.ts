import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  AtmosphereFrameOutput,
  AtmosphereQualityConfig,
} from '../world/worldAtmosphere';

const AtmospherePostShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.25 },
    uCameraFar: { value: 42000 },
    uSsaoEnabled: { value: 1.0 },
    uSsaoIntensity: { value: 0.42 },
    uSunRaysEnabled: { value: 1.0 },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.75) },
    uSunRayStrength: { value: 0.0 },
    uSunRayColor: { value: new THREE.Color(0xffe7bd) },
    uVibrance: { value: 0.10 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform float uSsaoEnabled;
    uniform float uSsaoIntensity;
    uniform float uSunRaysEnabled;
    uniform vec2 uSunScreenPos;
    uniform float uSunRayStrength;
    uniform vec3 uSunRayColor;
    uniform float uVibrance;
    varying vec2 vUv;

    float readLinearViewZ(vec2 uv) {
      float fragCoordZ = texture2D(tDepth, clamp(uv, 0.001, 0.999)).x;
      float clipZ = fragCoordZ * 2.0 - 1.0;
      float denom = uCameraFar + uCameraNear - clipZ * (uCameraFar - uCameraNear);
      return (2.0 * uCameraNear * uCameraFar) / max(denom, 0.0001);
    }

    float hashInterleaved(vec2 p) {
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 color = base.rgb;
      float rawDepth = texture2D(tDepth, vUv).x;

      // 1. Single-pass Depth-SSAO with depth-difference rejection & far-horizon fade
      if (uSsaoEnabled > 0.5 && uSsaoIntensity > 0.01 && rawDepth < 0.99985) {
        float centerZ = readLinearViewZ(vUv);
        float rangeFade = 1.0 - smoothstep(42.0, 96.0, centerZ);
        if (rangeFade > 0.01) {
          float angle = hashInterleaved(gl_FragCoord.xy) * 6.2831853;
          vec2 texel = 1.0 / max(uResolution, vec2(1.0));
          float radiusPx = clamp(240.0 / max(centerZ, 3.0), 3.0, 14.0);
          float occ = 0.0;
          float weightSum = 0.0;

          for (int i = 0; i < 8; i++) {
            float fi = float(i);
            float a = angle + fi * 0.785398;
            float r = (0.32 + 0.68 * (fi / 7.0)) * radiusPx;
            vec2 offsetUv = vUv + vec2(cos(a), sin(a)) * r * texel;
            float sampleDepth = texture2D(tDepth, clamp(offsetUv, 0.001, 0.999)).x;
            float sampleZ = readLinearViewZ(offsetUv);
            float dz = centerZ - sampleZ;
            // Only count nearby surface cavities within [0.06m .. 2.2m], reject distant silhouettes
            float validRange = smoothstep(2.6, 0.65, abs(dz));
            float occluder = smoothstep(0.04, 0.36, dz) * validRange * step(sampleDepth, 0.99985);
            occ += occluder;
            weightSum += 1.0;
          }

          float aoFactor = 1.0 - clamp((occ / max(weightSum, 1.0)) * 1.45, 0.0, 0.72);
          float aoWeight = uSsaoIntensity * rangeFade;
          color *= mix(1.0, aoFactor, aoWeight);
        }
      }

      // 2. Depth-masked screen-space crepuscular sun rays (zero extra scene pass)
      if (uSunRaysEnabled > 0.5 && uSunRayStrength > 0.005) {
        vec2 delta = (vUv - uSunScreenPos) * 0.055;
        vec2 sampleUv = vUv;
        float illuminationDecay = 1.0;
        float shaftAcc = 0.0;
        for (int i = 0; i < 10; i++) {
          sampleUv -= delta;
          float d = texture2D(tDepth, clamp(sampleUv, 0.001, 0.999)).x;
          float skyMask = smoothstep(0.994, 0.9996, d);
          shaftAcc += skyMask * illuminationDecay;
          illuminationDecay *= 0.86;
        }
        float sunDist = length((vUv - uSunScreenPos) * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0));
        float radialFalloff = smoothstep(1.15, 0.04, sunDist);
        color += uSunRayColor * (shaftAcc / 10.0) * radialFalloff * uSunRayStrength * 0.42;
      }

      // 3. Gentle vibrance preservation on linear HDR midtones
      if (uVibrance > 0.005) {
        float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
        float maxC = max(color.r, max(color.g, color.b));
        float sat = maxC - min(color.r, min(color.g, color.b));
        float vibWeight = (1.0 - clamp(sat * 1.4, 0.0, 1.0)) * uVibrance;
        color = mix(vec3(luma), color, 1.0 + vibWeight);
      }

      gl_FragColor = vec4(max(color, vec3(0.0)), base.a);
    }
  `,
};

export interface WorldPostProcessingStats {
  composerActive: boolean;
  ssaoActive: boolean;
  sunRaysActive: boolean;
  bloomActive: boolean;
}

/**
 * Full-screen linear HDR post-processing pipeline built on Three.js EffectComposer:
 * HalfFloat DepthTexture RenderTarget -> RenderPass -> Single-pass Depth-SSAO + Crepuscular Rays
 * -> Thresholded UnrealBloomPass -> OutputPass (single ACESFilmic tone mapping + sRGB).
 * Automatically falls back to direct `renderer.render(scene, camera)` on Software WebGL.
 */
export class WorldPostProcessingPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly isHeadlessOrSoftware: boolean;

  private composer: EffectComposer | null = null;
  private renderTarget: THREE.WebGLRenderTarget | null = null;
  private depthTexture: THREE.DepthTexture | null = null;
  private renderPass: RenderPass | null = null;
  private atmospherePass: ShaderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private outputPass: OutputPass | null = null;

  private width = 1280;
  private height = 720;
  private pixelRatio = 1;
  private qualityConfig: AtmosphereQualityConfig;
  private composerEnabled = false;

  private readonly _sunWorldPos = new THREE.Vector3();
  private readonly _camForward = new THREE.Vector3();

  public stats: WorldPostProcessingStats = {
    composerActive: false,
    ssaoActive: false,
    sunRaysActive: false,
    bloomActive: false,
  };

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    qualityConfig: AtmosphereQualityConfig,
    isSoftwareGl: boolean,
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.qualityConfig = qualityConfig;
    this.isHeadlessOrSoftware =
      isSoftwareGl || typeof document === 'undefined' || !renderer.getContext();

    this.initComposerIfSupported();
  }

  private initComposerIfSupported(): void {
    const useComposer =
      !this.isHeadlessOrSoftware &&
      (this.qualityConfig.ssaoEnabled ||
        this.qualityConfig.sunRaysEnabled ||
        this.qualityConfig.bloomEnabled);

    if (!useComposer) {
      this.composerEnabled = false;
      this.stats = {
        composerActive: false,
        ssaoActive: false,
        sunRaysActive: false,
        bloomActive: false,
      };
      return;
    }

    const size = new THREE.Vector2();
    this.renderer.getSize(size);
    this.width = Math.max(1, Math.round(size.x || 1280));
    this.height = Math.max(1, Math.round(size.y || 720));
    this.pixelRatio = Math.max(1, this.renderer.getPixelRatio());

    const rtW = Math.max(1, Math.round(this.width * this.pixelRatio));
    const rtH = Math.max(1, Math.round(this.height * this.pixelRatio));

    this.depthTexture = new THREE.DepthTexture(rtW, rtH);
    this.depthTexture.type = THREE.UnsignedIntType;

    this.renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      depthTexture: this.depthTexture,
    });

    this.composer = new EffectComposer(this.renderer, this.renderTarget);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(this.width, this.height);

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.atmospherePass = new ShaderPass(AtmospherePostShader);
    this.atmospherePass.uniforms.tDepth.value = this.depthTexture;
    this.atmospherePass.uniforms.uResolution.value.set(rtW, rtH);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      this.qualityConfig.bloomIntensity,
      0.38,
      0.92,
    );
    this.bloomPass.enabled = this.qualityConfig.bloomEnabled;

    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.atmospherePass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    this.composerEnabled = true;
    this.applyQualityConfig(this.qualityConfig);
  }

  public applyQualityConfig(config: AtmosphereQualityConfig): void {
    this.qualityConfig = config;
    const wantComposer =
      !this.isHeadlessOrSoftware &&
      (config.ssaoEnabled || config.sunRaysEnabled || config.bloomEnabled);

    if (wantComposer && !this.composer) {
      this.initComposerIfSupported();
      return;
    }

    this.composerEnabled = wantComposer && Boolean(this.composer);
    if (this.atmospherePass) {
      this.atmospherePass.uniforms.uSsaoEnabled.value = config.ssaoEnabled ? 1 : 0;
      this.atmospherePass.uniforms.uSsaoIntensity.value = config.ssaoIntensity;
      this.atmospherePass.uniforms.uSunRaysEnabled.value = config.sunRaysEnabled ? 1 : 0;
    }
    if (this.bloomPass) {
      this.bloomPass.enabled = config.bloomEnabled;
      this.bloomPass.strength = config.bloomIntensity;
    }
    this.stats = {
      composerActive: this.composerEnabled,
      ssaoActive: this.composerEnabled && config.ssaoEnabled,
      sunRaysActive: this.composerEnabled && config.sunRaysEnabled,
      bloomActive: this.composerEnabled && config.bloomEnabled,
    };
  }

  public setSize(width: number, height: number, pixelRatio: number): void {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.pixelRatio = Math.max(1, pixelRatio);
    if (!this.composer) return;

    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(this.width, this.height);
    if (this.atmospherePass) {
      this.atmospherePass.uniforms.uResolution.value.set(
        Math.max(1, Math.round(this.width * this.pixelRatio)),
        Math.max(1, Math.round(this.height * this.pixelRatio)),
      );
      this.atmospherePass.uniforms.tDepth.value = this.depthTexture;
    }
    if (this.bloomPass) {
      this.bloomPass.setSize(this.width, this.height);
    }
  }

  public update(atmosphere: AtmosphereFrameOutput): void {
    if (!this.composerEnabled || !this.atmospherePass) return;

    const uniforms = this.atmospherePass.uniforms;
    uniforms.uCameraNear.value = this.camera.near;
    uniforms.uCameraFar.value = this.camera.far;

    if (this.qualityConfig.sunRaysEnabled && !atmosphere.isUnderwater) {
      this.camera.getWorldDirection(this._camForward);
      const facingSun = this._camForward.dot(atmosphere.sunDirection);
      const sunAboveHorizon = Math.max(0, Math.min(1, (atmosphere.sunDirection.y + 0.04) * 3.5));

      if (facingSun > 0.12 && sunAboveHorizon > 0.01) {
        this._sunWorldPos
          .copy(this.camera.position)
          .addScaledVector(atmosphere.sunDirection, 4000);
        this._sunWorldPos.project(this.camera);
        uniforms.uSunScreenPos.value.set(
          this._sunWorldPos.x * 0.5 + 0.5,
          this._sunWorldPos.y * 0.5 + 0.5,
        );
        const angleWeight = Math.min(1, (facingSun - 0.12) / 0.55);
        uniforms.uSunRayStrength.value =
          atmosphere.sunShaftStrength *
          this.qualityConfig.sunRaysIntensity *
          sunAboveHorizon *
          angleWeight;
        uniforms.uSunRayColor.value.copy(atmosphere.sunColor);
      } else {
        uniforms.uSunRayStrength.value = 0;
      }
    } else {
      uniforms.uSunRayStrength.value = 0;
    }
  }

  public render(dt?: number): void {
    if (this.composerEnabled && this.composer) {
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public dispose(): void {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    if (this.renderTarget) {
      this.renderTarget.dispose();
      this.renderTarget = null;
    }
    if (this.depthTexture) {
      this.depthTexture.dispose();
      this.depthTexture = null;
    }
    if (this.bloomPass) {
      this.bloomPass.dispose();
      this.bloomPass = null;
    }
    if (this.atmospherePass) {
      this.atmospherePass.dispose();
      this.atmospherePass = null;
    }
    if (this.outputPass) {
      this.outputPass.dispose();
      this.outputPass = null;
    }
    this.renderPass = null;
    this.composerEnabled = false;
  }
}
