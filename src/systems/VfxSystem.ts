import * as THREE from 'three';
import { createSeededRandom, SeededRandom } from '../utils/random';

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  color: THREE.Color;
}

interface RingSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  age: number;
  life: number;
  startRadius: number;
  endRadius: number;
  color: THREE.Color;
}

const MAX_PARTICLES = 260;
const MAX_RINGS = 28;

export class VfxSystem {
  readonly root = new THREE.Group();

  private readonly rng: SeededRandom;
  private readonly particleGeo: THREE.BufferGeometry;
  private readonly particleMat: THREE.MeshBasicMaterial;
  private readonly particleInst: THREE.InstancedMesh;

  private readonly ringGeo: THREE.BufferGeometry;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly ringInst: THREE.InstancedMesh;

  private readonly particles: ParticleSlot[] = [];
  private readonly rings: RingSlot[] = [];
  private particleCursor = 0;
  private ringCursor = 0;
  private feverEmitAccum = 0;
  private hopperOverflowAccum = 0;
  private icStreamAccum = 0;
  private icStreamTick = 0;
  private reducedMotion = false;

  private readonly dummy = new THREE.Object3D();
  private readonly tempColor = new THREE.Color();
  private readonly tempColorB = new THREE.Color();
  private readonly tempColorC = new THREE.Color();

  constructor(rngSeed = 202) {
    this.root.name = 'VfxSystem';
    this.rng = createSeededRandom(rngSeed);

    this.particleGeo = new THREE.OctahedronGeometry(0.045, 0);
    this.particleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.particleInst = new THREE.InstancedMesh(
      this.particleGeo,
      this.particleMat,
      MAX_PARTICLES,
    );
    this.particleInst.name = 'vfxParticles';
    this.particleInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleInst.frustumCulled = false;
    this.particleInst.count = 0;
    this.root.add(this.particleInst);

    this.ringGeo = new THREE.RingGeometry(0.74, 1.0, 24);
    this.ringGeo.rotateX(-Math.PI * 0.5);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ringInst = new THREE.InstancedMesh(this.ringGeo, this.ringMat, MAX_RINGS);
    this.ringInst.name = 'vfxRings';
    this.ringInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ringInst.frustumCulled = false;
    this.ringInst.count = 0;
    this.root.add(this.ringInst);

    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 0,
        drag: 2.0,
        age: 0,
        life: 0.5,
        startScale: 1,
        endScale: 0,
        color: new THREE.Color(0xffffff),
      });
    }

    for (let i = 0; i < MAX_RINGS; i += 1) {
      this.rings.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        age: 0,
        life: 0.45,
        startRadius: 0.1,
        endRadius: 0.8,
        color: new THREE.Color(0xffffff),
      });
    }
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  private spawnParticle(cfg: Omit<ParticleSlot, 'active' | 'age'>): void {
    const slot = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    slot.active = true;
    slot.age = 0;
    slot.x = cfg.x;
    slot.y = cfg.y;
    slot.z = cfg.z;
    slot.vx = cfg.vx;
    slot.vy = cfg.vy;
    slot.vz = cfg.vz;
    slot.gravity = cfg.gravity;
    slot.drag = cfg.drag;
    slot.life = cfg.life;
    slot.startScale = cfg.startScale;
    slot.endScale = cfg.endScale;
    slot.color.copy(cfg.color);
  }

  private spawnRing(cfg: Omit<RingSlot, 'active' | 'age'>): void {
    const slot = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % MAX_RINGS;
    slot.active = true;
    slot.age = 0;
    slot.x = cfg.x;
    slot.y = cfg.y;
    slot.z = cfg.z;
    slot.rx = cfg.rx;
    slot.ry = cfg.ry;
    slot.rz = cfg.rz;
    slot.life = cfg.life;
    slot.startRadius = cfg.startRadius;
    slot.endRadius = cfg.endRadius;
    slot.color.copy(cfg.color);
  }

  emitVend(pos: THREE.Vector3, colorHex: string, isIc: boolean, count = 1): void {
    const intensity = Math.min(6, Math.max(1, Math.round(count)));
    const baseCol = this.tempColor.set(isIc ? '#22d3ee' : colorHex);
    const accentCol = this.tempColorB.set(isIc ? '#e0f2fe' : '#fbbf24');
    const numParticles = this.reducedMotion
      ? Math.min(10, 5 + intensity - 1)
      : Math.min(26, 10 + (intensity - 1) * 4);
    const speedBoost = 1 + (intensity - 1) * 0.12;
    for (let i = 0; i < numParticles; i += 1) {
      const ang = this.rng.range(0, Math.PI * 2);
      const spd = this.rng.range(0.4, 1.45) * speedBoost;
      this.spawnParticle({
        x: pos.x + this.rng.range(-0.08, 0.08),
        y: pos.y + this.rng.range(-0.05, 0.08),
        z: pos.z + this.rng.range(0.0, 0.1),
        vx: Math.cos(ang) * spd,
        vy: this.rng.range(0.55, 1.75) * speedBoost,
        vz: Math.sin(ang) * spd + 0.4,
        gravity: 3.2,
        drag: 2.2,
        life: this.rng.range(0.32, 0.58),
        startScale: this.rng.range(0.7, 1.3),
        endScale: 0.05,
        color: i % 3 === 0 ? accentCol : baseCol,
      });
    }
    this.spawnRing({
      x: pos.x,
      y: pos.y + 0.04,
      z: pos.z + 0.06,
      rx: Math.PI * 0.45,
      ry: 0,
      rz: 0,
      life: 0.38,
      startRadius: 0.08,
      endRadius: (isIc ? 0.58 : 0.44) + Math.min(0.28, (intensity - 1) * 0.06),
      color: baseCol,
    });
  }

  emitSale(pos: THREE.Vector3, colorHex: string, count = 1): void {
    const intensity = Math.min(6, Math.max(1, Math.round(count)));
    const confettiCol = this.tempColor.set(colorHex);
    const goldCol = this.tempColorB.set('#fbbf24');
    const gleamCol = this.tempColorC.set('#fef08a');
    const numParticles = this.reducedMotion
      ? Math.min(10, 4 + intensity)
      : Math.min(28, 8 + intensity * 4);
    const speedBoost = 1 + (intensity - 1) * 0.14;

    for (let i = 0; i < numParticles; i += 1) {
      const ang = this.rng.range(0, Math.PI * 2);
      const isGoldCoin = i % 2 === 0;
      const spd = this.rng.range(isGoldCoin ? 0.45 : 0.65, isGoldCoin ? 1.55 : 1.95) * speedBoost;
      const col = isGoldCoin ? (i % 4 === 0 ? gleamCol : goldCol) : confettiCol;
      this.spawnParticle({
        x: pos.x + this.rng.range(-0.1, 0.1),
        y: pos.y + this.rng.range(-0.04, 0.1),
        z: pos.z + this.rng.range(0.0, 0.12),
        vx: Math.cos(ang) * spd,
        vy: this.rng.range(isGoldCoin ? 0.95 : 0.65, isGoldCoin ? 2.25 : 1.85) * speedBoost,
        vz: Math.sin(ang) * spd + 0.35,
        gravity: isGoldCoin ? 4.0 : 2.6,
        drag: isGoldCoin ? 1.6 : 2.4,
        life: this.rng.range(0.36, 0.66),
        startScale: this.rng.range(0.75, 1.38) * (1 + (intensity - 1) * 0.05),
        endScale: 0.05,
        color: col,
      });
    }

    this.spawnRing({
      x: pos.x,
      y: pos.y + 0.04,
      z: pos.z + 0.06,
      rx: Math.PI * 0.45,
      ry: 0,
      rz: 0,
      life: 0.38 + Math.min(0.14, (intensity - 1) * 0.03),
      startRadius: 0.09,
      endRadius: 0.46 + Math.min(0.36, (intensity - 1) * 0.08),
      color: intensity >= 3 ? goldCol : confettiCol,
    });
  }

  emitCoin(pos: THREE.Vector3): void {
    const gold = this.tempColor.set('#fbbf24');
    const count = this.reducedMotion ? 6 : 14;
    for (let i = 0; i < count; i += 1) {
      const ang = this.rng.range(0, Math.PI * 2);
      const spd = this.rng.range(0.45, 1.5);
      this.spawnParticle({
        x: pos.x + this.rng.range(-0.06, 0.06),
        y: pos.y + this.rng.range(-0.04, 0.08),
        z: pos.z + this.rng.range(-0.04, 0.08),
        vx: Math.cos(ang) * spd,
        vy: this.rng.range(0.9, 2.2),
        vz: Math.sin(ang) * spd,
        gravity: 4.2,
        drag: 1.6,
        life: this.rng.range(0.38, 0.65),
        startScale: this.rng.range(0.75, 1.3),
        endScale: 0.05,
        color: i % 3 === 0 ? new THREE.Color('#fef08a') : gold,
      });
    }
    this.spawnRing({
      x: pos.x,
      y: pos.y + 0.02,
      z: pos.z,
      rx: 0,
      ry: 0,
      rz: 0,
      life: 0.42,
      startRadius: 0.1,
      endRadius: 0.68,
      color: gold,
    });
  }

  emitRestock(pos: THREE.Vector3): void {
    const sky = this.tempColor.set('#38bdf8');
    const count = this.reducedMotion ? 6 : 12;
    for (let i = 0; i < count; i += 1) {
      this.spawnParticle({
        x: pos.x + this.rng.range(-0.32, 0.32),
        y: pos.y + this.rng.range(-0.35, 0.35),
        z: pos.z + this.rng.range(-0.15, 0.15),
        vx: this.rng.range(-0.35, 0.35),
        vy: this.rng.range(0.45, 1.25),
        vz: this.rng.range(-0.2, 0.35),
        gravity: -0.4,
        drag: 2.5,
        life: this.rng.range(0.35, 0.6),
        startScale: this.rng.range(0.7, 1.15),
        endScale: 0.05,
        color: i % 2 === 0 ? sky : new THREE.Color('#e0f2fe'),
      });
    }
    this.spawnRing({
      x: pos.x,
      y: pos.y,
      z: pos.z + 0.12,
      rx: Math.PI * 0.5,
      ry: 0,
      rz: 0,
      life: 0.45,
      startRadius: 0.18,
      endRadius: 0.72,
      color: sky,
    });
  }

  emitUpgrade(pos: THREE.Vector3, colorHex = '#f59e0b'): void {
    const col = this.tempColor.set(colorHex);
    const count = this.reducedMotion ? 10 : 24;
    for (let i = 0; i < count; i += 1) {
      const ang = (i / count) * Math.PI * 2 + this.rng.range(-0.15, 0.15);
      const rad = this.rng.range(0.25, 0.65);
      this.spawnParticle({
        x: pos.x + Math.cos(ang) * rad,
        y: pos.y + this.rng.range(-0.5, 0.6),
        z: pos.z + Math.sin(ang) * rad,
        vx: Math.cos(ang) * this.rng.range(0.6, 1.8),
        vy: this.rng.range(0.9, 2.5),
        vz: Math.sin(ang) * this.rng.range(0.6, 1.8),
        gravity: 1.5,
        drag: 1.8,
        life: this.rng.range(0.5, 0.85),
        startScale: this.rng.range(1.0, 1.6),
        endScale: 0.05,
        color: i % 2 === 0 ? col : new THREE.Color('#ffffff'),
      });
    }
    this.spawnRing({
      x: pos.x,
      y: 0.06,
      z: pos.z,
      rx: 0,
      ry: 0,
      rz: 0,
      life: 0.55,
      startRadius: 0.35,
      endRadius: 1.65,
      color: col,
    });
    this.spawnRing({
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rx: 0,
      ry: 0,
      rz: 0,
      life: 0.48,
      startRadius: 0.2,
      endRadius: 1.35,
      color: new THREE.Color('#fef08a'),
    });
  }

  emitFever(centerPos: THREE.Vector3, dt: number): void {
    this.feverEmitAccum += dt * (this.reducedMotion ? 8 : 26);
    const cyan = this.tempColor.set('#67e8f9');
    while (this.feverEmitAccum >= 1) {
      this.feverEmitAccum -= 1;
      const ang = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(0.55, 1.05);
      this.spawnParticle({
        x: centerPos.x + Math.cos(ang) * r,
        y: centerPos.y + this.rng.range(-0.8, 0.9),
        z: centerPos.z + Math.sin(ang) * r,
        vx: Math.cos(ang + Math.PI * 0.5) * 0.45,
        vy: this.rng.range(0.35, 0.9),
        vz: Math.sin(ang + Math.PI * 0.5) * 0.45,
        gravity: -0.15,
        drag: 0.8,
        life: this.rng.range(0.55, 0.9),
        startScale: this.rng.range(0.55, 1.05),
        endScale: 0.05,
        color: this.rng() > 0.4 ? cyan : new THREE.Color('#e0f2fe'),
      });
    }
  }

  emitGolden(pos: THREE.Vector3): void {
    const gold = this.tempColor.set('#fde047');
    const count = this.reducedMotion ? 14 : 34;
    for (let i = 0; i < count; i += 1) {
      const theta = this.rng.range(0, Math.PI * 2);
      const phi = this.rng.range(-0.6, 0.9);
      const spd = this.rng.range(1.2, 3.0);
      this.spawnParticle({
        x: pos.x,
        y: pos.y,
        z: pos.z,
        vx: Math.cos(theta) * Math.cos(phi) * spd,
        vy: Math.sin(phi) * spd + 1.1,
        vz: Math.sin(theta) * Math.cos(phi) * spd,
        gravity: 3.4,
        drag: 1.5,
        life: this.rng.range(0.55, 0.95),
        startScale: this.rng.range(1.0, 1.8),
        endScale: 0.05,
        color: i % 3 === 0 ? new THREE.Color('#ffffff') : gold,
      });
    }
    this.spawnRing({
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rx: Math.PI * 0.25,
      ry: 0,
      rz: 0,
      life: 0.52,
      startRadius: 0.16,
      endRadius: 1.55,
      color: gold,
    });
    this.spawnRing({
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rx: -Math.PI * 0.25,
      ry: 0,
      rz: 0.4,
      life: 0.6,
      startRadius: 0.12,
      endRadius: 1.25,
      color: this.tempColorB.set('#f59e0b'),
    });
  }

  emitJackpot(pos: THREE.Vector3): void {
    const brightGold = this.tempColor.set('#fde047');
    const richAmber = this.tempColorB.set('#f59e0b');
    const whiteGlint = this.tempColorC.set('#ffffff');
    const count = this.reducedMotion ? 16 : 44;

    for (let i = 0; i < count; i += 1) {
      const ang = this.rng.range(0, Math.PI * 2);
      const radialSpd = this.rng.range(0.55, 2.35);
      const col = i % 5 === 0 ? whiteGlint : i % 2 === 0 ? brightGold : richAmber;
      this.spawnParticle({
        x: pos.x + this.rng.range(-0.14, 0.14),
        y: pos.y + this.rng.range(-0.04, 0.12),
        z: pos.z + this.rng.range(-0.08, 0.14),
        vx: Math.cos(ang) * radialSpd,
        vy: this.rng.range(1.85, 3.95),
        vz: Math.sin(ang) * radialSpd + 0.25,
        gravity: 4.8,
        drag: 1.15,
        life: this.rng.range(0.58, 1.02),
        startScale: this.rng.range(1.05, 1.85),
        endScale: 0.08,
        color: col,
      });
    }

    // Double golden expanding rings
    this.spawnRing({
      x: pos.x,
      y: pos.y + 0.04,
      z: pos.z + 0.05,
      rx: 0,
      ry: 0,
      rz: 0,
      life: 0.56,
      startRadius: 0.14,
      endRadius: 1.48,
      color: brightGold,
    });
    this.spawnRing({
      x: pos.x,
      y: pos.y + 0.08,
      z: pos.z + 0.06,
      rx: Math.PI * 0.42,
      ry: 0,
      rz: 0.22,
      life: 0.48,
      startRadius: 0.1,
      endRadius: 1.2,
      color: richAmber,
    });
  }

  emitHopperOverflow(pos: THREE.Vector3, dt: number): void {
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);
    this.hopperOverflowAccum += clampedDt * (this.reducedMotion ? 4 : 11);
    const brightGold = this.tempColor.set('#fde047');
    const warmGold = this.tempColorB.set('#fbbf24');
    const paleGlint = this.tempColorC.set('#fef9c3');

    let spawned = 0;
    while (this.hopperOverflowAccum >= 1 && spawned < 3) {
      this.hopperOverflowAccum -= 1;
      spawned += 1;
      const pick = spawned % 3;
      const col = pick === 0 ? paleGlint : pick === 1 ? brightGold : warmGold;
      this.spawnParticle({
        x: pos.x + this.rng.range(-0.14, 0.14),
        y: pos.y + this.rng.range(-0.08, 0.12),
        z: pos.z + this.rng.range(-0.12, 0.14),
        vx: this.rng.range(-0.18, 0.18),
        vy: this.rng.range(0.55, 1.15),
        vz: this.rng.range(-0.14, 0.18),
        gravity: 0.35,
        drag: 1.2,
        life: this.rng.range(0.45, 0.78),
        startScale: this.rng.range(0.65, 1.18),
        endScale: 0.04,
        color: col,
      });
    }
    if (this.hopperOverflowAccum > 3) {
      this.hopperOverflowAccum = 0;
    }
  }

  emitIcStream(fromPos: THREE.Vector3, dt: number): void {
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);
    this.icStreamAccum += clampedDt * (this.reducedMotion ? 5 : 14);
    const cyan = this.tempColor.set('#22d3ee');
    const iceCyan = this.tempColorB.set('#67e8f9');
    const whiteSpark = this.tempColorC.set('#e0f2fe');

    let spawned = 0;
    while (this.icStreamAccum >= 1 && spawned < 3) {
      this.icStreamAccum -= 1;
      spawned += 1;
      this.icStreamTick += 1;
      const ang = this.rng.range(0, Math.PI * 2);
      const col =
        this.icStreamTick % 4 === 0
          ? whiteSpark
          : this.icStreamTick % 2 === 0
            ? iceCyan
            : cyan;
      this.spawnParticle({
        x: fromPos.x + this.rng.range(-0.07, 0.07),
        y: fromPos.y + this.rng.range(-0.04, 0.08),
        z: fromPos.z + this.rng.range(-0.07, 0.07),
        vx: Math.cos(ang) * this.rng.range(0.05, 0.18),
        vy: this.rng.range(1.65, 2.65),
        vz: Math.sin(ang) * this.rng.range(0.05, 0.18),
        gravity: -0.85,
        drag: 0.65,
        life: this.rng.range(0.36, 0.58),
        startScale: this.rng.range(0.55, 0.96),
        endScale: 0.04,
        color: col,
      });

      if (this.icStreamTick % 8 === 0) {
        this.spawnRing({
          x: fromPos.x,
          y: fromPos.y + 0.05,
          z: fromPos.z,
          rx: 0,
          ry: 0,
          rz: 0,
          life: 0.34,
          startRadius: 0.06,
          endRadius: 0.34,
          color: cyan,
        });
      }
    }
    if (this.icStreamAccum > 3) {
      this.icStreamAccum = 0;
    }
  }

  update(delta: number): void {
    const dt = Math.min(Math.max(delta, 0), 0.1);

    let pCount = 0;
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vz *= damp;
      p.vy = p.vy * damp - p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const t = p.age / p.life;
      const s = p.startScale + (p.endScale - p.startScale) * t;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.age * 4, p.age * 3, 0);
      this.dummy.scale.setScalar(Math.max(0.001, s));
      this.dummy.updateMatrix();
      this.particleInst.setMatrixAt(pCount, this.dummy.matrix);
      this.particleInst.setColorAt(pCount, p.color);
      pCount += 1;
    }
    this.particleInst.count = pCount;
    if (pCount > 0) {
      this.particleInst.instanceMatrix.needsUpdate = true;
      if (this.particleInst.instanceColor) {
        this.particleInst.instanceColor.needsUpdate = true;
      }
    }

    let rCount = 0;
    for (let i = 0; i < MAX_RINGS; i += 1) {
      const r = this.rings[i];
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.life) {
        r.active = false;
        continue;
      }
      const t = 1 - Math.pow(1 - r.age / r.life, 3);
      const rad = r.startRadius + (r.endRadius - r.startRadius) * t;
      this.dummy.position.set(r.x, r.y, r.z);
      this.dummy.rotation.set(r.rx, r.ry, r.rz);
      this.dummy.scale.set(rad, 1, rad);
      this.dummy.updateMatrix();
      this.ringInst.setMatrixAt(rCount, this.dummy.matrix);
      this.tempColor.copy(r.color).multiplyScalar(1 - t * 0.85);
      this.ringInst.setColorAt(rCount, this.tempColor);
      rCount += 1;
    }
    this.ringInst.count = rCount;
    if (rCount > 0) {
      this.ringInst.instanceMatrix.needsUpdate = true;
      if (this.ringInst.instanceColor) {
        this.ringInst.instanceColor.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.ringGeo.dispose();
    this.ringMat.dispose();
  }
}
