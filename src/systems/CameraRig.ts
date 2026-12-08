import * as THREE from 'three';
import { ViewMode } from '../types/game';

export type CameraFocusMode = ViewMode | 'door';

function pseudoNoise(t: number, seed: number): number {
  const x = Math.sin(t * 12.9898 + seed * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;

  private mode: CameraFocusMode = 'title';
  private aspect = 16 / 9;
  private orbitYaw = 0;
  private orbitPitch = 0;
  private zoomOffset = 0;
  private trauma = 0;
  private fovPunch = 0;
  private fovOffset = 0;
  private baseFov = 44;
  private reducedMotion = false;
  private isDragging = false;

  private readonly currentPos = new THREE.Vector3(1.8, 1.65, 4.4);
  private readonly currentTarget = new THREE.Vector3(0.0, 1.15, 0.0);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredTarget = new THREE.Vector3();
  private snapped = false;

  constructor(aspect = 16 / 9) {
    this.aspect = Math.max(0.3, aspect);
    this.camera = new THREE.PerspectiveCamera(44, this.aspect, 0.1, 240);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentTarget);
  }

  setViewport(width: number, height: number): void {
    this.aspect = Math.max(0.3, width / Math.max(1, height));
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  setFocusMode(mode: CameraFocusMode, snap = false): void {
    if (this.mode !== mode) {
      this.mode = mode;
      // Gently decay orbit offset on major mode switches
      if (mode === 'map' || mode === 'title') {
        this.orbitYaw = 0;
        this.orbitPitch = 0;
        this.zoomOffset = 0;
      }
    }
    if (snap) {
      this.snapped = false;
    }
  }

  getFocusMode(): CameraFocusMode {
    return this.mode;
  }

  addOrbitYaw(deltaRad: number): void {
    this.orbitYaw = THREE.MathUtils.clamp(this.orbitYaw + deltaRad, -1.15, 1.15);
  }

  addOrbitPitch(deltaRad: number): void {
    this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + deltaRad, -0.25, 0.38);
  }

  addZoom(delta: number): void {
    this.zoomOffset = THREE.MathUtils.clamp(this.zoomOffset + delta, -0.8, 1.4);
  }

  resetOrbit(): void {
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.zoomOffset = 0;
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  public setDragging(active: boolean): void {
    this.isDragging = active;
  }

  public setFovOffset(deg: number): void {
    this.fovOffset = THREE.MathUtils.clamp(deg, -12, 16);
  }

  addTrauma(amount: number): void {
    if (this.reducedMotion) return;
    this.trauma = Math.min(1.0, this.trauma + amount);
  }

  punchFov(degrees: number): void {
    if (this.reducedMotion) return;
    this.fovPunch = Math.min(8, this.fovPunch + degrees);
  }

  update(delta: number, elapsed: number): void {
    const dt = Math.min(Math.max(delta, 0), 0.1);
    const isPortrait = this.aspect < 0.85;
    const portraitFactor = isPortrait
      ? THREE.MathUtils.clamp((0.85 - this.aspect) / 0.42, 0, 1)
      : 0;

    let baseYaw = 0.24;
    let basePitch = 0.18;
    let baseDist = 4.15;
    let targetX = 0.0;
    let targetY = 1.12;
    let targetZ = 0.0;
    let targetFov = 44;

    if (this.mode === 'title') {
      const sway = this.reducedMotion ? 0 : Math.sin(elapsed * 0.28) * 0.09;
      baseYaw = 0.42 + sway;
      basePitch = 0.14;
      baseDist = isPortrait ? 5.75 : 5.45;
      targetX = 0.0;
      targetY = isPortrait ? 1.46 : 1.40;
      targetZ = 0.05;
      targetFov = isPortrait ? 50 : 45;
    } else if (this.mode === 'door') {
      baseYaw = isPortrait ? 0.24 : 0.34;
      basePitch = 0.14;
      baseDist = isPortrait ? 5.35 : 4.15;
      targetX = isPortrait ? -0.34 : -0.10;
      targetY = isPortrait ? 1.12 : 1.08;
      targetZ = 0.1;
      targetFov = isPortrait ? 52 : 43;
    } else if (this.mode === 'map') {
      baseYaw = 0.28 + (this.reducedMotion ? 0 : Math.sin(elapsed * 0.16) * 0.03);
      basePitch = 0.56;
      baseDist = isPortrait ? 23.6 : 19.2;
      targetX = isPortrait ? -0.3 : 0.0;
      targetY = isPortrait ? 2.1 : 2.75;
      targetZ = 1.1;
      targetFov = isPortrait ? Math.min(78, 54 + portraitFactor * 24) : 46;
    } else {
      // 'machine' active play
      baseYaw = 0.25;
      basePitch = 0.17;
      if (!this.reducedMotion && !this.isDragging) {
        baseYaw += Math.sin(elapsed * 0.55) * 0.016;
        basePitch += Math.cos(elapsed * 0.42) * 0.008;
      }
      baseDist = isPortrait ? 5.55 : 4.35;
      targetX = 0.04;
      targetY = isPortrait ? 1.04 : 1.22;
      targetZ = 0.05;
      targetFov = isPortrait ? 51 : 44;
    }

    const finalYaw = baseYaw + this.orbitYaw;
    const finalPitch = THREE.MathUtils.clamp(basePitch + this.orbitPitch, 0.04, 0.88);
    const finalDist = Math.max(2.6, baseDist + this.zoomOffset);

    const cosP = Math.cos(finalPitch);
    const sinP = Math.sin(finalPitch);
    const sinY = Math.sin(finalYaw);
    const cosY = Math.cos(finalYaw);

    this.desiredTarget.set(targetX, targetY, targetZ);
    this.desiredPos.set(
      targetX + finalDist * cosP * sinY,
      targetY + finalDist * sinP,
      targetZ + finalDist * cosP * cosY,
    );

    if (!this.snapped) {
      this.currentPos.copy(this.desiredPos);
      this.currentTarget.copy(this.desiredTarget);
      this.baseFov = targetFov;
      this.snapped = true;
    } else {
      const k = 1 - Math.exp(-7.5 * dt);
      this.currentPos.lerp(this.desiredPos, k);
      this.currentTarget.lerp(this.desiredTarget, k);
      this.baseFov += (targetFov - this.baseFov) * k;
    }

    // Apply trauma shake, FOV punch & Tween-driven FOV offset cleanly without polluting damped base state
    this.trauma = Math.max(0, this.trauma - 1.55 * dt);
    this.fovPunch *= Math.exp(-dt / 0.2);
    if (this.fovPunch < 0.005) this.fovPunch = 0;

    const nextFov = this.baseFov + this.fovPunch + (this.reducedMotion ? 0 : this.fovOffset);
    if (Math.abs(this.camera.fov - nextFov) > 0.01) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.copy(this.currentPos);
    if (this.trauma > 0 && !this.reducedMotion) {
      const shake = this.trauma * this.trauma;
      const freq = elapsed * 34;
      this.camera.position.x += 0.12 * shake * pseudoNoise(freq, 1);
      this.camera.position.y += 0.1 * shake * pseudoNoise(freq, 2);
    }

    this.camera.lookAt(this.currentTarget);
    if (this.trauma > 0 && !this.reducedMotion) {
      const shake = this.trauma * this.trauma;
      this.camera.rotation.z += 0.025 * shake * pseudoNoise(elapsed * 34, 3);
    }
  }
}
