import * as THREE from 'three';
import { EraId, SiteId, ViewMode } from '../types/game';
import { MaterialLibrary } from '../assets/MaterialLibrary';

interface EnvironmentPalette {
  topColor: number;
  horizonColor: number;
  sunColor: number;
  sunDir: [number, number, number];
  fogColor: number;
  fogDensity: number;
  keyColor: number;
  keyIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  rimColor: number;
  rimIntensity: number;
  accentColor: number;
  accentIntensity: number;
  cosmicMix: number;
}

const SITE_PALETTES: Record<SiteId, EnvironmentPalette> = {
  alley: {
    topColor: 0x3b82f6,
    horizonColor: 0xfde68a,
    sunColor: 0xfff3d1,
    sunDir: [0.52, 0.55, 0.64],
    fogColor: 0xbad6f2,
    fogDensity: 0.011,
    keyColor: 0xfff5e0,
    keyIntensity: 2.30,
    hemiSky: 0x93c5fd,
    hemiGround: 0x7c5c46,
    hemiIntensity: 0.68,
    rimColor: 0xffb36b,
    rimIntensity: 1.05,
    accentColor: 0xffb74d,
    accentIntensity: 1.1,
    cosmicMix: 0.0,
  },
  station: {
    topColor: 0x2563eb,
    horizonColor: 0xdbeafe,
    sunColor: 0xffffff,
    sunDir: [0.45, 0.72, 0.52],
    fogColor: 0xc5def6,
    fogDensity: 0.01,
    keyColor: 0xfffaf0,
    keyIntensity: 2.38,
    hemiSky: 0xbfdbfe,
    hemiGround: 0x64748b,
    hemiIntensity: 0.68,
    rimColor: 0x38bdf8,
    rimIntensity: 1.08,
    accentColor: 0x38bdf8,
    accentIntensity: 1.2,
    cosmicMix: 0.0,
  },
  arcade: {
    topColor: 0x4338ca,
    horizonColor: 0xfdba74,
    sunColor: 0xffedd5,
    sunDir: [0.6, 0.42, 0.66],
    fogColor: 0x9c89b8,
    fogDensity: 0.012,
    keyColor: 0xffdfb8,
    keyIntensity: 2.18,
    hemiSky: 0xa5b4fc,
    hemiGround: 0x7c4a2d,
    hemiIntensity: 0.68,
    rimColor: 0xf97316,
    rimIntensity: 1.18,
    accentColor: 0xff9f43,
    accentIntensity: 1.5,
    cosmicMix: 0.08,
  },
  office: {
    topColor: 0x1d4ed8,
    horizonColor: 0xe2e8f0,
    sunColor: 0xf8fafc,
    sunDir: [-0.45, 0.7, 0.55],
    fogColor: 0xcbd5e1,
    fogDensity: 0.01,
    keyColor: 0xffffff,
    keyIntensity: 2.42,
    hemiSky: 0xcbd5e1,
    hemiGround: 0x475569,
    hemiIntensity: 0.68,
    rimColor: 0xfbbf24,
    rimIntensity: 1.05,
    accentColor: 0xf59e0b,
    accentIntensity: 1.1,
    cosmicMix: 0.05,
  },
  bayfront: {
    topColor: 0x0f172a,
    horizonColor: 0x0e7490,
    sunColor: 0x67e8f9,
    sunDir: [0.4, 0.48, -0.75],
    fogColor: 0x134e6f,
    fogDensity: 0.012,
    keyColor: 0xdbeafe,
    keyIntensity: 2.15,
    hemiSky: 0x38bdf8,
    hemiGround: 0x1e293b,
    hemiIntensity: 0.68,
    rimColor: 0x2dd4bf,
    rimIntensity: 1.35,
    accentColor: 0x22d3ee,
    accentIntensity: 1.65,
    cosmicMix: 0.35,
  },
  skyport: {
    topColor: 0x091540,
    horizonColor: 0x60a5fa,
    sunColor: 0xfef9c3,
    sunDir: [0.65, 0.5, 0.55],
    fogColor: 0x3b82f6,
    fogDensity: 0.0085,
    keyColor: 0xfffbeb,
    keyIntensity: 2.52,
    hemiSky: 0x93c5fd,
    hemiGround: 0x1e3a8a,
    hemiIntensity: 0.70,
    rimColor: 0x38bdf8,
    rimIntensity: 1.30,
    accentColor: 0x60a5fa,
    accentIntensity: 1.4,
    cosmicMix: 0.45,
  },
  lunar: {
    topColor: 0x040312,
    horizonColor: 0x1e1b4b,
    sunColor: 0xe0e7ff,
    sunDir: [0.62, 0.58, 0.52],
    fogColor: 0x0f172a,
    fogDensity: 0.007,
    keyColor: 0xeef2ff,
    keyIntensity: 2.48,
    hemiSky: 0x6366f1,
    hemiGround: 0x1e293b,
    hemiIntensity: 0.62,
    rimColor: 0x818cf8,
    rimIntensity: 1.40,
    accentColor: 0xa5b4fc,
    accentIntensity: 1.5,
    cosmicMix: 0.92,
  },
  nexus: {
    topColor: 0x070216,
    horizonColor: 0x3b0764,
    sunColor: 0xf0abfc,
    sunDir: [0.45, 0.65, 0.6],
    fogColor: 0x1b0d38,
    fogDensity: 0.008,
    keyColor: 0xfaf5ff,
    keyIntensity: 2.40,
    hemiSky: 0xc084fc,
    hemiGround: 0x1e1b4b,
    hemiIntensity: 0.66,
    rimColor: 0xfde047,
    rimIntensity: 1.50,
    accentColor: 0xc084fc,
    accentIntensity: 1.9,
    cosmicMix: 1.0,
  },
};

export class LightingRig {
  readonly root = new THREE.Group();
  readonly keyLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly rimLight: THREE.DirectionalLight;
  readonly accentLight: THREE.PointLight;
  readonly skyDome: THREE.Mesh;

  private readonly skyUniforms: {
    uTop: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uFogColor: { value: THREE.Color };
    uCosmicMix: { value: number };
    uFeverMix: { value: number };
    uTexDay: { value: THREE.Texture | null };
    uTexCosmic: { value: THREE.Texture | null };
  };

  private readonly fog: THREE.FogExp2;
  private readonly targetTop = new THREE.Color();
  private readonly targetHorizon = new THREE.Color();
  private readonly targetSun = new THREE.Color();
  private readonly targetFog = new THREE.Color();
  private readonly targetKey = new THREE.Color();
  private readonly targetHemiSky = new THREE.Color();
  private readonly targetHemiGround = new THREE.Color();
  private readonly targetRim = new THREE.Color();
  private readonly targetAccent = new THREE.Color();
  private readonly targetSunDir = new THREE.Vector3();
  private initialized = false;
  private snapNext = true;
  private lastSiteId: SiteId | null = null;
  private lastEra: EraId | null = null;
  private lastViewMode: ViewMode | null = null;

  constructor(materials: MaterialLibrary) {
    this.root.name = 'LightingRig';

    this.hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x6b4f3a, 0.68);
    this.root.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff5e0, 2.15);
    this.keyLight.position.set(5.8, 8.8, 6.2);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 1.0;
    this.keyLight.shadow.camera.far = 26;
    this.keyLight.shadow.camera.left = -7.2;
    this.keyLight.shadow.camera.right = 7.2;
    this.keyLight.shadow.camera.top = 7.2;
    this.keyLight.shadow.camera.bottom = -7.2;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.024;
    this.root.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0xffb36b, 1.05);
    this.rimLight.position.set(-5.0, 5.2, -6.5);
    this.root.add(this.rimLight);

    this.accentLight = new THREE.PointLight(0xffb74d, 1.1, 8.5, 1.5);
    this.accentLight.position.set(0.35, 2.35, 1.4);
    this.root.add(this.accentLight);

    this.fog = new THREE.FogExp2(0xbad6f2, 0.011);

    this.skyUniforms = {
      uTop: { value: new THREE.Color(0x3b82f6) },
      uHorizon: { value: new THREE.Color(0xfde68a) },
      uSunColor: { value: new THREE.Color(0xfff3d1) },
      uSunDir: { value: new THREE.Vector3(0.52, 0.55, 0.64).normalize() },
      uFogColor: { value: new THREE.Color(0xbad6f2) },
      uCosmicMix: { value: 0 },
      uFeverMix: { value: 0 },
      uTexDay: { value: materials.textures.skyDayTex },
      uTexCosmic: { value: materials.textures.skyCosmicTex },
    };

    const skyGeo = new THREE.SphereGeometry(140, 28, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
      uniforms: this.skyUniforms,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vDir;
        uniform vec3 uTop;
        uniform vec3 uHorizon;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform vec3 uFogColor;
        uniform float uCosmicMix;
        uniform float uFeverMix;
        uniform sampler2D uTexDay;
        uniform sampler2D uTexCosmic;

        void main() {
          vec3 dir = normalize(vDir);
          float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
          float up = smoothstep(0.45, 0.92, h);
          vec3 grad = mix(uHorizon, uTop, pow(clamp(dir.y * 0.95 + 0.15, 0.0, 1.0), 0.72));

          float ang = atan(dir.z, dir.x);
          float f = fract(ang / 6.2831853);
          float u = 1.0 - abs(2.0 * f - 1.0);
          float v = clamp(dir.y * 0.58 + 0.52, 0.48, 0.98);

          vec3 daySample = texture2D(uTexDay, vec2(u, v)).rgb;
          vec3 cosmicSample = texture2D(uTexCosmic, vec2(u, v)).rgb * 1.45;
          vec3 texCol = mix(daySample, cosmicSample, uCosmicMix);

          vec3 col = mix(grad, texCol, smoothstep(-0.02, 0.38, dir.y) * 0.78);

          float sunDot = clamp(dot(dir, normalize(uSunDir)), 0.0, 1.0);
          float sunMask = smoothstep(-0.04, 0.10, dir.y);
          col += uSunColor * (pow(sunDot, 420.0) * 0.85 + pow(sunDot, 7.0) * 0.22) * sunMask;

          // Fever chilled cyan aura band
          vec3 feverTint = vec3(0.18, 0.82, 0.96);
          col = mix(col, mix(col, feverTint, 0.22 + 0.18 * (1.0 - up)), uFeverMix);

          // Blend cleanly into grounded fog below horizon (eliminates yellow void)
          float belowHorizon = smoothstep(0.02, -0.14, dir.y);
          col = mix(col, uFogColor * 0.82, belowHorizon);

          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });

    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.skyDome.name = 'SkyDome';
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -10;
    this.root.add(this.skyDome);
  }

  public snapNextEnvironment(): void {
    this.snapNext = true;
  }

  setMobileQuality(isMobile: boolean): void {
    const size = isMobile ? 1024 : 2048;
    if (this.keyLight.shadow.mapSize.x !== size) {
      this.keyLight.shadow.mapSize.set(size, size);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }
  }

  applyEnvironment(
    siteId: SiteId,
    era: EraId,
    feverActive: boolean,
    viewMode: ViewMode,
    scene: THREE.Scene,
    dt: number,
  ): void {
    const pal = SITE_PALETTES[siteId] ?? SITE_PALETTES.alley;
    const eraCosmicBoost = era >= 5 ? 0.28 : era === 4 ? 0.12 : 0;

    this.targetTop.setHex(pal.topColor);
    this.targetHorizon.setHex(pal.horizonColor);
    this.targetSun.setHex(pal.sunColor);
    this.targetFog.setHex(pal.fogColor);
    this.targetKey.setHex(pal.keyColor);
    this.targetHemiSky.setHex(pal.hemiSky);
    this.targetHemiGround.setHex(pal.hemiGround);
    this.targetRim.setHex(pal.rimColor);
    this.targetAccent.setHex(pal.accentColor);
    this.targetSunDir.set(pal.sunDir[0], pal.sunDir[1], pal.sunDir[2]).normalize();

    let targetFogDensity = pal.fogDensity;
    let targetCosmic = Math.min(1, pal.cosmicMix + eraCosmicBoost);
    let targetAccentIntensity = pal.accentIntensity;
    let targetKeyIntensity = pal.keyIntensity;

    if (viewMode === 'map') {
      targetCosmic = Math.max(targetCosmic, 0.55);
      targetFogDensity = 0.008;
      this.targetTop.lerp(new THREE.Color(0x0b1228), 0.65);
      this.targetHorizon.lerp(new THREE.Color(0x0c162b), 0.75);
      this.targetFog.lerp(new THREE.Color(0x0c162b), 0.85);
      this.keyLight.shadow.camera.left = -10;
      this.keyLight.shadow.camera.right = 10;
      this.keyLight.shadow.camera.top = 10;
      this.keyLight.shadow.camera.bottom = -10;
      this.keyLight.shadow.camera.updateProjectionMatrix();
    } else {
      if (this.keyLight.shadow.camera.right !== 7.2) {
        this.keyLight.shadow.camera.left = -7.2;
        this.keyLight.shadow.camera.right = 7.2;
        this.keyLight.shadow.camera.top = 7.2;
        this.keyLight.shadow.camera.bottom = -7.2;
        this.keyLight.shadow.camera.updateProjectionMatrix();
      }
    }

    if (feverActive) {
      this.targetAccent.setHex(0x22d3ee);
      this.targetRim.setHex(0x67e8f9);
      targetAccentIntensity = 2.6;
      targetKeyIntensity += 0.25;
    }

    const contextChanged =
      siteId !== this.lastSiteId || era !== this.lastEra || viewMode !== this.lastViewMode;
    const shouldSnap = this.snapNext || !this.initialized || (dt <= 0 && contextChanged);
    const alpha = shouldSnap ? 1 : 1 - Math.exp(-4.2 * Math.min(Math.max(dt, 0), 0.1));
    this.snapNext = false;
    this.initialized = true;
    this.lastSiteId = siteId;
    this.lastEra = era;
    this.lastViewMode = viewMode;

    this.skyUniforms.uTop.value.lerp(this.targetTop, alpha);
    this.skyUniforms.uHorizon.value.lerp(this.targetHorizon, alpha);
    this.skyUniforms.uSunColor.value.lerp(this.targetSun, alpha);
    this.skyUniforms.uSunDir.value.lerp(this.targetSunDir, alpha).normalize();
    this.skyUniforms.uFogColor.value.lerp(this.targetFog, alpha);
    this.skyUniforms.uCosmicMix.value +=
      (targetCosmic - this.skyUniforms.uCosmicMix.value) * alpha;
    this.skyUniforms.uFeverMix.value +=
      ((feverActive ? 1 : 0) - this.skyUniforms.uFeverMix.value) * alpha;

    this.fog.color.lerp(this.targetFog, alpha);
    this.fog.density += (targetFogDensity - this.fog.density) * alpha;
    scene.fog = this.fog;

    this.keyLight.color.lerp(this.targetKey, alpha);
    this.keyLight.intensity += (targetKeyIntensity - this.keyLight.intensity) * alpha;
    this.keyLight.position.lerp(
      this.targetSunDir.clone().multiplyScalar(11.5),
      alpha,
    );

    this.hemiLight.color.lerp(this.targetHemiSky, alpha);
    this.hemiLight.groundColor.lerp(this.targetHemiGround, alpha);
    this.hemiLight.intensity += (pal.hemiIntensity - this.hemiLight.intensity) * alpha;

    this.rimLight.color.lerp(this.targetRim, alpha);
    this.rimLight.intensity += (pal.rimIntensity - this.rimLight.intensity) * alpha;

    this.accentLight.color.lerp(this.targetAccent, alpha);
    this.accentLight.intensity += (targetAccentIntensity - this.accentLight.intensity) * alpha;
  }

  dispose(): void {
    this.skyDome.geometry.dispose();
    (this.skyDome.material as THREE.Material).dispose();
    this.keyLight.shadow.map?.dispose();
  }
}
