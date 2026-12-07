import * as THREE from 'three';
import { SITES } from '../data/catalog';
import { GameState, SiteId } from '../types/game';
import { MaterialLibrary } from '../assets/MaterialLibrary';
import { createSeededRandom } from '../utils/random';

export interface MapSiteHitTarget {
  object: THREE.Object3D;
  siteId: SiteId;
}

interface SiteNodeVisual {
  siteId: SiteId;
  group: THREE.Group;
  pedestalMesh: THREE.Mesh;
  pedCapMesh: THREE.Mesh;
  miniMachineBody: THREE.Mesh;
  miniMachineScreen: THREE.Mesh;
  selectionRing: THREE.Mesh;
  lockedWireRing: THREE.Mesh;
  beaconMesh: THREE.Mesh;
  landmarkMat: THREE.MeshStandardMaterial;
  hitTarget: THREE.Mesh;
  baseY: number;
  signatureColor: THREE.Color;
  accentColor: THREE.Color;
  landmarkEmissive: number;
}

interface RouteVisual {
  from: SiteId;
  to: SiteId;
  curve: THREE.CatmullRomCurve3;
  tubeMesh: THREE.Mesh;
  thickGeo: THREE.BufferGeometry;
  thinGeo: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  unlocked: boolean;
}

export class NetworkMapView {
  readonly root = new THREE.Group();

  private readonly materials: MaterialLibrary;
  private readonly siteNodes = new Map<SiteId, SiteNodeVisual>();
  private readonly routes: RouteVisual[] = [];
  private readonly hitTargets: MapSiteHitTarget[] = [];
  private readonly courierInst: THREE.InstancedMesh;
  private readonly nexusHalo: THREE.Mesh;
  private readonly nexusHaloMat: THREE.MeshStandardMaterial;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly tmpVec = new THREE.Vector3();

  constructor(materials: MaterialLibrary) {
    this.materials = materials;
    this.root.name = 'NetworkMapView';

    const rng = createSeededRandom(808);
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.ownedGeometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      this.ownedMaterials.push(m);
      return m;
    };

    // -------------------------------------------------------------------------
    // 1. EXPANDED DARK NAVY OCEAN BASE, RADIAL CYBER RINGS & TOKYO PENINSULA
    // -------------------------------------------------------------------------
    const oceanMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0c162b,
        emissive: 0x071224,
        emissiveIntensity: 0.45,
        roughness: 0.94,
        metalness: 0.04,
        envMapIntensity: 0.2,
      }),
    );
    const oceanPlane = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(96, 48)),
      oceanMat,
    );
    oceanPlane.rotation.x = -Math.PI * 0.5;
    oceanPlane.position.set(0, -0.18, 0.8);
    oceanPlane.receiveShadow = true;
    this.root.add(oceanPlane);

    // Subtle concentric radial cyber rings fading smoothly into fog (1 draw call)
    const cyberRingGeo = trackGeo(new THREE.RingGeometry(0.992, 1.0, 64));
    cyberRingGeo.rotateX(-Math.PI * 0.5);
    const cyberRingMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      }),
    );
    const cyberRings = new THREE.InstancedMesh(cyberRingGeo, cyberRingMat, 4);
    const ringRadii = [9.2, 14.2, 20.5, 29.0];
    const ringColors = [0x38bdf8, 0x1d4ed8, 0x172554, 0x0f172a];
    ringRadii.forEach((rad, idx) => {
      this.dummy.position.set(0, -0.165, 0.8);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(rad);
      this.dummy.updateMatrix();
      cyberRings.setMatrixAt(idx, this.dummy.matrix);
      cyberRings.setColorAt(idx, new THREE.Color(ringColors[idx]));
    });
    cyberRings.instanceMatrix.needsUpdate = true;
    if (cyberRings.instanceColor) cyberRings.instanceColor.needsUpdate = true;
    this.root.add(cyberRings);

    // Landmass relief island beneath terrestrial sites
    const landMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x223044,
        roughness: 0.84,
        metalness: 0.12,
      }),
    );
    const landIsland = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(7.6, 8.2, 0.22, 28)),
      landMat,
    );
    landIsland.scale.set(1.14, 1, 0.84);
    landIsland.position.set(-0.4, -0.1, 2.2);
    landIsland.receiveShadow = true;
    this.root.add(landIsland);

    // Instanced Miniature City Blocks across the land island
    const blockMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0x0f172a,
        emissiveIntensity: 0.35,
        roughness: 0.72,
      }),
    );
    const cityBlocks = new THREE.InstancedMesh(
      trackGeo(new THREE.BoxGeometry(1, 1, 1)),
      blockMat,
      36,
    );
    for (let i = 0; i < 36; i += 1) {
      const cx = rng.range(-6.8, 6.2);
      const cz = rng.range(-1.8, 6.2);
      const h = rng.range(0.25, 1.05);
      this.dummy.position.set(cx, h * 0.5, cz);
      this.dummy.rotation.set(0, rng.range(-0.2, 0.2), 0);
      this.dummy.scale.set(rng.range(0.35, 0.75), h, rng.range(0.35, 0.75));
      this.dummy.updateMatrix();
      cityBlocks.setMatrixAt(i, this.dummy.matrix);
    }
    cityBlocks.instanceMatrix.needsUpdate = true;
    this.root.add(cityBlocks);

    // Rotating Astrolabe Ring around Dimension Nexus
    this.nexusHaloMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        metalness: 0.9,
        roughness: 0.22,
        emissive: 0x451a03,
        emissiveIntensity: 0.3,
      }),
    );
    this.nexusHalo = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(1.45, 0.055, 8, 32)),
      this.nexusHaloMat,
    );
    this.nexusHalo.position.set(0, 6.4, 0);
    this.root.add(this.nexusHalo);

    // -------------------------------------------------------------------------
    // 2. 8 SITE PEDESTALS + MINIATURE VENDING MACHINES
    // -------------------------------------------------------------------------
    const pedGeo = trackGeo(new THREE.CylinderGeometry(0.88, 1.05, 0.28, 16));
    const pedCapGeo = trackGeo(new THREE.CylinderGeometry(0.84, 0.88, 0.07, 16));
    const miniBodyGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.78, 0.34));
    const miniScreenGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.42, 0.04));
    const ringGeo = trackGeo(new THREE.TorusGeometry(1.12, 0.055, 8, 28));
    ringGeo.rotateX(Math.PI * 0.5);
    const wireRingGeo = trackGeo(new THREE.TorusGeometry(1.08, 0.02, 6, 24));
    wireRingGeo.rotateX(Math.PI * 0.5);
    const beaconGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.09, 1.35, 8));
    const hitGeo = trackGeo(new THREE.SphereGeometry(1.2, 10, 8));
    const hitMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));

    for (const site of SITES) {
      const group = new THREE.Group();
      group.name = `MapSite_${site.id}`;
      group.position.set(site.mapCoords.x, site.mapCoords.y, site.mapCoords.z);
      this.root.add(group);

      // Grounding pylon shaft for elevated sites
      if (site.mapCoords.y > 1.0 && site.id !== 'lunar' && site.id !== 'nexus') {
        const shaft = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.11, 0.16, site.mapCoords.y, 10)),
          materials.plinthDark,
        );
        shaft.position.y = -site.mapCoords.y * 0.5;
        group.add(shaft);
      }

      const pedMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: site.signatureColor,
          emissive: 0x000000,
          emissiveIntensity: 0,
          roughness: 0.5,
          metalness: 0.25,
        }),
      );
      const pedestalMesh = new THREE.Mesh(pedGeo, pedMat);
      pedestalMesh.castShadow = true;
      pedestalMesh.receiveShadow = true;
      group.add(pedestalMesh);

      const pedCapMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: site.accentColor,
          emissive: site.signatureColor,
          emissiveIntensity: 0.35,
          roughness: 0.35,
          metalness: 0.2,
        }),
      );
      const pedCapMesh = new THREE.Mesh(pedCapGeo, pedCapMat);
      pedCapMesh.position.y = 0.175;
      group.add(pedCapMesh);

      // Site-unique miniature landmark silhouette beside the mini machine
      let landmarkEmissive = 0x000000;
      let landmarkColor = 0x9ca3af;
      if (site.id === 'arcade') {
        landmarkColor = 0xfdba74;
        landmarkEmissive = 0xf59e0b;
      } else if (site.id === 'bayfront') {
        landmarkColor = 0x22d3ee;
        landmarkEmissive = 0x06b6d4;
      } else if (site.id === 'nexus') {
        landmarkColor = 0xc084fc;
        landmarkEmissive = 0xa855f7;
      } else if (site.id === 'station') {
        landmarkColor = 0x1d4ed8;
      } else if (site.id === 'office') {
        landmarkColor = 0x1e293b;
      } else if (site.id === 'skyport') {
        landmarkColor = 0xd0d7e2;
      } else if (site.id === 'lunar') {
        landmarkColor = 0x93c5fd;
        landmarkEmissive = 0x3b82f6;
      }

      const landmarkMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: landmarkColor,
          emissive: landmarkEmissive,
          emissiveIntensity: landmarkEmissive ? 0.95 : 0,
          roughness: 0.4,
          metalness: 0.3,
          transparent: site.id === 'lunar',
          opacity: site.id === 'lunar' ? 0.36 : 1,
        }),
      );

      if (site.id === 'alley') {
        const miniPole = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.04, 0.05, 1.15, 8)),
          landmarkMat,
        );
        miniPole.position.set(-0.48, 0.65, -0.2);
        group.add(miniPole);
      } else if (site.id === 'station') {
        const miniArch = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(1.1, 0.14, 0.45)),
          landmarkMat,
        );
        miniArch.position.set(0, 1.08, -0.35);
        group.add(miniArch);
      } else if (site.id === 'arcade') {
        const miniVault = new THREE.Mesh(
          trackGeo(new THREE.TorusGeometry(0.62, 0.05, 6, 16, Math.PI)),
          landmarkMat,
        );
        miniVault.position.set(0, 0.45, -0.1);
        group.add(miniVault);
      } else if (site.id === 'office') {
        const miniTower = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.45, 1.35, 0.45)),
          landmarkMat,
        );
        miniTower.position.set(0.42, 0.8, -0.32);
        group.add(miniTower);
      } else if (site.id === 'bayfront') {
        const miniBridge = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.18, 1.25, 0.18)),
          landmarkMat,
        );
        miniBridge.position.set(-0.45, 0.72, -0.25);
        group.add(miniBridge);
      } else if (site.id === 'skyport') {
        const spire = new THREE.Mesh(
          trackGeo(new THREE.ConeGeometry(0.24, 1.65, 10)),
          landmarkMat,
        );
        spire.position.set(0.45, 0.95, -0.2);
        group.add(spire);
      } else if (site.id === 'lunar') {
        const dome = new THREE.Mesh(
          trackGeo(new THREE.SphereGeometry(0.75, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)),
          landmarkMat,
        );
        dome.position.y = 0.18;
        group.add(dome);
      } else if (site.id === 'nexus') {
        const crystal = new THREE.Mesh(
          trackGeo(new THREE.OctahedronGeometry(0.48, 0)),
          landmarkMat,
        );
        crystal.position.y = -0.48;
        group.add(crystal);
      }

      // Miniature Vending Machine Icon on Pedestal
      const miniBodyMat = trackMat(
        new THREE.MeshPhysicalMaterial({
          color: site.signatureColor,
          roughness: 0.32,
          clearcoat: 0.8,
        }),
      );
      const miniMachineBody = new THREE.Mesh(miniBodyGeo, miniBodyMat);
      miniMachineBody.position.set(0, 0.58, 0.08);
      miniMachineBody.castShadow = true;
      group.add(miniMachineBody);

      const miniScreenMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x0f172a,
          emissive: 0x38bdf8,
          emissiveIntensity: 1.4,
        }),
      );
      const miniMachineScreen = new THREE.Mesh(miniScreenGeo, miniScreenMat);
      miniMachineScreen.position.set(0, 0.65, 0.255);
      group.add(miniMachineScreen);

      const ringMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfde047,
          transparent: true,
          opacity: 0.9,
        }),
      );
      const selectionRing = new THREE.Mesh(ringGeo, ringMat);
      selectionRing.position.y = 0.22;
      group.add(selectionRing);

      const wireRingMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x64748b,
          wireframe: true,
          transparent: true,
          opacity: 0.34,
        }),
      );
      const lockedWireRing = new THREE.Mesh(wireRingGeo, wireRingMat);
      lockedWireRing.position.y = 0.21;
      lockedWireRing.visible = false;
      group.add(lockedWireRing);

      const beaconMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: site.accentColor,
          transparent: true,
          opacity: 0.5,
        }),
      );
      const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
      beaconMesh.position.y = 1.65;
      group.add(beaconMesh);

      const hitTarget = new THREE.Mesh(hitGeo, hitMat);
      hitTarget.position.y = 0.55;
      hitTarget.name = `mapHit_${site.id}`;
      group.add(hitTarget);
      this.hitTargets.push({ object: hitTarget, siteId: site.id });

      this.siteNodes.set(site.id, {
        siteId: site.id,
        group,
        pedestalMesh,
        pedCapMesh,
        miniMachineBody,
        miniMachineScreen,
        selectionRing,
        lockedWireRing,
        beaconMesh,
        landmarkMat,
        hitTarget,
        baseY: site.mapCoords.y,
        signatureColor: new THREE.Color(site.signatureColor),
        accentColor: new THREE.Color(site.accentColor),
        landmarkEmissive,
      });
    }

    // -------------------------------------------------------------------------
    // 3. GLOWING CURVED TUBE SUPPLY ROUTES + ANIMATED COURIER PACKETS
    // -------------------------------------------------------------------------
    const routePairs: Array<[SiteId, SiteId]> = [
      ['alley', 'station'],
      ['station', 'arcade'],
      ['arcade', 'office'],
      ['office', 'bayfront'],
      ['bayfront', 'skyport'],
      ['skyport', 'lunar'],
      ['lunar', 'nexus'],
      ['alley', 'nexus'],
    ];

    for (const [fromId, toId] of routePairs) {
      const a = this.siteNodes.get(fromId);
      const b = this.siteNodes.get(toId);
      if (!a || !b) continue;
      const p0 = a.group.position.clone().add(new THREE.Vector3(0, 0.35, 0));
      const p2 = b.group.position.clone().add(new THREE.Vector3(0, 0.35, 0));
      const mid = p0.clone().lerp(p2, 0.5);
      mid.y += fromId === 'alley' && toId === 'nexus' ? 1.8 : 0.75;

      const curve = new THREE.CatmullRomCurve3([p0, mid, p2]);
      const thickGeo = trackGeo(new THREE.TubeGeometry(curve, 24, 0.075, 8, false));
      const thinGeo = trackGeo(new THREE.TubeGeometry(curve, 24, 0.025, 6, false));
      const mat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x334155,
          emissive: 0x0f172a,
          emissiveIntensity: 0.15,
          transparent: true,
          opacity: 0.15,
          roughness: 0.35,
        }),
      );
      const tubeMesh = new THREE.Mesh(thinGeo, mat);
      this.root.add(tubeMesh);
      this.routes.push({
        from: fromId,
        to: toId,
        curve,
        tubeMesh,
        thickGeo,
        thinGeo,
        material: mat,
        unlocked: false,
      });
    }

    // Animated Supply Packets gliding along unlocked curves
    this.courierInst = new THREE.InstancedMesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.16, 0.3)),
      materials.goldAccent,
      24,
    );
    this.courierInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.courierInst.frustumCulled = false;
    this.courierInst.count = 0;
    this.root.add(this.courierInst);
  }

  getSiteHitTargets(): MapSiteHitTarget[] {
    return this.hitTargets;
  }

  getSiteWorldPosition(siteId: SiteId, out = new THREE.Vector3()): THREE.Vector3 {
    const node = this.siteNodes.get(siteId);
    if (!node) return out.set(0, 0, 0);
    return node.group.getWorldPosition(out);
  }

  public getSiteLabelAnchors(): Array<{ siteId: SiteId; worldPos: THREE.Vector3 }> {
    this.root.updateWorldMatrix(true, false);
    const anchors: Array<{ siteId: SiteId; worldPos: THREE.Vector3 }> = [];
    for (const site of SITES) {
      const node = this.siteNodes.get(site.id);
      if (!node) continue;
      const worldPos = new THREE.Vector3();
      node.group.getWorldPosition(worldPos);
      worldPos.y += 0.95;
      anchors.push({ siteId: site.id, worldPos });
    }
    return anchors;
  }

  syncState(
    state: GameState,
    selectedSiteId: SiteId,
    hoveredSiteId: SiteId | null,
    _dt: number,
    elapsed: number,
  ): void {
    const ownedBySite = new Map(state.machines.map((m) => [m.siteId, m]));

    // Gentle orbital float on nexus halo (dimmed when nexus is locked)
    const nexusUnlocked = ownedBySite.has('nexus');
    this.nexusHalo.rotation.set(0.65, elapsed * 0.65, elapsed * 0.35);
    this.nexusHaloMat.color.setHex(nexusUnlocked ? 0xfbbf24 : 0x334155);
    this.nexusHaloMat.emissive.setHex(nexusUnlocked ? 0x451a03 : 0x0f172a);
    this.nexusHaloMat.emissiveIntensity = nexusUnlocked ? 0.35 : 0.05;

    for (const [siteId, node] of this.siteNodes) {
      const machine = ownedBySite.get(siteId);
      const unlocked = Boolean(machine);
      const isSelected = siteId === selectedSiteId;
      const isHovered = siteId === hoveredSiteId;

      if (siteId === 'lunar' || siteId === 'nexus') {
        node.group.position.y =
          node.baseY + Math.sin(elapsed * 1.4 + (siteId === 'nexus' ? 1 : 0)) * 0.14;
      }

      const pedMat = node.pedestalMesh.material as THREE.MeshStandardMaterial;
      const pedCapMat = node.pedCapMesh.material as THREE.MeshStandardMaterial;
      const miniBodyMat = node.miniMachineBody.material as THREE.MeshPhysicalMaterial;
      const beaconMat = node.beaconMesh.material as THREE.MeshBasicMaterial;
      const ringMat = node.selectionRing.material as THREE.MeshBasicMaterial;
      const wireMat = node.lockedWireRing.material as THREE.MeshBasicMaterial;

      if (unlocked && machine) {
        pedMat.color.copy(node.signatureColor);
        pedMat.emissive.copy(node.signatureColor);
        pedMat.emissiveIntensity = isSelected ? 0.55 : isHovered ? 0.42 : 0.26;

        pedCapMat.color.copy(node.accentColor);
        pedCapMat.emissive.copy(node.signatureColor);
        pedCapMat.emissiveIntensity = isSelected ? 0.65 : 0.42;

        if (node.landmarkEmissive) {
          node.landmarkMat.color.copy(node.accentColor);
          node.landmarkMat.emissive.setHex(node.landmarkEmissive);
          node.landmarkMat.emissiveIntensity = 1.0;
        } else {
          node.landmarkMat.color.copy(node.accentColor);
        }

        const tierMat = this.materials.getBodyMaterialForTier(machine.chassisTier);
        miniBodyMat.color.copy(tierMat.color);
        miniBodyMat.emissive.copy(node.signatureColor);
        miniBodyMat.emissiveIntensity = 0.18;
        miniBodyMat.opacity = 1;
        miniBodyMat.transparent = false;
        node.miniMachineScreen.visible = true;

        node.beaconMesh.visible = true;
        node.beaconMesh.scale.set(
          isSelected ? 1.25 : 0.95,
          isSelected ? 1.35 : isHovered ? 1.15 : 0.85,
          isSelected ? 1.25 : 0.95,
        );
        beaconMat.color.copy(isSelected ? new THREE.Color(0xfde047) : node.accentColor);
        beaconMat.opacity = isSelected ? 0.74 : isHovered ? 0.58 : 0.34;

        node.lockedWireRing.visible = false;
        node.selectionRing.visible = true;
        if (isSelected) {
          const pulse = 1.0 + Math.sin(elapsed * 5.0) * 0.08;
          node.selectionRing.scale.setScalar(pulse);
          ringMat.color.setHex(0xfde047);
          ringMat.opacity = 0.96;
        } else if (isHovered) {
          node.selectionRing.scale.setScalar(1.06);
          ringMat.color.setHex(0x38bdf8);
          ringMat.opacity = 0.85;
        } else {
          node.selectionRing.scale.setScalar(0.95);
          ringMat.color.copy(node.signatureColor);
          ringMat.opacity = 0.68;
        }
      } else {
        pedMat.color.setHex(0x1e293b);
        pedMat.emissive.setHex(0x000000);
        pedMat.emissiveIntensity = 0;

        pedCapMat.color.setHex(0x334155);
        pedCapMat.emissive.setHex(0x0f172a);
        pedCapMat.emissiveIntensity = 0.05;

        node.landmarkMat.color.setHex(0x334155);
        node.landmarkMat.emissive.setHex(0x000000);
        node.landmarkMat.emissiveIntensity = 0;

        miniBodyMat.color.setHex(0x334155);
        miniBodyMat.emissive.setHex(0x000000);
        miniBodyMat.emissiveIntensity = 0;
        miniBodyMat.opacity = 0.28;
        miniBodyMat.transparent = true;
        node.miniMachineScreen.visible = false;
        node.beaconMesh.visible = false;

        node.selectionRing.visible = false;
        node.lockedWireRing.visible = true;
        wireMat.color.setHex(isHovered ? 0x94a3b8 : 0x475569);
        wireMat.opacity = isHovered ? 0.62 : 0.30;
      }
    }

    // Update routes & animate packets
    let packetCount = 0;
    for (let rIdx = 0; rIdx < this.routes.length; rIdx += 1) {
      const route = this.routes[rIdx];
      const bothUnlocked = ownedBySite.has(route.from) && ownedBySite.has(route.to);
      if (route.unlocked !== bothUnlocked) {
        route.unlocked = bothUnlocked;
        route.tubeMesh.geometry = bothUnlocked ? route.thickGeo : route.thinGeo;
      }
      if (bothUnlocked) {
        route.material.color.setHex(0x38bdf8);
        route.material.emissive.setHex(
          route.to === 'nexus' ? 0xc084fc : 0x22d3ee,
        );
        route.material.emissiveIntensity = 1.25;
        route.material.opacity = 0.94;

        // 2 animated supply couriers per unlocked route
        for (let k = 0; k < 2 && packetCount < 24; k += 1) {
          const u = (elapsed * 0.32 + rIdx * 0.17 + k * 0.5) % 1;
          route.curve.getPointAt(u, this.tmpVec);
          this.dummy.position.copy(this.tmpVec);
          const tangent = route.curve.getTangentAt(u);
          this.dummy.lookAt(this.tmpVec.clone().add(tangent));
          this.dummy.scale.setScalar(1.0);
          this.dummy.updateMatrix();
          this.courierInst.setMatrixAt(packetCount, this.dummy.matrix);
          packetCount += 1;
        }
      } else {
        route.material.color.setHex(0x334155);
        route.material.emissive.setHex(0x0f172a);
        route.material.emissiveIntensity = 0.1;
        route.material.opacity = 0.15;
      }
    }
    this.courierInst.count = packetCount;
    if (packetCount > 0) {
      this.courierInst.instanceMatrix.needsUpdate = true;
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
