import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DRINK_MAP, DRINKS } from '../data/catalog';
import {
  ChassisTier,
  DrinkId,
  DrinkVessel,
  EraId,
  MachineMetrics,
  VendingMachineState,
} from '../types/game';
import { formatNumber } from '../utils/format';
import { MaterialLibrary } from './MaterialLibrary';
import {
  applyDrinkAtlasUvToGeometry,
  getDrinkAtlasCell,
} from './ProceduralTextures';

export interface MachineWorldAnchors {
  doorAnchor: THREE.Vector3;
  coinAnchor: THREE.Vector3;
  topAnchor: THREE.Vector3;
  goldenCanAnchor: THREE.Vector3;
  chuteAnchor: THREE.Vector3;
  rackAnchor: THREE.Vector3;
}

export interface MachineHitTarget {
  object: THREE.Object3D;
  action: 'door' | 'rack' | 'coinbox' | 'body';
}

const VESSEL_TYPES: readonly DrinkVessel[] = [
  'short_can',
  'tall_can',
  'pet_bottle',
  'crystal_flask',
];

interface MergePart {
  geo: THREE.BufferGeometry;
  pos?: [number, number, number];
  rot?: [number, number, number];
  scale?: [number, number, number];
}

function mergeStaticParts(parts: MergePart[]): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  const mat4 = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const posVec = new THREE.Vector3();
  const scaleVec = new THREE.Vector3();

  for (const p of parts) {
    const nonIndexed = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    if (!nonIndexed.getAttribute('normal')) {
      nonIndexed.computeVertexNormals();
    }
    if (!nonIndexed.getAttribute('uv')) {
      const count = nonIndexed.getAttribute('position').count;
      nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    posVec.set(...(p.pos ?? [0, 0, 0]));
    euler.set(...(p.rot ?? [0, 0, 0]));
    quat.setFromEuler(euler);
    scaleVec.set(...(p.scale ?? [1, 1, 1]));
    mat4.compose(posVec, quat, scaleVec);
    nonIndexed.applyMatrix4(mat4);
    prepared.push(nonIndexed);
    p.geo.dispose();
  }

  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) g.dispose();
  if (!merged) {
    return new THREE.BoxGeometry(0.01, 0.01, 0.01);
  }
  return merged;
}

function remapGeometryUv(
  geo: THREE.BufferGeometry,
  uMin: number,
  uMax: number,
  vMin: number,
  vMax: number,
): THREE.BufferGeometry {
  const uv = geo.getAttribute('uv');
  if (!uv) return geo;
  for (let i = 0; i < uv.count; i += 1) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    uv.setXY(i, uMin + u * (uMax - uMin), vMin + v * (vMax - vMin));
  }
  uv.needsUpdate = true;
  return geo;
}

function createInstancedVesselMesh(
  materials: MaterialLibrary,
  vessel: DrinkVessel,
  maxInstances: number,
  name: string,
): { mesh: THREE.InstancedMesh; atlasAttr: THREE.InstancedBufferAttribute } {
  const geo = materials.vesselGeometries[vessel].clone();
  const atlasArray = new Float32Array(maxInstances * 2);
  const atlasAttr = new THREE.InstancedBufferAttribute(atlasArray, 2);
  atlasAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aAtlasCell', atlasAttr);

  const mesh = new THREE.InstancedMesh(geo, materials.drinkAtlasInstancedMat, maxInstances);
  mesh.name = name;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return { mesh, atlasAttr };
}

function createQuadrantPlaneGeometry(
  w: number,
  h: number,
  uMin: number,
  uMax: number,
  vMin: number,
  vMax: number,
): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(w, h);
  remapGeometryUv(geo, uMin, uMax, vMin, vMax);
  return geo;
}

function createSpiralCoilGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const turns = 2.25;
  const radius = 0.044;
  const steps = 22;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const ang = t * Math.PI * 2 * turns;
    pts.push(
      new THREE.Vector3(
        Math.cos(ang) * radius,
        0.052 + Math.sin(ang) * radius,
        -0.028 + t * 0.06,
      ),
    );
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, 24, 0.0042, 5, false);
}

export class VendingMachineRig {
  readonly root = new THREE.Group();

  private readonly materials: MaterialLibrary;
  private readonly bodyGroup = new THREE.Group();
  private readonly doorPivot = new THREE.Group();
  private readonly latchPivot = new THREE.Group();
  private readonly flapPivot = new THREE.Group();
  private readonly coinHopperGroup = new THREE.Group();

  // Swappable primary-body painted meshes for chassis tier upgrade
  private readonly paintedBodyMeshes: THREE.Mesh[] = [];
  private readonly chassisExtras: Record<ChassisTier, THREE.Group>;
  private readonly modGroups: {
    ledCanopy: THREE.Group;
    sideSignboard: THREE.Group;
    icReader: THREE.Group;
    dualChute: THREE.Group;
    coolingUnit: THREE.Group;
    dronePad: THREE.Group;
    quantumCore: THREE.Group;
    legendPlaque: THREE.Group;
  };

  // Animated & era-reactive sub-parts
  private readonly coolingFanGroup = new THREE.Group();
  private readonly coolingBoxMesh: THREE.Mesh;
  private readonly coolingCryoFins: THREE.Mesh;
  private readonly canopyBoxMesh: THREE.Mesh;
  private readonly canopySignMesh: THREE.Mesh;
  private readonly posterMesh: THREE.Mesh;
  private readonly posterGeoClassic: THREE.PlaneGeometry;
  private readonly posterGeoCosmic: THREE.PlaneGeometry;
  private readonly tempBarsMesh: THREE.Mesh;
  private readonly tempBarsStandardGeo: THREE.BufferGeometry;
  private readonly tempBarsCosmicGeo: THREE.BufferGeometry;
  private readonly quantumGyroOuter = new THREE.Group();
  private readonly quantumGyroInner = new THREE.Group();
  private readonly cosmicHaloA = new THREE.Group();
  private readonly cosmicHaloB = new THREE.Group();
  private readonly cosmicCoreOrb = new THREE.Group();
  private readonly cyberHoloRing = new THREE.Mesh();
  private readonly interiorLightGlow: THREE.Mesh;
  private readonly displayBackMat: THREE.MeshStandardMaterial;
  private readonly billMouthMat: THREE.MeshStandardMaterial;
  private readonly baseDisplayEmissiveIntensity: number;
  private readonly hopperStatusBar: THREE.Mesh;
  private readonly singleChuteTrim: THREE.Group;

  // Instanced groups
  private readonly rackInstances: Record<
    DrinkVessel,
    { mesh: THREE.InstancedMesh; atlasAttr: THREE.InstancedBufferAttribute }
  >;
  private readonly showcaseInstances: Record<
    DrinkVessel,
    { mesh: THREE.InstancedMesh; atlasAttr: THREE.InstancedBufferAttribute }
  >;
  private readonly shelfCoilsInst: THREE.InstancedMesh;
  private readonly buttonHousingInst: THREE.InstancedMesh;
  private readonly buttonLensInst: THREE.InstancedMesh;
  private readonly priceTagInst: THREE.InstancedMesh;
  private readonly coinHopperInst: THREE.InstancedMesh;

  // Chute drop mini-drink visual
  private readonly chuteDropMesh: THREE.Mesh;
  private readonly chuteDropGeos: Record<DrinkId, THREE.BufferGeometry>;
  private chuteDropTimer = 0;
  private chuteDropDuration = 0.28;

  // Hit targets for raycasting
  private readonly hitTargets: MachineHitTarget[] = [];

  // Animation states
  private doorAngle = 0;
  private doorTarget = 0;
  private flapAngle = 0;
  private flapVel = 0;
  private restockBounce = 0;
  private vendBounceTimer = 0;
  private readonly vendBounceDuration = 0.28;
  private vendBounceIntensity = 0;
  private displayFlashTimer = 0;
  private coinPulse = 0;
  private buttonFlashIndex = -1;
  private buttonFlashTimer = 0;
  private lastLayoutKey = '';
  private lastRackKey = '';
  private lastCoinCount = -1;
  private lastTier: ChassisTier = 'retro';
  private lastLedKey = '';
  private lastVisualEraFuture: boolean | null = null;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly baseDisplayEmissiveColor = new THREE.Color(0xfff8eb);
  private readonly lowStockTintColor = new THREE.Color(0xff5a4f);

  // Anchor markers inside rig
  private readonly doorAnchorNode = new THREE.Object3D();
  private readonly coinAnchorNode = new THREE.Object3D();
  private readonly topAnchorNode = new THREE.Object3D();
  private readonly goldenCanAnchorNode = new THREE.Object3D();
  private readonly chuteAnchorNode = new THREE.Object3D();
  private readonly rackAnchorNode = new THREE.Object3D();

  constructor(materials: MaterialLibrary) {
    this.materials = materials;
    this.root.name = 'VendingMachineRig';

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.ownedGeometries.push(g);
      return g;
    };

    this.bodyGroup.name = 'MachineBodyGroup';
    this.root.add(this.bodyGroup);

    // Contact shadow grounding plane
    const shadowGeo = trackGeo(new THREE.PlaneGeometry(2.15, 1.8));
    shadowGeo.rotateX(-Math.PI * 0.5);
    const shadowPlane = new THREE.Mesh(shadowGeo, materials.contactShadow);
    shadowPlane.position.set(0.05, 0.004, 0.04);
    shadowPlane.name = 'contactShadow';
    this.root.add(shadowPlane);

    // =========================================================================
    // CABINET BODY (merged static parts per material to keep draw calls lean)
    // Outer width = 1.24, height = 2.12 (y: 0.05..2.17), depth = 0.78 (z: -0.44..+0.34)
    // =========================================================================
    const cabinetBodyGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(1.24, 2.12, 0.06), pos: [0, 1.11, -0.41] },
        { geo: new THREE.BoxGeometry(0.06, 2.12, 0.72), pos: [-0.59, 1.11, -0.02] },
        { geo: new THREE.BoxGeometry(0.06, 2.12, 0.72), pos: [0.59, 1.11, -0.02] },
        { geo: new THREE.BoxGeometry(1.26, 0.09, 0.8), pos: [0, 2.135, -0.04] },
      ]),
    );
    const cabinetBodyMesh = new THREE.Mesh(cabinetBodyGeo, materials.bodyRetro);
    cabinetBodyMesh.name = 'cabinetBody';
    cabinetBodyMesh.castShadow = true;
    cabinetBodyMesh.receiveShadow = true;
    this.bodyGroup.add(cabinetBodyMesh);
    this.paintedBodyMeshes.push(cabinetBodyMesh);

    // Dark Cabinet Base + 4 Leveling Feet + Insulated Liner Back + Cooling Fan Shroud/Blades
    const darkCabinetParts: MergePart[] = [
      { geo: new THREE.BoxGeometry(1.26, 0.08, 0.82), pos: [0, 0.08, -0.03] },
      { geo: new THREE.BoxGeometry(1.1, 1.94, 0.04), pos: [0, 1.11, -0.35] },
      // Lower linerBack cooling compressor recess plate & fan shroud
      { geo: new THREE.BoxGeometry(0.76, 0.28, 0.022), pos: [0, 0.34, -0.324] },
      {
        geo: new THREE.CylinderGeometry(0.032, 0.032, 0.028, 10),
        pos: [-0.18, 0.34, -0.312],
        rot: [Math.PI * 0.5, 0, 0],
      },
    ];
    for (const [fx, fz] of [
      [-0.52, -0.34],
      [0.52, -0.34],
      [-0.52, 0.34],
      [0.52, 0.34],
    ] as const) {
      darkCabinetParts.push({
        geo: new THREE.CylinderGeometry(0.048, 0.056, 0.055, 10),
        pos: [fx, 0.027, fz],
      });
    }
    for (let b = 0; b < 4; b += 1) {
      darkCabinetParts.push({
        geo: new THREE.BoxGeometry(0.028, 0.18, 0.008),
        pos: [-0.18, 0.34, -0.31],
        rot: [0, 0, (b * Math.PI) / 4],
      });
    }
    const cabinetDarkGeo = trackGeo(mergeStaticParts(darkCabinetParts));
    const cabinetDarkMesh = new THREE.Mesh(cabinetDarkGeo, materials.interiorDark);
    cabinetDarkMesh.name = 'cabinetDarkAndLiner';
    cabinetDarkMesh.castShadow = true;
    cabinetDarkMesh.receiveShadow = true;
    this.bodyGroup.add(cabinetDarkMesh);

    // Brushed Chrome Cabinet Collar + 4 Slim Vertical Corner Trim Strips (0.025w)
    // + 4 Slanted Storage Shelves + Lips + Lower LinerBack Fan Guard & Louver Slats
    const cabChromeParts: MergePart[] = [
      // Front perimeter top collar
      { geo: new THREE.BoxGeometry(1.24, 0.035, 0.05), pos: [0, 2.09, 0.34] },
      // 4 slim brushed-chrome vertical corner trims (front & rear edges)
      { geo: new THREE.BoxGeometry(0.025, 2.08, 0.025), pos: [-0.614, 1.11, 0.334] },
      { geo: new THREE.BoxGeometry(0.025, 2.08, 0.025), pos: [0.614, 1.11, 0.334] },
      { geo: new THREE.BoxGeometry(0.025, 2.08, 0.025), pos: [-0.614, 1.11, -0.432] },
      { geo: new THREE.BoxGeometry(0.025, 2.08, 0.025), pos: [0.614, 1.11, -0.432] },
      // Ventilated fan guard ring on lower linerBack
      {
        geo: new THREE.TorusGeometry(0.105, 0.011, 8, 20),
        pos: [-0.18, 0.34, -0.305],
      },
    ];
    // 6 Horizontal cooling louver slats on right half of lower linerBack grille
    for (let l = 0; l < 6; l += 1) {
      cabChromeParts.push({
        geo: new THREE.BoxGeometry(0.32, 0.012, 0.016),
        pos: [0.16, 0.24 + l * 0.04, -0.31],
        rot: [0.28, 0, 0],
      });
    }
    // 4 Slanted Storage Racks & Front Retaining Lips
    for (let r = 0; r < 4; r += 1) {
      const sy = 0.62 + r * 0.34;
      cabChromeParts.push({
        geo: new THREE.BoxGeometry(1.04, 0.022, 0.44),
        pos: [0, sy, -0.05],
        rot: [0.14, 0, 0],
      });
      cabChromeParts.push({
        geo: new THREE.BoxGeometry(1.04, 0.042, 0.018),
        pos: [0, sy - 0.01, 0.17],
      });
    }
    const cabinetChromeGeo = trackGeo(mergeStaticParts(cabChromeParts));
    const cabinetChromeMesh = new THREE.Mesh(cabinetChromeGeo, materials.trimChrome);
    cabinetChromeMesh.name = 'cabinetChromeAndRacks';
    cabinetChromeMesh.receiveShadow = true;
    this.bodyGroup.add(cabinetChromeMesh);

    // Interior LED work strips + top-front cabinet status strip (merged: 1 draw call)
    const interiorGlowMat = materials.emissiveCyan.clone();
    interiorGlowMat.emissiveIntensity = 0.25;
    this.ownedMaterials.push(interiorGlowMat);
    const interiorLightGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(0.96, 0.028, 0.04), pos: [0, 2.02, 0.16] },
        { geo: new THREE.BoxGeometry(0.024, 1.76, 0.028), pos: [-0.545, 1.12, 0.24] },
        { geo: new THREE.BoxGeometry(0.024, 0.48, 0.028), pos: [0.545, 1.78, 0.24] },
        // Top-front brow status strip above closed door edge for instant low-stock visibility
        { geo: new THREE.BoxGeometry(0.92, 0.024, 0.024), pos: [0, 2.145, 0.372] },
      ]),
    );
    this.interiorLightGlow = new THREE.Mesh(interiorLightGeo, interiorGlowMat);
    this.interiorLightGlow.name = 'interiorLedStrips';
    this.bodyGroup.add(this.interiorLightGlow);

    // 16 Instanced Silver Spiral Coils across the 4 Interior Shelves (1 draw call)
    const coilGeo = trackGeo(createSpiralCoilGeometry());
    this.shelfCoilsInst = new THREE.InstancedMesh(coilGeo, materials.trimChrome, 16);
    this.shelfCoilsInst.name = 'interiorShelfCoils';
    this.shelfCoilsInst.frustumCulled = false;
    let coilIdx = 0;
    for (let r = 0; r < 4; r += 1) {
      const sy = 0.62 + r * 0.34;
      for (let c = 0; c < 4; c += 1) {
        const sx = -0.375 + c * 0.22;
        this.dummy.position.set(sx, sy - 0.014, 0.122);
        this.dummy.rotation.set(0.14, 0, 0);
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        this.shelfCoilsInst.setMatrixAt(coilIdx, this.dummy.matrix);
        coilIdx += 1;
      }
    }
    this.shelfCoilsInst.instanceMatrix.needsUpdate = true;
    this.bodyGroup.add(this.shelfCoilsInst);

    // Up to 32 Instanced Drink Vessels on Interior Racks (4 vessel types max 32 each)
    this.rackInstances = {
      short_can: createInstancedVesselMesh(materials, 'short_can', 32, 'rackShortCans'),
      tall_can: createInstancedVesselMesh(materials, 'tall_can', 32, 'rackTallCans'),
      pet_bottle: createInstancedVesselMesh(materials, 'pet_bottle', 32, 'rackPetBottles'),
      crystal_flask: createInstancedVesselMesh(materials, 'crystal_flask', 32, 'rackCrystalFlasks'),
    };
    for (const v of VESSEL_TYPES) {
      this.ownedGeometries.push(this.rackInstances[v].mesh.geometry);
      this.bodyGroup.add(this.rackInstances[v].mesh);
    }

    // Invisible Rack & Body Raycast Targets
    const rackHitGeo = trackGeo(new THREE.BoxGeometry(1.06, 1.55, 0.54));
    const invisibleMat = new THREE.MeshBasicMaterial({ visible: false });
    this.ownedMaterials.push(invisibleMat);
    const rackHitMesh = new THREE.Mesh(rackHitGeo, invisibleMat);
    rackHitMesh.name = 'rackHitTarget';
    rackHitMesh.position.set(0, 1.18, 0.11);
    this.bodyGroup.add(rackHitMesh);
    this.hitTargets.push({ object: rackHitMesh, action: 'rack' });

    const bodyHitGeo = trackGeo(new THREE.BoxGeometry(1.26, 2.12, 0.78));
    const bodyHitMesh = new THREE.Mesh(bodyHitGeo, invisibleMat);
    bodyHitMesh.name = 'bodyHitTarget';
    bodyHitMesh.position.set(0, 1.11, -0.06);
    this.bodyGroup.add(bodyHitMesh);
    this.hitTargets.push({ object: bodyHitMesh, action: 'body' });

    // =========================================================================
    // HINGED FRONT DOOR (pivot on left front corner: x = -0.62, y = 0.08, z = 0.35)
    // Door local coordinates: x in [0, 1.24], y in [0, 2.05], z in [0, 0.13]
    // Showcase sill shifted cleanly up to y = 0.91 for legendPlaque alignment
    // =========================================================================
    this.doorPivot.name = 'doorPivot';
    this.doorPivot.position.set(-0.62, 0.08, 0.35);
    this.bodyGroup.add(this.doorPivot);

    const doorBodyGeo = trackGeo(
      mergeStaticParts([
        // Top bar (y: 1.91..2.05)
        { geo: new THREE.BoxGeometry(1.24, 0.14, 0.13), pos: [0.62, 1.98, 0.065] },
        // Mid console bar (y: 0.48..0.90)
        { geo: new THREE.BoxGeometry(1.24, 0.42, 0.13), pos: [0.62, 0.69, 0.065] },
        // Bottom bar (y: 0.00..0.16)
        { geo: new THREE.BoxGeometry(1.24, 0.16, 0.13), pos: [0.62, 0.08, 0.065] },
        // Showcase left & right stiles (y: 0.90..1.91)
        { geo: new THREE.BoxGeometry(0.085, 1.02, 0.13), pos: [0.0425, 1.405, 0.065] },
        { geo: new THREE.BoxGeometry(0.085, 1.02, 0.13), pos: [1.1975, 1.405, 0.065] },
        // Chute left & right stiles (y: 0.15..0.49)
        { geo: new THREE.BoxGeometry(0.14, 0.34, 0.13), pos: [0.07, 0.32, 0.065] },
        { geo: new THREE.BoxGeometry(0.14, 0.34, 0.13), pos: [1.17, 0.32, 0.065] },
      ]),
    );
    const doorBodyMesh = new THREE.Mesh(doorBodyGeo, materials.bodyRetro);
    doorBodyMesh.name = 'doorOuterFrame';
    doorBodyMesh.castShadow = true;
    this.doorPivot.add(doorBodyMesh);
    this.paintedBodyMeshes.push(doorBodyMesh);

    // Display Showcase Backing (cooled metallic off-white #d9e2ec + top warm-white glow)
    this.displayBackMat = materials.displayBackMat.clone();
    this.ownedMaterials.push(this.displayBackMat);
    this.baseDisplayEmissiveIntensity = this.displayBackMat.emissiveIntensity;
    this.baseDisplayEmissiveColor.copy(this.displayBackMat.emissive);
    const displayBackGeo = trackGeo(new THREE.BoxGeometry(1.07, 1.01, 0.022));
    const displayBack = new THREE.Mesh(displayBackGeo, this.displayBackMat);
    displayBack.name = 'displayBack';
    displayBack.position.set(0.62, 1.41, 0.018);
    displayBack.receiveShadow = true;
    this.doorPivot.add(displayBack);

    // Inner Insulated Door Liner + Vertical Stiffener + Control Junction Box on back of door
    const innerDoorLinerGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(1.09, 1.04, 0.012), pos: [0.62, 1.41, 0.002] },
        { geo: new THREE.BoxGeometry(0.055, 1.84, 0.018), pos: [0.62, 1.03, -0.005] },
        { geo: new THREE.BoxGeometry(0.24, 0.16, 0.026), pos: [0.36, 0.68, -0.008] },
      ]),
    );
    const innerDoorLiner = new THREE.Mesh(innerDoorLinerGeo, materials.interiorDark);
    innerDoorLiner.name = 'innerDoorLiner';
    this.doorPivot.add(innerDoorLiner);

    // Door Static Chrome Hardware:
    // Showcase sills (y=0.91, 1.91) + 3 display shelves + coin bezel + return lever
    // + poster frame + 2 slim door vertical edge trims + inner mechanical latch bars!
    const doorChromeParts: MergePart[] = [
      { geo: new THREE.BoxGeometry(1.1, 0.025, 0.04), pos: [0.62, 0.91, 0.125] },
      { geo: new THREE.BoxGeometry(1.1, 0.025, 0.04), pos: [0.62, 1.91, 0.125] },
      // Coin slot chrome bezel
      {
        geo: new THREE.CylinderGeometry(0.042, 0.046, 0.025, 16),
        pos: [1.0, 0.71, 0.132],
        rot: [Math.PI * 0.5, 0, 0],
      },
      // Coin return lever
      { geo: new THREE.BoxGeometry(0.042, 0.022, 0.032), pos: [1.0, 0.625, 0.138] },
      // Poster frame
      { geo: new THREE.BoxGeometry(0.29, 0.205, 0.016), pos: [0.23, 0.67, 0.132] },
      // Slim brushed-chrome vertical outer edge strips on door
      { geo: new THREE.BoxGeometry(0.025, 2.05, 0.136), pos: [0.008, 1.025, 0.065] },
      { geo: new THREE.BoxGeometry(0.025, 2.05, 0.136), pos: [1.232, 1.025, 0.065] },
      // Inner door mechanical locking rod & 3 cam latch hooks (z = -0.005 on inner side)
      { geo: new THREE.BoxGeometry(0.02, 1.74, 0.016), pos: [1.145, 1.03, -0.004] },
      { geo: new THREE.BoxGeometry(0.068, 0.03, 0.016), pos: [1.175, 0.34, -0.004] },
      { geo: new THREE.BoxGeometry(0.068, 0.03, 0.016), pos: [1.175, 1.03, -0.004] },
      { geo: new THREE.BoxGeometry(0.068, 0.03, 0.016), pos: [1.175, 1.72, -0.004] },
    ];
    for (let row = 0; row < 3; row += 1) {
      const rowY = 1.67 - row * 0.33;
      doorChromeParts.push({
        geo: new THREE.BoxGeometry(1.04, 0.014, 0.07),
        pos: [0.62, rowY, 0.055],
      });
    }
    const doorChromeGeo = trackGeo(mergeStaticParts(doorChromeParts));
    const doorChromeMesh = new THREE.Mesh(doorChromeGeo, materials.trimChrome);
    doorChromeMesh.name = 'doorChromeHardware';
    this.doorPivot.add(doorChromeMesh);

    // Door Static Dark Hardware:
    // LED frame + coin slit + return cup + bill bezel + pickup well + inner service panel + dark ribbon cables!
    const ribbonMainCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.06, 0.92, -0.002),
      new THREE.Vector3(0.24, 0.82, -0.024),
      new THREE.Vector3(0.46, 0.72, -0.01),
    ]);
    const ribbonUpperCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.06, 1.48, -0.002),
      new THREE.Vector3(0.28, 1.42, -0.022),
      new THREE.Vector3(0.56, 1.38, -0.004),
    ]);
    const doorDarkGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(0.3, 0.105, 0.024), pos: [0.74, 0.665, 0.13] },
        { geo: new THREE.BoxGeometry(0.012, 0.042, 0.015), pos: [1.0, 0.71, 0.143] },
        { geo: new THREE.BoxGeometry(0.095, 0.085, 0.04), pos: [1.0, 0.54, 0.12] },
        { geo: new THREE.BoxGeometry(0.15, 0.09, 0.03), pos: [0.48, 0.65, 0.135] },
        // Pickup chute well interior + bottom pad
        { geo: new THREE.BoxGeometry(0.92, 0.28, 0.11), pos: [0.62, 0.31, 0.025] },
        { geo: new THREE.BoxGeometry(0.9, 0.03, 0.12), pos: [0.62, 0.18, 0.075] },
        // Inner door dark service ballast housing (visible when door swings open)
        { geo: new THREE.BoxGeometry(0.42, 0.28, 0.026), pos: [0.62, 0.69, -0.006] },
        // Inner dark ribbon cables from hinge side into console
        { geo: new THREE.TubeGeometry(ribbonMainCurve, 12, 0.013, 6, false) },
        { geo: new THREE.TubeGeometry(ribbonUpperCurve, 12, 0.009, 6, false) },
      ]),
    );
    const doorDarkMesh = new THREE.Mesh(doorDarkGeo, materials.interiorDark);
    doorDarkMesh.name = 'doorDarkAndInnerMechanics';
    this.doorPivot.add(doorDarkMesh);

    // 3 Merged Temperature Pill Bars (1 draw call via tempAtlasTex)
    const buildTempBarsGeo = (row2VMin: number, row2VMax: number): THREE.BufferGeometry => {
      const bandCoords: Array<[number, number]> = [
        [0.758, 0.992], // cold
        [0.445, 0.68], // hot
        [row2VMin, row2VMax],
      ];
      const parts: MergePart[] = [];
      for (let row = 0; row < 3; row += 1) {
        const rowY = 1.67 - row * 0.33;
        const [v0, v1] = bandCoords[row];
        parts.push({
          geo: createQuadrantPlaneGeometry(0.96, 0.052, 0.01, 0.99, v0, v1),
          pos: [0.62, rowY - 0.028, 0.095],
        });
      }
      return trackGeo(mergeStaticParts(parts));
    };
    this.tempBarsStandardGeo = buildTempBarsGeo(0.758, 0.992);
    this.tempBarsCosmicGeo = buildTempBarsGeo(0.133, 0.367);
    this.tempBarsMesh = new THREE.Mesh(this.tempBarsStandardGeo, materials.tempAtlasMat);
    this.tempBarsMesh.name = 'showcaseTempBars';
    this.doorPivot.add(this.tempBarsMesh);

    // 12 Showcase Mini Dummy Drinks (instanced by vessel)
    this.showcaseInstances = {
      short_can: createInstancedVesselMesh(materials, 'short_can', 12, 'showcaseShortCans'),
      tall_can: createInstancedVesselMesh(materials, 'tall_can', 12, 'showcaseTallCans'),
      pet_bottle: createInstancedVesselMesh(materials, 'pet_bottle', 12, 'showcasePetBottles'),
      crystal_flask: createInstancedVesselMesh(materials, 'crystal_flask', 12, 'showcaseCrystalFlasks'),
    };
    for (const v of VESSEL_TYPES) {
      this.ownedGeometries.push(this.showcaseInstances[v].mesh.geometry);
      this.doorPivot.add(this.showcaseInstances[v].mesh);
    }

    // 12 Illuminated Selection Buttons + 12 Crisp Price Tags (InstancedMesh, frustumCulled = false)
    const btnHouseGeo = trackGeo(new THREE.BoxGeometry(0.072, 0.04, 0.02));
    const btnLensGeo = trackGeo(new THREE.BoxGeometry(0.056, 0.024, 0.012));
    const priceGeo = trackGeo(new THREE.BoxGeometry(0.088, 0.022, 0.008));

    this.buttonHousingInst = new THREE.InstancedMesh(btnHouseGeo, materials.buttonHousingMat, 12);
    this.buttonLensInst = new THREE.InstancedMesh(btnLensGeo, materials.buttonLensMat, 12);
    this.priceTagInst = new THREE.InstancedMesh(priceGeo, materials.priceTagMat, 12);
    this.buttonHousingInst.name = 'selectionButtonHousings';
    this.buttonLensInst.name = 'selectionButtonLenses';
    this.priceTagInst.name = 'priceTagPlates';
    this.buttonHousingInst.frustumCulled = false;
    this.buttonLensInst.frustumCulled = false;
    this.priceTagInst.frustumCulled = false;

    for (let row = 0; row < 3; row += 1) {
      const rowY = 1.67 - row * 0.33;
      const btnY = rowY - 0.062;
      const tagY = rowY - 0.028;
      for (let col = 0; col < 4; col += 1) {
        const idx = row * 4 + col;
        const bx = 0.25 + col * 0.245;

        this.dummy.position.set(bx, btnY, 0.095);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        this.buttonHousingInst.setMatrixAt(idx, this.dummy.matrix);

        this.dummy.position.set(bx, btnY, 0.104);
        this.dummy.updateMatrix();
        this.buttonLensInst.setMatrixAt(idx, this.dummy.matrix);
        this.buttonLensInst.setColorAt(idx, new THREE.Color(0x38bdf8));

        this.dummy.position.set(bx, tagY, 0.101);
        this.dummy.updateMatrix();
        this.priceTagInst.setMatrixAt(idx, this.dummy.matrix);
      }
    }
    this.buttonHousingInst.instanceMatrix.needsUpdate = true;
    this.buttonLensInst.instanceMatrix.needsUpdate = true;
    if (this.buttonLensInst.instanceColor) this.buttonLensInst.instanceColor.needsUpdate = true;
    this.priceTagInst.instanceMatrix.needsUpdate = true;
    this.doorPivot.add(this.buttonHousingInst, this.buttonLensInst, this.priceTagInst);

    // Clear Front Showcase Glass Pane
    const glassGeo = trackGeo(new THREE.BoxGeometry(1.07, 1.0, 0.012));
    const glassPane = new THREE.Mesh(glassGeo, materials.glassClear);
    glassPane.name = 'showcaseGlass';
    glassPane.position.set(0.62, 1.41, 0.125);
    this.doorPivot.add(glassPane);

    // Digital 7-segment LED display screen
    const ledScreenGeo = trackGeo(new THREE.PlaneGeometry(0.275, 0.084));
    const ledScreen = new THREE.Mesh(ledScreenGeo, materials.ledDisplayMat);
    ledScreen.name = 'ledScreen';
    ledScreen.position.set(0.74, 0.665, 0.144);
    this.doorPivot.add(ledScreen);

    // Bill Acceptor Ready LED strip (shifts to warm-red warning pulse when stock is low)
    this.billMouthMat = materials.emissiveGreen.clone();
    this.ownedMaterials.push(this.billMouthMat);
    const billMouthGeo = trackGeo(new THREE.BoxGeometry(0.105, 0.016, 0.015));
    const billMouth = new THREE.Mesh(billMouthGeo, this.billMouthMat);
    billMouth.name = 'billMouthLed';
    billMouth.position.set(0.48, 0.65, 0.149);
    this.doorPivot.add(billMouth);

    // Framed Ad Poster Decal (clean UV-mapped single quadrant from vending_posters.jpg)
    this.posterGeoClassic = trackGeo(
      createQuadrantPlaneGeometry(0.265, 0.18, 0.04, 0.46, 0.53, 0.97),
    );
    this.posterGeoCosmic = trackGeo(
      createQuadrantPlaneGeometry(0.265, 0.18, 0.54, 0.96, 0.03, 0.47),
    );
    this.posterMesh = new THREE.Mesh(this.posterGeoClassic, materials.posterMat);
    this.posterMesh.name = 'posterMesh';
    this.posterMesh.position.set(0.23, 0.67, 0.142);
    this.doorPivot.add(this.posterMesh);

    // Animated Chrome Latch Handle on right edge of door
    this.latchPivot.position.set(1.16, 0.68, 0.135);
    const latchHandleGeo = trackGeo(new THREE.BoxGeometry(0.034, 0.18, 0.042));
    const latchHandle = new THREE.Mesh(latchHandleGeo, materials.trimChrome);
    latchHandle.position.set(0, 0, 0.02);
    this.latchPivot.add(latchHandle);
    this.doorPivot.add(this.latchPivot);

    // Single Chute Trim (toggled off when dualChute is installed)
    this.singleChuteTrim = new THREE.Group();
    const singleChuteGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(0.95, 0.028, 0.04), pos: [0.62, 0.46, 0.135] },
        { geo: new THREE.BoxGeometry(0.95, 0.028, 0.04), pos: [0.62, 0.17, 0.135] },
      ]),
    );
    const singleChuteMesh = new THREE.Mesh(singleChuteGeo, materials.trimChrome);
    this.singleChuteTrim.add(singleChuteMesh);
    this.doorPivot.add(this.singleChuteTrim);

    // Swinging Flap Pivot at top of pickup well
    this.flapPivot.position.set(0.62, 0.44, 0.122);
    const flapGeo = trackGeo(new THREE.BoxGeometry(0.86, 0.24, 0.012));
    const flapMesh = new THREE.Mesh(flapGeo, materials.chuteFlap);
    flapMesh.name = 'chuteFlap';
    flapMesh.position.set(0, -0.12, 0);
    this.flapPivot.add(flapMesh);
    this.doorPivot.add(this.flapPivot);

    // Falling Can Visual inside Chute
    this.chuteDropGeos = {} as Record<DrinkId, THREE.BufferGeometry>;
    for (const d of DRINKS) {
      const g = applyDrinkAtlasUvToGeometry(
        materials.vesselGeometries[d.vessel].clone(),
        d.id,
      );
      this.ownedGeometries.push(g);
      this.chuteDropGeos[d.id] = g;
    }
    this.chuteDropMesh = new THREE.Mesh(
      this.chuteDropGeos.coffee_black,
      materials.drinkAtlasSingleMat,
    );
    this.chuteDropMesh.visible = false;
    this.doorPivot.add(this.chuteDropMesh);

    // Door Hit Target
    const doorHitGeo = trackGeo(new THREE.BoxGeometry(1.24, 2.04, 0.18));
    const doorHitMesh = new THREE.Mesh(doorHitGeo, invisibleMat);
    doorHitMesh.name = 'doorHitTarget';
    doorHitMesh.position.set(0.62, 1.03, 0.07);
    this.doorPivot.add(doorHitMesh);
    this.hitTargets.push({ object: doorHitMesh, action: 'door' });

    // =========================================================================
    // TRANSPARENT COIN HOPPER BOX (right lower-front side bay)
    // 4 slim dark metallic corner posts (0.024 x 0.44 x 0.024) + cyan glass rim frame
    // =========================================================================
    this.coinHopperGroup.name = 'coinHopperBox';
    this.coinHopperGroup.position.set(0.75, 0.44, 0.18);
    this.bodyGroup.add(this.coinHopperGroup);

    const hopperCageGeo = trackGeo(
      mergeStaticParts([
        // Base & top cap
        { geo: new THREE.BoxGeometry(0.32, 0.045, 0.34), pos: [0, -0.22, 0] },
        { geo: new THREE.BoxGeometry(0.32, 0.04, 0.34), pos: [0, 0.24, 0] },
        // 4 slim dark metallic corner posts (0.024 x 0.44 x 0.024)
        { geo: new THREE.BoxGeometry(0.024, 0.44, 0.024), pos: [-0.146, 0.01, -0.156] },
        { geo: new THREE.BoxGeometry(0.024, 0.44, 0.024), pos: [0.146, 0.01, -0.156] },
        { geo: new THREE.BoxGeometry(0.024, 0.44, 0.024), pos: [-0.146, 0.01, 0.156] },
        { geo: new THREE.BoxGeometry(0.024, 0.44, 0.024), pos: [0.146, 0.01, 0.156] },
        // Sturdy metallic side mounting brackets & flange anchoring cleanly into cabinet right wall
        { geo: new THREE.BoxGeometry(0.17, 0.046, 0.24), pos: [-0.17, 0.21, 0] },
        { geo: new THREE.BoxGeometry(0.17, 0.046, 0.24), pos: [-0.17, -0.20, 0] },
        { geo: new THREE.BoxGeometry(0.026, 0.48, 0.28), pos: [-0.155, 0.005, 0] },
        { geo: new THREE.BoxGeometry(0.15, 0.032, 0.16), pos: [-0.135, -0.275, 0], rot: [0, 0, 0.56] },
        // Vertical dark-steel support pedestal leg reaching solidly down to y = 0 (local y = -0.44)
        { geo: new THREE.BoxGeometry(0.11, 0.21, 0.13), pos: [0.02, -0.325, 0] },
        // Stepped ankle collar + heavy ground foot plate resting flush at y = 0
        { geo: new THREE.BoxGeometry(0.17, 0.022, 0.19), pos: [0.02, -0.406, 0] },
        { geo: new THREE.BoxGeometry(0.26, 0.026, 0.28), pos: [0.02, -0.427, 0] },
      ]),
    );
    const hopperCageMesh = new THREE.Mesh(hopperCageGeo, materials.interiorDark);
    hopperCageMesh.name = 'hopperMetallicCage';
    hopperCageMesh.castShadow = true;
    this.coinHopperGroup.add(hopperCageMesh);

    const hopperStatusMat = materials.emissiveWarm.clone();
    this.ownedMaterials.push(hopperStatusMat);
    const hopperStatusGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.025, 0.04));
    this.hopperStatusBar = new THREE.Mesh(hopperStatusGeo, hopperStatusMat);
    this.hopperStatusBar.position.set(0, 0.255, 0.16);
    this.coinHopperGroup.add(this.hopperStatusBar);

    const hopperGlassGeo = trackGeo(new THREE.BoxGeometry(0.29, 0.42, 0.31));
    const hopperGlass = new THREE.Mesh(hopperGlassGeo, materials.hopperGlassMat);
    hopperGlass.name = 'hopperCyanGlass';
    hopperGlass.position.set(0, 0.01, 0);
    this.coinHopperGroup.add(hopperGlass);

    // 48 Instanced 3D Gold Coins inside the hopper (frustumCulled = false)
    this.coinHopperInst = new THREE.InstancedMesh(
      materials.coinGeometry,
      materials.goldAccent,
      48,
    );
    this.coinHopperInst.name = 'hopperCoins';
    this.coinHopperInst.frustumCulled = false;
    this.coinHopperInst.visible = false;
    this.coinHopperInst.count = 0;
    this.coinHopperGroup.add(this.coinHopperInst);

    const coinHitGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.54, 0.4));
    const coinHitMesh = new THREE.Mesh(coinHitGeo, invisibleMat);
    coinHitMesh.name = 'coinHopperHitTarget';
    this.coinHopperGroup.add(coinHitMesh);
    this.hitTargets.push({ object: coinHitMesh, action: 'coinbox' });

    // =========================================================================
    // 5 CHASSIS TIER SILHOUETTE ASSEMBLIES
    // =========================================================================
    const retroExtra = new THREE.Group();
    const retroCapGeo = trackGeo(
      new THREE.CylinderGeometry(0.42, 0.42, 1.24, 16, 1, false, 0, Math.PI),
    );
    retroCapGeo.rotateZ(Math.PI * 0.5);
    const retroCap = new THREE.Mesh(retroCapGeo, materials.bodyRetro);
    retroCap.scale.set(1, 0.22, 0.94);
    retroCap.position.set(0, 2.16, -0.02);
    retroCap.castShadow = true;
    retroExtra.add(retroCap);
    this.paintedBodyMeshes.push(retroCap);

    const smartExtra = new THREE.Group();
    const smartStripsGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(0.028, 2.04, 0.036), pos: [-0.635, 1.12, 0.34] },
        { geo: new THREE.BoxGeometry(0.028, 2.04, 0.036), pos: [0.635, 1.12, 0.34] },
      ]),
    );
    smartExtra.add(new THREE.Mesh(smartStripsGeo, materials.emissiveCyan));
    const smartCrown = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.3, 0.075, 0.86)),
      materials.trimChrome,
    );
    smartCrown.position.set(0, 2.2, -0.02);
    smartExtra.add(smartCrown);

    const twinExtra = new THREE.Group();
    const twinWing = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.46, 2.12, 0.8)),
      materials.bodyTwin,
    );
    twinWing.position.set(0.855, 1.11, -0.03);
    twinWing.castShadow = true;
    twinWing.receiveShadow = true;
    this.paintedBodyMeshes.push(twinWing);
    const twinGlass = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.32, 1.02, 0.02)),
      materials.glassClear,
    );
    twinGlass.position.set(0.855, 1.38, 0.38);
    const twinCanopy = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.74, 0.08, 0.86)),
      materials.trimChrome,
    );
    twinCanopy.position.set(0.23, 2.2, -0.02);
    twinExtra.add(twinWing, twinGlass, twinCanopy);

    const cyberExtra = new THREE.Group();
    const cyberBodyGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(0.07, 1.75, 0.34), pos: [-0.66, 1.24, 0.08], rot: [-0.08, 0, 0] },
        { geo: new THREE.BoxGeometry(0.07, 1.75, 0.34), pos: [0.66, 1.24, 0.08], rot: [-0.08, 0, 0] },
        { geo: new THREE.BoxGeometry(1.36, 0.14, 0.92), pos: [0, 2.24, 0.02], rot: [0.09, 0, 0] },
        // Sculpted stepped rooftop emitter pedestal anchoring holo ring solidly to cowl
        { geo: new THREE.CylinderGeometry(0.28, 0.34, 0.06, 12), pos: [0, 2.31, 0.02] },
        { geo: new THREE.CylinderGeometry(0.18, 0.24, 0.06, 12), pos: [0, 2.36, 0.02] },
        // 4 angled dark-metallic emitter pylons cradling the holo ring
        { geo: new THREE.BoxGeometry(0.045, 0.14, 0.06), pos: [-0.36, 2.34, 0.02], rot: [0, 0, -0.45] },
        { geo: new THREE.BoxGeometry(0.045, 0.14, 0.06), pos: [0.36, 2.34, 0.02], rot: [0, 0, 0.45] },
        { geo: new THREE.BoxGeometry(0.06, 0.14, 0.045), pos: [0, 2.34, -0.34], rot: [0.45, 0, 0] },
        { geo: new THREE.BoxGeometry(0.06, 0.14, 0.045), pos: [0, 2.34, 0.38], rot: [-0.45, 0, 0] },
      ]),
    );
    const cyberBodyMesh = new THREE.Mesh(cyberBodyGeo, materials.bodyCyber);
    cyberBodyMesh.castShadow = true;
    cyberExtra.add(cyberBodyMesh);

    const cyberNeonGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(0.025, 1.66, 0.035), pos: [-0.68, 1.24, 0.25], rot: [-0.08, 0, 0] },
        { geo: new THREE.BoxGeometry(0.025, 1.66, 0.035), pos: [0.68, 1.24, 0.25], rot: [-0.08, 0, 0] },
        // Glowing central emitter lens seated inside rooftop stepped pedestal
        { geo: new THREE.CylinderGeometry(0.13, 0.15, 0.035, 14), pos: [0, 2.395, 0.02] },
      ]),
    );
    cyberExtra.add(new THREE.Mesh(cyberNeonGeo, materials.emissiveCyan));

    const holoRingGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.TorusGeometry(0.46, 0.024, 10, 28), rot: [Math.PI * 0.5, 0, 0] },
        { geo: new THREE.TorusGeometry(0.32, 0.014, 8, 24), pos: [0, -0.02, 0], rot: [Math.PI * 0.5, 0, 0] },
      ]),
    );
    this.cyberHoloRing = new THREE.Mesh(holoRingGeo, materials.emissiveCyan);
    this.cyberHoloRing.position.set(0, 2.42, 0.02);
    cyberExtra.add(this.cyberHoloRing);

    const cosmicExtra = new THREE.Group();
    // Solid dark-metallic dorsal mounting spine & rooftop stepped emitter base (0 floating parts!)
    const cosmicMountGeo = trackGeo(
      mergeStaticParts([
        // Rear dorsal spine pylon anchoring cosmicHaloA/B hub (z=-0.64) into cabinet back (z=-0.41)
        { geo: new THREE.BoxGeometry(0.18, 0.22, 0.30), pos: [0, 1.48, -0.52] },
        { geo: new THREE.CylinderGeometry(0.13, 0.15, 0.12, 12), pos: [0, 1.48, -0.64], rot: [Math.PI * 0.5, 0, 0] },
        // Upper & lower diagonal truss struts bracing rear halo hub to cabinet back
        { geo: new THREE.BoxGeometry(0.075, 0.48, 0.075), pos: [0, 1.72, -0.51], rot: [-0.46, 0, 0] },
        { geo: new THREE.BoxGeometry(0.075, 0.48, 0.075), pos: [0, 1.24, -0.51], rot: [0.46, 0, 0] },
        // Rooftop sculpted stepped emitter plinth anchoring cosmicCoreOrb into roof (y=2.16..2.38)
        { geo: new THREE.CylinderGeometry(0.34, 0.42, 0.075, 8), pos: [0, 2.20, 0.02] },
        { geo: new THREE.CylinderGeometry(0.22, 0.28, 0.075, 8), pos: [0, 2.27, 0.02] },
        // 4 angled containment pylons rising around the rooftop emitter dish
        { geo: new THREE.BoxGeometry(0.042, 0.18, 0.055), pos: [-0.21, 2.33, 0.02], rot: [0, 0, -0.35] },
        { geo: new THREE.BoxGeometry(0.042, 0.18, 0.055), pos: [0.21, 2.33, 0.02], rot: [0, 0, 0.35] },
        { geo: new THREE.BoxGeometry(0.055, 0.18, 0.042), pos: [0, 2.33, -0.19], rot: [0.35, 0, 0] },
        { geo: new THREE.BoxGeometry(0.055, 0.18, 0.042), pos: [0, 2.33, 0.23], rot: [-0.35, 0, 0] },
      ]),
    );
    const cosmicMountMesh = new THREE.Mesh(cosmicMountGeo, materials.interiorDark);
    cosmicMountMesh.name = 'cosmicStructuralMounts';
    cosmicMountMesh.castShadow = true;
    cosmicExtra.add(cosmicMountMesh);

    // Glowing core emitter dish seated inside the rooftop stepped pedestal & rear hub
    const cosmicEmitterGlowGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.CylinderGeometry(0.15, 0.18, 0.04, 12), pos: [0, 2.315, 0.02] },
        { geo: new THREE.CylinderGeometry(0.09, 0.09, 0.06, 12), pos: [0, 1.48, -0.68], rot: [Math.PI * 0.5, 0, 0] },
      ]),
    );
    cosmicExtra.add(new THREE.Mesh(cosmicEmitterGlowGeo, materials.emissiveViolet));

    const haloAGeo = trackGeo(new THREE.TorusGeometry(1.18, 0.028, 10, 44));
    const haloA = new THREE.Mesh(haloAGeo, materials.goldAccent);
    this.cosmicHaloA.position.set(0, 1.48, -0.64);
    this.cosmicHaloA.rotation.order = 'YXZ';
    this.cosmicHaloA.add(haloA);
    cosmicExtra.add(this.cosmicHaloA);

    const haloBGeo = trackGeo(new THREE.TorusGeometry(1.02, 0.022, 10, 40));
    const haloB = new THREE.Mesh(haloBGeo, materials.emissiveViolet);
    this.cosmicHaloB.position.set(0, 1.48, -0.64);
    this.cosmicHaloB.rotation.order = 'YXZ';
    this.cosmicHaloB.add(haloB);
    cosmicExtra.add(this.cosmicHaloB);

    const coreGeo = trackGeo(new THREE.OctahedronGeometry(0.16, 0));
    const coreCrystal = new THREE.Mesh(coreGeo, materials.emissiveViolet);
    const coreRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.25, 0.018, 8, 24)),
      materials.goldAccent,
    );
    coreRing.rotation.x = Math.PI * 0.35;
    this.cosmicCoreOrb.position.set(0, 2.48, 0.02);
    this.cosmicCoreOrb.add(coreCrystal, coreRing);
    cosmicExtra.add(this.cosmicCoreOrb);

    this.chassisExtras = {
      retro: retroExtra,
      smart: smartExtra,
      twin: twinExtra,
      cyber: cyberExtra,
      cosmic: cosmicExtra,
    };
    for (const g of Object.values(this.chassisExtras)) {
      g.visible = false;
      this.bodyGroup.add(g);
    }
    this.chassisExtras.retro.visible = true;

    // =========================================================================
    // 8 PHYSICAL TOGGLEABLE 3D MODS (zero overlap even when all active on Era 5!)
    // =========================================================================
    // 1. ledCanopy (front marquee; anchored solidly onto cabinet roof via twin rear brackets)
    const ledCanopy = new THREE.Group();
    const canopyHousingGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(1.3, 0.16, 0.3), pos: [0, 2.27, 0.34] },
        // Twin rooftop anchor brackets securing marquee cleanly into cabinet top (y=2.14..2.22)
        { geo: new THREE.BoxGeometry(0.08, 0.12, 0.24), pos: [-0.46, 2.18, 0.20] },
        { geo: new THREE.BoxGeometry(0.08, 0.12, 0.24), pos: [0.46, 2.18, 0.20] },
      ]),
    );
    this.canopyBoxMesh = new THREE.Mesh(canopyHousingGeo, materials.trimChrome);

    const bulbLGeo = remapGeometryUv(
      new THREE.CylinderGeometry(0.032, 0.045, 0.055, 10),
      0.009,
      0.014,
      0.25,
      0.75,
    );
    const bulbRGeo = remapGeometryUv(
      new THREE.CylinderGeometry(0.032, 0.045, 0.055, 10),
      0.009,
      0.014,
      0.25,
      0.75,
    );
    const canopySignGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.PlaneGeometry(1.22, 0.13), pos: [0, 2.27, 0.495] },
        { geo: bulbLGeo, pos: [-0.42, 2.18, 0.44] },
        { geo: bulbRGeo, pos: [0.42, 2.18, 0.44] },
      ]),
    );
    this.canopySignMesh = new THREE.Mesh(canopySignGeo, materials.canopyMat);
    ledCanopy.add(this.canopyBoxMesh, this.canopySignMesh);

    // 2. sideSignboard (left rear edge, clear of front door arc, bolted via wall flanges)
    const sideSignboard = new THREE.Group();
    const signFrameGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(0.20, 0.042, 0.048), pos: [-0.70, 1.22, -0.14] },
        { geo: new THREE.BoxGeometry(0.20, 0.042, 0.048), pos: [-0.70, 1.88, -0.14] },
        // Wall mounting flange plates anchored into left cabinet side (x = -0.615)
        { geo: new THREE.BoxGeometry(0.03, 0.14, 0.12), pos: [-0.615, 1.22, -0.14] },
        { geo: new THREE.BoxGeometry(0.03, 0.14, 0.12), pos: [-0.615, 1.88, -0.14] },
        { geo: new THREE.BoxGeometry(0.06, 0.84, 0.24), pos: [-0.8, 1.55, -0.14] },
      ]),
    );
    const signFacesGeo = trackGeo(
      mergeStaticParts([
        {
          geo: new THREE.PlaneGeometry(0.22, 0.78),
          pos: [-0.835, 1.55, -0.14],
          rot: [0, -Math.PI * 0.5, 0],
        },
        { geo: new THREE.PlaneGeometry(0.22, 0.78), pos: [-0.8, 1.55, -0.015] },
      ]),
    );
    sideSignboard.add(
      new THREE.Mesh(signFrameGeo, materials.trimChrome),
      new THREE.Mesh(signFacesGeo, materials.signboardMat),
    );

    // 3. icReader (mounted cleanly on front door console below ledScreen)
    const icReader = new THREE.Group();
    const icPadMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.11, 0.115, 0.028)),
      materials.icReaderMat,
    );
    icPadMesh.position.set(0.78, 0.545, 0.145);
    icReader.add(icPadMesh);
    this.doorPivot.add(icReader);

    // 4. dualChute (mounts onto door pickup area replacing single trim)
    const dualChute = new THREE.Group();
    const dualTrimGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(0.98, 0.036, 0.05), pos: [0.62, 0.47, 0.138] },
        { geo: new THREE.BoxGeometry(0.055, 0.28, 0.08), pos: [0.62, 0.31, 0.11] },
      ]),
    );
    const dualLedsGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(0.18, 0.018, 0.02), pos: [0.38, 0.47, 0.16] },
        { geo: new THREE.BoxGeometry(0.18, 0.018, 0.02), pos: [0.86, 0.47, 0.16] },
      ]),
    );
    dualChute.add(
      new THREE.Mesh(dualTrimGeo, materials.trimChrome),
      new THREE.Mesh(dualLedsGeo, materials.emissiveCyan),
    );
    this.doorPivot.add(dualChute);

    // 5. coolingUnit (rear-right side at y = 1.48, z = -0.26, solidly bracketed to cabinet!)
    const coolingUnit = new THREE.Group();
    coolingUnit.position.set(0.78, 1.48, -0.26);
    this.coolingBoxMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.3, 0.54, 0.36)),
      materials.bodySecondary,
    );
    this.coolingBoxMesh.castShadow = true;

    const acHardwareGeo = trackGeo(
      mergeStaticParts([
        {
          geo: new THREE.CylinderGeometry(0.14, 0.14, 0.04, 16),
          pos: [0.15, 0.02, 0],
          rot: [0, 0, Math.PI * 0.5],
        },
        // Sturdy dark-steel wall mounting brackets & diagonal lower support struts into cabinet
        { geo: new THREE.BoxGeometry(0.16, 0.045, 0.30), pos: [-0.17, 0.22, 0] },
        { geo: new THREE.BoxGeometry(0.16, 0.045, 0.30), pos: [-0.17, -0.22, 0] },
        { geo: new THREE.BoxGeometry(0.032, 0.56, 0.32), pos: [-0.165, 0, 0] },
        { geo: new THREE.BoxGeometry(0.20, 0.035, 0.05), pos: [-0.10, -0.32, -0.10], rot: [0, 0, 0.62] },
        { geo: new THREE.BoxGeometry(0.20, 0.035, 0.05), pos: [-0.10, -0.32, 0.10], rot: [0, 0, 0.62] },
        // Refrigerant conduit entering cabinet wall cleanly
        { geo: new THREE.CylinderGeometry(0.022, 0.022, 0.32, 8), pos: [-0.14, -0.36, -0.04] },
        {
          geo: new THREE.CylinderGeometry(0.022, 0.022, 0.14, 8),
          pos: [-0.18, -0.50, -0.04],
          rot: [0, 0, Math.PI * 0.5],
        },
      ]),
    );
    const acHardwareMesh = new THREE.Mesh(acHardwareGeo, materials.interiorDark);

    this.coolingFanGroup.position.set(0.16, 0.02, 0);
    const fanBladesGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(0.012, 0.23, 0.042), rot: [0, 0, 0] },
        { geo: new THREE.BoxGeometry(0.012, 0.23, 0.042), rot: [Math.PI / 3, 0, 0] },
        { geo: new THREE.BoxGeometry(0.012, 0.23, 0.042), rot: [(2 * Math.PI) / 3, 0, 0] },
      ]),
    );
    this.coolingFanGroup.add(new THREE.Mesh(fanBladesGeo, materials.trimChrome));

    // Glowing cyan cryo-fin louvers (shown when chassisTier is cyber/cosmic)
    const cryoFinsGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(0.24, 0.022, 0.024), pos: [0.02, 0.16, 0.185] },
        { geo: new THREE.BoxGeometry(0.24, 0.022, 0.024), pos: [0.02, 0.08, 0.185] },
        { geo: new THREE.BoxGeometry(0.24, 0.022, 0.024), pos: [0.02, 0.0, 0.185] },
        { geo: new THREE.BoxGeometry(0.024, 0.32, 0.024), pos: [0.155, 0.02, -0.14] },
      ]),
    );
    this.coolingCryoFins = new THREE.Mesh(cryoFinsGeo, materials.emissiveCyan);
    this.coolingCryoFins.visible = false;
    coolingUnit.add(
      this.coolingBoxMesh,
      acHardwareMesh,
      this.coolingFanGroup,
      this.coolingCryoFins,
    );

    // 6. dronePad (rear roof helipad with deep twin support pylons reaching solidly into roof)
    const dronePad = new THREE.Group();
    dronePad.position.set(0, 2.26, -0.26);
    const padDeckGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.BoxGeometry(0.84, 0.04, 0.34), pos: [0, 0, 0] },
        // Deep twin support pylons + center spine anchoring solidly into roof on every chassis tier
        { geo: new THREE.BoxGeometry(0.075, 0.22, 0.10), pos: [-0.3, -0.11, 0.02] },
        { geo: new THREE.BoxGeometry(0.075, 0.22, 0.10), pos: [0.3, -0.11, 0.02] },
        { geo: new THREE.BoxGeometry(0.68, 0.05, 0.14), pos: [0, -0.10, 0.02] },
      ]),
    );
    const padSurfaceParts: MergePart[] = [
      {
        geo: createQuadrantPlaneGeometry(0.76, 0.28, 0.01, 0.49, 0.01, 0.49),
        pos: [0, 0.022, 0],
        rot: [-Math.PI * 0.5, 0, 0],
      },
    ];
    for (const [bx, bz] of [
      [-0.36, -0.13],
      [0.36, -0.13],
      [-0.36, 0.13],
      [0.36, 0.13],
    ] as const) {
      padSurfaceParts.push({
        geo: remapGeometryUv(
          new THREE.CylinderGeometry(0.022, 0.022, 0.036, 8),
          0.01,
          0.05,
          0.465,
          0.492,
        ),
        pos: [bx, 0.036, bz],
      });
    }
    const padSurfaceGeo = trackGeo(mergeStaticParts(padSurfaceParts));
    dronePad.add(
      new THREE.Mesh(padDeckGeo, materials.darkRubber),
      new THREE.Mesh(padSurfaceGeo, materials.facadeAtlasMat),
    );

    // 7. quantumCore (dorsal reactor with sculpted stepped base + 4 anchor buttresses + orbiting gyros)
    const quantumCore = new THREE.Group();
    quantumCore.position.set(0, 2.48, 0.02);
    const quantumBaseGeo = trackGeo(
      mergeStaticParts([
        // Stepped flanged plinth anchored cleanly into roof (y = -0.34..-0.24 local = 2.14..2.24 world)
        { geo: new THREE.CylinderGeometry(0.24, 0.30, 0.07, 10), pos: [0, -0.30, 0] },
        { geo: new THREE.CylinderGeometry(0.14, 0.19, 0.07, 10), pos: [0, -0.23, 0] },
        // Central reactor mast
        { geo: new THREE.CylinderGeometry(0.055, 0.085, 0.24, 10), pos: [0, -0.14, 0] },
        // 4 angled dark-metallic support buttresses cradling the emitter collar
        { geo: new THREE.BoxGeometry(0.035, 0.18, 0.045), pos: [-0.14, -0.21, 0], rot: [0, 0, -0.42] },
        { geo: new THREE.BoxGeometry(0.035, 0.18, 0.045), pos: [0.14, -0.21, 0], rot: [0, 0, 0.42] },
        { geo: new THREE.BoxGeometry(0.045, 0.18, 0.035), pos: [0, -0.21, -0.14], rot: [0.42, 0, 0] },
        { geo: new THREE.BoxGeometry(0.045, 0.18, 0.035), pos: [0, -0.21, 0.14], rot: [-0.42, 0, 0] },
      ]),
    );
    const mast = new THREE.Mesh(quantumBaseGeo, materials.interiorDark);
    const qCoreEmitterGeo = trackGeo(
      mergeStaticParts([
        { geo: new THREE.IcosahedronGeometry(0.095, 0), pos: [0, 0, 0] },
        { geo: new THREE.CylinderGeometry(0.09, 0.11, 0.035, 12), pos: [0, -0.12, 0] },
      ]),
    );
    const qCoreSphere = new THREE.Mesh(qCoreEmitterGeo, materials.emissiveViolet);
    const gyroA = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.165, 0.015, 8, 22)),
      materials.emissiveCyan,
    );
    const gyroB = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.205, 0.015, 8, 22)),
      materials.goldAccent,
    );
    this.quantumGyroOuter.add(gyroA);
    this.quantumGyroInner.add(gyroB);
    quantumCore.add(mast, qCoreSphere, this.quantumGyroOuter, this.quantumGyroInner);

    // 8. legendPlaque (gleaming gold plate mounted cleanly at y = 0.80 below showcase sill y = 0.91)
    const legendPlaque = new THREE.Group();
    const plaqueMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.44, 0.115, 0.018)),
      materials.plaqueMat,
    );
    plaqueMesh.position.set(0.64, 0.8, 0.138);
    legendPlaque.add(plaqueMesh);
    this.doorPivot.add(legendPlaque);

    this.modGroups = {
      ledCanopy,
      sideSignboard,
      icReader,
      dualChute,
      coolingUnit,
      dronePad,
      quantumCore,
      legendPlaque,
    };

    // Add world-space mods to bodyGroup (door-mounted ones are already on doorPivot)
    this.bodyGroup.add(ledCanopy, sideSignboard, coolingUnit, dronePad, quantumCore);
    for (const g of Object.values(this.modGroups)) {
      g.visible = false;
    }

    // World Anchor Nodes
    this.doorAnchorNode.position.set(0.0, 2.24, 0.24);
    this.coinAnchorNode.position.set(1.06, 0.96, 0.22);
    this.topAnchorNode.position.set(0.0, 2.38, 0.0);
    this.goldenCanAnchorNode.position.set(-0.98, 1.55, 0.26);
    this.chuteAnchorNode.position.set(0.0, 0.36, 0.56);
    this.rackAnchorNode.position.set(0.0, 1.25, 0.18);
    this.bodyGroup.add(
      this.doorAnchorNode,
      this.coinAnchorNode,
      this.topAnchorNode,
      this.goldenCanAnchorNode,
      this.chuteAnchorNode,
      this.rackAnchorNode,
    );
  }

  private applyChassisTier(tier: ChassisTier): void {
    const bodyMat = this.materials.getBodyMaterialForTier(tier);
    for (const mesh of this.paintedBodyMeshes) {
      mesh.material = bodyMat;
    }
    for (const t of Object.keys(this.chassisExtras) as ChassisTier[]) {
      this.chassisExtras[t].visible = t === tier;
    }

    // Shift coin hopper & cooling unit smoothly if twin wing expands right side
    const rightOffset = tier === 'twin' ? 0.49 : 0;
    this.coinHopperGroup.position.x = 0.75 + rightOffset;
    this.modGroups.coolingUnit.position.x = 0.78 + rightOffset;
    this.coinAnchorNode.position.x = 1.06 + rightOffset;

    // Style coolingUnit for cyber/cosmic vs classic chassis
    const isCryo = tier === 'cosmic' || tier === 'cyber';
    this.coolingBoxMesh.material = isCryo
      ? this.materials.cryoNavyMat
      : this.materials.bodySecondary;
    this.coolingCryoFins.visible = isCryo;

    this.lastTier = tier;
  }

  private updateShowcaseAndButtons(machine: VendingMachineState): void {
    const layoutKey = machine.slots.join('|') + ':' + machine.chassisTier;
    if (layoutKey === this.lastLayoutKey) return;
    this.lastLayoutKey = layoutKey;

    const counts: Record<DrinkVessel, number> = {
      short_can: 0,
      tall_can: 0,
      pet_bottle: 0,
      crystal_flask: 0,
    };

    const rowHasCosmic = machine.slots.some((s) => DRINK_MAP[s]?.temperature === 'cosmic');
    this.tempBarsMesh.geometry = rowHasCosmic
      ? this.tempBarsCosmicGeo
      : this.tempBarsStandardGeo;

    for (let row = 0; row < 3; row += 1) {
      const baseY = 1.68 - row * 0.33;

      for (let col = 0; col < 4; col += 1) {
        const slotIndex = (row + col) % 4;
        const drinkId = machine.slots[slotIndex] ?? machine.slots[0];
        const drink = DRINK_MAP[drinkId] ?? DRINKS[0];
        const bucket = this.showcaseInstances[drink.vessel];
        const i = counts[drink.vessel];
        counts[drink.vessel] += 1;

        const bx = 0.25 + col * 0.245;
        this.dummy.position.set(bx, baseY, 0.056);
        this.dummy.rotation.set(0, 0.15, 0);
        this.dummy.scale.setScalar(1.08);
        this.dummy.updateMatrix();
        bucket.mesh.setMatrixAt(i, this.dummy.matrix);

        const [ac, ar] = getDrinkAtlasCell(drink.id);
        bucket.atlasAttr.setXY(i, ac, ar);

        // Color button lens by drink temperature
        const btnIdx = row * 4 + col;
        if (drink.temperature === 'hot') {
          this.tmpColor.setHex(0xf97316);
        } else if (drink.temperature === 'cosmic') {
          this.tmpColor.setHex(0xc084fc);
        } else {
          this.tmpColor.setHex(0x38bdf8);
        }
        this.buttonLensInst.setColorAt(btnIdx, this.tmpColor);
      }
    }

    for (const v of VESSEL_TYPES) {
      const bucket = this.showcaseInstances[v];
      bucket.mesh.count = counts[v];
      bucket.mesh.visible = counts[v] > 0;
      if (counts[v] > 0) {
        bucket.mesh.instanceMatrix.needsUpdate = true;
        bucket.atlasAttr.needsUpdate = true;
      }
    }
    if (this.buttonLensInst.instanceColor) {
      this.buttonLensInst.instanceColor.needsUpdate = true;
    }
  }

  private updateInteriorRacks(machine: VendingMachineState): void {
    const ratio = THREE.MathUtils.clamp(
      machine.stock / Math.max(1, machine.maxStock),
      0,
      1,
    );
    const visibleSlots =
      machine.stock > 0 ? Math.max(1, Math.round(32 * ratio)) : 0;

    const rackKey = `${visibleSlots}:${machine.slots.join(',')}`;
    if (rackKey === this.lastRackKey) {
      return;
    }
    this.lastRackKey = rackKey;

    const counts: Record<DrinkVessel, number> = {
      short_can: 0,
      tall_can: 0,
      pet_bottle: 0,
      crystal_flask: 0,
    };

    const shelfSlopeTan = Math.tan(0.14);

    for (let depth = 0; depth < 2; depth += 1) {
      const sz = depth === 0 ? 0.04 : -0.12;
      for (let c = 0; c < 4; c += 1) {
        const sx = depth === 0 ? -0.375 + c * 0.22 : -0.285 + c * 0.22;
        for (let r = 0; r < 4; r += 1) {
          const linearIdx = depth * 16 + c * 4 + r;
          if (linearIdx >= visibleSlots) continue;

          const drinkId = machine.slots[r] ?? machine.slots[0];
          const drink = DRINK_MAP[drinkId] ?? DRINKS[0];
          const syShelf = 0.62 + r * 0.34;
          const sy = syShelf + 0.011 - (sz - -0.05) * shelfSlopeTan;

          const bucket = this.rackInstances[drink.vessel];
          const i = counts[drink.vessel];
          counts[drink.vessel] += 1;

          this.dummy.position.set(sx, sy, sz);
          this.dummy.rotation.set(0.14, (c * 0.55 + depth * 0.35) % 1.4, 0);
          this.dummy.scale.setScalar(1.38);
          this.dummy.updateMatrix();
          bucket.mesh.setMatrixAt(i, this.dummy.matrix);

          const [ac, ar] = getDrinkAtlasCell(drink.id);
          bucket.atlasAttr.setXY(i, ac, ar);
        }
      }
    }

    for (const v of VESSEL_TYPES) {
      const bucket = this.rackInstances[v];
      bucket.mesh.count = counts[v];
      bucket.mesh.visible = counts[v] > 0;
      if (counts[v] > 0) {
        bucket.mesh.instanceMatrix.needsUpdate = true;
        bucket.atlasAttr.needsUpdate = true;
      }
    }
  }

  private updateCoinHopperVisual(machine: VendingMachineState): void {
    const ratio = THREE.MathUtils.clamp(
      machine.uncollectedCash / Math.max(1, machine.hopperCapacity),
      0,
      1,
    );
    const coinCount =
      machine.uncollectedCash >= 10
        ? Math.max(2, Math.min(48, Math.round(48 * Math.pow(ratio, 0.65))))
        : 0;

    if (coinCount === this.lastCoinCount) return;
    this.lastCoinCount = coinCount;

    for (let i = 0; i < coinCount; i += 1) {
      const layer = Math.floor(i / 8);
      const cell = i % 8;
      const cx = -0.095 + (cell % 4) * 0.062 + ((layer % 2) - 0.5) * 0.012;
      const cz = -0.08 + Math.floor(cell / 4) * 0.13 + ((i % 3) - 1) * 0.014;
      const cy = -0.18 + layer * 0.056;
      this.dummy.position.set(cx, cy, cz);
      this.dummy.rotation.set(
        Math.PI * 0.42 + (cell % 3) * 0.14,
        (i * 0.7) % Math.PI,
        (layer * 0.4) % 0.5,
      );
      this.dummy.scale.setScalar(1.12);
      this.dummy.updateMatrix();
      this.coinHopperInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.coinHopperInst.count = coinCount;
    this.coinHopperInst.visible = coinCount > 0;
    if (coinCount > 0) {
      this.coinHopperInst.instanceMatrix.needsUpdate = true;
    }
  }

  public snapAnimations(): void {
    this.doorAngle = this.doorTarget;
    this.doorPivot.rotation.y = this.doorAngle;
    this.latchPivot.rotation.z = this.doorTarget < -0.1 ? -0.55 : 0;
    this.vendBounceTimer = 0;
    this.vendBounceIntensity = 0;
    this.displayFlashTimer = 0;
    this.bodyGroup.position.y = 0;
    this.bodyGroup.scale.set(1, 1, 1);
    if (this.doorTarget < -0.1) {
      const interiorMat = this.interiorLightGlow.material as THREE.MeshStandardMaterial;
      interiorMat.color.setHex(0x22d3ee);
      interiorMat.emissive.setHex(0x22d3ee);
      interiorMat.emissiveIntensity = 0.25 + Math.abs(this.doorAngle / 1.82) * 2.4;
    }
  }

  syncState(
    machine: VendingMachineState,
    metrics: MachineMetrics,
    era: EraId,
    dt: number,
    elapsed: number,
    snap = false,
  ): void {
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);

    if (machine.chassisTier !== this.lastTier) {
      this.applyChassisTier(machine.chassisTier);
    }

    // Toggle 8 physical mods
    this.modGroups.ledCanopy.visible = machine.mods.ledCanopy;
    this.modGroups.sideSignboard.visible = machine.mods.sideSignboard;
    this.modGroups.icReader.visible = machine.mods.icReader;
    this.modGroups.dualChute.visible = machine.mods.dualChute;
    this.singleChuteTrim.visible = !machine.mods.dualChute;
    this.modGroups.coolingUnit.visible = machine.mods.coolingUnit;
    this.modGroups.dronePad.visible = machine.mods.dronePad;
    this.modGroups.quantumCore.visible = machine.mods.quantumCore;
    this.modGroups.legendPlaque.visible = machine.mods.legendPlaque;

    // Position dronePad cleanly on rear roof bracket (higher only over cyber cowl)
    this.modGroups.dronePad.position.y = machine.chassisTier === 'cyber' ? 2.36 : 2.26;

    // Avoid top orb clash when both cosmic chassis & quantumCore mod are active
    this.cosmicCoreOrb.visible =
      this.chassisExtras.cosmic.visible && !this.modGroups.quantumCore.visible;

    // Evolve ledCanopy & front poster into futuristic cyan/violet style in Era >= 4 or cyber/cosmic
    const isFutureEra =
      era >= 4 || machine.chassisTier === 'cyber' || machine.chassisTier === 'cosmic';
    if (isFutureEra !== this.lastVisualEraFuture) {
      this.lastVisualEraFuture = isFutureEra;
      this.canopyBoxMesh.material = isFutureEra
        ? this.materials.cryoNavyMat
        : this.materials.trimChrome;
      this.canopySignMesh.material = isFutureEra
        ? this.materials.canopyFutureMat
        : this.materials.canopyMat;
      this.posterMesh.geometry = isFutureEra
        ? this.posterGeoCosmic
        : this.posterGeoClassic;
    }

    this.updateShowcaseAndButtons(machine);
    this.updateInteriorRacks(machine);
    this.updateCoinHopperVisual(machine);

    // Update dynamic LED display (only redraws canvas if changed)
    const priceLabel = `¥${formatNumber(Math.round(metrics.avgPrice), 0)}`;
    const statusLabel = machine.doorOpen
      ? 'OPEN • RESTOCK'
      : machine.stock <= 0
        ? 'SOLD OUT!'
        : `STK ${Math.floor(machine.stock)}/${Math.floor(machine.maxStock)}`;
    const ledAccent =
      machine.stock <= 0 ? '#ef4444' : era >= 5 ? '#c084fc' : '#38bdf8';
    const ledKey = `${machine.slots.join(',')}#${priceLabel}#${statusLabel}#${ledAccent}`;
    if (ledKey !== this.lastLedKey) {
      this.lastLedKey = ledKey;
      this.materials.updateLedDisplay(priceLabel, statusLabel, ledAccent);
    }

    // Hinged door animation (0 to -104 deg)
    this.doorTarget = machine.doorOpen ? -1.82 : 0;
    const doorAlpha = 1 - Math.exp(-11 * clampedDt);
    this.doorAngle += (this.doorTarget - this.doorAngle) * doorAlpha;
    this.doorPivot.rotation.y = this.doorAngle;

    // Handle latch twist when opening/open
    const latchTarget = machine.doorOpen ? -0.55 : 0;
    this.latchPivot.rotation.z += (latchTarget - this.latchPivot.rotation.z) * doorAlpha;

    // Bottleneck #1 Visual Cue: Low-Stock warm-red status pulse & empty showcase dimming
    const lowStockThreshold = Math.max(2, metrics.maxStock * 0.18);
    const isLowStock = machine.stock <= lowStockThreshold && !machine.doorOpen;
    const isEmpty = machine.stock <= 0 && !machine.doorOpen;
    const lowPulse = 0.5 + 0.5 * Math.sin(elapsed * (isEmpty ? 6.5 : 4.2));

    const interiorMat = this.interiorLightGlow.material as THREE.MeshStandardMaterial;
    if (isLowStock) {
      interiorMat.color.setHex(0xff5544);
      interiorMat.emissive.setHex(0xef4444);
      interiorMat.emissiveIntensity =
        (isEmpty ? 1.1 : 0.75) + lowPulse * (isEmpty ? 1.35 : 0.95);

      this.billMouthMat.color.setHex(0xff5544);
      this.billMouthMat.emissive.setHex(0xef4444);
      this.billMouthMat.emissiveIntensity = (isEmpty ? 1.0 : 0.7) + lowPulse * 1.4;
    } else {
      interiorMat.color.setHex(0x22d3ee);
      interiorMat.emissive.setHex(0x22d3ee);
      interiorMat.emissiveIntensity = 0.25 + Math.abs(this.doorAngle / 1.82) * 2.4;

      this.billMouthMat.color.setHex(0x22c55e);
      this.billMouthMat.emissive.setHex(0x22c55e);
      this.billMouthMat.emissiveIntensity = 1.55;
    }

    // Showcase shelf luminance flash (from triggerVendBounce) & empty/low-stock glow modulation
    this.displayFlashTimer = Math.max(0, this.displayFlashTimer - clampedDt);
    const flashAlpha = this.displayFlashTimer > 0 ? this.displayFlashTimer / 0.16 : 0;
    const flashBoost = flashAlpha * 0.55;
    if (isEmpty) {
      this.displayBackMat.emissive.lerpColors(
        this.baseDisplayEmissiveColor,
        this.lowStockTintColor,
        0.35 + lowPulse * 0.2,
      );
      this.displayBackMat.emissiveIntensity =
        this.baseDisplayEmissiveIntensity * (0.42 + lowPulse * 0.24) + flashBoost;
    } else if (isLowStock) {
      this.displayBackMat.emissive.lerpColors(
        this.baseDisplayEmissiveColor,
        this.lowStockTintColor,
        0.16 + lowPulse * 0.16,
      );
      this.displayBackMat.emissiveIntensity =
        this.baseDisplayEmissiveIntensity * (0.86 + lowPulse * 0.22) + flashBoost;
    } else {
      this.displayBackMat.emissive.copy(this.baseDisplayEmissiveColor);
      this.displayBackMat.emissiveIntensity =
        this.baseDisplayEmissiveIntensity + flashBoost;
    }

    // Swinging pickup chute flap spring
    const flapAccel = -this.flapAngle * 140 - this.flapVel * 14;
    this.flapVel += flapAccel * clampedDt;
    this.flapAngle += this.flapVel * clampedDt;
    if (Math.abs(this.flapAngle) < 0.002 && Math.abs(this.flapVel) < 0.01) {
      this.flapAngle = 0;
      this.flapVel = 0;
    }
    this.flapPivot.rotation.x = -Math.max(0, this.flapAngle);

    // Chute drop can fall/roll animation inside pickup well
    if (this.chuteDropTimer > 0) {
      this.chuteDropTimer = Math.max(0, this.chuteDropTimer - clampedDt);
      const t = 1 - this.chuteDropTimer / this.chuteDropDuration;
      this.chuteDropMesh.visible = true;
      this.chuteDropMesh.position.set(
        0.62,
        0.38 - Math.sin(t * Math.PI * 0.5) * 0.16,
        0.04 + t * 0.05,
      );
      this.chuteDropMesh.rotation.set(t * 2.2, 0.2, Math.PI * 0.45);
      if (this.chuteDropTimer <= 0) {
        this.chuteDropMesh.visible = false;
      }
    }

    // Button press flash decay
    if (this.buttonFlashTimer > 0) {
      this.buttonFlashTimer = Math.max(0, this.buttonFlashTimer - clampedDt);
      if (this.buttonFlashTimer <= 0 && this.buttonFlashIndex >= 0) {
        this.tmpColor.setHex(0x38bdf8);
        this.buttonLensInst.setColorAt(this.buttonFlashIndex, this.tmpColor);
        if (this.buttonLensInst.instanceColor) this.buttonLensInst.instanceColor.needsUpdate = true;
        this.buttonFlashIndex = -1;
      }
    }

    // Restock settle, tactile vend kickback bounce & coin pulse squash-stretch
    this.restockBounce = Math.max(0, this.restockBounce - clampedDt * 4.5);
    this.coinPulse = Math.max(0, this.coinPulse - clampedDt * 5.0);

    let vendStretch = 0;
    let vendHopY = 0;
    if (this.vendBounceTimer > 0) {
      this.vendBounceTimer = Math.max(0, this.vendBounceTimer - clampedDt);
      const p = 1 - this.vendBounceTimer / this.vendBounceDuration;
      // Snappy damped spring: peaks at +0.035*i, dips to -0.020*i, settles cleanly at 0
      vendStretch =
        Math.sin(p * Math.PI * 2) *
        Math.exp(-1.12 * p) *
        0.046 *
        this.vendBounceIntensity;
      if (p < 0.55) {
        vendHopY = Math.sin((p / 0.55) * Math.PI) * 0.026 * this.vendBounceIntensity;
      }
      if (this.vendBounceTimer <= 0) {
        this.vendBounceIntensity = 0;
      }
    }

    const restockSquash = -Math.sin(this.restockBounce * Math.PI) * 0.035;
    const scaleY = THREE.MathUtils.clamp(1 + restockSquash + vendStretch, 0.9, 1.12);
    const stretchXZ = 1 / Math.sqrt(scaleY);
    this.bodyGroup.scale.set(stretchXZ, scaleY, stretchXZ);
    this.bodyGroup.position.y = vendHopY;

    const hopperScale = 1 + Math.sin(this.coinPulse * Math.PI) * 0.12;
    this.coinHopperGroup.scale.setScalar(hopperScale);

    // Hopper full alert pulse
    const hopperFillRatio =
      machine.uncollectedCash / Math.max(1, machine.hopperCapacity);
    const hopperStatusMat = this.hopperStatusBar.material as THREE.MeshStandardMaterial;
    if (hopperFillRatio >= 0.8) {
      hopperStatusMat.emissive.setHex(0xf59e0b);
      hopperStatusMat.emissiveIntensity = 1.6 + Math.sin(elapsed * 8) * 0.9;
    } else if (machine.uncollectedCash > 0) {
      hopperStatusMat.emissive.setHex(0x22c55e);
      hopperStatusMat.emissiveIntensity = 1.0;
    } else {
      hopperStatusMat.emissive.setHex(0x1e293b);
      hopperStatusMat.emissiveIntensity = 0.2;
    }

    // Active mechanical/cosmic animations
    if (this.modGroups.coolingUnit.visible) {
      this.coolingFanGroup.rotation.x += clampedDt * 12;
    }
    if (this.modGroups.quantumCore.visible) {
      this.quantumGyroOuter.rotation.set(elapsed * 1.4, elapsed * 1.9, 0);
      this.quantumGyroInner.rotation.set(-elapsed * 1.7, elapsed * 1.1, elapsed * 0.9);
    }
    if (this.chassisExtras.cyber.visible) {
      this.cyberHoloRing.position.y = 2.42 + Math.sin(elapsed * 2.5) * 0.04;
      this.cyberHoloRing.rotation.z = elapsed * 0.8;
    }
    if (this.chassisExtras.cosmic.visible) {
      this.cosmicHaloA.rotation.set(Math.sin(elapsed * 0.8) * 0.12, Math.cos(elapsed * 0.5) * 0.16, elapsed * 0.7);
      this.cosmicHaloB.rotation.set(-0.12, 0.16, -elapsed * 0.95);
      if (this.cosmicCoreOrb.visible) {
        this.cosmicCoreOrb.position.y = 2.48 + Math.sin(elapsed * 2.2) * 0.05;
        this.cosmicCoreOrb.rotation.y = elapsed * 1.4;
      }
    }

    if (snap) {
      this.snapAnimations();
    }
  }

  triggerVendBounce(intensity = 1.0): void {
    const clamped = THREE.MathUtils.clamp(intensity, 0.2, 2.2);
    this.vendBounceIntensity = Math.max(this.vendBounceIntensity * 0.5, clamped);
    this.vendBounceTimer = this.vendBounceDuration;
    this.displayFlashTimer = 0.16;

    // Stronger pickup chute flap swing
    this.flapVel = Math.max(this.flapVel, 7.8 + clamped * 3.2);
    this.flapAngle = Math.max(this.flapAngle, Math.min(0.45, 0.18 + clamped * 0.1));
  }

  triggerVendDrop(drinkId: DrinkId, isIc: boolean): void {
    // Kick pickup chute flap outward
    this.flapVel = Math.max(this.flapVel, 7.2);
    this.flapAngle = Math.max(this.flapAngle, 0.18);

    // Show falling drink inside chute
    this.chuteDropMesh.geometry = this.chuteDropGeos[drinkId] ?? this.chuteDropGeos.coffee_black;
    this.chuteDropTimer = this.chuteDropDuration;
    this.chuteDropMesh.visible = true;

    // Flash a corresponding button on the showcase
    const idx = Math.abs(drinkId.length * 3 + (isIc ? 1 : 0)) % 12;
    this.buttonFlashIndex = idx;
    this.buttonFlashTimer = 0.22;
    this.tmpColor.setHex(isIc ? 0x67e8f9 : 0xfde047);
    this.buttonLensInst.setColorAt(idx, this.tmpColor);
    if (this.buttonLensInst.instanceColor) {
      this.buttonLensInst.instanceColor.needsUpdate = true;
    }
  }

  triggerRestockImpulse(): void {
    this.restockBounce = 1.0;
    this.lastRackKey = '';
  }

  triggerCoinCollectImpulse(): void {
    this.coinPulse = 1.0;
    this.lastCoinCount = -1;
  }

  getWorldAnchors(): MachineWorldAnchors {
    this.root.updateWorldMatrix(true, true);
    const doorAnchor = new THREE.Vector3();
    const coinAnchor = new THREE.Vector3();
    const topAnchor = new THREE.Vector3();
    const goldenCanAnchor = new THREE.Vector3();
    const chuteAnchor = new THREE.Vector3();
    const rackAnchor = new THREE.Vector3();

    this.doorAnchorNode.getWorldPosition(doorAnchor);
    this.coinAnchorNode.getWorldPosition(coinAnchor);
    this.topAnchorNode.getWorldPosition(topAnchor);
    this.goldenCanAnchorNode.getWorldPosition(goldenCanAnchor);
    this.chuteAnchorNode.getWorldPosition(chuteAnchor);
    this.rackAnchorNode.getWorldPosition(rackAnchor);

    return {
      doorAnchor,
      coinAnchor,
      topAnchor,
      goldenCanAnchor,
      chuteAnchor,
      rackAnchor,
    };
  }

  getHitTargets(): MachineHitTarget[] {
    return this.hitTargets;
  }

  dispose(): void {
    for (const g of this.ownedGeometries) {
      g.dispose();
    }
    for (const m of this.ownedMaterials) {
      m.dispose();
    }
  }
}

export function buildVendingMachineRig(materials: MaterialLibrary): VendingMachineRig {
  return new VendingMachineRig(materials);
}
