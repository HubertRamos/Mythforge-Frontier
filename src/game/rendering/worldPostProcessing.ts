import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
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
    uSsaoTaps: { value: 8.0 },
    uSunRaysEnabled: { value: 1.0 },
    uSunRaySteps: { value: 10.0 },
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
    uniform float uSsaoTaps;
    uniform float uSunRaysEnabled;
    uniform float uSunRaySteps;
    uniform vec2 uSunScreenPos;
    uniform float uSunRayStrength;
    uniform vec3 uSunRayColor;
    uniform float uVibrance;
    varying vec2 vUv;

    vec3 sanitizeHdr(vec3 c) {
      float okR = (c.r >= 0.0 && c.r <= 64.0) ? c.r : (c.r > 64.0 ? 64.0 : 0.0);
      float okG = (c.g >= 0.0 && c.g <= 64.0) ? c.g : (c.g > 64.0 ? 64.0 : 0.0);
      float okB = (c.b >= 0.0 && c.b <= 64.0) ? c.b : (c.b > 64.0 ? 64.0 : 0.0);
      return vec3(okR, okG, okB);
    }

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
      vec3 color = sanitizeHdr(base.rgb);
      float rawDepth = texture2D(tDepth, clamp(vUv, 0.001, 0.999)).x;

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

          float taps = clamp(uSsaoTaps, 4.0, 8.0);
          float angleStep = 6.2831853 / taps;
          float denomTaps = max(taps - 1.0, 1.0);

          for (int i = 0; i < 8; i++) {
            float fi = float(i);
            if (fi >= taps) break;
            float a = angle + fi * angleStep;
            float r = (0.32 + 0.68 * (fi / denomTaps)) * radiusPx;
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
        float steps = clamp(uSunRaySteps, 5.0, 10.0);
        vec2 delta = (vUv - uSunScreenPos) * (0.55 / steps);
        vec2 sampleUv = vUv;
        float illuminationDecay = 1.0;
        float decayStep = pow(0.86, 10.0 / steps);
        float shaftAcc = 0.0;
        for (int i = 0; i < 10; i++) {
          if (float(i) >= steps) break;
          sampleUv -= delta;
          float d = texture2D(tDepth, clamp(sampleUv, 0.001, 0.999)).x;
          float skyMask = smoothstep(0.994, 0.9996, d);
          shaftAcc += skyMask * illuminationDecay;
          illuminationDecay *= decayStep;
        }
        float sunDist = length((vUv - uSunScreenPos) * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0));
        float radialFalloff = smoothstep(1.15, 0.04, sunDist);
        color += uSunRayColor * (shaftAcc / steps) * radialFalloff * uSunRayStrength * 0.42;
      }

      // 3. Gentle vibrance preservation on linear HDR midtones
      if (uVibrance > 0.005) {
        float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
        float maxC = max(color.r, max(color.g, color.b));
        float sat = maxC - min(color.r, min(color.g, color.b));
        float vibWeight = (1.0 - clamp(sat * 1.4, 0.0, 1.0)) * uVibrance;
        color = mix(vec3(luma), color, 1.0 + vibWeight);
      }

      gl_FragColor = vec4(sanitizeHdr(color), clamp(base.a, 0.0, 1.0));
    }
  `,
};

/**
 * Renders the 3D scene + depth buffer strictly into an isolated `sceneRenderTarget`
 * so `tDepth` is NEVER simultaneously attached to `EffectComposer.writeBuffer`
 * (eliminating WebGL2 GL_INVALID_OPERATION Framebuffer feedback loops).
 */
class SceneDepthRenderPass extends Pass {
  private readonly innerRenderPass: RenderPass;
  private readonly target: THREE.WebGLRenderTarget;

  constructor(
    scene: THREE.Scene,
    camera: THREE.Camera,
    sceneRenderTarget: THREE.WebGLRenderTarget,
  ) {
    super();
    this.innerRenderPass = new RenderPass(scene, camera);
    this.target = sceneRenderTarget;
    this.needsSwap = false;
  }

  public override render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    _readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ): void {
    this.innerRenderPass.renderToScreen = false;
    this.innerRenderPass.render(renderer, this.target, this.target, deltaTime, maskActive);
  }

  public override dispose(): void {
    this.innerRenderPass.dispose();
  }
}

export interface WorldPostProcessingStats {
  composerActive: boolean;
  ssaoActive: boolean;
  sunRaysActive: boolean;
  bloomActive: boolean;
  halfFloatSupported: boolean;
  recoveryFallbackReason: string | null;
}

export interface PostProcessStageOverrides {
  ssao?: boolean;
  sunRays?: boolean;
  bloom?: boolean;
  toneMappingOutputPass?: boolean;
}

function probeTargetTypeRenderable(
  renderer: THREE.WebGLRenderer,
  targetType: THREE.TextureDataType,
): boolean {
  const gl = renderer.getContext();
  if (!gl) return false;

  if (targetType === THREE.HalfFloatType) {
    // WebGL2 requires EXT_color_buffer_float or EXT_color_buffer_half_float to render into RGBA16F
    const hasFloatExt =
      gl.getExtension('EXT_color_buffer_float') !== null ||
      gl.getExtension('EXT_color_buffer_half_float') !== null;
    if (!hasFloatExt) return false;
  }

  const prevTarget = renderer.getRenderTarget();
  const testRt = new THREE.WebGLRenderTarget(4, 4, {
    type: targetType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
  });

  let complete = false;
  try {
    renderer.setRenderTarget(testRt);
    complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  } catch {
    complete = false;
  } finally {
    renderer.setRenderTarget(prevTarget);
    testRt.dispose();
  }
  return complete;
}

/**
 * Full-screen linear HDR post-processing pipeline built on Three.js EffectComposer:
 * Dedicated Scene+Depth RenderTarget -> SceneDepthRenderPass -> Depth-SSAO + Crepuscular Rays
 * -> Thresholded UnrealBloomPass -> OutputPass (single ACESFilmic tone mapping + sRGB).
 * Automatically falls back cleanly to direct `renderer.render(scene, camera)` on Software WebGL,
 * Visual Recovery Mode, or unsupported FBO hardware.
 */
export class WorldPostProcessingPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly isHeadlessOrSoftware: boolean;

  private composer: EffectComposer | null = null;
  private sceneRenderTarget: THREE.WebGLRenderTarget | null = null;
  private composerBaseTarget: THREE.WebGLRenderTarget | null = null;
  private depthTexture: THREE.DepthTexture | null = null;
  private scenePass: SceneDepthRenderPass | null = null;
  private atmospherePass: ShaderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private outputPass: OutputPass | null = null;

  private width = 1280;
  private height = 720;
  private pixelRatio = 1;
  private appliedPostScale = 1;
  private appliedBloomScale = 0.5;
  private qualityConfig: AtmosphereQualityConfig;
  private composerEnabled = false;
  private halfFloatSupported = false;
  private runtimeFallbackReason: string | null = null;
  private stageOverrides: PostProcessStageOverrides = {};

  private readonly _sunWorldPos = new THREE.Vector3();
  private readonly _camForward = new THREE.Vector3();

  public stats: WorldPostProcessingStats = {
    composerActive: false,
    ssaoActive: false,
    sunRaysActive: false,
    bloomActive: false,
    halfFloatSupported: false,
    recoveryFallbackReason: null,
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

    if (this.renderer.info) {
      this.renderer.info.autoReset = false;
    }

    this.initComposerIfSupported();
  }

  private wantsComposer(config: AtmosphereQualityConfig): boolean {
    if (this.isHeadlessOrSoftware || this.runtimeFallbackReason !== null) {
      return false;
    }
    if (config.preset === 'recovery') {
      return false;
    }
    const ssaoWanted = this.stageOverrides.ssao ?? config.ssaoEnabled;
    const sunRaysWanted = this.stageOverrides.sunRays ?? config.sunRaysEnabled;
    const bloomWanted = this.stageOverrides.bloom ?? config.bloomEnabled;
    return ssaoWanted || sunRaysWanted || bloomWanted;
  }

  private initComposerIfSupported(): void {
    const useComposer = this.wantsComposer(this.qualityConfig);

    if (!useComposer) {
      this.composerEnabled = false;
      this.stats = {
        composerActive: false,
        ssaoActive: false,
        sunRaysActive: false,
        bloomActive: false,
        halfFloatSupported: this.halfFloatSupported,
        recoveryFallbackReason: this.runtimeFallbackReason,
      };
      return;
    }

    const canHalfFloat = probeTargetTypeRenderable(this.renderer, THREE.HalfFloatType);
    const canU8 = canHalfFloat || probeTargetTypeRenderable(this.renderer, THREE.UnsignedByteType);
    this.halfFloatSupported = canHalfFloat;

    if (!canU8) {
      this.runtimeFallbackReason = 'fbo-unsupported';
      this.composerEnabled = false;
      this.stats = {
        composerActive: false,
        ssaoActive: false,
        sunRaysActive: false,
        bloomActive: false,
        halfFloatSupported: false,
        recoveryFallbackReason: this.runtimeFallbackReason,
      };
      return;
    }

    const targetType = canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;

    const size = new THREE.Vector2();
    this.renderer.getSize(size);
    this.width = Math.max(1, Math.round(size.x || 1280));
    this.height = Math.max(1, Math.round(size.y || 720));
    this.pixelRatio = Math.max(1, this.renderer.getPixelRatio());
    const postScale = Math.max(0.5, Math.min(1, this.qualityConfig.postProcessScale ?? 1));
    const bloomScale = Math.max(0.25, Math.min(0.5, this.qualityConfig.bloomResolutionScale ?? 0.5));
    this.appliedPostScale = postScale;
    this.appliedBloomScale = bloomScale;

    const effPixelRatio = this.pixelRatio * postScale;
    const rtW = Math.max(1, Math.round(this.width * effPixelRatio));
    const rtH = Math.max(1, Math.round(this.height * effPixelRatio));

    this.depthTexture = new THREE.DepthTexture(rtW, rtH);
    this.depthTexture.type = THREE.UnsignedIntType;

    this.sceneRenderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: targetType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      depthTexture: this.depthTexture,
    });

    // Ping-pong targets are strictly color-only (no depthTexture) to prevent WebGL2 feedback loops
    this.composerBaseTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: targetType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    this.composer = new EffectComposer(this.renderer, this.composerBaseTarget);
    this.composer.setPixelRatio(effPixelRatio);
    this.composer.setSize(this.width, this.height);

    this.scenePass = new SceneDepthRenderPass(this.scene, this.camera, this.sceneRenderTarget);

    // Pass 'tUnused' as textureID so ShaderPass never overwrites tDiffuse with composer.readBuffer
    this.atmospherePass = new ShaderPass(AtmospherePostShader, 'tUnused');
    this.atmospherePass.uniforms.tDiffuse.value = this.sceneRenderTarget.texture;
    this.atmospherePass.uniforms.tDepth.value = this.depthTexture;
    this.atmospherePass.uniforms.uResolution.value.set(rtW, rtH);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(
        Math.max(1, Math.round(rtW * bloomScale * 2)),
        Math.max(1, Math.round(rtH * bloomScale * 2)),
      ),
      this.qualityConfig.bloomIntensity,
      0.38,
      1.28,
    );
    this.bloomPass.enabled = canHalfFloat && this.qualityConfig.bloomEnabled;

    this.outputPass = new OutputPass();

    this.composer.addPass(this.scenePass);
    this.composer.addPass(this.atmospherePass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    this.composerEnabled = true;
    this.applyQualityConfig(this.qualityConfig);
  }

  public setStageOverrides(overrides: PostProcessStageOverrides): void {
    this.stageOverrides = { ...overrides };
    this.applyQualityConfig(this.qualityConfig);
  }

  public clearRuntimeFallback(): void {
    this.runtimeFallbackReason = null;
    this.applyQualityConfig(this.qualityConfig);
  }

  public applyQualityConfig(config: AtmosphereQualityConfig): void {
    this.qualityConfig = config;
    const wantComposer = this.wantsComposer(config);

    if (wantComposer && !this.composer) {
      this.initComposerIfSupported();
      return;
    }

    this.composerEnabled = wantComposer && Boolean(this.composer);
    const ssaoOn = (this.stageOverrides.ssao ?? config.ssaoEnabled) && this.composerEnabled;
    const sunRaysOn = (this.stageOverrides.sunRays ?? config.sunRaysEnabled) && this.composerEnabled;
    const bloomOn =
      (this.stageOverrides.bloom ?? config.bloomEnabled) &&
      this.composerEnabled &&
      this.halfFloatSupported;

    if (this.atmospherePass && this.sceneRenderTarget) {
      this.atmospherePass.uniforms.tDiffuse.value = this.sceneRenderTarget.texture;
      this.atmospherePass.uniforms.tDepth.value = this.depthTexture;
      this.atmospherePass.uniforms.uSsaoEnabled.value = ssaoOn ? 1 : 0;
      this.atmospherePass.uniforms.uSsaoIntensity.value = config.ssaoIntensity;
      this.atmospherePass.uniforms.uSsaoTaps.value = Math.max(4, Math.min(8, config.ssaoTaps ?? 8));
      this.atmospherePass.uniforms.uSunRaysEnabled.value = sunRaysOn ? 1 : 0;
      this.atmospherePass.uniforms.uSunRaySteps.value = Math.max(5, Math.min(10, config.sunRaySteps ?? 10));
    }
    if (this.bloomPass) {
      this.bloomPass.enabled = bloomOn;
      this.bloomPass.strength = config.bloomIntensity;
    }
    if (this.outputPass) {
      this.outputPass.enabled = this.stageOverrides.toneMappingOutputPass ?? true;
    }

    const nextPostScale = Math.max(0.5, Math.min(1, config.postProcessScale ?? 1));
    const nextBloomScale = Math.max(0.25, Math.min(0.5, config.bloomResolutionScale ?? 0.5));
    if (
      this.composer &&
      (Math.abs(nextPostScale - this.appliedPostScale) > 0.01 ||
        Math.abs(nextBloomScale - this.appliedBloomScale) > 0.01)
    ) {
      this.setSize(this.width, this.height, this.pixelRatio);
    }

    this.stats = {
      composerActive: this.composerEnabled,
      ssaoActive: ssaoOn,
      sunRaysActive: sunRaysOn,
      bloomActive: bloomOn,
      halfFloatSupported: this.halfFloatSupported,
      recoveryFallbackReason: this.runtimeFallbackReason,
    };
  }

  public setSize(width: number, height: number, pixelRatio: number): void {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.pixelRatio = Math.max(1, pixelRatio);
    if (!this.composer) return;

    const postScale = Math.max(0.5, Math.min(1, this.qualityConfig.postProcessScale ?? 1));
    const bloomScale = Math.max(0.25, Math.min(0.5, this.qualityConfig.bloomResolutionScale ?? 0.5));
    this.appliedPostScale = postScale;
    this.appliedBloomScale = bloomScale;

    const effPixelRatio = this.pixelRatio * postScale;
    const rtW = Math.max(1, Math.round(this.width * effPixelRatio));
    const rtH = Math.max(1, Math.round(this.height * effPixelRatio));

    if (this.sceneRenderTarget) {
      this.sceneRenderTarget.setSize(rtW, rtH);
    }

    this.composer.setPixelRatio(effPixelRatio);
    this.composer.setSize(this.width, this.height);
    if (this.atmospherePass && this.sceneRenderTarget) {
      this.atmospherePass.uniforms.uResolution.value.set(rtW, rtH);
      this.atmospherePass.uniforms.tDiffuse.value = this.sceneRenderTarget.texture;
      this.atmospherePass.uniforms.tDepth.value = this.depthTexture;
    }
    if (this.bloomPass) {
      this.bloomPass.setSize(
        Math.max(1, Math.round(rtW * bloomScale * 2)),
        Math.max(1, Math.round(rtH * bloomScale * 2)),
      );
    }
  }

  public update(atmosphere: AtmosphereFrameOutput): void {
    if (this.bloomPass) {
      const wb = Math.max(0, Math.min(1, atmosphere.workbenchBlend ?? 0));
      this.bloomPass.strength = this.qualityConfig.bloomIntensity * (1 - wb * 0.85);
    }
    if (!this.composerEnabled || !this.atmospherePass) return;

    const uniforms = this.atmospherePass.uniforms;
    uniforms.uCameraNear.value = this.camera.near;
    uniforms.uCameraFar.value = this.camera.far;

    const sunRaysActive =
      (this.stageOverrides.sunRays ?? this.qualityConfig.sunRaysEnabled) &&
      !atmosphere.isUnderwater;

    if (sunRaysActive) {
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
    if (this.renderer.info) {
      this.renderer.info.reset();
    }
    if (this.composerEnabled && this.composer) {
      try {
        this.composer.render(dt);
        return;
      } catch (err) {
        this.runtimeFallbackReason =
          err instanceof Error ? `composer-error:${err.message}` : 'composer-error';
        this.composerEnabled = false;
        this.stats = {
          composerActive: false,
          ssaoActive: false,
          sunRaysActive: false,
          bloomActive: false,
          halfFloatSupported: this.halfFloatSupported,
          recoveryFallbackReason: this.runtimeFallbackReason,
        };
      }
    }
    if (typeof this.renderer.setRenderTarget === 'function') {
      this.renderer.setRenderTarget(null);
    }
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    if (this.renderer.info) {
      this.renderer.info.autoReset = true;
    }
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    if (this.scenePass) {
      this.scenePass.dispose();
      this.scenePass = null;
    }
    if (this.sceneRenderTarget) {
      this.sceneRenderTarget.dispose();
      this.sceneRenderTarget = null;
    }
    if (this.composerBaseTarget) {
      this.composerBaseTarget.dispose();
      this.composerBaseTarget = null;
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
    this.composerEnabled = false;
  }
}
