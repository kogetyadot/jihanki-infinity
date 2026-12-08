import * as THREE from 'three';
import { EraId, SiteId } from '../types/game';
import { createSeededRandom, SeededRandom } from '../utils/random';
import { MaterialLibrary } from './MaterialLibrary';

export interface SiteDioramaRig {
  siteId: SiteId;
  root: THREE.Group;
  update: (dt: number, elapsed: number, era: EraId, feverActive: boolean) => void;
  getWalkwayBounds: () => {
    minX: number;
    maxX: number;
    walkZ: number;
    stopX: number;
    stopZ: number;
  };
  dispose: () => void;
}

function createUvRectPlane(
  w: number,
  h: number,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(w, h);
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i += 1) {
    uv.setXY(
      i,
      u0 + uv.getX(i) * (u1 - u0),
      v0 + uv.getY(i) * (v1 - v0),
    );
  }
  uv.needsUpdate = true;
  return geo;
}

function createDioramaContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    grad.addColorStop(0.0, 'rgba(6, 10, 20, 0.95)');
    grad.addColorStop(0.48, 'rgba(6, 10, 20, 0.62)');
    grad.addColorStop(0.78, 'rgba(6, 10, 20, 0.20)');
    grad.addColorStop(1.0, 'rgba(6, 10, 20, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSkylineFacadeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const facadeRng = createSeededRandom(419);

    // Rich deep navy-slate concrete base with subtle vertical gradient
    const baseGrad = ctx.createLinearGradient(0, 0, 0, 512);
    baseGrad.addColorStop(0.0, '#1e2b42');
    baseGrad.addColorStop(0.55, '#192438');
    baseGrad.addColorStop(1.0, '#11192a');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle concrete weathering & architectural spandrel bands
    for (let floor = 0; floor < 10; floor += 1) {
      const fy = floor * 51;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.09)';
      ctx.fillRect(0, fy, 512, 4);
      ctx.fillStyle = 'rgba(2, 6, 23, 0.32)';
      ctx.fillRect(0, fy + 44, 512, 5);
    }

    // Vertical structural pilasters
    for (let col = 0; col <= 6; col += 1) {
      const px = Math.floor((col / 6) * 512);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.fillRect(px - 3, 0, 6, 512);
    }

    // Multi-tone apartment/office windows (lit warm, cool TV glow, curtained, dark glass)
    const cols = 6;
    const rows = 10;
    const cellW = 512 / cols;
    const cellH = 512 / rows;

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const wx = Math.round(c * cellW + 12);
        const wy = Math.round(r * cellH + 10);
        const ww = Math.round(cellW - 24);
        const wh = Math.round(cellH - 18);

        // Recessed window frame
        ctx.fillStyle = '#090e1a';
        ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);

        const roll = facadeRng();
        if (roll < 0.24) {
          // Warm cozy apartment glow with interior top shadow
          const wGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
          wGrad.addColorStop(0, '#f59e0b');
          wGrad.addColorStop(0.55, '#fde68a');
          wGrad.addColorStop(1, '#fef3c7');
          ctx.fillStyle = wGrad;
          ctx.fillRect(wx, wy, ww, wh);
        } else if (roll < 0.38) {
          // Half-curtained / blinds window (top shaded, warm bottom glow)
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(wx, wy, ww, Math.round(wh * 0.48));
          ctx.fillStyle = '#fcd34d';
          ctx.fillRect(wx, wy + Math.round(wh * 0.48), ww, wh - Math.round(wh * 0.48));
          // Vertical curtain fold
          ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
          ctx.fillRect(wx, wy, Math.round(ww * 0.28), wh);
        } else if (roll < 0.49) {
          // Soft cool-blue office/TV lit room
          const cGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
          cGrad.addColorStop(0, '#38bdf8');
          cGrad.addColorStop(1, '#bae6fd');
          ctx.fillStyle = cGrad;
          ctx.fillRect(wx, wy, ww, wh);
        } else if (roll < 0.62) {
          // Dim amber nightlight / heavily curtained
          ctx.fillStyle = '#473626';
          ctx.fillRect(wx, wy, ww, wh);
          ctx.fillStyle = 'rgba(251, 191, 36, 0.38)';
          ctx.fillRect(wx + Math.round(ww * 0.3), wy + 2, Math.round(ww * 0.4), wh - 4);
        } else {
          // Dark unlit reflective glass pane with faint twilight sky reflection
          const dGrad = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
          dGrad.addColorStop(0, '#1e304c');
          dGrad.addColorStop(0.5, '#0f172a');
          dGrad.addColorStop(1, '#162238');
          ctx.fillStyle = dGrad;
          ctx.fillRect(wx, wy, ww, wh);
        }

        // Crisp center window mullion + aluminum sill highlight
        ctx.fillStyle = 'rgba(15, 23, 42, 0.62)';
        ctx.fillRect(wx + Math.round(ww * 0.5) - 1, wy, 2, wh);
        ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
        ctx.fillRect(wx - 2, wy + wh + 1, ww + 4, 2);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function buildSiteDiorama(
  siteId: SiteId,
  materials: MaterialLibrary,
): SiteDioramaRig {
  const root = new THREE.Group();
  root.name = `SiteDiorama_${siteId}`;

  const rng: SeededRandom = createSeededRandom(
    siteId.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17),
  );
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const ownedTextures: THREE.Texture[] = [];
  const animatedUpdaters: Array<(dt: number, elapsed: number, era: EraId, fever: boolean) => void> = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    ownedTextures.push(t);
    return t;
  };

  const dummy = new THREE.Object3D();

  // ===========================================================================
  // 1. SHARED ARCHITECTURAL DIORAMA PLINTH (11.6w x 11.4d, centered at z = 0.4)
  // ===========================================================================
  const plinthCore = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(11.6, 0.56, 11.4)),
    materials.plinthDark,
  );
  plinthCore.position.set(0, -0.39, 0.4);
  plinthCore.receiveShadow = true;
  root.add(plinthCore);

  const plinthSkirt = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(11.88, 0.14, 11.68)),
    materials.darkRubber,
  );
  plinthSkirt.position.set(0, -0.68, 0.4);
  root.add(plinthSkirt);

  const isSpaceSite = siteId === 'lunar' || siteId === 'nexus';
  const isWaterSite = siteId === 'bayfront';
  const hasStreetRoad = siteId === 'alley' || siteId === 'station';

  // Upper Sidewalk / Deck Surface (y = -0.11..0.0)
  const deckDepth = hasStreetRoad || isWaterSite ? 8.0 : 11.4;
  const deckZ = hasStreetRoad || isWaterSite ? -1.3 : 0.4;
  const deckMat =
    siteId === 'lunar'
      ? trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x94a3b8,
            roughness: 0.94,
            metalness: 0.05,
          }),
        )
      : siteId === 'nexus'
        ? trackMat(
            new THREE.MeshStandardMaterial({
              color: 0x1e1b4b,
              roughness: 0.35,
              metalness: 0.45,
            }),
          )
        : siteId === 'skyport'
          ? trackMat(
              new THREE.MeshStandardMaterial({
                color: 0xdbeafe,
                roughness: 0.42,
                metalness: 0.25,
              }),
            )
          : materials.sidewalk;

  const deckMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(11.55, 0.11, deckDepth)),
    deckMat,
  );
  deckMesh.position.set(0, -0.055, deckZ);
  deckMesh.receiveShadow = true;
  root.add(deckMesh);

  if (hasStreetRoad) {
    // Lower Asphalt Road in foreground (z = 2.7..6.1, y = -0.10)
    const roadMesh = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(11.55, 3.4)),
      materials.asphalt,
    );
    roadMesh.rotation.x = -Math.PI * 0.5;
    roadMesh.position.set(0, -0.10, 4.4);
    roadMesh.receiveShadow = true;
    root.add(roadMesh);

    // Granite Sidewalk Curb Strip at z = 2.66
    const curbMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(11.55, 0.12, 0.16)),
      materials.dioramaConcrete,
    );
    curbMesh.position.set(0, -0.05, 2.66);
    curbMesh.receiveShadow = true;
    root.add(curbMesh);

    // Road Crosswalk & Center Line Marking Decal
    const markingGeo = trackGeo(new THREE.PlaneGeometry(3.6, 3.2));
    markingGeo.rotateX(-Math.PI * 0.5);
    const markingMesh = new THREE.Mesh(markingGeo, materials.roadMarkingMat);
    markingMesh.position.set(-2.6, -0.092, 4.35);
    markingMesh.receiveShadow = true;
    root.add(markingMesh);
  }

  // Shared radial-gradient soft contact shadow collector (rendered in 1 InstancedMesh at y = 0.015)
  const contactShadowSpots: Array<[number, number, number, number]> = [
    // Vending machine footprint (extending slightly under the right-side coin hopper pedestal leg)
    [0.14, 0.02, 2.08, 1.38],
  ];

  // Surrounding Ground Apron + Rich Architectural Distant Horizon Skyline
  if (!isSpaceSite && siteId !== 'skyport') {
    const apronMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: isWaterSite ? 0x0c243b : 0x1e293b,
        roughness: isWaterSite ? 0.55 : 0.94,
        metalness: isWaterSite ? 0.15 : 0.04,
      }),
    );
    const apronMesh = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(28, 36)),
      apronMat,
    );
    apronMesh.rotation.x = -Math.PI * 0.5;
    apronMesh.position.set(0, isWaterSite ? -0.22 : -0.18, 0.4);
    apronMesh.receiveShadow = true;
    root.add(apronMesh);

    const skylineFacadeTex = trackTex(createSkylineFacadeTexture());
    const skylineMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        map: skylineFacadeTex,
        emissiveMap: skylineFacadeTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.44,
        roughness: 0.82,
        metalness: 0.14,
      }),
    );
    const rooftopMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1b263b,
        roughness: 0.88,
        metalness: 0.18,
      }),
    );
    const blockGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const skylineInst = new THREE.InstancedMesh(blockGeo, skylineMat, 20);
    // 20 parapet rims + 20 rooftop AC/penthouse silhouettes = 40 instances in 1 draw call
    const rooftopDetailInst = new THREE.InstancedMesh(blockGeo, rooftopMat, 40);
    skylineInst.name = 'distantSkyline';
    rooftopDetailInst.name = 'distantSkylineRooftops';
    for (let i = 0; i < 20; i += 1) {
      const ang = -Math.PI * 0.92 + (i / 19) * Math.PI * 0.84; // behind diorama
      const dist = rng.range(16, 23);
      const w = rng.range(1.6, 3.6);
      const h = rng.range(3.2, 9.4);
      const d = rng.range(1.6, 3.2);
      const cx = Math.cos(ang) * dist;
      const cz = Math.sin(ang) * dist;
      const cy = h * 0.5 - 1.2;
      const roofY = cy + h * 0.5;

      dummy.position.set(cx, cy, cz);
      dummy.rotation.set(0, -ang, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      skylineInst.setMatrixAt(i, dummy.matrix);

      // Rooftop parapet rim cap
      dummy.position.set(cx, roofY + 0.09, cz);
      dummy.rotation.set(0, -ang, 0);
      dummy.scale.set(w * 1.04, 0.2, d * 1.04);
      dummy.updateMatrix();
      rooftopDetailInst.setMatrixAt(i * 2, dummy.matrix);

      // Rooftop AC outdoor unit / mechanical penthouse silhouette
      const acOffsetAlong = (i % 2 === 0 ? 1 : -1) * d * 0.22;
      const acOffsetIn = w * 0.14;
      const cosA = Math.cos(-ang);
      const sinA = Math.sin(-ang);
      const acX = cx + acOffsetIn * cosA + acOffsetAlong * sinA;
      const acZ = cz - acOffsetIn * sinA + acOffsetAlong * cosA;
      const acH = rng.range(0.32, 0.58);
      dummy.position.set(acX, roofY + 0.18 + acH * 0.5, acZ);
      dummy.rotation.set(0, -ang, 0);
      dummy.scale.set(Math.max(0.42, w * 0.28), acH, Math.max(0.45, d * 0.3));
      dummy.updateMatrix();
      rooftopDetailInst.setMatrixAt(i * 2 + 1, dummy.matrix);
    }
    skylineInst.instanceMatrix.needsUpdate = true;
    rooftopDetailInst.instanceMatrix.needsUpdate = true;
    root.add(skylineInst, rooftopDetailInst);
  }

  // ===========================================================================
  // 2. SITE-SPECIFIC HERO ARCHITECTURE & PROPS (LOW DRAW CALLS)
  // ===========================================================================

  if (siteId === 'alley') {
    // Low Japanese concrete block wall behind right/left (keeping x in [-1.9, -0.7] open for door swing!)
    const wallR = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(4.4, 1.05, 0.22)),
      materials.dioramaConcrete,
    );
    wallR.position.set(3.2, 0.52, -0.95);
    wallR.castShadow = true;
    wallR.receiveShadow = true;
    root.add(wallR);

    const wallBack = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(3.2, 1.05, 0.22)),
      materials.dioramaConcrete,
    );
    wallBack.position.set(-4.0, 0.52, -1.65);
    wallBack.castShadow = true;
    wallBack.receiveShadow = true;
    root.add(wallBack);

    // Iconic Japanese Concrete Utility Pole (clear of door swing at x = -2.45, z = -0.35)
    const pole = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.11, 0.145, 5.2, 12)),
      materials.dioramaConcrete,
    );
    pole.position.set(-2.45, 2.6, -0.35);
    pole.castShadow = true;
    root.add(pole);

    // Black/Yellow Diagonal Hazard Collar on Utility Pole
    const hazardCanvas = document.createElement('canvas');
    hazardCanvas.width = 64;
    hazardCanvas.height = 64;
    const hCtx = hazardCanvas.getContext('2d');
    if (hCtx) {
      hCtx.fillStyle = '#facc15';
      hCtx.fillRect(0, 0, 64, 64);
      hCtx.fillStyle = '#111827';
      for (let s = -64; s < 128; s += 24) {
        hCtx.beginPath();
        hCtx.moveTo(s, 0);
        hCtx.lineTo(s + 12, 0);
        hCtx.lineTo(s + 44, 64);
        hCtx.lineTo(s + 32, 64);
        hCtx.closePath();
        hCtx.fill();
      }
    }
    const hazardTex = trackTex(new THREE.CanvasTexture(hazardCanvas));
    hazardTex.colorSpace = THREE.SRGBColorSpace;
    hazardTex.wrapS = THREE.RepeatWrapping;
    hazardTex.repeat.set(3, 1);
    const hazardMat = trackMat(
      new THREE.MeshStandardMaterial({ map: hazardTex, roughness: 0.55 }),
    );
    const poleCollar = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.142, 0.148, 0.64, 12)),
      hazardMat,
    );
    poleCollar.position.set(-2.45, 1.32, -0.35);
    root.add(poleCollar);

    // Convex Street Mirror (カーブミラー) at y = 1.85 on Utility Pole
    const mirrorArm = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.42, 8)),
      materials.trimChrome,
    );
    mirrorArm.rotation.z = -Math.PI * 0.42;
    mirrorArm.rotation.y = -0.35;
    mirrorArm.position.set(-2.26, 1.88, -0.28);
    const mirrorRimMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.4 }),
    );
    const mirrorHousing = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.21, 0.21, 0.045, 18)),
      mirrorRimMat,
    );
    mirrorHousing.rotation.set(Math.PI * 0.5, 0, -0.28);
    mirrorHousing.rotation.y = 0.28;
    mirrorHousing.position.set(-2.08, 1.92, -0.22);
    const mirrorDome = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.18, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.36)),
      materials.trimChrome,
    );
    mirrorDome.rotation.copy(mirrorHousing.rotation);
    mirrorDome.position.set(-2.07, 1.92, -0.19);
    root.add(mirrorArm, mirrorHousing, mirrorDome);

    // Transformer drum & twin steel crossarms
    const trans = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.52, 12)),
      materials.interiorDark,
    );
    trans.position.set(-2.22, 3.65, -0.35);
    root.add(trans);

    const armGeo = trackGeo(new THREE.BoxGeometry(1.1, 0.06, 0.06));
    for (const ay of [4.35, 4.75]) {
      const arm = new THREE.Mesh(armGeo, materials.trimChrome);
      arm.position.set(-2.45, ay, -0.35);
      root.add(arm);
    }

    // Catenary power wires curving off-stage
    for (const wz of [-0.65, -0.35, -0.05]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-2.45, 4.78, wz),
        new THREE.Vector3(0.4, 4.35, wz - 0.55),
        new THREE.Vector3(3.8, 4.65, wz - 1.2),
      ]);
      const wire = new THREE.Mesh(
        trackGeo(new THREE.TubeGeometry(curve, 14, 0.012, 5, false)),
        materials.darkRubber,
      );
      root.add(wire);
    }

    // Warm Retro Corner Shop Facade ("たばこ・喫茶 あけぼの")
    const shopBody = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(3.5, 2.95, 2.2)),
      materials.dioramaWood,
    );
    shopBody.position.set(3.25, 1.47, -2.75);
    shopBody.castShadow = true;
    shopBody.receiveShadow = true;
    root.add(shopBody);

    // Roof Overhang & Fascia Trim
    const shopRoofTrim = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(3.82, 0.16, 2.48)),
      materials.plinthDark,
    );
    shopRoofTrim.position.set(3.25, 3.01, -2.72);
    shopRoofTrim.castShadow = true;
    root.add(shopRoofTrim);

    const shopWindow = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(1.9, 1.15)),
      materials.dioramaWindowGlow,
    );
    shopWindow.position.set(3.25, 1.25, -1.64);
    root.add(shopWindow);

    // Window Frame, Sill & Mullions + Awning Trim Bars (1 InstancedMesh!)
    const trimGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const shopTrimInst = new THREE.InstancedMesh(trimGeo, materials.darkRubber, 12);
    const shopTrimSpecs: Array<[number, number, number, number, number, number, number]> = [
      // Window frame & mullions (x, y, z, sx, sy, sz, rx)
      [3.25, 1.84, -1.62, 1.98, 0.06, 0.06, 0], // top frame
      [3.25, 0.65, -1.58, 2.04, 0.08, 0.14, 0], // sill ledge
      [2.29, 1.25, -1.62, 0.06, 1.20, 0.06, 0], // left stile
      [4.21, 1.25, -1.62, 0.06, 1.20, 0.06, 0], // right stile
      [2.93, 1.25, -1.625, 0.04, 1.15, 0.04, 0], // mullion L
      [3.57, 1.25, -1.625, 0.04, 1.15, 0.04, 0], // mullion R
      [3.25, 1.42, -1.625, 1.90, 0.04, 0.04, 0], // transom bar
      // Awning trim bars & struts + roof fascia
      [3.25, 2.91, -1.62, 3.62, 0.07, 0.08, 0], // roof fascia
      [3.25, 2.34, -1.62, 3.48, 0.06, 0.06, 0], // awning top wall rail
      [3.25, 1.95, -1.12, 3.48, 0.05, 0.05, -0.58], // awning front lip trim
      [1.60, 2.15, -1.42, 0.05, 0.05, 0.64, 0.58], // awning left strut
      [4.90, 2.15, -1.42, 0.05, 0.05, 0.64, 0.58], // awning right strut
    ];
    shopTrimSpecs.forEach(([x, y, z, sx, sy, sz, rx], idx) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(rx, 0, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      shopTrimInst.setMatrixAt(idx, dummy.matrix);
    });
    shopTrimInst.instanceMatrix.needsUpdate = true;
    root.add(shopTrimInst);

    // Awning + Signboard from facadeAtlasMat (Quadrant 0: u [0..0.5], v [0.5..1])
    const awningGeo = trackGeo(createUvRectPlane(3.4, 0.72, 0.01, 0.49, 0.78, 0.99));
    const awning = new THREE.Mesh(awningGeo, materials.facadeAtlasMat);
    awning.position.set(3.25, 2.15, -1.42);
    awning.rotation.x = -0.58;
    root.add(awning);

    const shopSignGeo = trackGeo(createUvRectPlane(2.7, 0.56, 0.01, 0.49, 0.51, 0.74));
    const shopSign = new THREE.Mesh(shopSignGeo, materials.facadeAtlasMat);
    shopSign.position.set(3.25, 2.66, -1.62);
    root.add(shopSign);

    // Hanging glowing red paper lantern (chochin) connected by iron bracket rod beneath awning
    const lanternRigInst = new THREE.InstancedMesh(
      trackGeo(new THREE.CylinderGeometry(1, 1, 1, 10)),
      materials.darkRubber,
      4,
    );
    // 0: horizontal iron bracket arm extending from shop front wall z=-1.65 to z=-1.24 under awning
    dummy.position.set(1.62, 1.98, -1.44);
    dummy.rotation.set(Math.PI * 0.5, 0, 0);
    dummy.scale.set(0.018, 0.42, 0.018);
    dummy.updateMatrix();
    lanternRigInst.setMatrixAt(0, dummy.matrix);
    // 1: vertical suspension rod down to top lantern cap
    dummy.position.set(1.62, 1.91, -1.26);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(0.012, 0.14, 0.012);
    dummy.updateMatrix();
    lanternRigInst.setMatrixAt(1, dummy.matrix);
    // 2: top black rim cap
    dummy.position.set(1.62, 1.84, -1.26);
    dummy.scale.set(0.085, 0.035, 0.085);
    dummy.updateMatrix();
    lanternRigInst.setMatrixAt(2, dummy.matrix);
    // 3: bottom black rim cap
    dummy.position.set(1.62, 1.48, -1.26);
    dummy.scale.set(0.075, 0.035, 0.075);
    dummy.updateMatrix();
    lanternRigInst.setMatrixAt(3, dummy.matrix);
    lanternRigInst.instanceMatrix.needsUpdate = true;
    root.add(lanternRigInst);

    const lantern = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.165, 12, 10)),
      materials.emissiveRed,
    );
    lantern.scale.set(0.85, 1.2, 0.85);
    lantern.position.set(1.62, 1.66, -1.26);
    root.add(lantern);

    // Steel Vending Recycling Bin next to machine with two bottle/can holes on top
    const binBody = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.42, 0.74, 0.42)),
      materials.trimChrome,
    );
    binBody.position.set(1.70, 0.37, -0.08);
    binBody.castShadow = true;
    const binHood = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.44, 0.16, 0.44)),
      materials.bodyTwin,
    );
    binHood.position.set(1.70, 0.78, -0.08);

    const binHoleGeo = trackGeo(new THREE.CylinderGeometry(0.062, 0.062, 0.025, 14));
    const binHoleInst = new THREE.InstancedMesh(binHoleGeo, materials.darkRubber, 2);
    const binRingGeo = trackGeo(new THREE.TorusGeometry(0.068, 0.014, 8, 16));
    binRingGeo.rotateX(Math.PI * 0.5);
    const binRingInst = new THREE.InstancedMesh(binRingGeo, materials.trimChrome, 2);
    [1.60, 1.80].forEach((hx, idx) => {
      dummy.position.set(hx, 0.864, -0.06);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      binHoleInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(hx, 0.868, -0.06);
      dummy.updateMatrix();
      binRingInst.setMatrixAt(idx, dummy.matrix);
    });
    binHoleInst.instanceMatrix.needsUpdate = true;
    binRingInst.instanceMatrix.needsUpdate = true;
    root.add(binBody, binHood, binHoleInst, binRingInst);

    // Instanced Plastic Crates + Multi-lobe Potted Shrubs
    const crateMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.55 }),
    );
    const crateInst = new THREE.InstancedMesh(
      trackGeo(new THREE.BoxGeometry(0.46, 0.32, 0.36)),
      crateMat,
      5,
    );
    const cratePos: [number, number, number, number][] = [
      [-1.75, 0.16, -1.55, 0.12],
      [-1.72, 0.48, -1.52, -0.08],
      [-2.25, 0.16, -1.48, 0.3],
      [1.82, 0.16, -1.35, -0.15],
      [1.80, 0.48, -1.34, 0.08],
    ];
    cratePos.forEach(([x, y, z, ry], idx) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      crateInst.setMatrixAt(idx, dummy.matrix);
    });
    crateInst.instanceMatrix.needsUpdate = true;
    crateInst.castShadow = true;
    root.add(crateInst);

    const potInst = new THREE.InstancedMesh(
      trackGeo(new THREE.CylinderGeometry(0.18, 0.13, 0.24, 10)),
      materials.dioramaWood,
      3,
    );
    const shrubInst = new THREE.InstancedMesh(
      trackGeo(new THREE.IcosahedronGeometry(0.155, 1)),
      materials.dioramaFoliage,
      15,
    );
    const plantPos: [number, number][] = [
      [1.92, -0.45],
      [4.35, -1.25],
      [-3.55, -0.85],
    ];
    const lobeOffsets: Array<[number, number, number, number]> = [
      [0.0, 0.36, 0.0, 1.15],
      [-0.12, 0.31, 0.08, 0.88],
      [0.12, 0.32, -0.06, 0.92],
      [0.02, 0.46, 0.04, 0.82],
      [-0.06, 0.34, -0.11, 0.84],
    ];
    plantPos.forEach(([px, pz], idx) => {
      dummy.position.set(px, 0.12, pz);
      dummy.rotation.set(0, idx * 0.8, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      potInst.setMatrixAt(idx, dummy.matrix);

      lobeOffsets.forEach(([ox, oy, oz, sc], lobeIdx) => {
        dummy.position.set(px + ox, oy, pz + oz);
        dummy.rotation.set(lobeIdx * 0.6, idx * 1.1 + lobeIdx, 0);
        dummy.scale.set(sc, sc * 1.08, sc);
        dummy.updateMatrix();
        shrubInst.setMatrixAt(idx * 5 + lobeIdx, dummy.matrix);
      });
    });
    potInst.instanceMatrix.needsUpdate = true;
    shrubInst.instanceMatrix.needsUpdate = true;
    shrubInst.castShadow = true;
    root.add(potInst, shrubInst);

    // Street drain grate on road curb
    const grate = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.85, 0.02, 0.35)),
      materials.darkRubber,
    );
    grate.position.set(1.4, -0.09, 2.86);
    root.add(grate);
  } else if (siteId === 'station') {
    // Tactile Yellow Braille Blocks (点字ブロック)
    const brailleMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.72 }),
    );
    const brailleInst = new THREE.InstancedMesh(
      trackGeo(new THREE.BoxGeometry(0.38, 0.015, 0.38)),
      brailleMat,
      24,
    );
    for (let i = 0; i < 24; i += 1) {
      dummy.position.set(-4.6 + i * 0.4, 0.008, 2.18);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      brailleInst.setMatrixAt(i, dummy.matrix);
    }
    brailleInst.instanceMatrix.needsUpdate = true;
    root.add(brailleInst);

    // Station Platform Shelter & Pillars
    const roof = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(8.8, 0.16, 2.8)),
      materials.trimChrome,
    );
    roof.position.set(0.2, 3.05, -2.5);
    roof.rotation.x = 0.08;
    roof.castShadow = true;
    root.add(roof);

    const pillarGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.1, 3.05, 10));
    const pillarInst = new THREE.InstancedMesh(pillarGeo, materials.bodyTwin, 4);
    [-3.4, -1.0, 1.5, 4.0].forEach((px, idx) => {
      dummy.position.set(px, 1.52, -2.5);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      pillarInst.setMatrixAt(idx, dummy.matrix);
    });
    pillarInst.instanceMatrix.needsUpdate = true;
    pillarInst.castShadow = true;
    root.add(pillarInst);

    // Timetable Signboard (Quadrant 1: u [0.5..1], v [0.5..1])
    const boardFrame = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.6, 1.15, 0.12)),
      materials.darkRubber,
    );
    boardFrame.position.set(0.3, 2.38, -1.65);
    const boardFace = new THREE.Mesh(
      trackGeo(createUvRectPlane(2.46, 1.02, 0.51, 0.99, 0.51, 0.99)),
      materials.facadeAtlasMat,
    );
    boardFace.position.set(0.3, 2.38, -1.58);
    root.add(boardFrame, boardFace);

    // Ticket Gate Turnstiles (3 lanes)
    const gateInst = new THREE.InstancedMesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.92, 1.15)),
      materials.trimChrome,
      4,
    );
    const padInst = new THREE.InstancedMesh(
      trackGeo(new THREE.BoxGeometry(0.18, 0.04, 0.22)),
      materials.emissiveCyan,
      4,
    );
    for (let i = 0; i < 4; i += 1) {
      const gx = 1.85 + i * 0.65;
      dummy.position.set(gx, 0.46, -1.35);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      gateInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(gx, 0.93, -0.95);
      dummy.updateMatrix();
      padInst.setMatrixAt(i, dummy.matrix);
    }
    gateInst.instanceMatrix.needsUpdate = true;
    padInst.instanceMatrix.needsUpdate = true;
    root.add(gateInst, padInst);

    // Iconic Clock Pillar on left sidewalk
    const clockPost = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.08, 0.11, 2.85, 10)),
      materials.darkRubber,
    );
    clockPost.position.set(-3.2, 1.42, 0.85);
    const clockFace = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.34, 0.34, 0.14, 18)),
      materials.bodySecondary,
    );
    clockFace.rotation.x = Math.PI * 0.5;
    clockFace.position.set(-3.2, 2.88, 0.85);
    const clockGlow = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.16, 16)),
      materials.emissiveWarm,
    );
    clockGlow.rotation.x = Math.PI * 0.5;
    clockGlow.position.set(-3.2, 2.88, 0.85);
    root.add(clockPost, clockFace, clockGlow);

    // Commuter Bicycle Rack & 3 Complete Simplified Bicycles on left back
    const rackRail = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.75, 0.05, 0.07)),
      materials.trimChrome,
    );
    rackRail.position.set(-3.68, 0.055, -1.42);
    root.add(rackRail);

    const bikeWheelInst = new THREE.InstancedMesh(
      trackGeo(new THREE.TorusGeometry(0.21, 0.026, 6, 14)),
      materials.darkRubber,
      6,
    );
    const bikeFrameMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.45 }),
    );
    const bikeFrameInst = new THREE.InstancedMesh(
      trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 1.0, 6)),
      bikeFrameMat,
      15,
    );
    const bikeTrimInst = new THREE.InstancedMesh(
      trackGeo(new THREE.BoxGeometry(1, 1, 1)),
      materials.darkRubber,
      9,
    );

    const upVec = new THREE.Vector3(0, 1, 0);
    const segA = new THREE.Vector3();
    const segB = new THREE.Vector3();
    const segDir = new THREE.Vector3();
    const bikeColors = [0x0284c7, 0xdc2626, 0x059669];
    let frameIdx = 0;

    for (let b = 0; b < 3; b += 1) {
      const bx = -4.2 + b * 0.52;
      const bikeCol = new THREE.Color(bikeColors[b]);

      for (const bz of [-0.74, -1.42]) {
        const idx = b * 2 + (bz < -1 ? 1 : 0);
        dummy.position.set(bx, 0.22, bz);
        dummy.rotation.set(0, Math.PI * 0.5, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        bikeWheelInst.setMatrixAt(idx, dummy.matrix);
      }

      const segments: Array<[[number, number, number], [number, number, number]]> = [
        [[bx, 0.24, -1.10], [bx, 0.64, -0.84]], // down tube
        [[bx, 0.24, -1.10], [bx, 0.68, -1.24]], // seat tube
        [[bx, 0.54, -1.20], [bx, 0.56, -0.87]], // top bar
        [[bx, 0.64, -0.84], [bx, 0.22, -0.74]], // front fork
        [[bx, 0.22, -1.42], [bx, 0.62, -1.22]], // rear stay
      ];
      for (const [p0, p1] of segments) {
        segA.set(p0[0], p0[1], p0[2]);
        segB.set(p1[0], p1[1], p1[2]);
        segDir.copy(segB).sub(segA);
        const len = segDir.length();
        dummy.position.copy(segA).addScaledVector(segDir, 0.5);
        dummy.quaternion.setFromUnitVectors(upVec, segDir.normalize());
        dummy.scale.set(1, len, 1);
        dummy.updateMatrix();
        bikeFrameInst.setMatrixAt(frameIdx, dummy.matrix);
        bikeFrameInst.setColorAt(frameIdx, bikeCol);
        frameIdx += 1;
      }

      // Saddle, handlebar, and front basket
      dummy.rotation.set(0, 0, 0);
      dummy.position.set(bx, 0.70, -1.26);
      dummy.scale.set(0.11, 0.05, 0.20);
      dummy.updateMatrix();
      bikeTrimInst.setMatrixAt(b * 3 + 0, dummy.matrix);

      dummy.position.set(bx, 0.68, -0.84);
      dummy.scale.set(0.40, 0.04, 0.05);
      dummy.updateMatrix();
      bikeTrimInst.setMatrixAt(b * 3 + 1, dummy.matrix);

      dummy.position.set(bx, 0.54, -0.68);
      dummy.scale.set(0.24, 0.16, 0.20);
      dummy.updateMatrix();
      bikeTrimInst.setMatrixAt(b * 3 + 2, dummy.matrix);
    }
    dummy.rotation.set(0, 0, 0);
    bikeWheelInst.instanceMatrix.needsUpdate = true;
    bikeFrameInst.instanceMatrix.needsUpdate = true;
    if (bikeFrameInst.instanceColor) bikeFrameInst.instanceColor.needsUpdate = true;
    bikeTrimInst.instanceMatrix.needsUpdate = true;
    root.add(bikeWheelInst, bikeFrameInst, bikeTrimInst);
  } else if (siteId === 'arcade') {
    // Vaulted Shotengai Arcade Arches + Skylight Canopy
    const archGeo = trackGeo(new THREE.TorusGeometry(4.8, 0.11, 8, 28, Math.PI));
    const archInst = new THREE.InstancedMesh(archGeo, materials.trimChrome, 4);
    for (let i = 0; i < 4; i += 1) {
      dummy.position.set(0, 3.1, -3.2 + i * 2.1);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1.0, 0.55, 1.0);
      dummy.updateMatrix();
      archInst.setMatrixAt(i, dummy.matrix);
    }
    archInst.instanceMatrix.needsUpdate = true;
    root.add(archInst);

    const skylight = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(4.75, 4.75, 7.6, 18, 1, true, 0, Math.PI)),
      materials.glassClear,
    );
    skylight.rotation.set(Math.PI * 0.5, 0, Math.PI * 0.5);
    skylight.scale.set(1, 0.52, 1);
    skylight.position.set(0, 3.15, -0.05);
    root.add(skylight);

    // Hanging Paper Lanterns + Pennants (InstancedMesh, swaying gently)
    const lanternInst = new THREE.InstancedMesh(
      trackGeo(new THREE.SphereGeometry(0.18, 10, 8)),
      materials.emissiveWarm,
      10,
    );
    const lanternBasePos: THREE.Vector3[] = [];
    for (let i = 0; i < 10; i += 1) {
      const lx = -3.8 + (i % 5) * 1.9;
      const lz = i < 5 ? -1.4 : 1.1;
      const ly = 3.35 - Math.abs(lx) * 0.12;
      lanternBasePos.push(new THREE.Vector3(lx, ly, lz));
      dummy.position.set(lx, ly, lz);
      dummy.scale.set(0.9, 1.3, 0.9);
      dummy.updateMatrix();
      lanternInst.setMatrixAt(i, dummy.matrix);
    }
    lanternInst.instanceMatrix.needsUpdate = true;
    root.add(lanternInst);

    animatedUpdaters.push((_dt, elapsed) => {
      for (let i = 0; i < lanternBasePos.length; i += 1) {
        const p = lanternBasePos[i];
        dummy.position.set(p.x + Math.sin(elapsed * 2 + i) * 0.03, p.y, p.z);
        dummy.rotation.set(0, 0, Math.sin(elapsed * 2 + i) * 0.08);
        dummy.scale.set(0.9, 1.3, 0.9);
        dummy.updateMatrix();
        lanternInst.setMatrixAt(i, dummy.matrix);
      }
      lanternInst.instanceMatrix.needsUpdate = true;
    });

    // Warm Shopfronts & Wooden Benches
    for (const sx of [-3.7, 3.5]) {
      const shop = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.6, 2.75, 2.4)),
        materials.dioramaWood,
      );
      shop.position.set(sx, 1.37, -2.85);
      shop.castShadow = true;
      root.add(shop);
      const win = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(1.8, 1.1)),
        materials.dioramaWindowGlow,
      );
      win.position.set(sx, 1.25, -1.64);
      root.add(win);
    }

    const bench = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.45, 0.44, 0.52)),
      materials.dioramaWood,
    );
    bench.position.set(2.35, 0.22, 0.15);
    bench.castShadow = true;
    root.add(bench);
  } else if (siteId === 'office') {
    // Sleek Glass & Steel Skyscraper Lobby Facade
    const lobby = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(8.8, 4.2, 2.2)),
      materials.plinthDark,
    );
    lobby.position.set(0.4, 2.1, -3.2);
    lobby.castShadow = true;
    root.add(lobby);

    const windowWall = new THREE.Mesh(
      trackGeo(createUvRectPlane(8.4, 3.6, 0.51, 0.99, 0.01, 0.49)),
      materials.facadeAtlasMat,
    );
    windowWall.position.set(0.4, 2.2, -2.08);
    root.add(windowWall);

    // Modern Planter Boxes & Sculpted Plaza Trees (Instanced)
    const planterInst = new THREE.InstancedMesh(
      trackGeo(new THREE.BoxGeometry(1.05, 0.45, 1.05)),
      materials.dioramaConcrete,
      2,
    );
    const trunkInst = new THREE.InstancedMesh(
      trackGeo(new THREE.CylinderGeometry(0.08, 0.11, 1.5, 8)),
      materials.dioramaWood,
      2,
    );
    const crownInst = new THREE.InstancedMesh(
      trackGeo(new THREE.DodecahedronGeometry(0.75, 1)),
      materials.dioramaFoliage,
      2,
    );
    [
      [-3.4, -0.6],
      [3.3, -0.4],
    ].forEach(([tx, tz], idx) => {
      dummy.position.set(tx, 0.225, tz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      planterInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tx, 1.15, tz);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tx, 2.15, tz);
      dummy.scale.set(1.0, 1.15, 1.0);
      dummy.updateMatrix();
      crownInst.setMatrixAt(idx, dummy.matrix);
    });
    planterInst.instanceMatrix.needsUpdate = true;
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    crownInst.castShadow = true;
    root.add(planterInst, trunkInst, crownInst);

    // Terrace Cafe Tables + Bollard Lights
    const tableMat = materials.bodySecondary;
    for (const [tx, tz] of [
      [2.65, 1.15],
      [-3.3, 1.45],
    ]) {
      const post = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.72, 8)),
        materials.trimChrome,
      );
      post.position.set(tx, 0.36, tz);
      const top = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 14)),
        tableMat,
      );
      top.position.set(tx, 0.72, tz);
      top.castShadow = true;
      root.add(post, top);
    }

    const bollardInst = new THREE.InstancedMesh(
      trackGeo(new THREE.CylinderGeometry(0.06, 0.07, 0.62, 10)),
      materials.emissiveWarm,
      4,
    );
    [-4.2, -1.6, 1.8, 4.2].forEach((bx, idx) => {
      dummy.position.set(bx, 0.31, 3.8);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      bollardInst.setMatrixAt(idx, dummy.matrix);
    });
    bollardInst.instanceMatrix.needsUpdate = true;
    root.add(bollardInst);
  } else if (siteId === 'bayfront') {
    // Animated Harbor Water Plane with Ripple Shader
    const waterMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x0e7490,
        metalness: 0.25,
        roughness: 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.4,
      }),
    );
    waterMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      waterMat.userData.shader = shader;
      shader.vertexShader =
        'varying vec2 vWaterUv;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvWaterUv = uv;',
        );
      shader.fragmentShader =
        'uniform float uTime;\nvarying vec2 vWaterUv;\n' +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           float w1 = sin(vWaterUv.x * 38.0 + uTime * 2.4) * cos(vWaterUv.y * 22.0 - uTime * 1.7);
           float glint = smoothstep(0.58, 0.95, w1);
           totalEmissiveRadiance += vec3(0.08, 0.55, 0.72) * (0.25 + glint * 0.9);`,
        );
    };
    waterMat.customProgramCacheKey = () => 'bayfront-water';

    const water = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(11.55, 3.4)),
      waterMat,
    );
    water.rotation.x = -Math.PI * 0.5;
    water.position.set(0, -0.14, 4.4);
    root.add(water);

    animatedUpdaters.push((_dt, elapsed) => {
      const sh = waterMat.userData.shader as { uniforms?: { uTime?: { value: number } } } | undefined;
      if (sh?.uniforms?.uTime) {
        sh.uniforms.uTime.value = elapsed;
      }
    });

    // Waterfront Boardwalk Railing (z = 2.62)
    const railTop = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(11.2, 0.06, 0.07)),
      materials.trimChrome,
    );
    railTop.position.set(0, 0.78, 2.62);
    root.add(railTop);

    const railPostInst = new THREE.InstancedMesh(
      trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 8)),
      materials.trimChrome,
      8,
    );
    for (let i = 0; i < 8; i += 1) {
      dummy.position.set(-4.9 + i * 1.4, 0.4, 2.62);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      railPostInst.setMatrixAt(i, dummy.matrix);
    }
    railPostInst.instanceMatrix.needsUpdate = true;
    root.add(railPostInst);

    // Suspension Bridge Pylons in back
    for (const px of [-3.6, 3.6]) {
      const pylon = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.45, 5.2, 0.45)),
        materials.bodySecondary,
      );
      pylon.position.set(px, 2.4, -4.4);
      root.add(pylon);
    }
    const bridgeDeck = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(10.8, 0.25, 0.9)),
      materials.plinthDark,
    );
    bridgeDeck.position.set(0, 1.85, -4.4);
    root.add(bridgeDeck);

    // Festive Bayfront Neon Lanterns
    const lampInst = new THREE.InstancedMesh(
      trackGeo(new THREE.SphereGeometry(0.14, 10, 8)),
      materials.emissiveCyan,
      6,
    );
    for (let i = 0; i < 6; i += 1) {
      dummy.position.set(-4.2 + i * 1.68, 2.25, -2.5);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      lampInst.setMatrixAt(i, dummy.matrix);
    }
    lampInst.instanceMatrix.needsUpdate = true;
    root.add(lampInst);
  } else if (siteId === 'skyport') {
    // Orbital Elevator Soaring Tether Rail + Moving Climber Ring
    const rail = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.28, 0.34, 18.0, 12)),
      materials.trimChrome,
    );
    rail.position.set(2.6, 8.8, -2.8);
    root.add(rail);

    const climberRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.56, 0.08, 10, 24)),
      materials.emissiveCyan,
    );
    climberRing.rotation.x = Math.PI * 0.5;
    climberRing.position.set(2.6, 2.5, -2.8);
    root.add(climberRing);

    animatedUpdaters.push((_dt, elapsed) => {
      climberRing.position.y = 1.6 + ((elapsed * 1.6) % 9.5);
    });

    // Boarding Gate Gantry + Runway Guide Strips
    const gateArch = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(3.4, 2.6, 0.35)),
      materials.bodyTwin,
    );
    gateArch.position.set(-2.5, 1.3, -2.8);
    root.add(gateArch);

    const stripInst = new THREE.InstancedMesh(
      trackGeo(new THREE.BoxGeometry(0.52, 0.02, 0.14)),
      materials.emissiveCyan,
      10,
    );
    for (let i = 0; i < 10; i += 1) {
      dummy.position.set(-4.5 + i * 1.0, 0.015, 2.55);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      stripInst.setMatrixAt(i, dummy.matrix);
    }
    stripInst.instanceMatrix.needsUpdate = true;
    root.add(stripInst);

    // Stylized Sea of Clouds Encircling Rim Below Platform
    const cloudMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        roughness: 0.92,
        metalness: 0.0,
      }),
    );
    const cloudInst = new THREE.InstancedMesh(
      trackGeo(new THREE.IcosahedronGeometry(0.95, 1)),
      cloudMat,
      18,
    );
    for (let i = 0; i < 18; i += 1) {
      const ang = (i / 18) * Math.PI * 2;
      const rad = rng.range(7.2, 9.5);
      dummy.position.set(Math.cos(ang) * rad, rng.range(-1.8, -0.8), Math.sin(ang) * rad);
      dummy.scale.set(rng.range(1.2, 2.1), rng.range(0.55, 0.9), rng.range(1.1, 1.8));
      dummy.updateMatrix();
      cloudInst.setMatrixAt(i, dummy.matrix);
    }
    cloudInst.instanceMatrix.needsUpdate = true;
    root.add(cloudInst);
  } else if (siteId === 'lunar') {
    // Cratered Regolith Stones & Crater Rims
    const rockMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.95 }),
    );
    const rockInst = new THREE.InstancedMesh(
      trackGeo(new THREE.DodecahedronGeometry(0.32, 0)),
      rockMat,
      14,
    );
    for (let i = 0; i < 14; i += 1) {
      const rx = rng.range(-5.1, 5.1);
      const rz = rng.range(-4.5, 4.8);
      if (Math.abs(rx) < 2.2 && Math.abs(rz) < 1.8) continue;
      dummy.position.set(rx, 0.08, rz);
      dummy.rotation.set(rng() * 3, rng() * 3, 0);
      dummy.scale.setScalar(rng.range(0.5, 1.45));
      dummy.updateMatrix();
      rockInst.setMatrixAt(i, dummy.matrix);
    }
    rockInst.instanceMatrix.needsUpdate = true;
    root.add(rockInst);

    // Crater Rings
    const crater = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(1.15, 0.14, 8, 20)),
      rockMat,
    );
    crater.rotation.x = Math.PI * 0.5;
    crater.position.set(3.4, -0.02, -1.8);
    root.add(crater);

    // Geodesic Habitat Dome Ribs framing the back
    const domeRib = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(5.6, 0.08, 8, 28, Math.PI)),
      materials.trimChrome,
    );
    domeRib.position.set(0, 0.0, -2.5);
    const domeRibCross = domeRib.clone();
    domeRibCross.rotation.y = 0.55;
    root.add(domeRib, domeRibCross);

    // Floating Blue Earth in Sky Backdrop
    const earthMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2563eb,
        emissive: 0x1d4ed8,
        emissiveIntensity: 0.65,
        roughness: 0.45,
      }),
    );
    const earth = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(2.1, 20, 16)), earthMat);
    earth.position.set(-5.8, 5.4, -14.5);
    const earthCloud = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(2.16, 16, 12)),
      materials.glassClear,
    );
    earthCloud.position.copy(earth.position);
    root.add(earth, earthCloud);

    // Solar Dish Array
    const dish = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.75, 0.36, 14, 1, true)),
      materials.goldAccent,
    );
    dish.position.set(-3.4, 1.25, -2.2);
    dish.rotation.set(0.65, 0.4, 0);
    const dishPost = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 1.2, 8)),
      materials.trimChrome,
    );
    dishPost.position.set(-3.4, 0.6, -2.2);
    root.add(dish, dishPost);
  } else if (siteId === 'nexus') {
    // Sacred Hexagonal Shrine Dais directly beneath the machine (y = 0.02)
    const daisOuter = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(2.4, 2.58, 0.02, 6)),
      materials.plinthDark,
    );
    daisOuter.position.set(0, -0.008, 0);
    daisOuter.rotation.y = Math.PI / 6;
    daisOuter.receiveShadow = true;

    const daisInner = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(1.72, 1.84, 0.012, 6)),
      materials.bodyCosmic,
    );
    daisInner.position.set(0, -0.003, 0);
    daisInner.rotation.y = Math.PI / 6;
    daisInner.receiveShadow = true;

    const goldHexGeo = trackGeo(new THREE.TorusGeometry(2.36, 0.032, 8, 6));
    goldHexGeo.rotateX(Math.PI * 0.5);
    const daisGoldRing = new THREE.Mesh(goldHexGeo, materials.goldAccent);
    daisGoldRing.position.set(0, 0.02, 0);
    daisGoldRing.rotation.y = Math.PI / 6;

    const violetRuneGeo = trackGeo(new THREE.TorusGeometry(2.0, 0.024, 8, 36));
    violetRuneGeo.rotateX(Math.PI * 0.5);
    const daisVioletRing = new THREE.Mesh(violetRuneGeo, materials.emissiveViolet);
    daisVioletRing.position.set(0, 0.022, 0);

    const cyanRuneGeo = trackGeo(new THREE.TorusGeometry(1.48, 0.018, 8, 32));
    cyanRuneGeo.rotateX(Math.PI * 0.5);
    const daisCyanRing = new THREE.Mesh(cyanRuneGeo, materials.emissiveCyan);
    daisCyanRing.position.set(0, 0.024, 0);

    const spokeInst = new THREE.InstancedMesh(
      trackGeo(new THREE.BoxGeometry(0.06, 0.018, 0.86)),
      materials.emissiveViolet,
      6,
    );
    for (let s = 0; s < 6; s += 1) {
      const ang = (s / 6) * Math.PI * 2 + Math.PI / 6;
      dummy.position.set(Math.sin(ang) * 1.92, 0.018, Math.cos(ang) * 1.92);
      dummy.rotation.set(0, ang, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      spokeInst.setMatrixAt(s, dummy.matrix);
    }
    spokeInst.instanceMatrix.needsUpdate = true;
    root.add(daisOuter, daisInner, daisGoldRing, daisVioletRing, daisCyanRing, spokeInst);

    // Floating Hexagonal Crystal Platforms strictly in rear arc (z <= -1.45)
    const hexInst = new THREE.InstancedMesh(
      trackGeo(new THREE.CylinderGeometry(0.82, 0.68, 0.24, 6)),
      materials.bodyCosmic,
      12,
    );
    const hexBasePos: THREE.Vector3[] = [];
    for (let i = 0; i < 12; i += 1) {
      const ang = Math.PI * 1.12 + (i / 11) * Math.PI * 0.76;
      const rad = rng.range(5.6, 8.6);
      const hy = rng.range(-0.2, 2.4);
      const hz = Math.min(-1.85, Math.sin(ang) * rad - 0.5);
      hexBasePos.push(new THREE.Vector3(Math.cos(ang) * rad, hy, hz));
    }

    // Rotating Astrolabe Portal behind machine
    const portalGroup = new THREE.Group();
    portalGroup.position.set(0, 2.45, -3.2);
    const ringOuter = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(2.45, 0.08, 10, 36)),
      materials.goldAccent,
    );
    const ringInner = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(1.85, 0.06, 10, 32)),
      materials.emissiveViolet,
    );
    const ringCore = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(1.25, 0.04, 8, 28)),
      materials.emissiveCyan,
    );
    portalGroup.add(ringOuter, ringInner, ringCore);
    root.add(portalGroup);

    // Floating Crystal Shards strictly in rear/upper arc (z <= -1.65, never blocking camera)
    const shardInst = new THREE.InstancedMesh(
      trackGeo(new THREE.OctahedronGeometry(0.24, 0)),
      materials.emissiveCyan,
      10,
    );
    root.add(hexInst, shardInst);

    animatedUpdaters.push((_dt, elapsed) => {
      ringOuter.rotation.z = elapsed * 0.35;
      ringInner.rotation.set(elapsed * 0.45, elapsed * 0.6, 0);
      ringCore.rotation.set(-elapsed * 0.7, elapsed * 0.3, elapsed * 0.5);

      for (let i = 0; i < hexBasePos.length; i += 1) {
        const p = hexBasePos[i];
        dummy.position.set(p.x, p.y + Math.sin(elapsed * 1.3 + i) * 0.18, p.z);
        dummy.rotation.set(0, i * 0.5 + elapsed * 0.12, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        hexInst.setMatrixAt(i, dummy.matrix);
      }
      hexInst.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < 10; i += 1) {
        const baseAng = Math.PI * 1.14 + (i / 9) * Math.PI * 0.72;
        const ang = baseAng + Math.sin(elapsed * 0.45 + i * 0.9) * 0.10;
        const rad = 2.85 + (i % 3) * 0.95;
        const sz = Math.min(-1.65, Math.sin(ang) * rad - 1.05);
        dummy.position.set(
          Math.cos(ang) * rad,
          1.65 + (i % 3) * 0.75 + Math.sin(elapsed * 1.8 + i) * 0.28,
          sz,
        );
        dummy.rotation.set(elapsed + i, elapsed * 0.8, 0);
        dummy.scale.set(0.7, 1.5, 0.7);
        dummy.updateMatrix();
        shardInst.setMatrixAt(i, dummy.matrix);
      }
      shardInst.instanceMatrix.needsUpdate = true;
    });
  }

  // ===========================================================================
  // 3. SHARED SOFT CONTACT SHADOW GROUNDING PLANES (1 InstancedMesh at y=0.015)
  // ===========================================================================
  if (siteId === 'alley') {
    contactShadowSpots.push(
      // Blue recycling trash bin
      [1.70, -0.08, 0.78, 0.78],
      // Potted shrubs
      [1.92, -0.45, 0.62, 0.62],
      [4.35, -1.25, 0.62, 0.62],
      [-3.55, -0.85, 0.62, 0.62],
      // Utility pole base & plastic crate stacks
      [-2.45, -0.35, 0.56, 0.56],
      [-1.75, -1.55, 0.84, 0.72],
      [-2.25, -1.48, 0.74, 0.64],
      [1.82, -1.35, 0.82, 0.70],
      // Retro corner shop base
      [3.25, -2.75, 4.1, 2.75],
    );
  } else if (siteId === 'station') {
    contactShadowSpots.push(
      [-3.2, 0.85, 0.75, 0.75],
      [2.82, -1.35, 2.8, 1.55],
    );
  } else if (siteId === 'arcade') {
    contactShadowSpots.push([2.35, 0.15, 1.85, 0.88]);
  } else if (siteId === 'office') {
    contactShadowSpots.push(
      [-3.4, -0.6, 1.45, 1.45],
      [3.3, -0.4, 1.45, 1.45],
      [2.65, 1.15, 0.92, 0.92],
      [-3.3, 1.45, 0.92, 0.92],
    );
  }

  const contactShadowTex = trackTex(createDioramaContactShadowTexture());
  const contactShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const contactShadowGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  contactShadowGeo.rotateX(-Math.PI * 0.5);
  const contactShadowInst = new THREE.InstancedMesh(
    contactShadowGeo,
    contactShadowMat,
    contactShadowSpots.length,
  );
  contactShadowInst.name = 'siteContactShadows';
  contactShadowSpots.forEach(([sx, sz, sw, sd], idx) => {
    dummy.position.set(sx, 0.015, sz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(sw, 1, sd);
    dummy.updateMatrix();
    contactShadowInst.setMatrixAt(idx, dummy.matrix);
  });
  contactShadowInst.instanceMatrix.needsUpdate = true;
  root.add(contactShadowInst);

  return {
    siteId,
    root,
    update: (dt: number, elapsed: number, era: EraId, feverActive: boolean) => {
      for (const fn of animatedUpdaters) {
        fn(dt, elapsed, era, feverActive);
      }
    },
    getWalkwayBounds: () => ({
      minX: -4.8,
      maxX: 4.8,
      walkZ: siteId === 'bayfront' ? 1.32 : 1.36,
      stopX: 0.05,
      stopZ: 1.02,
    }),
    dispose: () => {
      for (const g of ownedGeometries) {
        g.dispose();
      }
      for (const m of ownedMaterials) {
        m.dispose();
      }
      for (const t of ownedTextures) {
        t.dispose();
      }
    },
  };
}
