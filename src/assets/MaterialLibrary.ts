import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChassisTier, DrinkVessel } from '../types/game';
import {
  createProceduralTextures,
  ProceduralTextureBundle,
  updateLedDisplayTexture,
  upgradeCanvasTextureFromUrl,
} from './ProceduralTextures';

function createVesselGeometry(vessel: DrinkVessel): THREE.BufferGeometry {
  if (vessel === 'crystal_flask') {
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.032, 0.0),
      new THREE.Vector2(0.034, 0.015),
      new THREE.Vector2(0.036, 0.095),
      new THREE.Vector2(0.024, 0.128),
      new THREE.Vector2(0.015, 0.145),
      new THREE.Vector2(0.018, 0.162),
      new THREE.Vector2(0.0, 0.165),
    ];
    const geo = new THREE.LatheGeometry(pts, 6);
    geo.computeVertexNormals();
    return geo;
  }

  if (vessel === 'pet_bottle') {
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.03, 0.0),
      new THREE.Vector2(0.033, 0.014),
      new THREE.Vector2(0.032, 0.056),
      new THREE.Vector2(0.028, 0.072),
      new THREE.Vector2(0.033, 0.096),
      new THREE.Vector2(0.03, 0.124),
      new THREE.Vector2(0.016, 0.146),
      new THREE.Vector2(0.014, 0.156),
      new THREE.Vector2(0.016, 0.168),
      new THREE.Vector2(0.0, 0.168),
    ];
    const geo = new THREE.LatheGeometry(pts, 14);
    geo.computeVertexNormals();
    return geo;
  }

  const height = vessel === 'short_can' ? 0.104 : 0.146;
  const r = vessel === 'short_can' ? 0.032 : 0.0305;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(r * 0.85, 0.0),
    new THREE.Vector2(r, 0.008),
    new THREE.Vector2(r, height - 0.018),
    new THREE.Vector2(r * 0.84, height - 0.005),
    new THREE.Vector2(r * 0.86, height),
    new THREE.Vector2(0.0, height),
  ];
  const geo = new THREE.LatheGeometry(pts, 14);
  geo.computeVertexNormals();
  return geo;
}

function createCoinGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.022, 0.022, 0.0055, 12);
  geo.rotateX(Math.PI * 0.5);
  return geo;
}

export class MaterialLibrary {
  readonly textures: ProceduralTextureBundle;

  // Chassis & Hardware Materials
  readonly bodyPrimary: THREE.MeshPhysicalMaterial;
  readonly bodyRetro: THREE.MeshPhysicalMaterial;
  readonly bodySmart: THREE.MeshPhysicalMaterial;
  readonly bodyTwin: THREE.MeshPhysicalMaterial;
  readonly bodyCyber: THREE.MeshPhysicalMaterial;
  readonly bodyCosmic: THREE.MeshPhysicalMaterial;
  readonly bodySecondary: THREE.MeshPhysicalMaterial;
  readonly cryoNavyMat: THREE.MeshPhysicalMaterial;
  readonly displayBackMat: THREE.MeshStandardMaterial;
  readonly interiorDark: THREE.MeshStandardMaterial;
  readonly trimChrome: THREE.MeshStandardMaterial;
  readonly darkRubber: THREE.MeshStandardMaterial;
  readonly glassClear: THREE.MeshPhysicalMaterial;
  readonly hopperGlassMat: THREE.MeshPhysicalMaterial;
  readonly chuteFlap: THREE.MeshPhysicalMaterial;

  // Signal / Emissive / Metal Accents
  readonly emissiveWarm: THREE.MeshStandardMaterial;
  readonly emissiveCyan: THREE.MeshStandardMaterial;
  readonly emissiveViolet: THREE.MeshStandardMaterial;
  readonly emissiveGreen: THREE.MeshStandardMaterial;
  readonly emissiveRed: THREE.MeshStandardMaterial;
  readonly goldAccent: THREE.MeshStandardMaterial;
  readonly buttonHousingMat: THREE.MeshStandardMaterial;
  readonly buttonLensMat: THREE.MeshStandardMaterial;

  // World & Environment Materials
  readonly asphalt: THREE.MeshStandardMaterial;
  readonly sidewalk: THREE.MeshStandardMaterial;
  readonly plinthDark: THREE.MeshStandardMaterial;
  readonly dioramaWood: THREE.MeshStandardMaterial;
  readonly dioramaConcrete: THREE.MeshStandardMaterial;
  readonly dioramaFoliage: THREE.MeshStandardMaterial;
  readonly dioramaWindowGlow: THREE.MeshStandardMaterial;
  readonly contactShadow: THREE.MeshBasicMaterial;
  readonly blueprintMat: THREE.MeshStandardMaterial;

  // Textured Decal Materials
  readonly posterMat: THREE.MeshStandardMaterial;
  readonly plaqueMat: THREE.MeshStandardMaterial;
  readonly signboardMat: THREE.MeshStandardMaterial;
  readonly canopyMat: THREE.MeshStandardMaterial;
  readonly canopyFutureMat: THREE.MeshStandardMaterial;
  readonly priceTagMat: THREE.MeshStandardMaterial;
  readonly icReaderMat: THREE.MeshStandardMaterial;
  readonly ledDisplayMat: THREE.MeshStandardMaterial;
  readonly tempColdMat: THREE.MeshStandardMaterial;
  readonly tempHotMat: THREE.MeshStandardMaterial;
  readonly tempCosmicMat: THREE.MeshStandardMaterial;
  readonly tempAtlasMat: THREE.MeshStandardMaterial;
  readonly roadMarkingMat: THREE.MeshStandardMaterial;
  readonly facadeAtlasMat: THREE.MeshStandardMaterial;

  // Instanced Drink & Character Materials
  readonly drinkAtlasInstancedMat: THREE.MeshStandardMaterial;
  readonly drinkAtlasSingleMat: THREE.MeshStandardMaterial;
  readonly pedClothInstancedMat: THREE.MeshStandardMaterial;
  readonly pedSkinInstancedMat: THREE.MeshStandardMaterial;
  readonly pedDarkInstancedMat: THREE.MeshStandardMaterial;

  // Shared Geometries
  readonly vesselGeometries: Record<DrinkVessel, THREE.BufferGeometry>;
  readonly coinGeometry: THREE.BufferGeometry;

  private envMap: THREE.Texture | null = null;
  private generatedLoaded = false;
  private readonly allMaterials: THREE.Material[] = [];

  constructor(renderer?: THREE.WebGLRenderer) {
    this.textures = createProceduralTextures();

    const track = <T extends THREE.Material>(mat: T): T => {
      this.allMaterials.push(mat);
      return mat;
    };

    this.bodyRetro = track(
      new THREE.MeshPhysicalMaterial({
        color: 0xc81e1e,
        metalness: 0.08,
        roughness: 0.34,
        clearcoat: 0.92,
        clearcoatRoughness: 0.14,
        envMapIntensity: 1.05,
      }),
    );
    this.bodyPrimary = this.bodyRetro;

    this.bodySmart = track(
      new THREE.MeshPhysicalMaterial({
        color: 0xf1f5f9,
        metalness: 0.15,
        roughness: 0.24,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.15,
      }),
    );

    this.bodyTwin = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x1d4ed8,
        metalness: 0.28,
        roughness: 0.28,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.2,
      }),
    );

    this.bodyCyber = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x111827,
        metalness: 0.65,
        roughness: 0.26,
        clearcoat: 0.95,
        clearcoatRoughness: 0.1,
        envMapIntensity: 1.35,
      }),
    );

    this.bodyCosmic = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x311068,
        metalness: 0.4,
        roughness: 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        iridescence: 0.85,
        iridescenceIOR: 1.45,
        envMapIntensity: 1.45,
      }),
    );

    this.bodySecondary = track(
      new THREE.MeshPhysicalMaterial({
        color: 0xf3efe6,
        metalness: 0.04,
        roughness: 0.34,
        clearcoat: 0.6,
        clearcoatRoughness: 0.2,
        envMapIntensity: 0.9,
      }),
    );

    this.cryoNavyMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x0f1a36,
        metalness: 0.58,
        roughness: 0.26,
        clearcoat: 0.9,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.3,
      }),
    );

    this.displayBackMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.textures.displayBackTex,
        emissiveMap: this.textures.displayBackTex,
        emissive: 0xfff8eb,
        emissiveIntensity: 0.28,
        metalness: 0.14,
        roughness: 0.36,
        envMapIntensity: 0.9,
      }),
    );

    this.interiorDark = track(
      new THREE.MeshStandardMaterial({
        color: 0x192334,
        metalness: 0.55,
        roughness: 0.52,
        envMapIntensity: 0.8,
      }),
    );

    this.trimChrome = track(
      new THREE.MeshStandardMaterial({
        color: 0xd0d7e2,
        metalness: 0.92,
        roughness: 0.22,
        envMapIntensity: 1.25,
      }),
    );

    this.darkRubber = track(
      new THREE.MeshStandardMaterial({
        color: 0x14171f,
        metalness: 0.0,
        roughness: 0.92,
        envMapIntensity: 0.3,
      }),
    );

    this.glassClear = track(
      new THREE.MeshPhysicalMaterial({
        color: 0xd2ecff,
        metalness: 0.0,
        roughness: 0.06,
        transparent: true,
        opacity: 0.23,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.5,
        depthWrite: false,
      }),
    );

    this.hopperGlassMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0xbef5ff,
        map: this.textures.hopperGlassTex,
        emissiveMap: this.textures.hopperGlassTex,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.42,
        metalness: 0.05,
        roughness: 0.08,
        transparent: true,
        opacity: 0.92,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        envMapIntensity: 1.4,
        depthWrite: false,
      }),
    );

    this.chuteFlap = track(
      new THREE.MeshPhysicalMaterial({
        color: 0xa5d8ff,
        metalness: 0.0,
        roughness: 0.14,
        transparent: true,
        opacity: 0.44,
        clearcoat: 0.9,
        envMapIntensity: 1.2,
      }),
    );

    this.emissiveWarm = track(
      new THREE.MeshStandardMaterial({
        color: 0x261505,
        emissive: 0xffb74d,
        emissiveIntensity: 1.75,
        roughness: 0.35,
        metalness: 0.0,
      }),
    );

    this.emissiveCyan = track(
      new THREE.MeshStandardMaterial({
        color: 0x071a22,
        emissive: 0x22d3ee,
        emissiveIntensity: 1.85,
        roughness: 0.3,
        metalness: 0.1,
      }),
    );

    this.emissiveViolet = track(
      new THREE.MeshStandardMaterial({
        color: 0x18092b,
        emissive: 0xa855f7,
        emissiveIntensity: 2.0,
        roughness: 0.25,
        metalness: 0.15,
      }),
    );

    this.emissiveGreen = track(
      new THREE.MeshStandardMaterial({
        color: 0x051b11,
        emissive: 0x22c55e,
        emissiveIntensity: 1.55,
        roughness: 0.35,
      }),
    );

    this.emissiveRed = track(
      new THREE.MeshStandardMaterial({
        color: 0x24070a,
        emissive: 0xef4444,
        emissiveIntensity: 1.6,
        roughness: 0.35,
      }),
    );

    this.goldAccent = track(
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        metalness: 0.94,
        roughness: 0.2,
        emissive: 0x451a03,
        emissiveIntensity: 0.25,
        envMapIntensity: 1.3,
      }),
    );

    this.buttonHousingMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.3,
        roughness: 0.45,
      }),
    );

    this.buttonLensMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: 0.65,
        roughness: 0.2,
        metalness: 0.05,
      }),
    );

    this.asphalt = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.asphaltTex,
        roughness: 0.88,
        metalness: 0.04,
        envMapIntensity: 0.35,
      }),
    );

    this.sidewalk = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.sidewalkTex,
        roughness: 0.78,
        metalness: 0.02,
        envMapIntensity: 0.4,
      }),
    );

    this.plinthDark = track(
      new THREE.MeshStandardMaterial({
        color: 0x182131,
        roughness: 0.62,
        metalness: 0.25,
        envMapIntensity: 0.6,
      }),
    );

    this.dioramaWood = track(
      new THREE.MeshStandardMaterial({
        color: 0x854d27,
        roughness: 0.76,
        metalness: 0.0,
        envMapIntensity: 0.4,
      }),
    );

    this.dioramaConcrete = track(
      new THREE.MeshStandardMaterial({
        color: 0x9ca3af,
        roughness: 0.86,
        metalness: 0.02,
        envMapIntensity: 0.4,
      }),
    );

    this.dioramaFoliage = track(
      new THREE.MeshStandardMaterial({
        color: 0x2e854d,
        roughness: 0.72,
        metalness: 0.0,
        envMapIntensity: 0.45,
      }),
    );

    this.dioramaWindowGlow = track(
      new THREE.MeshStandardMaterial({
        color: 0x2a1f10,
        emissive: 0xffd28a,
        emissiveIntensity: 1.35,
        roughness: 0.35,
      }),
    );

    this.contactShadow = track(
      new THREE.MeshBasicMaterial({
        map: this.textures.contactShadowTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );

    this.blueprintMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.28,
        transparent: true,
        opacity: 0.46,
        roughness: 0.4,
        metalness: 0.2,
      }),
    );

    this.posterMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.posterTex,
        roughness: 0.42,
        metalness: 0.02,
      }),
    );

    this.plaqueMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.plaqueTex,
        metalness: 0.82,
        roughness: 0.25,
        envMapIntensity: 1.25,
      }),
    );

    this.signboardMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.signboardTex,
        emissiveMap: this.textures.signboardTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.85,
        roughness: 0.25,
      }),
    );

    this.canopyMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.canopyTex,
        emissiveMap: this.textures.canopyTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.9,
        roughness: 0.25,
      }),
    );

    this.canopyFutureMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.canopyFutureTex,
        emissiveMap: this.textures.canopyFutureTex,
        emissive: 0xffffff,
        emissiveIntensity: 1.05,
        roughness: 0.22,
      }),
    );

    this.priceTagMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.priceTagTex,
        emissiveMap: this.textures.priceTagTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.16,
        roughness: 0.32,
        metalness: 0.1,
      }),
    );

    this.icReaderMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.icReaderTex,
        emissiveMap: this.textures.icReaderTex,
        emissive: 0x67e8f9,
        emissiveIntensity: 0.55,
        roughness: 0.28,
        metalness: 0.25,
      }),
    );

    this.ledDisplayMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.ledDisplayTex,
        emissiveMap: this.textures.ledDisplayTex,
        emissive: 0xffffff,
        emissiveIntensity: 1.15,
        roughness: 0.2,
      }),
    );

    this.tempColdMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.tempColdTex,
        emissiveMap: this.textures.tempColdTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.45,
        roughness: 0.25,
      }),
    );

    this.tempHotMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.tempHotTex,
        emissiveMap: this.textures.tempHotTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.45,
        roughness: 0.25,
      }),
    );

    this.tempCosmicMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.tempCosmicTex,
        emissiveMap: this.textures.tempCosmicTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.65,
        roughness: 0.2,
      }),
    );

    this.tempAtlasMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.tempAtlasTex,
        emissiveMap: this.textures.tempAtlasTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.55,
        roughness: 0.24,
      }),
    );

    this.roadMarkingMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.roadMarkingTex,
        transparent: true,
        roughness: 0.85,
        metalness: 0.0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );

    this.facadeAtlasMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.facadeAtlasTex,
        emissiveMap: this.textures.facadeAtlasTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.35,
        roughness: 0.45,
      }),
    );

    this.drinkAtlasInstancedMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.drinkLabelAtlas,
        roughness: 0.26,
        metalness: 0.35,
        envMapIntensity: 1.05,
      }),
    );
    this.drinkAtlasInstancedMat.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'attribute vec2 aAtlasCell;\n' +
        shader.vertexShader.replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
          #ifdef USE_MAP
            #ifdef USE_INSTANCING
              vMapUv = vMapUv * vec2(0.242, 0.242) + vec2(aAtlasCell.x * 0.25 + 0.004, 1.0 - (aAtlasCell.y + 1.0) * 0.25 + 0.004);
            #endif
          #endif`,
        );
    };
    this.drinkAtlasInstancedMat.customProgramCacheKey = () => 'drink-atlas-4x4-instanced';

    this.drinkAtlasSingleMat = track(
      new THREE.MeshStandardMaterial({
        map: this.textures.drinkLabelAtlas,
        roughness: 0.26,
        metalness: 0.35,
        envMapIntensity: 1.05,
      }),
    );

    this.pedClothInstancedMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.78,
        metalness: 0.02,
        envMapIntensity: 0.45,
      }),
    );

    this.pedSkinInstancedMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xffdfc4,
        roughness: 0.72,
        metalness: 0.0,
        envMapIntensity: 0.4,
      }),
    );

    this.pedDarkInstancedMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.65,
        metalness: 0.1,
        envMapIntensity: 0.5,
      }),
    );

    this.vesselGeometries = {
      short_can: createVesselGeometry('short_can'),
      tall_can: createVesselGeometry('tall_can'),
      pet_bottle: createVesselGeometry('pet_bottle'),
      crystal_flask: createVesselGeometry('crystal_flask'),
    };
    this.coinGeometry = createCoinGeometry();

    if (renderer) {
      this.initEnvironment(renderer);
    }
  }

  getBodyMaterialForTier(tier: ChassisTier): THREE.MeshPhysicalMaterial {
    switch (tier) {
      case 'smart':
        return this.bodySmart;
      case 'twin':
        return this.bodyTwin;
      case 'cyber':
        return this.bodyCyber;
      case 'cosmic':
        return this.bodyCosmic;
      case 'retro':
      default:
        return this.bodyRetro;
    }
  }

  initEnvironment(renderer: THREE.WebGLRenderer, scene?: THREE.Scene): THREE.Texture {
    if (!this.envMap) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      this.envMap = pmrem.fromScene(room, 0.04).texture;
      room.dispose();
      pmrem.dispose();
    }
    if (scene) {
      scene.environment = this.envMap;
      scene.environmentIntensity = 0.95;
    }
    return this.envMap;
  }

  async loadGeneratedTextures(): Promise<void> {
    if (this.generatedLoaded) return;
    this.generatedLoaded = true;

    await Promise.all([
      upgradeCanvasTextureFromUrl(this.textures.skyDayTex, './assets/textures/sky_day_tokyo.jpg'),
      upgradeCanvasTextureFromUrl(
        this.textures.skyCosmicTex,
        './assets/textures/sky_cosmic_orbit.jpg',
      ),
      upgradeCanvasTextureFromUrl(
        this.textures.asphaltTex,
        './assets/textures/asphalt_street.jpg',
      ),
      upgradeCanvasTextureFromUrl(
        this.textures.sidewalkTex,
        './assets/textures/sidewalk_tiles.jpg',
      ),
      upgradeCanvasTextureFromUrl(
        this.textures.posterTex,
        './assets/textures/vending_posters.jpg',
      ),
    ]);
  }

  updateLedDisplay(mainText: string, subText: string, accentHex = '#38bdf8'): void {
    updateLedDisplayTexture(this.textures, mainText, subText, accentHex);
  }

  getMaterialCount(): number {
    return this.allMaterials.length;
  }

  dispose(): void {
    for (const mat of this.allMaterials) {
      mat.dispose();
    }
    for (const geo of Object.values(this.vesselGeometries)) {
      geo.dispose();
    }
    this.coinGeometry.dispose();
    this.envMap?.dispose();
    this.envMap = null;
    this.textures.dispose();
  }
}
