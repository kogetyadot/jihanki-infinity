import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DRINK_MAP, DRINKS, SITE_MAP } from '../data/catalog';
import {
  DrinkId,
  DrinkVessel,
  GameState,
  MachineMetrics,
  SiteId,
  VendingMachineState,
} from '../types/game';
import { MaterialLibrary } from '../assets/MaterialLibrary';
import { getDrinkAtlasCell } from '../assets/ProceduralTextures';
import { MachineWorldAnchors } from '../assets/VendingMachineFactory';
import { createSeededRandom, SeededRandom } from '../utils/random';

interface PedestrianAgent {
  active: boolean;
  isRegular: boolean;
  isKenji: boolean;
  phase: 'walk_in' | 'browse' | 'press' | 'happy' | 'walk_out';
  x: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  exitX: number;
  speed: number;
  timer: number;
  happyDuration: number;
  walkCycle: number;
  hopHeight: number;
  hasDrink: boolean;
  hasCrate: boolean;
  drinkColor: THREE.Color;
  shirtColor: THREE.Color;
  hairColor: THREE.Color;
  pantsColor: THREE.Color;
}

function easeOutBack(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = clamped - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

interface FlyingDrink {
  active: boolean;
  vessel: DrinkVessel;
  drinkId: DrinkId;
  start: THREE.Vector3;
  ctrl: THREE.Vector3;
  end: THREE.Vector3;
  age: number;
  duration: number;
  spinSpeed: number;
}

interface FlyingCoin {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  spin: number;
}

export interface LivingWorldUpdateParams {
  siteId: SiteId;
  machine: VendingMachineState;
  metrics: MachineMetrics;
  state: GameState;
  anchors: MachineWorldAnchors;
  walkway: {
    minX: number;
    maxX: number;
    walkZ: number;
    stopX: number;
    stopZ: number;
  };
  superFeverActive?: boolean;
}

const MAX_ACTORS = 9; // up to 7 pedestrians + 1 regular + 1 Kenji
const MAX_FLYING_DRINKS = 18;
const MAX_FLYING_COINS = 42;
const MAX_DRONES = 3;

const SHIRT_PALETTE = [
  0x2563eb, 0xe11d48, 0x059669, 0xd97706, 0x7c3aed, 0x0891b2, 0x475569,
];
const HAIR_PALETTE = [0x1e1b18, 0x4a3525, 0x0f172a, 0x713f12, 0x334155];
const PANTS_PALETTE = [0x1e293b, 0x334155, 0x3f3f46, 0x1e3a5f];

export class LivingWorld {
  readonly root = new THREE.Group();

  private readonly rng: SeededRandom;
  private readonly materials: MaterialLibrary;
  private currentSite: SiteId = 'alley';

  // Instanced Articulated Pedestrians (7 draw calls total for all 9 characters!)
  private readonly headInst: THREE.InstancedMesh;
  private readonly hairInst: THREE.InstancedMesh;
  private readonly torsoInst: THREE.InstancedMesh;
  private readonly limbInst: THREE.InstancedMesh; // 4 per actor (2 arms + 2 legs)
  private readonly propInst: THREE.InstancedMesh; // Kenji crate
  private readonly heldCanInst: THREE.InstancedMesh; // Drink-colored mini can held by buyers (+1 DC)
  private readonly shadowInst: THREE.InstancedMesh; // Soft circular contact shadows (+1 DC)

  // Kei-Van Delivery Truck
  private readonly keiVanGroup = new THREE.Group();
  private readonly keiVanWheels: THREE.Mesh[] = [];
  private keiVanProgress = 0.48;
  private kenjiWasActive = false;
  private keiVanWasActive = false;

  // Delivery Drones (up to 3)
  private readonly droneBodyInst: THREE.InstancedMesh;
  private readonly droneRotorInst: THREE.InstancedMesh;
  private readonly droneCrateInst: THREE.InstancedMesh;

  // Flying / Falling Drinks (instanced by vessel)
  private readonly flyingDrinkMeshes: Record<
    DrinkVessel,
    { mesh: THREE.InstancedMesh; atlasAttr: THREE.InstancedBufferAttribute }
  >;

  // Coin Fountain
  private readonly coinFountainInst: THREE.InstancedMesh;

  // Golden Lucky Can
  private readonly goldenGroup = new THREE.Group();
  private readonly goldenHalo: THREE.Mesh;
  private readonly goldenHitMesh: THREE.Mesh;

  private readonly actors: PedestrianAgent[] = [];
  private readonly flyingDrinks: FlyingDrink[] = [];
  private readonly flyingCoins: FlyingCoin[] = [];
  private drinkCursor = 0;
  private coinCursor = 0;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly tmpVec = new THREE.Vector3();

  constructor(materials: MaterialLibrary, rngSeed = 101) {
    this.materials = materials;
    this.rng = createSeededRandom(rngSeed);
    this.root.name = 'LivingWorld';

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.ownedGeometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      this.ownedMaterials.push(m);
      return m;
    };

    // -------------------------------------------------------------------------
    // 1. INSTANCED ARTICULATED CHARACTER PARTS
    // -------------------------------------------------------------------------
    const headGeo = trackGeo(new THREE.SphereGeometry(0.115, 12, 10));
    const hairGeo = trackGeo(new THREE.SphereGeometry(0.122, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58));
    const torsoGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.135, 0.34, 10));
    const limbGeo = trackGeo(new THREE.CapsuleGeometry(0.042, 0.22, 4, 8));
    const propGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.16, 0.16));
    const heldCanGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.115, 10));
    const heldCanMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.28,
        metalness: 0.45,
        envMapIntensity: 1.0,
      }),
    );
    const shadowGeo = trackGeo(new THREE.PlaneGeometry(0.48, 0.48));
    shadowGeo.rotateX(-Math.PI * 0.5);
    const pedShadowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: materials.textures.contactShadowTex,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );

    this.headInst = new THREE.InstancedMesh(headGeo, materials.pedSkinInstancedMat, MAX_ACTORS);
    this.hairInst = new THREE.InstancedMesh(hairGeo, materials.pedDarkInstancedMat, MAX_ACTORS);
    this.torsoInst = new THREE.InstancedMesh(torsoGeo, materials.pedClothInstancedMat, MAX_ACTORS);
    this.limbInst = new THREE.InstancedMesh(limbGeo, materials.pedDarkInstancedMat, MAX_ACTORS * 4);
    this.propInst = new THREE.InstancedMesh(propGeo, materials.pedClothInstancedMat, MAX_ACTORS);
    this.heldCanInst = new THREE.InstancedMesh(heldCanGeo, heldCanMat, MAX_ACTORS);
    this.shadowInst = new THREE.InstancedMesh(shadowGeo, pedShadowMat, MAX_ACTORS);

    for (const inst of [
      this.headInst,
      this.hairInst,
      this.torsoInst,
      this.limbInst,
      this.propInst,
      this.heldCanInst,
      this.shadowInst,
    ]) {
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      inst.frustumCulled = false;
      inst.castShadow = inst === this.torsoInst || inst === this.headInst;
      this.root.add(inst);
    }

    const initialMidgroundSlots: Array<{ x: number; z: number; yaw: number; phase: 'walk_in' | 'browse' }> = [
      { x: -1.95, z: 1.55, yaw: Math.PI * 0.68, phase: 'walk_in' },
      { x: 1.55, z: 0.95, yaw: -Math.PI * 0.62, phase: 'walk_in' },
      { x: 0.45, z: 1.62, yaw: Math.PI * 0.92, phase: 'browse' },
      { x: -2.85, z: 1.38, yaw: Math.PI * 0.55, phase: 'walk_in' },
      { x: 2.35, z: 1.35, yaw: -Math.PI * 0.55, phase: 'walk_in' },
      { x: -0.95, z: 2.08, yaw: Math.PI * 0.78, phase: 'walk_in' },
      { x: 1.25, z: 1.95, yaw: -Math.PI * 0.82, phase: 'browse' },
      { x: -2.25, z: 2.25, yaw: Math.PI * 0.50, phase: 'walk_in' },
    ];

    for (let i = 0; i < MAX_ACTORS; i += 1) {
      const isKenji = i === MAX_ACTORS - 1;
      const isRegular = i === 0;
      const dir = i % 2 === 0 ? 1 : -1;
      const slot = initialMidgroundSlots[i] ?? { x: -1.5, z: 1.25, yaw: Math.PI * 0.5, phase: 'walk_in' as const };
      this.actors.push({
        active: i < 3,
        isRegular,
        isKenji,
        phase: isKenji ? 'walk_in' : slot.phase,
        x: isKenji ? -1.35 : slot.x,
        z: isKenji ? 0.85 : slot.z,
        yaw: isKenji ? Math.PI * 0.32 : slot.yaw,
        targetX: isKenji ? -1.35 : this.rng.range(-0.45, 0.45),
        targetZ: isKenji ? 0.85 : 1.12 + this.rng.range(-0.06, 0.16),
        exitX: -dir * 4.9,
        speed: isKenji ? 1.65 : this.rng.range(0.75, 1.15),
        timer: this.rng.range(0.4, 2.2),
        happyDuration: 0.24,
        walkCycle: this.rng.range(0, Math.PI * 2),
        hopHeight: 0.14,
        hasDrink: false,
        hasCrate: isKenji,
        drinkColor: new THREE.Color(DRINKS[0].primaryColor),
        shirtColor: new THREE.Color(
          isKenji ? 0x0284c7 : this.rng.pick(SHIRT_PALETTE),
        ),
        hairColor: new THREE.Color(
          isKenji ? 0x1d4ed8 : this.rng.pick(HAIR_PALETTE),
        ),
        pantsColor: new THREE.Color(
          isKenji ? 0x1e293b : this.rng.pick(PANTS_PALETTE),
        ),
      });
    }

    // -------------------------------------------------------------------------
    // 2. KEI-VAN DELIVERY TRUCK
    // -------------------------------------------------------------------------
    this.keiVanGroup.name = 'KeiVanDelivery';
    this.keiVanGroup.position.set(2.22, 0.0, 0.28);
    this.keiVanGroup.visible = false;
    this.root.add(this.keiVanGroup);

    const vanCab = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.68, 0.72, 0.88)),
      materials.bodySmart,
    );
    vanCab.position.set(0.55, 0.48, 0);
    vanCab.castShadow = true;
    const vanCargo = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.18, 0.82, 0.92)),
      materials.bodySecondary,
    );
    vanCargo.position.set(-0.34, 0.54, 0);
    vanCargo.castShadow = true;
    const vanStripe = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.2, 0.18, 0.94)),
      materials.bodyRetro,
    );
    vanStripe.position.set(-0.34, 0.56, 0);
    const vanGlass = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.05, 0.32, 0.76)),
      materials.glassClear,
    );
    vanGlass.position.set(0.89, 0.62, 0);
    const vanHeadlight = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.04, 0.12, 0.68)),
      materials.emissiveWarm,
    );
    vanHeadlight.position.set(0.90, 0.28, 0);
    this.keiVanGroup.add(vanCab, vanCargo, vanStripe, vanGlass, vanHeadlight);

    const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 12));
    wheelGeo.rotateX(Math.PI * 0.5);
    for (const [wx, wz] of [
      [-0.58, -0.44],
      [0.56, -0.44],
      [-0.58, 0.44],
      [0.56, 0.44],
    ]) {
      const wheel = new THREE.Mesh(wheelGeo, materials.darkRubber);
      wheel.position.set(wx, 0.16, wz);
      this.keiVanGroup.add(wheel);
      this.keiVanWheels.push(wheel);
    }

    // -------------------------------------------------------------------------
    // 3. DELIVERY DRONES (up to 3)
    // -------------------------------------------------------------------------
    const droneHull = new THREE.BoxGeometry(0.26, 0.09, 0.20);
    const droneBoom = new THREE.BoxGeometry(0.50, 0.028, 0.036);
    droneBoom.translate(0, 0.034, 0);
    const droneHubL = new THREE.CylinderGeometry(0.026, 0.032, 0.056, 8);
    droneHubL.translate(-0.22, 0.056, 0);
    const droneHubR = new THREE.CylinderGeometry(0.026, 0.032, 0.056, 8);
    droneHubR.translate(0.22, 0.056, 0);
    const mergedDroneBody = mergeGeometries([droneHull, droneBoom, droneHubL, droneHubR], false);
    droneHull.dispose();
    droneBoom.dispose();
    droneHubL.dispose();
    droneHubR.dispose();
    const droneBodyGeo = trackGeo(mergedDroneBody ?? new THREE.BoxGeometry(0.32, 0.1, 0.24));
    const droneRotorGeo = trackGeo(new THREE.TorusGeometry(0.105, 0.014, 6, 14));
    droneRotorGeo.rotateX(Math.PI * 0.5);
    const droneCrateGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.14, 0.18));

    this.droneBodyInst = new THREE.InstancedMesh(droneBodyGeo, materials.bodyCyber, MAX_DRONES);
    this.droneRotorInst = new THREE.InstancedMesh(droneRotorGeo, materials.emissiveCyan, MAX_DRONES * 2);
    this.droneCrateInst = new THREE.InstancedMesh(droneCrateGeo, materials.bodyRetro, MAX_DRONES);
    for (const dInst of [this.droneBodyInst, this.droneRotorInst, this.droneCrateInst]) {
      dInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      dInst.frustumCulled = false;
      dInst.count = 0;
      this.root.add(dInst);
    }

    // -------------------------------------------------------------------------
    // 4. FLYING / FALLING DRINK VESSELS
    // -------------------------------------------------------------------------
    const createDrinkBucket = (vessel: DrinkVessel) => {
      const geo = trackGeo(materials.vesselGeometries[vessel].clone());
      const arr = new Float32Array(MAX_FLYING_DRINKS * 2);
      const attr = new THREE.InstancedBufferAttribute(arr, 2);
      attr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aAtlasCell', attr);
      const mesh = new THREE.InstancedMesh(geo, materials.drinkAtlasInstancedMat, MAX_FLYING_DRINKS);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.root.add(mesh);
      return { mesh, atlasAttr: attr };
    };

    this.flyingDrinkMeshes = {
      short_can: createDrinkBucket('short_can'),
      tall_can: createDrinkBucket('tall_can'),
      pet_bottle: createDrinkBucket('pet_bottle'),
      crystal_flask: createDrinkBucket('crystal_flask'),
    };

    for (let i = 0; i < MAX_FLYING_DRINKS; i += 1) {
      this.flyingDrinks.push({
        active: false,
        vessel: 'short_can',
        drinkId: 'coffee_black',
        start: new THREE.Vector3(),
        ctrl: new THREE.Vector3(),
        end: new THREE.Vector3(),
        age: 0,
        duration: 0.45,
        spinSpeed: 8,
      });
    }

    // -------------------------------------------------------------------------
    // 5. COIN FOUNTAIN
    // -------------------------------------------------------------------------
    this.coinFountainInst = new THREE.InstancedMesh(
      materials.coinGeometry,
      materials.goldAccent,
      MAX_FLYING_COINS,
    );
    this.coinFountainInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coinFountainInst.frustumCulled = false;
    this.coinFountainInst.count = 0;
    this.root.add(this.coinFountainInst);

    for (let i = 0; i < MAX_FLYING_COINS; i += 1) {
      this.flyingCoins.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.7,
        spin: 8,
      });
    }

    // -------------------------------------------------------------------------
    // 6. GOLDEN LUCKY CAN (clickable world bonus)
    // -------------------------------------------------------------------------
    this.goldenGroup.name = 'GoldenLuckyCan';
    this.goldenGroup.visible = false;
    this.root.add(this.goldenGroup);

    const goldenBody = new THREE.Mesh(
      trackGeo(materials.vesselGeometries.tall_can.clone()),
      materials.goldAccent,
    );
    goldenBody.scale.setScalar(2.45);
    goldenBody.position.y = -0.18;
    goldenBody.castShadow = true;

    this.goldenHalo = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.24, 0.022, 8, 24)),
      materials.emissiveWarm,
    );
    this.goldenHalo.rotation.x = Math.PI * 0.35;

    const hitMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));
    this.goldenHitMesh = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.38, 10, 8)),
      hitMat,
    );
    this.goldenHitMesh.name = 'goldenCanHitTarget';
    this.goldenGroup.add(goldenBody, this.goldenHalo, this.goldenHitMesh);
  }

  setSite(siteId: SiteId): void {
    if (this.currentSite === siteId) return;
    this.currentSite = siteId;
    const regColor = SITE_MAP[siteId]?.regularNpc.outfitColor ?? '#2563eb';
    if (this.actors[0]) {
      this.actors[0].shirtColor.set(regColor);
    }
  }

  private spawnDrinkArc(
    drinkId: DrinkId,
    start: THREE.Vector3,
    ctrl: THREE.Vector3,
    end: THREE.Vector3,
    duration: number,
  ): void {
    const slot = this.flyingDrinks[this.drinkCursor];
    this.drinkCursor = (this.drinkCursor + 1) % MAX_FLYING_DRINKS;
    const def = DRINK_MAP[drinkId] ?? DRINKS[0];
    slot.active = true;
    slot.vessel = def.vessel;
    slot.drinkId = def.id;
    slot.start.copy(start);
    slot.ctrl.copy(ctrl);
    slot.end.copy(end);
    slot.age = 0;
    slot.duration = duration;
    slot.spinSpeed = this.rng.range(6, 12);
  }

  onVendDrop(drinkId: DrinkId, _isIc: boolean, anchors: MachineWorldAnchors): void {
    // Pick a pressing/browsing actor to receive the drink and perform Beat 2 joy hop
    const buyer = this.actors.find(
      (a) => a.active && !a.isKenji && (a.phase === 'press' || a.phase === 'browse'),
    );
    const endPos = buyer
      ? new THREE.Vector3(buyer.x, 0.72, buyer.z)
      : new THREE.Vector3(
          anchors.chuteAnchor.x + this.rng.range(-0.28, 0.28),
          0.25,
          anchors.chuteAnchor.z + 0.35,
        );
    const ctrl = new THREE.Vector3(
      (anchors.chuteAnchor.x + endPos.x) * 0.5,
      Math.max(anchors.chuteAnchor.y, endPos.y) + 0.42,
      (anchors.chuteAnchor.z + endPos.z) * 0.5 + 0.18,
    );
    this.spawnDrinkArc(drinkId, anchors.chuteAnchor, ctrl, endPos, 0.38);

    if (buyer) {
      const drinkDef = DRINK_MAP[drinkId] ?? DRINKS[0];
      buyer.phase = 'happy';
      buyer.hasDrink = true;
      buyer.drinkColor.set(drinkDef.primaryColor);
      buyer.happyDuration = 0.24;
      buyer.timer = 0.24;
      buyer.hopHeight = 0.14;
    }
  }

  onRestock(
    added: number,
    manual: boolean,
    anchors: MachineWorldAnchors,
    slots: DrinkId[],
  ): void {
    const count = Math.min(manual ? 6 : 3, Math.max(2, Math.ceil(added / 4)));
    for (let i = 0; i < count; i += 1) {
      const drinkId = slots[i % slots.length] ?? 'coffee_black';
      const start = new THREE.Vector3(
        -1.35 + this.rng.range(-0.2, 0.2),
        0.55 + this.rng.range(0, 0.35),
        0.75,
      );
      const end = new THREE.Vector3(
        anchors.rackAnchor.x + this.rng.range(-0.35, 0.35),
        anchors.rackAnchor.y + this.rng.range(-0.35, 0.38),
        anchors.rackAnchor.z,
      );
      const ctrl = new THREE.Vector3(
        (start.x + end.x) * 0.5,
        Math.max(start.y, end.y) + 0.48,
        Math.max(start.z, end.z) + 0.25,
      );
      this.spawnDrinkArc(drinkId, start, ctrl, end, 0.34 + i * 0.04);
    }
  }

  onCollectCoins(_amount: number, manual: boolean, anchors: MachineWorldAnchors): void {
    const count = manual ? 22 : 10;
    for (let i = 0; i < count; i += 1) {
      const c = this.flyingCoins[this.coinCursor];
      this.coinCursor = (this.coinCursor + 1) % MAX_FLYING_COINS;
      c.active = true;
      c.age = 0;
      c.life = this.rng.range(0.55, 0.9);
      c.x = anchors.coinAnchor.x + this.rng.range(-0.08, 0.08);
      c.y = anchors.coinAnchor.y + this.rng.range(-0.05, 0.12);
      c.z = anchors.coinAnchor.z + this.rng.range(-0.08, 0.08);
      c.vx = this.rng.range(-0.75, 0.85);
      c.vy = this.rng.range(2.2, 3.8);
      c.vz = this.rng.range(-0.4, 0.95);
      c.spin = this.rng.range(10, 18);
    }
  }

  getGoldenCanHitTarget(): THREE.Object3D | null {
    return this.goldenGroup.visible ? this.goldenHitMesh : null;
  }

  getGoldenCanWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    this.goldenGroup.updateWorldMatrix(true, false);
    return this.goldenGroup.getWorldPosition(out);
  }

  update(
    dt: number,
    elapsed: number,
    params: LivingWorldUpdateParams,
    superFeverActive = false,
  ): void {
    this.syncAndUpdate(dt, elapsed, params, superFeverActive);
  }

  syncAndUpdate(
    dt: number,
    elapsed: number,
    params: LivingWorldUpdateParams,
    superFeverActive = false,
  ): void {
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);
    this.setSite(params.siteId);

    const { state, metrics, anchors, walkway } = params;
    const isSuperFever = superFeverActive || Boolean(params.superFeverActive);
    const feverActive = state.feverRemainingSec > 0;
    const era = state.era;

    // -------------------------------------------------------------------------
    // 1. PEDESTRIANS + REGULAR NPC + KENJI
    // -------------------------------------------------------------------------
    const desiredPeds = Math.min(
      MAX_ACTORS - 1,
      3 +
        Math.min(
          5,
          Math.floor(
            era +
              (metrics.effectiveSalesPerSec > 2 ? 1 : 0) +
              (feverActive ? 1 : 0) +
              (isSuperFever ? 1 : 0),
          ),
        ),
    );
    const kenjiActive = (state.globalUpgrades.partTimeRestock ?? 0) >= 1;
    const doorOpen = params.machine.doorOpen;
    const doorClearZ = doorOpen ? 2.30 : walkway.stopZ;
    if (!kenjiActive) {
      this.kenjiWasActive = false;
    }

    const superMult = isSuperFever ? 1.6 : 1.0;

    for (let i = 0; i < MAX_ACTORS; i += 1) {
      const a = this.actors[i];
      if (a.isKenji) {
        a.active = kenjiActive;
      } else {
        a.active = i < desiredPeds;
      }
      if (!a.active) continue;

      if (a.isKenji) {
        // Position Kenji cleanly clear of the open door swing when active, then jog between crates & machine
        const kenjiZ = doorOpen ? 1.55 : 0.92;
        const kenjiStopX = doorOpen ? -1.88 : -1.42;
        if (!this.kenjiWasActive || (clampedDt === 0 && elapsed === 0)) {
          a.x = kenjiStopX;
          a.z = kenjiZ;
          a.yaw = Math.PI * 0.32;
          a.hasCrate = true;
        } else {
          const loop = (elapsed * 0.42 * superMult) % 2;
          const goingToMachine = loop < 1;
          const goalX = goingToMachine ? kenjiStopX : -3.45;
          const dx = goalX - a.x;
          if (Math.abs(dx) > 0.06) {
            a.x += Math.sign(dx) * Math.min(Math.abs(dx), 1.65 * superMult * clampedDt);
            a.yaw = dx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
            a.walkCycle += clampedDt * 10 * superMult;
          } else {
            a.yaw = goingToMachine ? Math.PI * 0.32 : -Math.PI * 0.5;
          }
          a.z = kenjiZ;
          a.hasCrate = goingToMachine;
        }
      } else {
        // Customer AI state machine (with DC-1 Super-Fever 1.6x boost & DC-2 3-beat purchase joy)
        const speedMult = (feverActive ? 1.45 : 1.0) * superMult;
        if (doorOpen && a.targetX < 1.15 && a.targetZ < 2.25 && a.phase === 'walk_in') {
          a.targetZ = 2.30;
        }
        if (a.phase === 'walk_in') {
          const dx = a.targetX - a.x;
          const dz = a.targetZ - a.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.08) {
            a.phase = 'browse';
            a.timer = this.rng.range(0.5, 1.15) / superMult;
            a.yaw = Math.PI; // face machine (-Z)
          } else {
            const step = Math.min(dist, a.speed * speedMult * clampedDt);
            a.x += (dx / dist) * step;
            a.z += (dz / dist) * step;
            a.yaw = Math.atan2(dx, dz);
            a.walkCycle += clampedDt * a.speed * speedMult * 7.5;
          }
        } else if (a.phase === 'browse') {
          if (doorOpen && a.x < 1.15 && a.z < 2.25) {
            a.z = Math.min(2.30, a.z + 1.8 * clampedDt);
          }
          a.timer -= clampedDt * speedMult;
          a.yaw = Math.PI + Math.sin(elapsed * 2 + i) * 0.12;
          if (a.timer <= 0) {
            // Beat 1: 0.18s lean forward toward machine to press drink button
            a.phase = 'press';
            a.timer = 0.18;
            a.yaw = Math.PI;
          }
        } else if (a.phase === 'press') {
          a.timer -= clampedDt;
          a.yaw = Math.PI;
          if (a.timer <= 0) {
            // Beat 2: 0.24s easeOutBack joy hop holding machine's current drink-colored mini can
            const slotDrinkId =
              params.machine.slots[i % Math.max(1, params.machine.slots.length)] ?? 'coffee_black';
            const drinkDef = DRINK_MAP[slotDrinkId] ?? DRINKS[0];
            a.phase = 'happy';
            a.hasDrink = true;
            a.drinkColor.set(drinkDef.primaryColor);
            a.happyDuration = 0.24;
            a.timer = 0.24;
            a.hopHeight = 0.14;
          }
        } else if (a.phase === 'happy') {
          a.timer -= clampedDt;
          if (a.timer <= 0) {
            // Beat 3: Walk away holding the mini can proudly
            a.phase = 'walk_out';
            a.targetX = a.exitX;
            a.targetZ = (doorOpen ? Math.max(2.32, walkway.walkZ) : walkway.walkZ) + this.rng.range(-0.18, 0.18);
          }
        } else {
          const dx = a.targetX - a.x;
          const dz = a.targetZ - a.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.15) {
            // Respawn from opposite side
            const fromLeft = this.rng() > 0.5;
            a.phase = 'walk_in';
            a.hasDrink = false;
            a.x = fromLeft ? walkway.minX : walkway.maxX;
            a.z = (doorOpen ? Math.max(2.30, walkway.walkZ) : walkway.walkZ) + this.rng.range(-0.16, 0.16);
            a.targetX = walkway.stopX + this.rng.range(-0.62, 0.62);
            a.targetZ = doorClearZ + this.rng.range(-0.04, 0.20);
            if (doorOpen && a.targetX < 1.15 && a.targetZ < 2.25) {
              a.targetZ = 2.30;
            }
            a.exitX = fromLeft ? walkway.maxX : walkway.minX;
          } else {
            const step = Math.min(dist, a.speed * speedMult * clampedDt);
            a.x += (dx / dist) * step;
            a.z += (dz / dist) * step;
            a.yaw = Math.atan2(dx, dz);
            a.walkCycle += clampedDt * a.speed * speedMult * 7.5;
          }
        }
      }
    }

    // Enforce strict open-door swing clearance (z >= 2.25 OR x >= 1.15) & pairwise separation
    const enforceDoorClearance = (a: PedestrianAgent) => {
      if (!doorOpen) return;
      if (a.isKenji) {
        a.x = Math.min(a.x, -1.85);
        a.z = Math.max(a.z, 1.55);
      } else if (a.x < 1.15 && a.z < 2.25) {
        if (a.x >= 0.72) {
          a.x = 1.18;
        } else {
          a.z = 2.25;
        }
      }
    };

    for (let pass = 0; pass < 2; pass += 1) {
      for (let i = 0; i < MAX_ACTORS; i += 1) {
        const a = this.actors[i];
        if (!a.active) continue;
        enforceDoorClearance(a);
        for (let j = i + 1; j < MAX_ACTORS; j += 1) {
          const b = this.actors[j];
          if (!b.active) continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dz);
          const minSep = 0.72;
          if (dist < minSep) {
            const nx = dist > 0.001 ? dx / dist : i % 2 === 0 ? 1 : -1;
            const nz = dist > 0.001 ? dz / dist : 0;
            const push = (minSep - dist) * 0.5;
            a.x -= nx * push;
            a.z -= nz * push;
            b.x += nx * push;
            b.z += nz * push;
          }
        }
        enforceDoorClearance(a);
        a.x = THREE.MathUtils.clamp(a.x, walkway.minX, walkway.maxX);
        a.z = Math.max(0.75, a.z);
      }
    }

    let actorCount = 0;
    let limbCount = 0;
    let propCount = 0;
    let heldCanCount = 0;

    for (let i = 0; i < MAX_ACTORS; i += 1) {
      const a = this.actors[i];
      if (!a.active) continue;

      let hopY = Math.abs(Math.sin(a.walkCycle)) * 0.028;
      if (a.phase === 'happy') {
        const dur = Math.max(0.01, a.happyDuration);
        const progress = 1 - Math.max(0, a.timer) / dur;
        // 0.24s easeOutBack joy hop peaking at y + 0.14m
        if (progress < 0.55) {
          const upT = progress / 0.55;
          hopY = Math.max(0, easeOutBack(upT) * (a.hopHeight / 1.1));
        } else {
          const downT = (progress - 0.55) / 0.45;
          hopY = Math.cos(downT * Math.PI * 0.5) * a.hopHeight;
        }
      }

      // Beat 1: 0.18s lean forward toward machine (~0.16 rad pitch)
      const pressLeanPitch =
        a.phase === 'press'
          ? Math.sin((1 - Math.max(0, a.timer) / 0.18) * Math.PI) * 0.16
          : 0;

      const idx = actorCount;
      actorCount += 1;

      // Soft circular contact shadow disc on ground (y = 0.014)
      this.dummy.position.set(a.x, 0.014, a.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(Math.max(0.68, 1.0 - hopY * 1.1));
      this.dummy.updateMatrix();
      this.shadowInst.setMatrixAt(idx, this.dummy.matrix);

      const cosY = Math.cos(a.yaw);
      const sinY = Math.sin(a.yaw);
      const leanFwdZ = Math.sin(pressLeanPitch) * 0.22;

      // Torso
      this.dummy.position.set(a.x + sinY * leanFwdZ * 0.45, 0.475 + hopY, a.z + cosY * leanFwdZ * 0.45);
      this.dummy.rotation.set(0, a.yaw, 0);
      this.dummy.rotateX(pressLeanPitch);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.torsoInst.setMatrixAt(idx, this.dummy.matrix);
      this.torsoInst.setColorAt(idx, a.shirtColor);

      // Head
      this.dummy.position.set(a.x + sinY * leanFwdZ, 0.775 + hopY, a.z + cosY * leanFwdZ);
      this.dummy.rotation.set(0, a.yaw, 0);
      this.dummy.rotateX(pressLeanPitch * 0.85);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.headInst.setMatrixAt(idx, this.dummy.matrix);

      // Hair / Cap
      this.dummy.position.set(a.x + sinY * leanFwdZ, 0.80 + hopY, a.z + cosY * leanFwdZ);
      this.dummy.rotation.set(0, a.yaw, 0);
      this.dummy.rotateX((a.isKenji ? -0.15 : 0) + pressLeanPitch * 0.85);
      this.dummy.scale.setScalar(a.isKenji ? 1.08 : 1.0);
      this.dummy.updateMatrix();
      this.hairInst.setMatrixAt(idx, this.dummy.matrix);
      this.hairInst.setColorAt(idx, a.hairColor);

      // 4 Limbs (2 legs + 2 arms)
      const isWalking = a.phase === 'walk_in' || a.phase === 'walk_out' || a.isKenji;
      const swing = isWalking ? Math.sin(a.walkCycle) * 0.55 : 0;
      const rightArmRx =
        a.phase === 'happy'
          ? -2.35 // Raised proudly during joy hop
          : a.phase === 'press'
            ? -1.48 // Reaching out to press button
            : a.hasDrink
              ? -1.18 // Holding mini can proudly while walking away
              : a.phase === 'browse'
                ? -0.92
                : a.hasCrate
                  ? -0.85
                  : swing;

      const limbSpecs: Array<{
        ox: number;
        oy: number;
        oz: number;
        rx: number;
        color: THREE.Color;
      }> = [
        { ox: -0.065, oy: 0.155, oz: 0, rx: swing, color: a.pantsColor },
        { ox: 0.065, oy: 0.155, oz: 0, rx: -swing, color: a.pantsColor },
        { ox: -0.15, oy: 0.455, oz: 0, rx: a.phase === 'happy' ? -1.45 : -swing * 0.8, color: a.shirtColor },
        { ox: 0.15, oy: 0.455, oz: 0, rx: rightArmRx, color: a.shirtColor },
      ];
      for (const spec of limbSpecs) {
        const wx = a.x + spec.ox * cosY + spec.oz * sinY;
        const wz = a.z - spec.ox * sinY + spec.oz * cosY;
        this.dummy.position.set(wx, spec.oy + hopY, wz);
        this.dummy.rotation.set(0, a.yaw, 0);
        this.dummy.rotateX(spec.rx);
        this.dummy.scale.setScalar(0.95);
        this.dummy.updateMatrix();
        this.limbInst.setMatrixAt(limbCount, this.dummy.matrix);
        this.limbInst.setColorAt(limbCount, spec.color);
        limbCount += 1;
      }

      // Kenji delivery crate
      if (a.hasCrate) {
        const fwd = 0.26;
        const px = a.x + sinY * fwd;
        const pz = a.z + cosY * fwd;
        this.dummy.position.set(px, 0.495 + hopY, pz);
        this.dummy.rotation.set(0, a.yaw, 0);
        this.dummy.scale.setScalar(1.25);
        this.dummy.updateMatrix();
        this.propInst.setMatrixAt(propCount, this.dummy.matrix);
        this.propInst.setColorAt(propCount, new THREE.Color(0x0ea5e9));
        propCount += 1;
      }

      // Beat 2 & 3: Drink-colored mini can held in the customer's raised right hand
      if (a.hasDrink && !a.isKenji) {
        const isJoyRaised = a.phase === 'happy';
        const handSide = 0.16;
        const handFwd = isJoyRaised ? 0.18 : 0.22;
        const handY = (isJoyRaised ? 0.72 : 0.56) + hopY;
        const cx = a.x + handSide * cosY + handFwd * sinY;
        const cz = a.z - handSide * sinY + handFwd * cosY;
        this.dummy.position.set(cx, handY, cz);
        this.dummy.rotation.set(0, a.yaw, isJoyRaised ? -0.18 : 0.08);
        this.dummy.scale.setScalar(1.0);
        this.dummy.updateMatrix();
        this.heldCanInst.setMatrixAt(heldCanCount, this.dummy.matrix);
        this.heldCanInst.setColorAt(heldCanCount, a.drinkColor);
        heldCanCount += 1;
      }
    }
    this.kenjiWasActive = kenjiActive;

    this.headInst.count = actorCount;
    this.hairInst.count = actorCount;
    this.torsoInst.count = actorCount;
    this.shadowInst.count = actorCount;
    this.limbInst.count = limbCount;
    this.propInst.count = propCount;
    this.heldCanInst.count = heldCanCount;
    if (actorCount > 0) {
      this.headInst.instanceMatrix.needsUpdate = true;
      this.hairInst.instanceMatrix.needsUpdate = true;
      this.torsoInst.instanceMatrix.needsUpdate = true;
      this.shadowInst.instanceMatrix.needsUpdate = true;
      this.limbInst.instanceMatrix.needsUpdate = true;
      if (this.hairInst.instanceColor) this.hairInst.instanceColor.needsUpdate = true;
      if (this.torsoInst.instanceColor) this.torsoInst.instanceColor.needsUpdate = true;
      if (this.limbInst.instanceColor) this.limbInst.instanceColor.needsUpdate = true;
    }
    if (propCount > 0) {
      this.propInst.instanceMatrix.needsUpdate = true;
      if (this.propInst.instanceColor) this.propInst.instanceColor.needsUpdate = true;
    }
    if (heldCanCount > 0) {
      this.heldCanInst.instanceMatrix.needsUpdate = true;
      if (this.heldCanInst.instanceColor) this.heldCanInst.instanceColor.needsUpdate = true;
    }

    // -------------------------------------------------------------------------
    // 2. KEI-VAN DELIVERY TRUCK
    // -------------------------------------------------------------------------
    const vanActive =
      (state.globalUpgrades.keiVanRoute ?? 0) >= 1 &&
      params.siteId !== 'lunar' &&
      params.siteId !== 'nexus';
    this.keiVanGroup.visible = vanActive;
    if (vanActive) {
      if (!this.keiVanWasActive || (clampedDt === 0 && elapsed === 0)) {
        this.keiVanProgress = 0.48;
      }
      this.keiVanProgress = (this.keiVanProgress + clampedDt * 0.12) % 1;

      const stopX = 2.72;
      const stopZ = params.siteId === 'arcade' ? 0.72 : 0.28;
      const stopYaw = -2.45;
      let xPos = stopX;
      let zPos = stopZ;
      let vanYaw = stopYaw;
      let wheelSpin = 0;

      if (this.keiVanProgress < 0.35) {
        const k = this.keiVanProgress / 0.35;
        const ease = 1 - Math.pow(1 - k, 2);
        xPos = 5.8 + (stopX - 5.8) * ease;
        zPos = 2.65 + (stopZ - 2.65) * ease;
        vanYaw = -Math.PI + (stopYaw + Math.PI) * ease;
        wheelSpin = clampedDt * 9;
      } else if (this.keiVanProgress >= 0.65) {
        const k = (this.keiVanProgress - 0.65) / 0.35;
        const ease = k * k;
        xPos = stopX + (6.2 - stopX) * ease;
        zPos = stopZ + (2.65 - stopZ) * ease;
        vanYaw = stopYaw + (-0.35 - stopYaw) * ease;
        wheelSpin = clampedDt * 9;
      }

      const hasStreet = params.siteId === 'alley' || params.siteId === 'station';
      const roadY = hasStreet && zPos > 2.66 ? -0.1 : 0.0;
      this.keiVanGroup.position.set(xPos, roadY, zPos);
      this.keiVanGroup.rotation.y = vanYaw;
      this.keiVanGroup.scale.setScalar(0.84);
      for (const w of this.keiVanWheels) {
        w.rotation.z -= wheelSpin;
      }
    }
    this.keiVanWasActive = vanActive;

    // -------------------------------------------------------------------------
    // 3. DELIVERY DRONES (y = 2.25..2.65, x = -0.8..1.2 inside camera frustum)
    // -------------------------------------------------------------------------
    const droneLv = state.globalUpgrades.droneSwarm ?? 0;
    const droneCount = droneLv > 0 ? Math.min(MAX_DRONES, 1 + Math.floor(droneLv / 2)) : 0;
    this.droneBodyInst.count = droneCount;
    this.droneRotorInst.count = droneCount * 2;
    this.droneCrateInst.count = droneCount;

    if (droneCount > 0) {
      const droneConfigs: Array<{ bx: number; ax: number; by: number; bz: number; phase: number; speed: number }> = [
        { bx: -0.78, ax: 0.08, by: 2.52, bz: 0.14, phase: 0.0, speed: 1.1 },
        { bx: 0.94, ax: 0.14, by: 2.58, bz: 0.10, phase: 1.9, speed: 1.0 },
        { bx: 0.46, ax: 0.28, by: 2.66, bz: -0.20, phase: 0.8, speed: 0.95 },
      ];
      for (let d = 0; d < droneCount; d += 1) {
        const cfg = droneConfigs[d] ?? droneConfigs[0];
        const t = elapsed * cfg.speed + cfg.phase;
        const dx = THREE.MathUtils.clamp(cfg.bx + Math.sin(t) * cfg.ax, -0.8, 1.2);
        const dy = THREE.MathUtils.clamp(cfg.by + Math.sin(elapsed * 2.0 + cfg.phase) * 0.06, 2.46, 2.76);
        const dz = cfg.bz + Math.cos(t * 0.85) * 0.16;
        const yaw = t * 0.45;
        const droneScale = 1.12;

        this.dummy.position.set(dx, dy, dz);
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.scale.setScalar(droneScale);
        this.dummy.updateMatrix();
        this.droneBodyInst.setMatrixAt(d, this.dummy.matrix);

        this.dummy.position.set(dx, dy - 0.11 * droneScale, dz);
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.scale.setScalar(droneScale);
        this.dummy.updateMatrix();
        this.droneCrateInst.setMatrixAt(d, this.dummy.matrix);

        const cosY = Math.cos(yaw);
        const sinY = Math.sin(yaw);
        for (let r = 0; r < 2; r += 1) {
          const localX = (r === 0 ? -0.22 : 0.22) * droneScale;
          this.dummy.position.set(dx + localX * cosY, dy + 0.072 * droneScale, dz - localX * sinY);
          this.dummy.rotation.set(0, elapsed * 24 + r, 0);
          this.dummy.scale.setScalar(droneScale);
          this.dummy.updateMatrix();
          this.droneRotorInst.setMatrixAt(d * 2 + r, this.dummy.matrix);
        }
      }
      this.droneBodyInst.instanceMatrix.needsUpdate = true;
      this.droneRotorInst.instanceMatrix.needsUpdate = true;
      this.droneCrateInst.instanceMatrix.needsUpdate = true;
    }

    // -------------------------------------------------------------------------
    // 4. FLYING / FALLING DRINKS
    // -------------------------------------------------------------------------
    const drinkCounts: Record<DrinkVessel, number> = {
      short_can: 0,
      tall_can: 0,
      pet_bottle: 0,
      crystal_flask: 0,
    };
    for (let i = 0; i < MAX_FLYING_DRINKS; i += 1) {
      const fd = this.flyingDrinks[i];
      if (!fd.active) continue;
      fd.age += clampedDt;
      if (fd.age >= fd.duration) {
        fd.active = false;
        continue;
      }
      const t = fd.age / fd.duration;
      const omt = 1 - t;
      this.tmpVec.set(
        omt * omt * fd.start.x + 2 * omt * t * fd.ctrl.x + t * t * fd.end.x,
        omt * omt * fd.start.y + 2 * omt * t * fd.ctrl.y + t * t * fd.end.y,
        omt * omt * fd.start.z + 2 * omt * t * fd.ctrl.z + t * t * fd.end.z,
      );
      this.dummy.position.copy(this.tmpVec);
      this.dummy.rotation.set(fd.age * fd.spinSpeed, fd.age * 4, fd.age * 3);
      this.dummy.scale.setScalar(1.25);
      this.dummy.updateMatrix();

      const bucket = this.flyingDrinkMeshes[fd.vessel];
      const idx = drinkCounts[fd.vessel];
      drinkCounts[fd.vessel] += 1;
      bucket.mesh.setMatrixAt(idx, this.dummy.matrix);
      const [ac, ar] = getDrinkAtlasCell(fd.drinkId);
      bucket.atlasAttr.setXY(idx, ac, ar);
    }
    for (const v of ['short_can', 'tall_can', 'pet_bottle', 'crystal_flask'] as DrinkVessel[]) {
      const b = this.flyingDrinkMeshes[v];
      b.mesh.count = drinkCounts[v];
      if (drinkCounts[v] > 0) {
        b.mesh.instanceMatrix.needsUpdate = true;
        b.atlasAttr.needsUpdate = true;
      }
    }

    // -------------------------------------------------------------------------
    // 5. COIN FOUNTAIN
    // -------------------------------------------------------------------------
    let activeCoins = 0;
    for (let i = 0; i < MAX_FLYING_COINS; i += 1) {
      const c = this.flyingCoins[i];
      if (!c.active) continue;
      c.age += clampedDt;
      if (c.age >= c.life) {
        c.active = false;
        continue;
      }
      c.vy -= 7.8 * clampedDt;
      c.x += c.vx * clampedDt;
      c.y += c.vy * clampedDt;
      c.z += c.vz * clampedDt;
      if (c.y < 0.03) {
        c.y = 0.03;
        c.vy = Math.abs(c.vy) * 0.45;
      }
      const s = 1.35 * (1 - (c.age / c.life) * 0.35);
      this.dummy.position.set(c.x, c.y, c.z);
      this.dummy.rotation.set(c.age * c.spin, c.age * c.spin * 0.7, 0);
      this.dummy.scale.setScalar(s);
      this.dummy.updateMatrix();
      this.coinFountainInst.setMatrixAt(activeCoins, this.dummy.matrix);
      activeCoins += 1;
    }
    this.coinFountainInst.count = activeCoins;
    if (activeCoins > 0) {
      this.coinFountainInst.instanceMatrix.needsUpdate = true;
    }

    // -------------------------------------------------------------------------
    // 6. GOLDEN LUCKY CAN
    // -------------------------------------------------------------------------
    this.goldenGroup.visible = state.goldenCan.active;
    if (state.goldenCan.active) {
      const side = state.goldenCan.spawnIndex % 2 === 0 ? -1 : 1;
      const gx = side === -1 ? anchors.goldenCanAnchor.x : -anchors.goldenCanAnchor.x + 0.15;
      const gy = anchors.goldenCanAnchor.y + Math.sin(elapsed * 2.8) * 0.14;
      const gz = anchors.goldenCanAnchor.z;
      this.goldenGroup.position.set(gx, gy, gz);
      this.goldenGroup.rotation.y = elapsed * 2.1;
      this.goldenHalo.rotation.z = elapsed * 3.0;
    }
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
