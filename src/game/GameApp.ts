import * as THREE from 'three';
import { MaterialLibrary } from '../assets/MaterialLibrary';
import { setMaxAnisotropy } from '../assets/ProceduralTextures';
import { buildSiteDiorama, SiteDioramaRig } from '../assets/SiteDioramaFactory';
import { buildVendingMachineRig, MachineWorldAnchors, VendingMachineRig } from '../assets/VendingMachineFactory';
import {
  computeMachineMetrics,
  isExpansionFeatureUnlocked,
  isFeverFeatureUnlocked,
  isMultiMachineUiUnlocked,
} from '../core/EconomyEngine';
import { GamePresetId, GameSimulation } from '../core/GameSimulation';
import {
  clearSave,
  deserializeAndSanitizeState,
  loadGame,
  SAVE_STORAGE_KEY,
  saveGame,
  serializeState,
} from '../core/SaveSystem';
import { DRINK_MAP, SITE_MAP, SITES } from '../data/catalog';
import { LivingWorld } from '../entities/LivingWorld';
import { NetworkMapView } from '../scene/NetworkMapView';
import { AudioSystem } from '../systems/AudioSystem';
import { CameraRig } from '../systems/CameraRig';
import { LightingRig } from '../systems/LightingRig';
import { TweenManager } from '../systems/TweenManager';
import { VfxSystem } from '../systems/VfxSystem';
import type {
  ChassisTier,
  GameState,
  GameVisualEvent,
  GlobalUpgradeId,
  MachineModId,
  OfflineReport,
  QuickBuyCandidate,
  SiteId,
  ViewMode,
} from '../types/game';
import { formatYen } from '../utils/format';
import { createSeededRandom, SeededRandom } from '../utils/random';
import { GameUI, WorldAnchors2D } from '../ui/GameUI';

const MAP_SITE_SHORT_NAMES: Record<SiteId, string> = {
  alley: '1.路地角',
  station: '2.駅前',
  arcade: '3.商店街',
  office: '4.オフィス',
  bayfront: '5.湾岸',
  skyport: '6.成層圏',
  lunar: '7.月面',
  nexus: '8.∞タワー',
};

interface ThreeGameTestHooks {
  setState: (state: string) => Promise<{ state: string }>;
  setPausedForScreenshot: (paused: boolean) => Promise<void>;
  seed: (seedValue: number) => Promise<void>;
  setReducedMotion: (reduced: boolean) => Promise<void>;
  hideDebugUi: (hidden: boolean) => Promise<void>;
  getStateSummary: () => Record<string, unknown>;
  getDiagnostics: () => Record<string, unknown>;
  triggerAction: (action: string, arg?: unknown) => Record<string, unknown>;
}

declare global {
  interface Window {
    __THREE_GAME_TEST_HOOKS__?: ThreeGameTestHooks;
    __THREE_GAME_DIAGNOSTICS__?: Record<string, unknown>;
  }
}

export class GameApp {
  private readonly canvas: HTMLCanvasElement;
  private readonly uiRoot: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();

  private rng: SeededRandom = createSeededRandom(42);
  private readonly simulation: GameSimulation;
  private readonly audio: AudioSystem;
  private readonly materials: MaterialLibrary;
  private readonly lightingRig: LightingRig;
  private readonly cameraRig: CameraRig;
  private readonly vendingMachine: VendingMachineRig;
  private readonly livingWorld: LivingWorld;
  private readonly vfxSystem: VfxSystem;
  private readonly networkMap: NetworkMapView;
  private readonly tweens = new TweenManager();
  private readonly ui: GameUI;

  private siteDiorama: SiteDioramaRig | null = null;
  private activeDioramaSite: SiteId | null = null;

  private viewMode: ViewMode = 'title';
  private isContinueAvailable = false;
  private pendingOfflineReport: OfflineReport | null = null;
  private readonly texturesReadyPromise: Promise<void>;
  private isMobileProfile = false;
  private isSoftwareWebGL = false;
  private pausedForScreenshot = false;
  private frozenFrameRendered = false;
  private disposed = false;

  private rafId = 0;
  private lastTimeMs = 0;
  private elapsedSec = 0;
  private autosaveAccumSec = 0;
  private restockCombo = 0;
  private soldCalloutCooldown = 0;
  private doorAutoCloseTimer = 0;
  private manualDoorInspect = false;
  private lastManualRestockSpent = 0;
  private prevFeverUnlocked = false;
  private prevExpansionUnlocked = false;
  private prevMultiMachineUnlocked = false;
  private hoveredMapSite: SiteId | null = null;
  private lastWorldAnchors2D: WorldAnchors2D = {};

  // Pointer drag / tap state
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private pointerDown = false;
  private pointerId = -1;
  private pointerStartX = 0;
  private pointerStartY = 0;
  private pointerLastX = 0;
  private pointerLastY = 0;
  private pointerDragged = false;

  // Reusable projection temporaries
  private readonly tempVecA = new THREE.Vector3();
  private readonly tempVecB = new THREE.Vector3();
  private readonly tempVecC = new THREE.Vector3();

  private readonly onResizeBound = () => this.handleResize();
  private readonly onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e);
  private readonly onVisibilityBound = () => {
    if (document.hidden && !this.pausedForScreenshot) {
      saveGame(this.simulation.getState());
    }
  };
  private readonly onCanvasPointerDownBound = (e: PointerEvent) => this.handlePointerDown(e);
  private readonly onCanvasPointerMoveBound = (e: PointerEvent) => this.handlePointerMove(e);
  private readonly onCanvasPointerUpBound = (e: PointerEvent) => this.handlePointerUp(e);
  private readonly onCanvasWheelBound = (e: WheelEvent) => this.handleWheel(e);

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.canvas = canvas;
    this.uiRoot = uiRoot;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const glRenderer = dbg
        ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
        : String(gl.getParameter(gl.RENDERER));
      this.isSoftwareWebGL = /swiftshader|llvmpipe|software|subzero/i.test(glRenderer);
    } catch {
      this.isSoftwareWebGL = false;
    }

    const loaded = loadGame();
    this.isContinueAvailable = Boolean(loaded && loaded.state.started);
    this.pendingOfflineReport = loaded?.offlineReport ?? null;
    this.simulation = new GameSimulation(loaded?.state, 42);
    this.audio = new AudioSystem();
    this.audio.applySettings(this.simulation.getState().settings);
    this.audio.setEra(this.simulation.getState().era);

    this.materials = new MaterialLibrary();
    this.materials.initEnvironment(this.renderer, this.scene);
    this.texturesReadyPromise = this.materials.loadGeneratedTextures();

    this.lightingRig = new LightingRig(this.materials);
    this.scene.add(this.lightingRig.root);

    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.cameraRig = new CameraRig(w / h);

    this.vendingMachine = buildVendingMachineRig(this.materials);
    this.scene.add(this.vendingMachine.root);

    this.livingWorld = new LivingWorld(this.materials, 101);
    this.scene.add(this.livingWorld.root);

    this.vfxSystem = new VfxSystem(202);
    this.scene.add(this.vfxSystem.root);

    this.networkMap = new NetworkMapView(this.materials);
    this.networkMap.root.visible = false;
    this.scene.add(this.networkMap.root);

    this.ui = new GameUI(uiRoot, {
      onStartGame: () => {
        void this.audio.unlock();
        this.audio.playUiClick();
        this.simulation.startGame();
        const st = this.simulation.getState();
        this.prevFeverUnlocked = isFeverFeatureUnlocked(st);
        this.prevExpansionUnlocked = isExpansionFeatureUnlocked(st);
        this.prevMultiMachineUnlocked = isMultiMachineUiUnlocked(st);
        this.doorAutoCloseTimer = 0;
        this.manualDoorInspect = false;
        this.viewMode = 'machine';
        this.cameraRig.setFocusMode(
          this.simulation.getSelectedMachine().doorOpen ? 'door' : 'machine',
          false,
        );
        this.drainAndHandleEvents();
        saveGame(st);
        this.syncScene(0);
        if (this.pendingOfflineReport) {
          this.ui.showOfflineReport(this.pendingOfflineReport);
          this.pendingOfflineReport = null;
        }
      },
      onStartNewGame: () => {
        void this.audio.unlock();
        this.audio.playUiClick();
        clearSave();
        this.pendingOfflineReport = null;
        this.simulation.reset(42);
        this.simulation.startGame();
        const st = this.simulation.getState();
        this.prevFeverUnlocked = isFeverFeatureUnlocked(st);
        this.prevExpansionUnlocked = isExpansionFeatureUnlocked(st);
        this.prevMultiMachineUnlocked = isMultiMachineUiUnlocked(st);
        this.restockCombo = 0;
        this.doorAutoCloseTimer = 0;
        this.manualDoorInspect = false;
        this.isContinueAvailable = true;
        this.viewMode = 'machine';
        this.ui.closeDrawer();
        this.ui.setMilestoneModalOpen(false);
        this.audio.setEra(st.era);
        this.cameraRig.resetOrbit();
        this.cameraRig.setFocusMode('machine', false);
        this.lightingRig.snapNextEnvironment();
        this.vendingMachine.snapAnimations();
        this.drainAndHandleEvents();
        saveGame(st);
        this.syncScene(0);
        this.syncUiImmediate();
      },
      onVendInstant: () => {
        void this.audio.unlock();
        const machine = this.simulation.getSelectedMachine();
        this.simulation.vendInstant(machine.id);
        this.drainAndHandleEvents();
        this.syncUiImmediate();
      },
      onQuickBuy: (cand: QuickBuyCandidate) => {
        void this.audio.unlock();
        const machineId = cand.machineId ?? this.simulation.getSelectedMachine().id;
        if (cand.targetType === 'site') {
          this.simulation.unlockSite(cand.id as SiteId);
          this.viewMode = 'machine';
          this.ui.closeDrawer();
          this.ui.triggerSceneFade(180);
          this.cameraRig.setFocusMode('machine', false);
          this.lightingRig.snapNextEnvironment();
          this.vendingMachine.snapAnimations();
        } else if (cand.targetType === 'upgrade') {
          this.simulation.buyGlobalUpgrade(cand.id as GlobalUpgradeId);
        } else if (cand.targetType === 'mod') {
          this.simulation.installMachineMod(machineId, cand.id as MachineModId);
        } else if (cand.targetType === 'chassis') {
          this.simulation.upgradeMachineChassis(machineId, cand.id as ChassisTier);
        }
        this.drainAndHandleEvents();
        saveGame(this.simulation.getState());
        this.syncScene(0);
        this.syncUiImmediate();
      },
      onRestockStart: () => {
        void this.audio.unlock();
        this.restockCombo = 0;
        this.manualDoorInspect = false;
        this.doorAutoCloseTimer = 0;
        const state = this.simulation.getState();
        const machine = this.simulation.getSelectedMachine();
        if (!machine.doorOpen) {
          this.simulation.toggleDoor(machine.id, true);
        }
        const cashBefore = state.cash;
        this.simulation.restockMachine(machine.id);
        this.lastManualRestockSpent = Math.max(0, Math.round(cashBefore - this.simulation.getState().cash));
        this.drainAndHandleEvents();
        this.syncUiImmediate();
      },
      onRestockTick: () => {
        const state = this.simulation.getState();
        const machine = this.simulation.getSelectedMachine();
        const cashBefore = state.cash;
        this.simulation.restockMachine(machine.id);
        this.lastManualRestockSpent = Math.max(0, Math.round(cashBefore - this.simulation.getState().cash));
        this.drainAndHandleEvents();
        this.syncUiImmediate();
      },
      onRestockEnd: () => {
        this.restockCombo = 0;
        const machine = this.simulation.getSelectedMachine();
        const metrics = computeMachineMetrics(this.simulation.getState(), machine);
        if (machine.doorOpen && !this.manualDoorInspect) {
          this.doorAutoCloseTimer = machine.stock >= metrics.maxStock ? 0.65 : 1.15;
        }
        this.syncUiImmediate();
      },
      onToggleDoor: () => {
        void this.audio.unlock();
        const machine = this.simulation.getSelectedMachine();
        const nextOpen = !machine.doorOpen;
        this.manualDoorInspect = nextOpen;
        this.doorAutoCloseTimer = 0;
        this.simulation.toggleDoor(machine.id, nextOpen);
        this.drainAndHandleEvents();
        this.syncUiImmediate();
      },
      onCollectCoins: () => {
        void this.audio.unlock();
        const machine = this.simulation.getSelectedMachine();
        const res = this.simulation.collectMachine(machine.id);
        if (!res.ok) {
          this.simulation.collectAllMachines();
        }
        this.drainAndHandleEvents();
        this.syncUiImmediate();
      },
      onPumpFever: () => {
        void this.audio.unlock();
        const res = this.simulation.pumpFever();
        if (res.ok) {
          this.audio.playUiClick();
        }
        this.drainAndHandleEvents();
        this.syncUiImmediate();
      },
      onClaimGoldenCan: () => {
        void this.audio.unlock();
        this.simulation.claimGoldenCan();
        this.drainAndHandleEvents();
        this.syncUiImmediate();
      },
      onCycleMachine: (dir) => {
        void this.audio.unlock();
        this.audio.playUiClick();
        const machines = this.simulation.getState().machines;
        if (machines.length <= 1) return;
        const idx = machines.findIndex((m) => m.id === this.simulation.getSelectedMachine().id);
        const nextIdx = (idx + dir + machines.length) % machines.length;
        this.simulation.selectMachine(machines[nextIdx].id);
        this.restockCombo = 0;
        this.doorAutoCloseTimer = 0;
        this.manualDoorInspect = false;
        this.ui.triggerSceneFade(180);
        this.lightingRig.snapNextEnvironment();
        this.vendingMachine.snapAnimations();
        this.syncScene(0);
      },
      onSelectMachine: (machineId) => {
        void this.audio.unlock();
        this.audio.playUiClick();
        this.simulation.selectMachine(machineId);
        if (this.viewMode === 'map') {
          this.viewMode = 'machine';
        }
        this.restockCombo = 0;
        this.doorAutoCloseTimer = 0;
        this.manualDoorInspect = false;
        this.ui.triggerSceneFade(180);
        this.lightingRig.snapNextEnvironment();
        this.vendingMachine.snapAnimations();
        this.syncScene(0);
      },
      onSelectMachineBySite: (siteId) => {
        void this.audio.unlock();
        this.audio.playUiClick();
        const found = this.simulation.getState().machines.find((m) => m.siteId === siteId);
        if (found) {
          this.simulation.selectMachine(found.id);
          this.viewMode = 'machine';
          this.doorAutoCloseTimer = 0;
          this.manualDoorInspect = false;
          this.ui.closeDrawer();
          this.ui.triggerSceneFade(180);
          this.lightingRig.snapNextEnvironment();
          this.vendingMachine.snapAnimations();
          this.syncScene(0);
        }
      },
      onToggleMap: () => {
        void this.audio.unlock();
        this.audio.playUiClick();
        if (this.viewMode === 'title') return;
        this.viewMode = this.viewMode === 'map' ? 'machine' : 'map';
        this.doorAutoCloseTimer = 0;
        if (this.viewMode === 'map') {
          this.ui.closeDrawer();
          this.cameraRig.setFocusMode('map', false);
        } else {
          this.cameraRig.setFocusMode(
            this.simulation.getSelectedMachine().doorOpen ? 'door' : 'machine',
            false,
          );
        }
        this.lightingRig.snapNextEnvironment();
        this.vendingMachine.snapAnimations();
        this.syncScene(0);
      },
      onBuyMachineMod: (machineId, modId) => {
        void this.audio.unlock();
        this.simulation.installMachineMod(machineId, modId);
        this.drainAndHandleEvents();
        saveGame(this.simulation.getState());
        this.syncUiImmediate();
      },
      onUpgradeChassis: (machineId, tier) => {
        void this.audio.unlock();
        this.simulation.upgradeMachineChassis(machineId, tier);
        this.drainAndHandleEvents();
        saveGame(this.simulation.getState());
        this.syncUiImmediate();
      },
      onSetDrinkSlot: (machineId, slotIndex, drinkId) => {
        void this.audio.unlock();
        this.audio.playUiClick();
        this.simulation.setMachineSlot(machineId, slotIndex, drinkId);
        this.drainAndHandleEvents();
        saveGame(this.simulation.getState());
        this.syncUiImmediate();
      },
      onRenameMachine: (machineId, newName) => {
        void this.audio.unlock();
        this.audio.playUiClick();
        this.simulation.renameMachine(machineId, newName);
        saveGame(this.simulation.getState());
        this.syncUiImmediate();
      },
      onBuyGlobalUpgrade: (id) => {
        void this.audio.unlock();
        this.simulation.buyGlobalUpgrade(id);
        this.drainAndHandleEvents();
        saveGame(this.simulation.getState());
        this.syncUiImmediate();
      },
      onUnlockSite: (siteId) => {
        void this.audio.unlock();
        this.simulation.unlockSite(siteId);
        this.drainAndHandleEvents();
        this.viewMode = 'machine';
        this.ui.closeDrawer();
        this.ui.triggerSceneFade(180);
        this.cameraRig.setFocusMode('machine', false);
        this.lightingRig.snapNextEnvironment();
        this.vendingMachine.snapAnimations();
        saveGame(this.simulation.getState());
        this.syncScene(0);
        this.syncUiImmediate();
      },
      onUpdateSettings: (partial) => {
        void this.audio.unlock();
        this.simulation.updateSettings(partial);
        const settings = this.simulation.getState().settings;
        this.audio.applySettings(settings);
        this.cameraRig.setReducedMotion(settings.reducedMotion);
        this.vfxSystem.setReducedMotion(settings.reducedMotion);
        saveGame(this.simulation.getState());
        this.syncUiImmediate();
      },
      onExportSave: () => serializeState(this.simulation.getState()),
      onImportSave: (raw) => {
        const parsed = deserializeAndSanitizeState(raw);
        if (!parsed) return false;
        this.simulation.replaceState(parsed);
        this.prevFeverUnlocked = isFeverFeatureUnlocked(parsed);
        this.prevExpansionUnlocked = isExpansionFeatureUnlocked(parsed);
        this.prevMultiMachineUnlocked = isMultiMachineUiUnlocked(parsed);
        this.doorAutoCloseTimer = 0;
        this.manualDoorInspect = false;
        this.audio.applySettings(parsed.settings);
        this.audio.setEra(parsed.era);
        saveGame(parsed);
        this.viewMode = parsed.started ? 'machine' : 'title';
        this.isContinueAvailable = parsed.started;
        this.lightingRig.snapNextEnvironment();
        this.vendingMachine.snapAnimations();
        this.syncScene(0);
        return true;
      },
      onResetSave: () => {
        clearSave();
        this.simulation.reset(42);
        const st = this.simulation.getState();
        this.prevFeverUnlocked = isFeverFeatureUnlocked(st);
        this.prevExpansionUnlocked = isExpansionFeatureUnlocked(st);
        this.prevMultiMachineUnlocked = isMultiMachineUiUnlocked(st);
        this.doorAutoCloseTimer = 0;
        this.manualDoorInspect = false;
        this.isContinueAvailable = false;
        this.viewMode = 'title';
        this.ui.closeDrawer();
        this.ui.setMilestoneModalOpen(false);
        this.audio.setEra(st.era);
        this.cameraRig.setFocusMode('title', true);
        this.lightingRig.snapNextEnvironment();
        this.vendingMachine.snapAnimations();
        this.syncScene(0);
      },
      onDismissMilestone: () => {
        void this.audio.unlock();
        this.audio.playUiClick();
        this.simulation.dismissMilestoneGrand();
        this.ui.setMilestoneModalOpen(false);
        saveGame(this.simulation.getState());
      },
      onUiHoverOrClick: () => {
        void this.audio.unlock();
        this.audio.playUiClick();
      },
    });

    this.handleResize();
    this.switchSiteDiorama(this.simulation.getSelectedMachine().siteId);
    this.cameraRig.setFocusMode('title', true);
    this.applyReducedMotionFlag(this.simulation.getState().settings.reducedMotion);

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    document.addEventListener('visibilitychange', this.onVisibilityBound);
    this.canvas.addEventListener('pointerdown', this.onCanvasPointerDownBound);
    window.addEventListener('pointermove', this.onCanvasPointerMoveBound);
    window.addEventListener('pointerup', this.onCanvasPointerUpBound);
    window.addEventListener('pointercancel', this.onCanvasPointerUpBound);
    this.canvas.addEventListener('wheel', this.onCanvasWheelBound, { passive: true });

    this.installTestHooks();
    this.syncScene(0);
    this.renderFrame();
  }

  start(): void {
    this.lastTimeMs = performance.now();
    const tick = (nowMs: number) => {
      if (this.disposed) return;
      const wallDt = Math.max(0, (nowMs - this.lastTimeMs) / 1000);
      const simDt = Math.min(2.0, wallDt);
      const animDt = Math.min(0.1, wallDt);
      this.lastTimeMs = nowMs;

      if (!this.pausedForScreenshot) {
        this.elapsedSec += animDt;
        if (this.soldCalloutCooldown > 0) {
          this.soldCalloutCooldown = Math.max(0, this.soldCalloutCooldown - animDt);
        }
        if (!this.manualDoorInspect && this.doorAutoCloseTimer > 0) {
          this.doorAutoCloseTimer = Math.max(0, this.doorAutoCloseTimer - simDt);
          if (this.doorAutoCloseTimer <= 0) {
            const m = this.simulation.getSelectedMachine();
            if (m.doorOpen) {
              this.simulation.toggleDoor(m.id, false);
            }
          }
        }
        this.simulation.update(simDt);
        this.drainAndHandleEvents();
        this.checkProgressiveUnlocks(this.simulation.getState());
        this.syncScene(animDt);
        this.renderFrame();

        this.autosaveAccumSec += simDt;
        if (this.autosaveAccumSec >= 5) {
          this.autosaveAccumSec = 0;
          saveGame(this.simulation.getState());
        }
      } else if (!this.frozenFrameRendered) {
        this.syncScene(0);
        this.renderFrame();
        this.frozenFrameRendered = true;
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private applyReducedMotionFlag(reduced: boolean): void {
    this.cameraRig.setReducedMotion(reduced);
    this.vfxSystem.setReducedMotion(reduced);
  }

  private handleResize(): void {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    this.isMobileProfile = width < 768 || width / height < 0.85;
    const dprCap = this.isSoftwareWebGL ? 1.0 : this.isMobileProfile ? 1.5 : 2.0;
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    setMaxAnisotropy(this.renderer.capabilities.getMaxAnisotropy(), this.isMobileProfile);
    this.cameraRig.setViewport(width, height);
    this.lightingRig.setMobileQuality(this.isMobileProfile || this.isSoftwareWebGL);
    this.frozenFrameRendered = false;
  }

  private switchSiteDiorama(siteId: SiteId): void {
    if (this.activeDioramaSite === siteId && this.siteDiorama) return;
    if (this.siteDiorama) {
      this.scene.remove(this.siteDiorama.root);
      this.siteDiorama.dispose();
      this.siteDiorama = null;
    }
    this.siteDiorama = buildSiteDiorama(siteId, this.materials);
    this.scene.add(this.siteDiorama.root);
    this.activeDioramaSite = siteId;
    this.livingWorld.setSite(siteId);
  }

  private drainAndHandleEvents(): void {
    const events = this.simulation.drainEvents();
    if (events.length === 0) return;

    const state = this.simulation.getState();
    const selected = this.simulation.getSelectedMachine();
    const anchors = this.vendingMachine.getWorldAnchors();

    for (const ev of events) {
      this.handleVisualEvent(ev, state, selected.id, anchors);
    }
  }

  private handleVisualEvent(
    ev: GameVisualEvent,
    state: GameState,
    selectedMachineId: string,
    anchors: MachineWorldAnchors,
  ): void {
    switch (ev.type) {
      case 'door_toggled': {
        if (ev.machineId === selectedMachineId) {
          this.audio.playDoor(ev.open);
          if (this.viewMode === 'machine') {
            this.cameraRig.setFocusMode(ev.open ? 'door' : 'machine', false);
          }
        }
        break;
      }
      case 'restocked': {
        if (ev.machineId === selectedMachineId) {
          const targetMachine = state.machines.find((m) => m.id === ev.machineId);
          this.vendingMachine.triggerRestockImpulse();
          this.livingWorld.onRestock(
            ev.added,
            ev.manual,
            anchors,
            targetMachine?.slots ?? ['coffee_black', 'cider_spark', 'corn_soup', 'green_tea'],
          );
          this.vfxSystem.emitRestock(anchors.rackAnchor);
          if (ev.manual) {
            this.audio.playRestockTick(this.restockCombo);
            this.restockCombo = Math.min(18, this.restockCombo + 1);
            const p = this.projectWorldToScreen(anchors.doorAnchor, this.tempVecA);
            if (p.visible) {
              const costSuffix =
                this.lastManualRestockSpent > 0 ? ` (-${formatYen(this.lastManualRestockSpent)})` : ' (無料)';
              this.ui.showFloatingCallout(`+${ev.added}本補充${costSuffix}`, p.x, p.y - 16, 'cool');
            }
          }
        }
        break;
      }
      case 'sold': {
        if (ev.machineId === selectedMachineId && this.viewMode !== 'map') {
          const drinkCol = DRINK_MAP[ev.drinkId]?.primaryColor ?? '#38bdf8';
          const isJackpot = Boolean(ev.jackpot);
          const isManual = Boolean(ev.manual);
          const combo = ev.combo ?? 0;
          const burst = isJackpot
            ? 3
            : isManual
              ? Math.min(3, 1 + Math.floor(combo / 6))
              : Math.min(4, Math.max(1, Math.ceil(Math.log10(Math.max(1, ev.count)))));
          this.vendingMachine.triggerVendDrop(ev.drinkId, ev.isIc);
          this.vendingMachine.triggerVendBounce(isJackpot ? 1.45 : isManual ? 1.15 : 0.75);
          this.livingWorld.onVendDrop(ev.drinkId, ev.isIc, anchors, burst);
          if (isJackpot) {
            this.vfxSystem.emitJackpot(anchors.chuteAnchor);
            this.cameraRig.addTrauma(0.18);
          } else {
            this.vfxSystem.emitSale(anchors.chuteAnchor, drinkCol, isManual ? Math.min(5, burst + 1) : burst);
          }
          this.audio.playVendDrop(ev.isIc, state.era);
          if (isJackpot || isManual || this.soldCalloutCooldown <= 0) {
            if (!isManual && !isJackpot) {
              this.soldCalloutCooldown = 0.42;
            }
            const p = this.projectWorldToScreen(anchors.chuteAnchor, this.tempVecA);
            if (p.visible) {
              const label = isJackpot
                ? `★2倍当たり！+${formatYen(ev.amount)}`
                : isManual && combo >= 2
                  ? `${combo}コンボ！+${formatYen(ev.amount)}`
                  : `+${formatYen(ev.amount)}${ev.isIc ? ' 自動入金' : ''}`;
              this.ui.showFloatingCallout(
                label,
                p.x + (isManual ? (this.rng() - 0.5) * 44 : 0),
                p.y - (isJackpot ? 28 : 14),
                isJackpot ? 'gold' : isManual && combo >= 5 ? 'era' : 'yen',
              );
            }
          }
        }
        break;
      }
      case 'collected': {
        if (ev.machineId === selectedMachineId) {
          this.vendingMachine.triggerCoinCollectImpulse();
          this.livingWorld.onCollectCoins(ev.amount, ev.manual, anchors);
          this.vfxSystem.emitCoin(anchors.coinAnchor);
          if (ev.manual) {
            this.audio.playCoinCollect();
            this.cameraRig.addTrauma(0.18);
            const p = this.projectWorldToScreen(anchors.coinAnchor, this.tempVecB);
            if (p.visible) {
              this.ui.showFloatingCallout(`回収 +${formatYen(ev.amount)}`, p.x, p.y - 18, 'gold');
            }
          }
        }
        break;
      }
      case 'upgraded_machine': {
        this.audio.playUpgrade();
        this.vfxSystem.emitUpgrade(anchors.topAnchor, '#f59e0b');
        this.cameraRig.addTrauma(0.14);
        const p = this.projectWorldToScreen(anchors.topAnchor, this.tempVecC);
        if (p.visible) {
          this.ui.showFloatingCallout('自販機パワーアップ！', p.x, p.y - 18, 'gold');
        }
        break;
      }
      case 'upgraded_global': {
        this.audio.playUpgrade();
        this.vfxSystem.emitUpgrade(anchors.topAnchor, '#f59e0b');
        this.cameraRig.addTrauma(0.14);
        const p = this.projectWorldToScreen(anchors.topAnchor, this.tempVecC);
        if (p.visible) {
          this.ui.showFloatingCallout('全体パワーアップ！', p.x, p.y - 18, 'gold');
        }
        break;
      }
      case 'site_unlocked': {
        this.audio.playUpgrade();
        this.vfxSystem.emitUpgrade(anchors.topAnchor, '#38bdf8');
        this.cameraRig.addTrauma(0.18);
        const p = this.projectWorldToScreen(anchors.topAnchor, this.tempVecC);
        if (p.visible) {
          this.ui.showFloatingCallout('新しいお店がオープン！', p.x, p.y - 18, 'era');
        }
        break;
      }
      case 'era_advanced': {
        this.audio.playEraAdvance();
        this.audio.setEra(ev.era);
        this.vfxSystem.emitUpgrade(anchors.topAnchor, '#a855f7');
        this.cameraRig.punchFov(5);
        const p = this.projectWorldToScreen(anchors.topAnchor, this.tempVecC);
        if (p.visible) {
          this.ui.showFloatingCallout(`第${ev.era}章 到達！`, p.x, p.y - 20, 'era');
        }
        break;
      }
      case 'fever_started': {
        this.audio.duckBgm(-6, 0.18, 0.35);
        const isSuper = Boolean(ev.superFever);
        const triggerBurst = () => {
          this.audio.playFeverStart();
          this.vfxSystem.emitUpgrade(anchors.topAnchor, isSuper ? '#ec4899' : '#38bdf8');
          this.cameraRig.addTrauma(isSuper ? 0.38 : 0.26);
          const p = this.projectWorldToScreen(anchors.topAnchor, this.tempVecC);
          if (p.visible) {
            this.ui.showFloatingCallout(
              isSuper
                ? `超・極冷ラッシュ！×${ev.multiplier.toFixed(1)}`
                : `極冷ブースト ×${ev.multiplier.toFixed(1)}！`,
              p.x,
              p.y - 20,
              isSuper ? 'era' : 'cool',
            );
          }
        };
        if (this.simulation.getState().settings.reducedMotion) {
          this.cameraRig.setFovOffset(0);
          triggerBurst();
        } else {
          // 0.18s anticipation pull-in (-3 deg) -> burst (+6 deg) -> settle (0 deg)
          this.tweens.tween(
            0.18,
            (t) => this.cameraRig.setFovOffset(-3 * t),
            'easeInOutCubic',
            () => {
              triggerBurst();
              this.tweens.tween(
                0.14,
                (t) => this.cameraRig.setFovOffset(-3 + 9 * t),
                'easeOutBack',
                () => {
                  this.tweens.tween(
                    0.42,
                    (t) => this.cameraRig.setFovOffset(6 * (1 - t)),
                    'easeOutCubic',
                    undefined,
                    'fever-fov',
                  );
                },
                'fever-fov',
              );
            },
            'fever-fov',
          );
        }
        break;
      }
      case 'golden_can_spawned': {
        if (this.viewMode === 'machine') {
          const p = this.projectWorldToScreen(anchors.goldenCanAnchor, this.tempVecC);
          if (p.visible) {
            this.ui.showFloatingCallout('黄金缶 出現！', p.x, p.y - 24, 'gold');
          }
        }
        break;
      }
      case 'golden_can_claimed': {
        this.audio.playGoldenCan();
        const gPos = this.livingWorld.getGoldenCanWorldPosition(this.tempVecB);
        this.vfxSystem.emitGolden(gPos);
        this.cameraRig.addTrauma(0.32);
        this.cameraRig.punchFov(5);
        const p = this.projectWorldToScreen(gPos, this.tempVecC);
        if (p.visible) {
          this.ui.showFloatingCallout(`黄金缶 +${formatYen(ev.amount)}`, p.x, p.y - 16, 'gold');
        }
        break;
      }
      case 'news': {
        this.ui.showNewsToast(ev.beat);
        break;
      }
      case 'emergency_crate': {
        if (ev.machineId === selectedMachineId) {
          this.vendingMachine.triggerRestockImpulse();
          this.vfxSystem.emitRestock(anchors.rackAnchor);
          const p = this.projectWorldToScreen(anchors.doorAnchor, this.tempVecA);
          if (p.visible) {
            this.ui.showFloatingCallout(`緊急応援補充 +${ev.added}本`, p.x, p.y - 18, 'cool');
          }
        }
        break;
      }
      case 'milestone_grand': {
        this.audio.playEraAdvance();
        this.ui.setMilestoneModalOpen(true);
        break;
      }
      case 'mini_milestone': {
        this.audio.playUpgrade();
        this.vfxSystem.emitJackpot(anchors.topAnchor);
        this.cameraRig.punchFov(3.5);
        this.ui.showUnlockBanner(
          `達成！${ev.title}（ごほうび +${formatYen(ev.rewardCash)}・極冷+35%）`,
        );
        break;
      }
    }
  }

  private syncScene(dt: number): void {
    const state = this.simulation.getState();
    const machine = this.simulation.getSelectedMachine();
    const machineMetrics = this.simulation.getMachineMetrics(machine.id);
    const globalMetrics = this.simulation.getGlobalMetrics();
    const feverActive = state.feverRemainingSec > 0;

    if (this.viewMode === 'title') {
      this.cameraRig.setFocusMode('title', false);
    } else if (this.viewMode === 'map') {
      this.cameraRig.setFocusMode('map', false);
    } else {
      this.cameraRig.setFocusMode(machine.doorOpen ? 'door' : 'machine', false);
    }

    this.switchSiteDiorama(machine.siteId);

    const isMap = this.viewMode === 'map';
    this.vendingMachine.root.visible = !isMap;
    this.livingWorld.root.visible = !isMap;
    if (this.siteDiorama) {
      this.siteDiorama.root.visible = !isMap;
    }
    this.networkMap.root.visible = isMap;

    this.lightingRig.applyEnvironment(
      machine.siteId,
      state.era,
      feverActive,
      this.viewMode,
      this.scene,
      dt,
    );

    if (!isMap) {
      this.vendingMachine.syncState(machine, machineMetrics, state.era, dt, this.elapsedSec);
      const anchors = this.vendingMachine.getWorldAnchors();
      const walkway = this.siteDiorama?.getWalkwayBounds() ?? {
        minX: -4.6,
        maxX: 4.6,
        walkZ: 1.5,
        stopX: 0.0,
        stopZ: 1.35,
      };
      this.livingWorld.syncAndUpdate(
        dt,
        this.elapsedSec,
        {
          siteId: machine.siteId,
          machine,
          metrics: machineMetrics,
          state,
          anchors,
          walkway,
          superFeverActive: feverActive && state.superFeverActive,
        },
        feverActive && state.superFeverActive,
      );
      this.siteDiorama?.update(dt, this.elapsedSec, state.era, feverActive);

      if (dt > 0) {
        if (feverActive) {
          this.vfxSystem.emitFever(anchors.topAnchor, dt);
        }
        const hopperRatio = machine.uncollectedCash / Math.max(1, machineMetrics.hopperCapacity);
        if (hopperRatio >= 0.75 && machine.uncollectedCash >= 1) {
          this.vfxSystem.emitHopperOverflow(anchors.coinAnchor, dt);
        }
        if (machineMetrics.autoCollectRatio > 0 && machineMetrics.effectiveSalesPerSec > 0) {
          this.vfxSystem.emitIcStream(anchors.coinAnchor, dt);
        }
      }
    } else {
      this.networkMap.syncState(state, machine.siteId, this.hoveredMapSite, dt, this.elapsedSec);
    }

    this.tweens.update(dt);
    this.vfxSystem.update(dt);
    this.cameraRig.update(dt, this.elapsedSec);
    this.cameraRig.camera.updateMatrixWorld();

    let worldAnchors2D: WorldAnchors2D = {};
    if (!isMap && this.viewMode === 'machine') {
      const anchors = this.vendingMachine.getWorldAnchors();
      const doorP = this.projectWorldToScreen(anchors.doorAnchor, this.tempVecA);
      const coinP = this.projectWorldToScreen(anchors.coinAnchor, this.tempVecB);
      let goldenP: { x: number; y: number; visible: boolean } | undefined;
      if (state.goldenCan.active) {
        const side = state.goldenCan.spawnIndex % 2 === 0 ? -1 : 1;
        this.tempVecC.set(
          side === -1 ? anchors.goldenCanAnchor.x : -anchors.goldenCanAnchor.x + 0.15,
          anchors.goldenCanAnchor.y + 0.28,
          anchors.goldenCanAnchor.z,
        );
        goldenP = this.projectWorldToScreen(this.tempVecC, this.tempVecC);
      }
      const snap8 = (pt?: { x: number; y: number; visible: boolean }) =>
        pt && pt.visible
          ? { x: Math.round(pt.x / 8) * 8, y: Math.round(pt.y / 8) * 8, visible: true }
          : pt;
      worldAnchors2D = {
        door: snap8(doorP),
        coin: snap8(coinP),
        golden: snap8(goldenP),
      };
    } else if (isMap) {
      this.networkMap.root.updateMatrixWorld(true);
      const rawAnchors = this.networkMap.getSiteLabelAnchors() as unknown;
      const anchorPosBySite = new Map<SiteId, THREE.Vector3>();
      if (rawAnchors instanceof Map) {
        for (const [sid, vec] of rawAnchors.entries()) {
          if (vec instanceof THREE.Vector3) {
            anchorPosBySite.set(sid as SiteId, vec);
          }
        }
      } else if (Array.isArray(rawAnchors)) {
        for (const item of rawAnchors as Array<{
          siteId?: SiteId;
          id?: SiteId;
          position?: THREE.Vector3;
          pos?: THREE.Vector3;
          worldPos?: THREE.Vector3;
          worldPosition?: THREE.Vector3;
          labelPos?: THREE.Vector3;
          anchor?: THREE.Vector3;
          x?: number;
          y?: number;
          z?: number;
        }>) {
          const sid = item?.siteId ?? item?.id;
          if (!sid) continue;
          const vec =
            item?.worldPos ??
            item?.position ??
            item?.worldPosition ??
            item?.labelPos ??
            item?.pos ??
            item?.anchor;
          if (vec instanceof THREE.Vector3) {
            anchorPosBySite.set(sid, vec);
          } else if (
            typeof item?.x === 'number' &&
            typeof item?.y === 'number' &&
            typeof item?.z === 'number'
          ) {
            anchorPosBySite.set(sid, new THREE.Vector3(item.x, item.y, item.z));
          }
        }
      } else if (rawAnchors && typeof rawAnchors === 'object') {
        const obj = rawAnchors as Partial<Record<SiteId, THREE.Vector3>>;
        for (const site of SITES) {
          const vec = obj[site.id];
          if (vec instanceof THREE.Vector3) {
            anchorPosBySite.set(site.id, vec);
          }
        }
      }

      const ownedSiteIds = new Set(state.machines.map((m) => m.siteId));
      const mapPins = SITES.map((site) => {
        const worldPos = anchorPosBySite.get(site.id);
        if (worldPos) {
          this.tempVecA.copy(worldPos);
        } else {
          this.networkMap.getSiteWorldPosition(site.id, this.tempVecA);
          this.tempVecA.y += 1.25;
        }
        const projected = this.projectWorldToScreen(this.tempVecA, this.tempVecB);
        const unlocked = ownedSiteIds.has(site.id);
        return {
          siteId: site.id,
          order: site.order,
          name: MAP_SITE_SHORT_NAMES[site.id],
          x: Math.round(projected.x),
          y: Math.round(projected.y),
          visible: projected.visible,
          unlocked,
          selected: site.id === machine.siteId,
          affordable: !unlocked && state.cash >= site.unlockCost,
        };
      });
      worldAnchors2D = { mapPins };
    }

    this.lastWorldAnchors2D = worldAnchors2D;
    this.checkProgressiveUnlocks(state);
    this.ui.render(
      state,
      this.viewMode,
      machineMetrics,
      globalMetrics,
      worldAnchors2D,
      this.isContinueAvailable,
    );
  }

  private checkProgressiveUnlocks(state: GameState): void {
    if (!state.started) return;
    const feverNow = isFeverFeatureUnlocked(state);
    if (feverNow && !this.prevFeverUnlocked) {
      this.prevFeverUnlocked = true;
      this.ui.showUnlockBanner('新機能「極冷ブースト」解放！下のボタンで売上が一気にアップします');
    }
    const expansionNow = isExpansionFeatureUnlocked(state);
    if (expansionNow && !this.prevExpansionUnlocked) {
      this.prevExpansionUnlocked = true;
      this.ui.showUnlockBanner('新店舗の準備OK！「強化する」→「拠点」タブから2台目を出せます');
    }
    const multiNow = isMultiMachineUiUnlocked(state);
    if (multiNow && !this.prevMultiMachineUnlocked) {
      this.prevMultiMachineUnlocked = true;
      this.ui.showUnlockBanner('複数台の切り替え＆「全体マップ」が使えるようになりました！');
    }
  }

  private syncUiImmediate(): void {
    const state = this.simulation.getState();
    const machine = this.simulation.getSelectedMachine();
    const machineMetrics = this.simulation.getMachineMetrics(machine.id);
    const globalMetrics = this.simulation.getGlobalMetrics();
    this.checkProgressiveUnlocks(state);
    this.ui.render(
      state,
      this.viewMode,
      machineMetrics,
      globalMetrics,
      this.lastWorldAnchors2D,
      this.isContinueAvailable,
    );
  }

  private projectWorldToScreen(
    worldPos: THREE.Vector3,
    scratch: THREE.Vector3,
  ): { x: number; y: number; visible: boolean } {
    scratch.copy(worldPos).project(this.cameraRig.camera);
    if (scratch.z < -1 || scratch.z > 1) {
      return { x: 0, y: 0, visible: false };
    }
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    return {
      x: (scratch.x * 0.5 + 0.5) * width,
      y: (-scratch.y * 0.5 + 0.5) * height,
      visible: true,
    };
  }

  private renderFrame(): void {
    this.renderer.render(this.scene, this.cameraRig.camera);
    const machine = this.simulation.getSelectedMachine();
    const state = this.simulation.getState();
    window.__THREE_GAME_DIAGNOSTICS__ = {
      renderer: {
        calls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
      },
      materials: this.materials.getMaterialCount(),
      activeSite: machine.siteId,
      selectedMachineId: machine.id,
      viewMode: this.viewMode,
      era: state.era,
      dpr: this.renderer.getPixelRatio(),
      audio: this.audio.getStatus(),
    };
  }

  private handlePointerDown(e: PointerEvent): void {
    void this.audio.unlock();
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.pointerDown = true;
    this.pointerId = e.pointerId;
    this.pointerStartX = e.clientX;
    this.pointerStartY = e.clientY;
    this.pointerLastX = e.clientX;
    this.pointerLastY = e.clientY;
    this.pointerDragged = false;
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.viewMode === 'map' && !this.pointerDown && e.pointerType === 'mouse') {
      this.updateMapHover(e.clientX, e.clientY);
    }

    if (!this.pointerDown || e.pointerId !== this.pointerId) return;
    const dx = e.clientX - this.pointerLastX;
    const dy = e.clientY - this.pointerLastY;
    this.pointerLastX = e.clientX;
    this.pointerLastY = e.clientY;

    const totalDist = Math.hypot(e.clientX - this.pointerStartX, e.clientY - this.pointerStartY);
    if (totalDist > 7) {
      this.pointerDragged = true;
      this.cameraRig.setDragging(true);
    }
    if (this.pointerDragged && this.viewMode !== 'title') {
      this.cameraRig.addOrbitYaw(-dx * 0.006);
      this.cameraRig.addOrbitPitch(dy * 0.004);
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (!this.pointerDown || e.pointerId !== this.pointerId) return;
    this.pointerDown = false;
    this.pointerId = -1;
    this.cameraRig.setDragging(false);

    if (this.pointerDragged || this.viewMode === 'title') return;
    this.handleCanvasTap(e.clientX, e.clientY);
  }

  private handleWheel(e: WheelEvent): void {
    if (this.viewMode === 'title') return;
    this.cameraRig.addZoom(e.deltaY * 0.0022);
  }

  private setPointerNdc(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    this.pointerNdc.x = ((clientX - rect.left) / w) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / h) * 2 + 1;
  }

  private updateMapHover(clientX: number, clientY: number): void {
    this.setPointerNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.cameraRig.camera);
    const targets = this.networkMap.getSiteHitTargets();
    const hits = this.raycaster.intersectObjects(
      targets.map((t) => t.object),
      false,
    );
    if (hits.length > 0) {
      const hitObj = hits[0].object;
      const found = targets.find((t) => t.object === hitObj);
      this.hoveredMapSite = found ? found.siteId : null;
      this.canvas.style.cursor = found ? 'pointer' : 'grab';
    } else {
      this.hoveredMapSite = null;
      this.canvas.style.cursor = 'grab';
    }
  }

  private handleCanvasTap(clientX: number, clientY: number): void {
    this.setPointerNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.cameraRig.camera);

    if (this.viewMode === 'map') {
      const targets = this.networkMap.getSiteHitTargets();
      const hits = this.raycaster.intersectObjects(
        targets.map((t) => t.object),
        false,
      );
      if (hits.length > 0) {
        const hitObj = hits[0].object;
        const found = targets.find((t) => t.object === hitObj);
        if (found) {
          this.audio.playUiClick();
          const owned = this.simulation
            .getState()
            .machines.find((m) => m.siteId === found.siteId);
          if (owned) {
            this.simulation.selectMachine(owned.id);
            this.viewMode = 'machine';
            this.cameraRig.setFocusMode(owned.doorOpen ? 'door' : 'machine', false);
            this.lightingRig.snapNextEnvironment();
            this.vendingMachine.snapAnimations();
            this.syncScene(0);
          } else {
            this.ui.openDrawer('expansion');
          }
        }
      }
      return;
    }

    // Machine view: check golden can first
    const goldenObj = this.livingWorld.getGoldenCanHitTarget();
    if (goldenObj) {
      const gHits = this.raycaster.intersectObject(goldenObj, false);
      if (gHits.length > 0) {
        this.simulation.claimGoldenCan();
        this.drainAndHandleEvents();
        this.syncUiImmediate();
        return;
      }
    }

    const targets = this.vendingMachine.getHitTargets();
    const hits = this.raycaster.intersectObjects(
      targets.map((t) => t.object),
      false,
    );
    if (hits.length === 0) return;

    const hitObj = hits[0].object;
    const match = targets.find((t) => t.object === hitObj);
    if (!match) return;

    const machine = this.simulation.getSelectedMachine();
    if (match.action === 'coinbox') {
      if (machine.uncollectedCash > 0) {
        this.simulation.collectMachine(machine.id);
        this.drainAndHandleEvents();
        this.syncUiImmediate();
      } else {
        this.audio.playUiClick();
      }
      return;
    }

    if (match.action === 'rack') {
      this.manualDoorInspect = false;
      this.doorAutoCloseTimer = 1.15;
      if (!machine.doorOpen) {
        this.simulation.toggleDoor(machine.id, true);
      }
      const cashBefore = this.simulation.getState().cash;
      this.simulation.restockMachine(machine.id);
      this.lastManualRestockSpent = Math.max(0, Math.round(cashBefore - this.simulation.getState().cash));
      this.drainAndHandleEvents();
      this.syncUiImmediate();
      return;
    }

    // Tapping closed cabinet/door triggers tactile instant vend ("ガコンと売る！"); tapping open door closes it
    if (machine.doorOpen && match.action === 'door') {
      this.manualDoorInspect = false;
      this.doorAutoCloseTimer = 0;
      this.simulation.toggleDoor(machine.id, false);
    } else {
      this.simulation.vendInstant(machine.id);
    }
    this.drainAndHandleEvents();
    this.syncUiImmediate();
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const active = document.activeElement;
    if (
      active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        (active as HTMLElement).isContentEditable)
    ) {
      return;
    }

    if (this.viewMode === 'title') {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        void this.audio.unlock();
        this.simulation.startGame();
        this.viewMode = 'machine';
        this.cameraRig.setFocusMode('machine', false);
        this.syncScene(0);
      }
      return;
    }

    const key = e.key.toLowerCase();
    const machine = this.simulation.getSelectedMachine();

    if (key === ' ') {
      e.preventDefault();
      void this.audio.unlock();
      this.simulation.vendInstant(machine.id);
      this.drainAndHandleEvents();
      this.syncUiImmediate();
    } else if (key === 'r') {
      e.preventDefault();
      void this.audio.unlock();
      if (!machine.doorOpen) this.simulation.toggleDoor(machine.id, true);
      this.simulation.restockMachine(machine.id);
      this.drainAndHandleEvents();
      this.syncUiImmediate();
    } else if (key === 'c') {
      void this.audio.unlock();
      this.simulation.collectMachine(machine.id);
      this.drainAndHandleEvents();
    } else if (key === 'd') {
      void this.audio.unlock();
      this.simulation.toggleDoor(machine.id);
      this.drainAndHandleEvents();
    } else if (key === 'f') {
      void this.audio.unlock();
      this.simulation.pumpFever();
      this.drainAndHandleEvents();
    } else if (key === 'm') {
      void this.audio.unlock();
      this.viewMode = this.viewMode === 'map' ? 'machine' : 'map';
      if (this.viewMode === 'map') this.ui.closeDrawer();
      this.cameraRig.setFocusMode(
        this.viewMode === 'map' ? 'map' : machine.doorOpen ? 'door' : 'machine',
        false,
      );
      this.lightingRig.snapNextEnvironment();
      this.vendingMachine.snapAnimations();
      this.syncScene(0);
    } else if (key === 'u' || key === 'tab') {
      e.preventDefault();
      if (this.ui.isDrawerOpen()) this.ui.closeDrawer();
      else this.ui.openDrawer();
    } else if (key === 'arrowleft') {
      const machines = this.simulation.getState().machines;
      if (machines.length > 1) {
        const idx = machines.findIndex((m) => m.id === machine.id);
        const prev = (idx - 1 + machines.length) % machines.length;
        this.simulation.selectMachine(machines[prev].id);
        this.lightingRig.snapNextEnvironment();
        this.vendingMachine.snapAnimations();
        this.syncScene(0);
      }
    } else if (key === 'arrowright') {
      const machines = this.simulation.getState().machines;
      if (machines.length > 1) {
        const idx = machines.findIndex((m) => m.id === machine.id);
        const next = (idx + 1) % machines.length;
        this.simulation.selectMachine(machines[next].id);
        this.lightingRig.snapNextEnvironment();
        this.vendingMachine.snapAnimations();
        this.syncScene(0);
      }
    } else if (key >= '1' && key <= '8') {
      const order = Number(key);
      const target = this.simulation
        .getState()
        .machines.find((m) => SITE_MAP[m.siteId].order === order);
      if (target) {
        this.simulation.selectMachine(target.id);
        this.viewMode = 'machine';
        this.lightingRig.snapNextEnvironment();
        this.vendingMachine.snapAnimations();
        this.syncScene(0);
      }
    } else if (key === 'escape') {
      if (this.ui.isDrawerOpen()) {
        this.ui.closeDrawer();
      } else if (this.viewMode === 'map') {
        this.viewMode = 'machine';
        this.cameraRig.setFocusMode(machine.doorOpen ? 'door' : 'machine', false);
        this.lightingRig.snapNextEnvironment();
        this.vendingMachine.snapAnimations();
        this.syncScene(0);
      }
    }
  }

  private installTestHooks(): void {
    window.__THREE_GAME_TEST_HOOKS__ = {
      setState: async (stateName: string) => {
        await this.texturesReadyPromise;
        const preset = stateName as GamePresetId;
        this.simulation.applyPresetState(preset);
        const state = this.simulation.getState();

        // Reset modal/drawer state cleanly between consecutive inspector captures
        this.ui.closeDrawer();
        this.ui.setMilestoneModalOpen(false);
        this.hoveredMapSite = null;
        this.cameraRig.resetOrbit();
        this.doorAutoCloseTimer = 0;
        this.prevFeverUnlocked = isFeverFeatureUnlocked(state);
        this.prevExpansionUnlocked = isExpansionFeatureUnlocked(state);
        this.prevMultiMachineUnlocked = isMultiMachineUiUnlocked(state);

        if (preset === 'title') {
          this.manualDoorInspect = false;
          this.viewMode = 'title';
          this.cameraRig.setFocusMode('title', true);
        } else if (preset === 'network-map') {
          this.manualDoorInspect = false;
          this.viewMode = 'map';
          this.cameraRig.setFocusMode('map', true);
        } else {
          this.viewMode = 'machine';
          const selected = this.simulation.getSelectedMachine();
          this.manualDoorInspect = selected.doorOpen;
          this.cameraRig.setFocusMode(selected.doorOpen ? 'door' : 'machine', true);
        }

        this.audio.setEra(state.era);
        this.frozenFrameRendered = false;
        this.lightingRig.snapNextEnvironment();
        this.syncScene(0);
        this.vendingMachine.snapAnimations();
        // Step camera snap cleanly and update matrix once more
        this.cameraRig.update(0.016, this.elapsedSec);
        this.syncScene(0);
        this.vendingMachine.snapAnimations();

        if (preset === 'upgrade-drawer') {
          this.ui.openDrawer('machine');
        } else if (preset === 'milestone-clear') {
          this.ui.setMilestoneModalOpen(true);
        }

        this.renderFrame();
        return { state: stateName };
      },
      setPausedForScreenshot: async (paused: boolean) => {
        this.pausedForScreenshot = paused;
        this.audio.setPaused(paused);
        if (paused) {
          this.renderFrame();
          this.frozenFrameRendered = true;
        } else {
          this.frozenFrameRendered = false;
        }
      },
      seed: async (seedValue: number) => {
        this.rng = createSeededRandom(seedValue);
        this.simulation.replaceState(this.simulation.getState(), seedValue);
      },
      setReducedMotion: async (reduced: boolean) => {
        this.simulation.updateSettings({ reducedMotion: reduced });
        this.applyReducedMotionFlag(reduced);
      },
      hideDebugUi: async (_hidden: boolean) => {
        // Production HUD has no debug overlay visible by default
      },
      getStateSummary: () => {
        const st = this.simulation.getState();
        const m = this.simulation.getSelectedMachine();
        const mm = this.simulation.getMachineMetrics(m.id);
        const gm = this.simulation.getGlobalMetrics();
        return {
          started: st.started,
          era: st.era,
          viewMode: this.viewMode,
          cash: st.cash,
          feverCharge: st.feverCharge,
          feverRemainingSec: st.feverRemainingSec,
          goldenCanActive: st.goldenCan.active,
          selectedMachineId: m.id,
          selectedSiteId: m.siteId,
          selectedMachineName: m.customName,
          selectedMachineTier: m.chassisTier,
          selectedMachineModsCount: Object.values(m.mods).filter(Boolean).length,
          selectedMachineStock: m.stock,
          selectedMachineMaxStock: m.maxStock,
          selectedMachineUncollected: m.uncollectedCash,
          selectedMachineDoorOpen: m.doorOpen,
          selectedMachineLifetimeSold: m.lifetimeSold,
          machinesCount: st.machines.length,
          totalSold: st.stats.totalSold,
          totalRevenue: st.stats.totalRevenue,
          totalRevenuePerSec: gm.totalRevenuePerSec,
          machineRevenuePerSec: mm.revenuePerSec,
          drawerOpen: this.ui.isDrawerOpen(),
          milestoneGrandReached: st.milestoneGrandReached,
          settings: st.settings,
        };
      },
      getDiagnostics: () => window.__THREE_GAME_DIAGNOSTICS__ ?? {},
      triggerAction: (action: string, arg?: unknown) => {
        const st = this.simulation.getState();
        const m = this.simulation.getSelectedMachine();
        if (action === 'spawn-golden-can') {
          st.goldenCan.active = true;
          st.goldenCan.remainingSec = 25;
          this.syncScene(0);
          return { ok: true };
        }
        if (action === 'force-softlock-state') {
          st.cash = 0;
          m.stock = 0;
          m.uncollectedCash = 0;
          st.machines.forEach((x) => {
            x.stock = 0;
            x.uncollectedCash = 0;
          });
          this.simulation.update(0.2);
          this.drainAndHandleEvents();
          this.syncScene(0);
          return { ok: true, stockAfter: m.stock };
        }
        if (action === 'simulate-offline-reload') {
          const snapshot = JSON.parse(serializeState(st));
          snapshot.stats.lastSavedAtMs = Date.now() - Number(arg ?? 3600) * 1000;
          window.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(snapshot));
          this.pausedForScreenshot = true;
          return { ok: true };
        }
        if (action === 'unlock-site-direct') {
          const siteId = String(arg ?? 'station') as SiteId;
          const res = this.simulation.unlockSite(siteId);
          this.drainAndHandleEvents();
          this.syncScene(0);
          return res;
        }
        if (action === 'give-cash') {
          st.cash += Number(arg ?? 10000);
          this.syncScene(0);
          return { ok: true, cash: st.cash };
        }
        return { ok: false, message: `Unknown action: ${action}` };
      },
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);

    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    document.removeEventListener('visibilitychange', this.onVisibilityBound);
    this.canvas.removeEventListener('pointerdown', this.onCanvasPointerDownBound);
    window.removeEventListener('pointermove', this.onCanvasPointerMoveBound);
    window.removeEventListener('pointerup', this.onCanvasPointerUpBound);
    window.removeEventListener('pointercancel', this.onCanvasPointerUpBound);
    this.canvas.removeEventListener('wheel', this.onCanvasWheelBound);

    if (this.siteDiorama) {
      this.siteDiorama.dispose();
      this.siteDiorama = null;
    }
    this.vendingMachine.dispose();
    this.livingWorld.dispose();
    this.networkMap.dispose();
    this.vfxSystem.dispose();
    this.lightingRig.dispose();
    this.materials.dispose();
    this.audio.dispose();
    this.ui.dispose();
    this.renderer.dispose();
  }
}

export { type MachineWorldAnchors, type SiteId };
