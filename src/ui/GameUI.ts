import {
  CHASSIS_DEFS,
  CHASSIS_ORDER,
  DRINKS,
  ERAS,
  GLOBAL_UPGRADES,
  GRAND_GOAL_BOTTLES,
  GRAND_GOAL_REVENUE,
  MACHINE_MODS,
  MINI_MILESTONES,
  SITE_MAP,
  SITES,
} from '../data/catalog';
import {
  computeMachineMetrics,
  getChassisUpgradeCost,
  getGlobalUpgradeCost,
  getMaxComboBonus,
  getModCost,
  getOnboardingStep,
  isChassisUnlockedInTech,
  isExpansionFeatureUnlocked,
  isModUnlocked,
  isMultiMachineUiUnlocked,
} from '../core/EconomyEngine';
import type {
  ChassisTier,
  DrawerTabId,
  DrinkDef,
  GameSettings,
  GameState,
  GlobalMetrics,
  GlobalUpgradeDef,
  GlobalUpgradeId,
  MachineMetrics,
  MachineModId,
  OfflineReport,
  QuickBuyCandidate,
  SiteId,
  VendingMachineState,
  ViewMode,
} from '../types/game';
import { formatCount, formatDuration, formatMultiplier, formatRateYen, formatYen } from '../utils/format';
import { ICON, IconName, MILESTONE_FALLBACK_SVG, renderDrinkSvg, TITLE_LOGO_SVG } from './Icons';

export interface GameUICallbacks {
  onStartGame(): void;
  onStartNewGame(): void;
  onVendInstant(): void;
  onQuickBuy(candidate: QuickBuyCandidate): void;
  onClaimGoldenCan(): void;
  onCycleMachine(dir: -1 | 1): void;
  onSelectMachine(machineId: string): void;
  onSelectMachineBySite(siteId: SiteId): void;
  onToggleMap(): void;
  onBuyMachineMod(machineId: string, modId: MachineModId): void;
  onUpgradeChassis(machineId: string, tier: ChassisTier): void;
  onBuyGlobalUpgrade(id: GlobalUpgradeId): void;
  onUnlockSite(siteId: SiteId): void;
  onUpdateSettings(partial: Partial<GameSettings>): void;
  onExportSave(): string;
  onImportSave(raw: string): boolean;
  onResetSave(): void;
  onDismissMilestone(): void;
  onUiHoverOrClick(): void;
}

export interface WorldAnchors2D {
  door?: { x: number; y: number; visible: boolean };
  coin?: { x: number; y: number; visible: boolean };
  golden?: { x: number; y: number; visible: boolean };
  mapPins?: Array<{
    siteId: SiteId;
    order: number;
    name: string;
    x: number;
    y: number;
    visible: boolean;
    unlocked: boolean;
    selected: boolean;
    affordable: boolean;
  }>;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getTempLabel(temp: DrinkDef['temperature']): { label: string; cls: string } {
  if (temp === 'hot') return { label: 'あたたか〜い', cls: 'jh-temp-pill--hot' };
  if (temp === 'cosmic') return { label: 'COSMIC', cls: 'jh-temp-pill--cosmic' };
  return { label: 'つめた〜い', cls: 'jh-temp-pill--cold' };
}

function getUpgradeIcon(def: GlobalUpgradeDef): string {
  if (def.id === 'droneSwarm') return ICON.drone;
  if (def.id === 'quantumTeleport' || def.id === 'matterSynthesizer') return ICON.quantum;
  if (def.category === 'logistics') return ICON.truck;
  if (def.category === 'automation') return ICON.drone;
  if (def.category === 'tech') return ICON.snowflake;
  return ICON.crown;
}

function getModIcon(modId: MachineModId): IconName {
  switch (modId) {
    case 'ledCanopy':
    case 'sideSignboard':
      return 'sparkle';
    case 'icReader':
      return 'coin';
    case 'dualChute':
      return 'can';
    case 'coolingUnit':
      return 'snowflake';
    case 'dronePad':
      return 'drone';
    case 'quantumCore':
      return 'quantum';
    case 'legendPlaque':
      return 'crown';
  }
}

function hasAnyAffordableAction(state: GameState, selectedMachine: VendingMachineState): boolean {
  for (const site of SITES) {
    const owned = state.machines.some((m) => m.siteId === site.id);
    if (!owned && state.cash >= site.unlockCost) return true;
  }
  for (const upg of GLOBAL_UPGRADES) {
    const lvl = state.globalUpgrades[upg.id] ?? 0;
    if (lvl >= upg.maxLevel) continue;
    if (state.era < upg.era) continue;
    if (upg.requiresUpgrade && (state.globalUpgrades[upg.requiresUpgrade] ?? 0) < 1) continue;
    if (state.cash >= getGlobalUpgradeCost(upg.id, lvl)) return true;
  }
  for (const mod of MACHINE_MODS) {
    if (
      !selectedMachine.mods[mod.id] &&
      isModUnlocked(state, mod.id) &&
      state.cash >= getModCost(selectedMachine, mod.id)
    ) {
      return true;
    }
  }
  const currentTierIdx = CHASSIS_ORDER.indexOf(selectedMachine.chassisTier);
  for (let i = currentTierIdx + 1; i < CHASSIS_ORDER.length; i += 1) {
    const tier = CHASSIS_ORDER[i];
    const def = CHASSIS_DEFS[tier];
    if (
      isChassisUnlockedInTech(state, tier) &&
      state.era >= def.requiredEra &&
      state.cash >= getChassisUpgradeCost(selectedMachine, tier)
    ) {
      return true;
    }
  }
  return false;
}

export class GameUI {
  private readonly container: HTMLElement;
  private readonly callbacks: GameUICallbacks;
  private readonly root: HTMLDivElement;

  // Screen layers
  private readonly titleLayer: HTMLDivElement;
  private readonly titleCtaBtn: HTMLButtonElement;
  private readonly titleCtaLabel: HTMLSpanElement;
  private readonly titleNewGameBtn: HTMLButtonElement;
  private readonly titleNewConfirmBox: HTMLDivElement;
  private readonly titleNewDoBtn: HTMLButtonElement;
  private readonly titleNewCancelBtn: HTMLButtonElement;
  private readonly titleBgmBtn: HTMLButtonElement;
  private readonly titleSeBtn: HTMLButtonElement;
  private readonly frostVignetteEl: HTMLDivElement;
  private readonly sceneFadeEl: HTMLDivElement;

  private readonly hudTop: HTMLElement;
  private readonly cashValueEl: HTMLSpanElement;
  private readonly rateValueEl: HTMLSpanElement;
  private readonly feverPillEl: HTMLSpanElement;
  private readonly superFeverPillEl: HTMLSpanElement;
  private readonly eraPlateEl: HTMLDivElement;
  private readonly eraTagEl: HTMLSpanElement;
  private readonly eraNameEl: HTMLSpanElement;
  private readonly eraFillEl: HTMLDivElement;
  private readonly guideBtn: HTMLButtonElement;
  private readonly guideStepEl: HTMLSpanElement;
  private readonly guideTextEl: HTMLSpanElement;
  private readonly mapToggleBtn: HTMLButtonElement;
  private readonly bgmBtn: HTMLButtonElement;
  private readonly seBtn: HTMLButtonElement;
  private readonly settingsBtn: HTMLButtonElement;
  private readonly mapBannerEl: HTMLDivElement;
  private readonly unlockToastEl: HTMLDivElement;
  private unlockToastTimeoutId: number | null = null;
  private boughtDetailsOpen = false;

  // World prompts & Map pins
  private readonly mapPinsLayer: HTMLDivElement;
  private readonly mapPinButtons = new Map<SiteId, HTMLButtonElement>();
  private readonly worldPromptsLayer: HTMLDivElement;
  private readonly goldenPromptBtn: HTMLButtonElement;
  private readonly goldenPromptText: HTMLSpanElement;

  // Bottom dock (1-Tap Quick-Buy + 2 Tactile Hardware Buttons)
  private readonly dockWrap: HTMLDivElement;
  private readonly switcherEl: HTMLDivElement;
  private readonly prevMachineBtn: HTMLButtonElement;
  private readonly nextMachineBtn: HTMLButtonElement;
  private readonly switchPlateBtn: HTMLButtonElement;
  private readonly switchSiteDot: HTMLSpanElement;
  private readonly switchNameEl: HTMLSpanElement;
  private readonly switchStatsEl: HTMLSpanElement;
  private readonly quickStripEl: HTMLDivElement;
  private readonly quickBuyBtn: HTMLButtonElement;
  private readonly quickBuyTitleEl: HTMLSpanElement;
  private readonly quickBuyEffectEl: HTMLSpanElement;
  private readonly quickBuyCtaEl: HTMLSpanElement;
  private readonly quickBuyFillEl: HTMLDivElement;
  private readonly vendBtn: HTMLButtonElement;
  private readonly vendTitleEl: HTMLSpanElement;
  private readonly vendComboEl: HTMLSpanElement;
  private readonly vendSubEl: HTMLSpanElement;
  private readonly vendFeverFillEl: HTMLDivElement;
  private readonly drawerToggleBtn: HTMLButtonElement;
  private readonly drawerSubEl: HTMLSpanElement;
  private readonly drawerPipEl: HTMLSpanElement;

  // Drawer
  private readonly drawerScrim: HTMLDivElement;
  private readonly drawerEl: HTMLElement;
  private readonly drawerCashEl: HTMLSpanElement;
  private readonly drawerRateEl: HTMLSpanElement;
  private readonly drawerCloseBtn: HTMLButtonElement;
  private readonly tabButtons: Partial<Record<DrawerTabId, HTMLButtonElement>>;
  private readonly drawerBody: HTMLDivElement;

  // Floating callouts
  private readonly calloutLayer: HTMLDivElement;

  // Modals
  private readonly offlineModal: HTMLDivElement;
  private readonly offlineDurationEl: HTMLSpanElement;
  private readonly offlineCashEl: HTMLSpanElement;
  private readonly offlineBottlesEl: HTMLSpanElement;
  private readonly offlineNoteEl: HTMLParagraphElement;
  private readonly offlineCloseBtn: HTMLButtonElement;

  private readonly milestoneModal: HTMLDivElement;
  private readonly milestoneVideo: HTMLVideoElement;
  private readonly milestoneFallback: HTMLDivElement;
  private readonly milestoneStatsEl: HTMLDivElement;
  private readonly milestoneContinueBtn: HTMLButtonElement;

  private readonly settingsModal: HTMLDivElement;
  private readonly settingsCloseBtn: HTMLButtonElement;
  private readonly settingsBgmToggle: HTMLButtonElement;
  private readonly settingsBgmSlider: HTMLInputElement;
  private readonly settingsSeToggle: HTMLButtonElement;
  private readonly settingsSeSlider: HTMLInputElement;
  private readonly settingsMotionToggle: HTMLButtonElement;
  private readonly settingsExportBtn: HTMLButtonElement;
  private readonly settingsImportBtn: HTMLButtonElement;
  private readonly settingsSaveArea: HTMLTextAreaElement;
  private readonly settingsSaveMsg: HTMLSpanElement;
  private readonly settingsResetInitBtn: HTMLButtonElement;
  private readonly settingsResetConfirmBox: HTMLDivElement;
  private readonly settingsResetDoBtn: HTMLButtonElement;
  private readonly settingsResetCancelBtn: HTMLButtonElement;

  // Internal UI state
  private lastState: GameState | null = null;
  private lastMachineMetrics: MachineMetrics | null = null;
  private lastGlobalMetrics: GlobalMetrics | null = null;
  private drawerOpen = false;
  private activeTab: DrawerTabId = 'machine';
  private lastRenderedTab: DrawerTabId | null = null;
  private settingsOpen = false;
  private offlineOpen = false;
  private milestoneOpen = false;
  private milestoneVideoFailed = false;

  // Timers & caches
  private lastDrawerSignature = '';
  private lastPipCheckAt = 0;
  private lastPipState = false;
  private cacheMap = new Map<string, string>();
  private calloutTimeouts = new Set<number>();
  private pendingUnlockQueue: string[] = [];
  private sceneFadeTimer: number | null = null;
  private milestoneGuardTimer: number | null = null;
  private readonly clickGuardMap = new Map<string, number>();

  // Bound document listener
  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      if (this.settingsOpen) {
        this.setSettingsOpen(false);
      } else if (this.offlineOpen) {
        this.setOfflineOpen(false);
      } else if (this.drawerOpen) {
        this.closeDrawer();
      }
    }
  };

  constructor(container: HTMLElement, callbacks: GameUICallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.container.innerHTML = '';

    this.root = document.createElement('div');
    this.root.className = 'jh-ui';
    this.container.appendChild(this.root);

    // ------------------------------------------------------------------
    // 1. Title Layer
    // ------------------------------------------------------------------
    this.titleLayer = document.createElement('div');
    this.titleLayer.className = 'jh-title-layer';
    this.titleLayer.innerHTML = `
      <div class="jh-title-top">
        <div class="jh-title-audio-corner">
          <button type="button" class="jh-btn jh-icon-btn" data-role="title-bgm" aria-label="BGM切替" title="BGM切替">${ICON.music}</button>
          <button type="button" class="jh-btn jh-icon-btn" data-role="title-se" aria-label="効果音切替" title="効果音切替">${ICON.speakerOn}</button>
        </div>
        <div class="jh-title-logo-wrap">${TITLE_LOGO_SVG}</div>
        <div class="jh-title-hook-badge">
          <span class="jh-temp-dot jh-temp-dot--cold"></span>
          <span>街角の1台から、宇宙を潤す事業へ</span>
          <span class="jh-temp-dot jh-temp-dot--hot"></span>
        </div>
      </div>
      <div class="jh-title-bottom">
        <button type="button" class="jh-btn jh-btn--crimson jh-title-cta" data-role="title-cta">
          <span class="jh-cta-led"></span>
          <span data-role="title-cta-label">営業スタート</span>
        </button>
        <button type="button" class="jh-btn jh-btn--steel jh-title-sub-cta is-hidden" data-role="title-new-game">
          最初から始める
        </button>
        <div class="jh-title-confirm is-hidden" data-role="title-new-confirm">
          <button type="button" class="jh-btn jh-btn--crimson jh-title-confirm-btn" data-role="title-new-do">
            セーブを消して最初から始める
          </button>
          <button type="button" class="jh-btn jh-title-confirm-cancel" data-role="title-new-cancel">
            やめる
          </button>
        </div>
      </div>
    `;
    this.root.appendChild(this.titleLayer);

    this.titleCtaBtn = this.titleLayer.querySelector('[data-role="title-cta"]') as HTMLButtonElement;
    this.titleCtaLabel = this.titleLayer.querySelector('[data-role="title-cta-label"]') as HTMLSpanElement;
    this.titleNewGameBtn = this.titleLayer.querySelector('[data-role="title-new-game"]') as HTMLButtonElement;
    this.titleNewConfirmBox = this.titleLayer.querySelector('[data-role="title-new-confirm"]') as HTMLDivElement;
    this.titleNewDoBtn = this.titleLayer.querySelector('[data-role="title-new-do"]') as HTMLButtonElement;
    this.titleNewCancelBtn = this.titleLayer.querySelector('[data-role="title-new-cancel"]') as HTMLButtonElement;
    this.titleBgmBtn = this.titleLayer.querySelector('[data-role="title-bgm"]') as HTMLButtonElement;
    this.titleSeBtn = this.titleLayer.querySelector('[data-role="title-se"]') as HTMLButtonElement;

    // ------------------------------------------------------------------
    // 1b. Network Map 2D Site-Pin Layer (below HUD / dock)
    // ------------------------------------------------------------------
    this.mapPinsLayer = document.createElement('div');
    this.mapPinsLayer.className = 'jh-map-pins is-hidden';
    for (const site of SITES) {
      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = 'jh-map-pin is-hidden';
      pinBtn.dataset.mapSite = site.id;
      pinBtn.innerHTML = `<span class="jh-map-pin-dot" style="background:${site.signatureColor};"></span><span data-role="pin-label"></span>`;
      this.mapPinsLayer.appendChild(pinBtn);
      this.mapPinButtons.set(site.id, pinBtn);
    }
    this.root.appendChild(this.mapPinsLayer);

    // ------------------------------------------------------------------
    // 1c. Frost Vignette & Scene Transition Veil
    // ------------------------------------------------------------------
    this.frostVignetteEl = document.createElement('div');
    this.frostVignetteEl.className = 'jh-frost-vignette';
    this.frostVignetteEl.setAttribute('aria-hidden', 'true');
    this.root.appendChild(this.frostVignetteEl);

    this.sceneFadeEl = document.createElement('div');
    this.sceneFadeEl.className = 'jh-scene-fade';
    this.sceneFadeEl.setAttribute('aria-hidden', 'true');
    this.root.appendChild(this.sceneFadeEl);

    // ------------------------------------------------------------------
    // 2. Top HUD
    // ------------------------------------------------------------------
    this.hudTop = document.createElement('header');
    this.hudTop.className = 'jh-hud-top is-layer-hidden';
    this.hudTop.innerHTML = `
      <div class="jh-hud-left">
        <div class="jh-cash-housing">
          <div class="jh-led-well">
            <div class="jh-led-cash-row">
              <span class="jh-led-label">所持金</span>
              ${ICON.yen}
              <span class="jh-num" data-role="cash-val">¥0</span>
            </div>
            <div class="jh-led-rate-row">
              <span class="jh-led-label">売上ペース</span>
              ${ICON.rate}
              <span class="jh-num" data-role="rate-val">¥0.0/秒</span>
              <span class="jh-fever-pill is-hidden jh-num" data-role="fever-pill">極冷 ×3.0</span>
            </div>
          </div>
        </div>
        <span class="jh-super-fever-pill is-hidden jh-num" data-role="super-fever-pill">${ICON.sparkle}<span>超・極冷ラッシュ ×1.5</span></span>
        <div class="jh-era-plate is-hidden" data-role="era-plate">
          <div class="jh-era-head">
            <span class="jh-era-tag" data-role="era-tag">第1章</span>
            <span data-role="era-name">街角の1台</span>
          </div>
          <div class="jh-era-meter">
            <div class="jh-era-meter-fill" data-role="era-fill"></div>
          </div>
        </div>
        <button type="button" class="jh-guide-pill is-hidden" data-role="guide-btn">
          <span class="jh-guide-step jh-num" data-role="guide-step">STEP 1/2</span>
          <span class="jh-guide-text" data-role="guide-text">「ガコンと売る」を押してみよう！</span>
        </button>
      </div>
      <div class="jh-hud-right">
        <button type="button" class="jh-btn jh-btn--steel jh-map-btn is-hidden" data-role="map-toggle">
          ${ICON.map}
          <span class="jh-label-full" data-role="map-label-full">全体マップ</span>
          <span class="jh-label-short" data-role="map-label-short">マップ</span>
        </button>
        <button type="button" class="jh-btn jh-icon-btn" data-role="bgm-btn" aria-label="BGM切替" title="BGM切替">${ICON.music}</button>
        <button type="button" class="jh-btn jh-icon-btn" data-role="se-btn" aria-label="効果音切替" title="効果音切替">${ICON.speakerOn}</button>
        <button type="button" class="jh-btn jh-icon-btn" data-role="settings-btn" aria-label="設定" title="設定">${ICON.gear}</button>
      </div>
    `;
    this.root.appendChild(this.hudTop);

    this.unlockToastEl = document.createElement('div');
    this.unlockToastEl.className = 'jh-unlock-toast is-hidden';
    this.unlockToastEl.setAttribute('role', 'status');
    this.root.appendChild(this.unlockToastEl);

    this.cashValueEl = this.hudTop.querySelector('[data-role="cash-val"]') as HTMLSpanElement;
    this.rateValueEl = this.hudTop.querySelector('[data-role="rate-val"]') as HTMLSpanElement;
    this.feverPillEl = this.hudTop.querySelector('[data-role="fever-pill"]') as HTMLSpanElement;
    this.superFeverPillEl = this.hudTop.querySelector('[data-role="super-fever-pill"]') as HTMLSpanElement;
    this.eraPlateEl = this.hudTop.querySelector('[data-role="era-plate"]') as HTMLDivElement;
    this.eraTagEl = this.hudTop.querySelector('[data-role="era-tag"]') as HTMLSpanElement;
    this.eraNameEl = this.hudTop.querySelector('[data-role="era-name"]') as HTMLSpanElement;
    this.eraFillEl = this.hudTop.querySelector('[data-role="era-fill"]') as HTMLDivElement;
    this.guideBtn = this.hudTop.querySelector('[data-role="guide-btn"]') as HTMLButtonElement;
    this.guideStepEl = this.hudTop.querySelector('[data-role="guide-step"]') as HTMLSpanElement;
    this.guideTextEl = this.hudTop.querySelector('[data-role="guide-text"]') as HTMLSpanElement;
    this.mapToggleBtn = this.hudTop.querySelector('[data-role="map-toggle"]') as HTMLButtonElement;
    this.bgmBtn = this.hudTop.querySelector('[data-role="bgm-btn"]') as HTMLButtonElement;
    this.seBtn = this.hudTop.querySelector('[data-role="se-btn"]') as HTMLButtonElement;
    this.settingsBtn = this.hudTop.querySelector('[data-role="settings-btn"]') as HTMLButtonElement;

    this.mapBannerEl = document.createElement('div');
    this.mapBannerEl.className = 'jh-map-banner is-hidden';
    this.mapBannerEl.innerHTML = `${ICON.map}<span>全体販売網 — 拠点ピンをタップして自販機へ移動</span>`;
    this.hudTop.appendChild(this.mapBannerEl);

    // ------------------------------------------------------------------
    // 3. Diegetic 3D World Prompts (Golden Lucky Can only)
    // ------------------------------------------------------------------
    this.worldPromptsLayer = document.createElement('div');
    this.worldPromptsLayer.className = 'jh-world-prompts is-hidden';
    this.worldPromptsLayer.innerHTML = `
      <button type="button" class="jh-world-prompt jh-world-prompt--golden is-hidden" data-role="prompt-golden">
        ${ICON.sparkle}
        <span class="jh-num" data-role="prompt-golden-text">黄金缶！タップ</span>
      </button>
    `;
    this.root.appendChild(this.worldPromptsLayer);

    this.goldenPromptBtn = this.worldPromptsLayer.querySelector('[data-role="prompt-golden"]') as HTMLButtonElement;
    this.goldenPromptText = this.worldPromptsLayer.querySelector('[data-role="prompt-golden-text"]') as HTMLSpanElement;

    // ------------------------------------------------------------------
    // 4. Bottom Tactile Vending Dock (1-Tap Quick-Buy + 2 Hardware Buttons)
    // ------------------------------------------------------------------
    this.dockWrap = document.createElement('div');
    this.dockWrap.className = 'jh-dock-wrap is-layer-hidden';
    this.dockWrap.innerHTML = `
      <div class="jh-switcher is-hidden" data-role="switcher">
        <button type="button" class="jh-btn jh-btn--steel jh-switch-arrow" data-role="prev-machine" aria-label="前の自販機">${ICON.chevronLeft}</button>
        <button type="button" class="jh-switch-plate" data-role="switch-plate" title="この自販機の強化を開く">
          <span class="jh-switch-left">
            <span class="jh-site-dot" data-role="switch-dot"></span>
            <span class="jh-switch-name" data-role="switch-name">1号機「あけぼの角」</span>
          </span>
          <span class="jh-switch-right">
            <span class="jh-num" data-role="switch-stats">在庫 24/24本 • ¥0/秒</span>
          </span>
        </button>
        <button type="button" class="jh-btn jh-btn--steel jh-switch-arrow" data-role="next-machine" aria-label="次の自販機">${ICON.chevronRight}</button>
      </div>
      <div class="jh-quick-strip is-hidden" data-role="quick-strip">
        <button type="button" class="jh-quick-buy is-hidden" data-role="quick-buy">
          <span class="jh-quick-buy-left">
            <span class="jh-quick-buy-title" data-role="quick-buy-title">LEDライト看板をつける</span>
            <span class="jh-quick-buy-effect" data-role="quick-buy-effect">売れる速さ +55%</span>
          </span>
          <span class="jh-quick-buy-cta jh-num" data-role="quick-buy-cta">¥160</span>
          <div class="jh-quick-buy-bar"><div class="jh-quick-buy-fill" data-role="quick-buy-fill"></div></div>
        </button>
      </div>
      <div class="jh-dock-console jh-dock-console--2">
        <button type="button" class="jh-btn jh-btn--crimson jh-dock-btn jh-dock-btn--vend" data-role="vend-btn">
          <span class="jh-dock-main-row">
            ${ICON.can}
            <span data-role="vend-title">ガコンと売る</span>
            <span class="jh-combo-badge is-hidden jh-num" data-role="vend-combo">×1.2</span>
          </span>
          <span class="jh-dock-sub-row jh-num" data-role="vend-sub">タップで即売上！</span>
          <div class="jh-dock-gauge jh-vend-fever-gauge"><div class="jh-dock-gauge-fill jh-vend-fever-fill" data-role="vend-fever-fill"></div></div>
        </button>
        <button type="button" class="jh-btn jh-dock-btn jh-dock-btn--upgrade" data-role="drawer-btn">
          <span class="jh-pip is-hidden" data-role="drawer-pip"></span>
          <span class="jh-dock-main-row">${ICON.wrench}<span>強化する</span></span>
          <span class="jh-dock-sub-row" data-role="drawer-sub">パワーアップ</span>
        </button>
      </div>
    `;
    this.root.appendChild(this.dockWrap);

    this.switcherEl = this.dockWrap.querySelector('[data-role="switcher"]') as HTMLDivElement;
    this.prevMachineBtn = this.dockWrap.querySelector('[data-role="prev-machine"]') as HTMLButtonElement;
    this.nextMachineBtn = this.dockWrap.querySelector('[data-role="next-machine"]') as HTMLButtonElement;
    this.switchPlateBtn = this.dockWrap.querySelector('[data-role="switch-plate"]') as HTMLButtonElement;
    this.switchSiteDot = this.dockWrap.querySelector('[data-role="switch-dot"]') as HTMLSpanElement;
    this.switchNameEl = this.dockWrap.querySelector('[data-role="switch-name"]') as HTMLSpanElement;
    this.switchStatsEl = this.dockWrap.querySelector('[data-role="switch-stats"]') as HTMLSpanElement;
    this.quickStripEl = this.dockWrap.querySelector('[data-role="quick-strip"]') as HTMLDivElement;
    this.quickBuyBtn = this.dockWrap.querySelector('[data-role="quick-buy"]') as HTMLButtonElement;
    this.quickBuyTitleEl = this.dockWrap.querySelector('[data-role="quick-buy-title"]') as HTMLSpanElement;
    this.quickBuyEffectEl = this.dockWrap.querySelector('[data-role="quick-buy-effect"]') as HTMLSpanElement;
    this.quickBuyCtaEl = this.dockWrap.querySelector('[data-role="quick-buy-cta"]') as HTMLSpanElement;
    this.quickBuyFillEl = this.dockWrap.querySelector('[data-role="quick-buy-fill"]') as HTMLDivElement;
    this.vendBtn = this.dockWrap.querySelector('[data-role="vend-btn"]') as HTMLButtonElement;
    this.vendTitleEl = this.dockWrap.querySelector('[data-role="vend-title"]') as HTMLSpanElement;
    this.vendComboEl = this.dockWrap.querySelector('[data-role="vend-combo"]') as HTMLSpanElement;
    this.vendSubEl = this.dockWrap.querySelector('[data-role="vend-sub"]') as HTMLSpanElement;
    this.vendFeverFillEl = this.dockWrap.querySelector('[data-role="vend-fever-fill"]') as HTMLDivElement;
    this.drawerToggleBtn = this.dockWrap.querySelector('[data-role="drawer-btn"]') as HTMLButtonElement;
    this.drawerSubEl = this.dockWrap.querySelector('[data-role="drawer-sub"]') as HTMLSpanElement;
    this.drawerPipEl = this.dockWrap.querySelector('[data-role="drawer-pip"]') as HTMLSpanElement;

    // ------------------------------------------------------------------
    // 5. Slide-Up Business & Retrofit Drawer
    // ------------------------------------------------------------------
    this.drawerScrim = document.createElement('div');
    this.drawerScrim.className = 'jh-drawer-scrim is-hidden';
    this.root.appendChild(this.drawerScrim);

    this.drawerEl = document.createElement('section');
    this.drawerEl.className = 'jh-drawer';
    this.drawerEl.setAttribute('aria-label', '強化・管理メニュー');
    this.drawerEl.innerHTML = `
      <div class="jh-drawer-header">
        <div class="jh-drawer-title-group">
          <strong>メニュー</strong>
          <span class="jh-drawer-cash jh-num" data-role="drawer-cash">¥0</span>
          <span class="jh-drawer-rate jh-num" data-role="drawer-rate">¥0/秒</span>
        </div>
        <button type="button" class="jh-btn jh-btn--steel jh-icon-btn" data-role="drawer-close" aria-label="閉じる">${ICON.close}</button>
      </div>
      <div class="jh-drawer-tabs" role="tablist">
        <button type="button" role="tab" class="jh-btn jh-tab-btn is-active" data-tab="machine">${ICON.wrench}<span>強化</span></button>
        <button type="button" role="tab" class="jh-btn jh-tab-btn is-hidden" data-tab="expansion">${ICON.map}<span>拠点</span></button>
        <button type="button" role="tab" class="jh-btn jh-tab-btn" data-tab="archive">${ICON.trophy}<span>記録</span></button>
      </div>
      <div class="jh-drawer-body" data-role="drawer-body"></div>
    `;
    this.root.appendChild(this.drawerEl);

    this.drawerCashEl = this.drawerEl.querySelector('[data-role="drawer-cash"]') as HTMLSpanElement;
    this.drawerRateEl = this.drawerEl.querySelector('[data-role="drawer-rate"]') as HTMLSpanElement;
    this.drawerCloseBtn = this.drawerEl.querySelector('[data-role="drawer-close"]') as HTMLButtonElement;
    this.drawerBody = this.drawerEl.querySelector('[data-role="drawer-body"]') as HTMLDivElement;
    this.tabButtons = {
      machine: this.drawerEl.querySelector('[data-tab="machine"]') as HTMLButtonElement,
      expansion: this.drawerEl.querySelector('[data-tab="expansion"]') as HTMLButtonElement,
      archive: this.drawerEl.querySelector('[data-tab="archive"]') as HTMLButtonElement,
    };

    // ------------------------------------------------------------------
    // 6. Floating Callouts
    // ------------------------------------------------------------------
    this.calloutLayer = document.createElement('div');
    this.calloutLayer.className = 'jh-callout-layer';
    this.root.appendChild(this.calloutLayer);

    // ------------------------------------------------------------------
    // 7. Modals (Offline / Milestone Finale / Settings)
    // ------------------------------------------------------------------
    this.offlineModal = document.createElement('div');
    this.offlineModal.className = 'jh-modal-backdrop is-hidden';
    this.offlineModal.innerHTML = `
      <div class="jh-modal-card" role="dialog" aria-modal="true" aria-label="不在中の自動売上">
        <div class="jh-modal-head">
          <h2 class="jh-modal-title">${ICON.truck}<span>お帰りなさい！不在中の自動売上</span></h2>
        </div>
        <div class="jh-stat-strip jh-stat-strip--3">
          <div class="jh-stat-cell">
            <div class="jh-stat-label">不在時間</div>
            <div class="jh-stat-val jh-num" data-role="off-dur">0秒</div>
          </div>
          <div class="jh-stat-cell">
            <div class="jh-stat-label">自動販売数</div>
            <div class="jh-stat-val jh-num" data-role="off-bottles">0本</div>
          </div>
          <div class="jh-stat-cell">
            <div class="jh-stat-label">自動売上</div>
            <div class="jh-stat-val jh-num" data-role="off-cash">¥0</div>
          </div>
        </div>
        <p class="jh-item-desc" style="margin: 0;" data-role="off-note"></p>
        <button type="button" class="jh-btn jh-btn--gold" data-role="off-close">${ICON.coin}<span>売上を受け取る</span></button>
      </div>
    `;
    this.root.appendChild(this.offlineModal);
    this.offlineDurationEl = this.offlineModal.querySelector('[data-role="off-dur"]') as HTMLSpanElement;
    this.offlineBottlesEl = this.offlineModal.querySelector('[data-role="off-bottles"]') as HTMLSpanElement;
    this.offlineCashEl = this.offlineModal.querySelector('[data-role="off-cash"]') as HTMLSpanElement;
    this.offlineNoteEl = this.offlineModal.querySelector('[data-role="off-note"]') as HTMLParagraphElement;
    this.offlineCloseBtn = this.offlineModal.querySelector('[data-role="off-close"]') as HTMLButtonElement;

    this.milestoneModal = document.createElement('div');
    this.milestoneModal.className = 'jh-modal-backdrop is-hidden';
    this.milestoneModal.innerHTML = `
      <div class="jh-modal-card" role="dialog" aria-modal="true" aria-label="累計売上1兆円突破記念">
        <div class="jh-modal-head">
          <h2 class="jh-modal-title">${ICON.trophy}<span>祝・累計売上 ¥1兆突破！宇宙販売帝国達成！</span></h2>
        </div>
        <div class="jh-video-frame">
          <video src="./assets/video/milestone_cosmic.mp4" playsinline muted autoplay loop data-role="mile-video"></video>
          <div class="is-hidden" data-role="mile-fallback">${MILESTONE_FALLBACK_SVG}</div>
        </div>
        <div class="jh-stat-strip jh-stat-strip--3" data-role="mile-stats"></div>
        <p class="jh-item-desc" style="margin: 0;">路地裏の1台から始まった物語が、ついに宇宙の渇きを潤す伝説へ到達しました！記録更新はこれからも続きます。</p>
        <button type="button" class="jh-btn jh-btn--crimson" data-role="mile-continue">${ICON.star}<span>エンドレス経営を続ける</span></button>
      </div>
    `;
    this.root.appendChild(this.milestoneModal);
    this.milestoneVideo = this.milestoneModal.querySelector('[data-role="mile-video"]') as HTMLVideoElement;
    this.milestoneFallback = this.milestoneModal.querySelector('[data-role="mile-fallback"]') as HTMLDivElement;
    this.milestoneStatsEl = this.milestoneModal.querySelector('[data-role="mile-stats"]') as HTMLDivElement;
    this.milestoneContinueBtn = this.milestoneModal.querySelector('[data-role="mile-continue"]') as HTMLButtonElement;

    this.settingsModal = document.createElement('div');
    this.settingsModal.className = 'jh-modal-backdrop is-hidden';
    this.settingsModal.innerHTML = `
      <div class="jh-modal-card" role="dialog" aria-modal="true" aria-label="設定とセーブ管理">
        <div class="jh-modal-head">
          <h2 class="jh-modal-title">${ICON.gear}<span>システム設定・セーブ管理</span></h2>
          <button type="button" class="jh-btn jh-btn--steel jh-icon-btn" data-role="set-close" aria-label="閉じる">${ICON.close}</button>
        </div>
        <div class="jh-settings-row">
          <span>${ICON.music} BGM</span>
          <div style="display:flex;align-items:center;gap:8px;">
            <input type="range" min="0" max="1" step="0.05" class="jh-range" data-role="set-bgm-vol" aria-label="BGM音量" />
            <button type="button" class="jh-btn" style="min-height:38px;min-width:64px;" data-role="set-bgm-toggle">ON</button>
          </div>
        </div>
        <div class="jh-settings-row">
          <span>${ICON.speakerOn} 効果音 (SE)</span>
          <div style="display:flex;align-items:center;gap:8px;">
            <input type="range" min="0" max="1" step="0.05" class="jh-range" data-role="set-se-vol" aria-label="SE音量" />
            <button type="button" class="jh-btn" style="min-height:38px;min-width:64px;" data-role="set-se-toggle">ON</button>
          </div>
        </div>
        <div class="jh-settings-row">
          <span>アニメーション軽減</span>
          <button type="button" class="jh-btn" style="min-height:38px;min-width:74px;" data-role="set-motion-toggle">OFF</button>
        </div>
        <div class="jh-card" style="display:flex;flex-direction:column;gap:8px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <strong style="font-size:13px;">セーブデータ書き出し・読込</strong>
            <span style="font-size:11.5px;font-weight:800;color:#059669;" data-role="set-save-msg"></span>
          </div>
          <textarea class="jh-textarea" data-role="set-save-area" placeholder="書き出しでJSONが表示されます。ここに貼付けて読み込みできます。"></textarea>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="jh-btn" style="flex:1;" data-role="set-export">セーブ書き出し</button>
            <button type="button" class="jh-btn jh-btn--cyan" style="flex:1;" data-role="set-import">セーブ読み込み</button>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          <button type="button" class="jh-btn jh-btn--crimson" data-role="set-reset-init">最初から始める（セーブ初期化）</button>
          <div class="is-hidden" style="display:flex;gap:8px;" data-role="set-reset-confirm">
            <button type="button" class="jh-btn jh-btn--crimson" style="flex:1;" data-role="set-reset-do">本当に初期化する（取り消し不可）</button>
            <button type="button" class="jh-btn" style="min-width:96px;" data-role="set-reset-cancel">キャンセル</button>
          </div>
        </div>
      </div>
    `;
    this.root.appendChild(this.settingsModal);

    this.settingsCloseBtn = this.settingsModal.querySelector('[data-role="set-close"]') as HTMLButtonElement;
    this.settingsBgmToggle = this.settingsModal.querySelector('[data-role="set-bgm-toggle"]') as HTMLButtonElement;
    this.settingsBgmSlider = this.settingsModal.querySelector('[data-role="set-bgm-vol"]') as HTMLInputElement;
    this.settingsSeToggle = this.settingsModal.querySelector('[data-role="set-se-toggle"]') as HTMLButtonElement;
    this.settingsSeSlider = this.settingsModal.querySelector('[data-role="set-se-vol"]') as HTMLInputElement;
    this.settingsMotionToggle = this.settingsModal.querySelector('[data-role="set-motion-toggle"]') as HTMLButtonElement;
    this.settingsExportBtn = this.settingsModal.querySelector('[data-role="set-export"]') as HTMLButtonElement;
    this.settingsImportBtn = this.settingsModal.querySelector('[data-role="set-import"]') as HTMLButtonElement;
    this.settingsSaveArea = this.settingsModal.querySelector('[data-role="set-save-area"]') as HTMLTextAreaElement;
    this.settingsSaveMsg = this.settingsModal.querySelector('[data-role="set-save-msg"]') as HTMLSpanElement;
    this.settingsResetInitBtn = this.settingsModal.querySelector('[data-role="set-reset-init"]') as HTMLButtonElement;
    this.settingsResetConfirmBox = this.settingsModal.querySelector('[data-role="set-reset-confirm"]') as HTMLDivElement;
    this.settingsResetDoBtn = this.settingsModal.querySelector('[data-role="set-reset-do"]') as HTMLButtonElement;
    this.settingsResetCancelBtn = this.settingsModal.querySelector('[data-role="set-reset-cancel"]') as HTMLButtonElement;

    this.bindEvents();
  }

  private allowClick(key: string, e?: Event, cooldownMs = 150): boolean {
    if (e) e.stopPropagation();
    const now = performance.now();
    const last = this.clickGuardMap.get(key) ?? -Infinity;
    if (now - last < cooldownMs) return false;
    this.clickGuardMap.set(key, now);
    return true;
  }

  private bindEvents(): void {
    // Title CTA & Audio
    this.titleCtaBtn.addEventListener('click', (e) => {
      if (!this.allowClick('title-cta', e)) return;
      this.callbacks.onUiHoverOrClick();
      this.titleNewConfirmBox.classList.add('is-hidden');
      this.callbacks.onStartGame();
    });
    this.titleNewGameBtn.addEventListener('click', (e) => {
      if (!this.allowClick('title-new', e)) return;
      this.callbacks.onUiHoverOrClick();
      this.titleNewGameBtn.classList.add('is-hidden');
      this.titleNewConfirmBox.classList.remove('is-hidden');
    });
    this.titleNewCancelBtn.addEventListener('click', (e) => {
      if (!this.allowClick('title-new-cancel', e)) return;
      this.callbacks.onUiHoverOrClick();
      this.titleNewConfirmBox.classList.add('is-hidden');
      this.titleNewGameBtn.classList.remove('is-hidden');
    });
    this.titleNewDoBtn.addEventListener('click', (e) => {
      if (!this.allowClick('title-new-do', e)) return;
      this.callbacks.onUiHoverOrClick();
      this.titleNewConfirmBox.classList.add('is-hidden');
      this.callbacks.onStartNewGame();
    });
    this.titleBgmBtn.addEventListener('click', (e) => {
      if (!this.allowClick('title-bgm', e)) return;
      this.callbacks.onUiHoverOrClick();
      if (this.lastState) {
        this.callbacks.onUpdateSettings({ bgmEnabled: !this.lastState.settings.bgmEnabled });
      }
    });
    this.titleSeBtn.addEventListener('click', (e) => {
      if (!this.allowClick('title-se', e)) return;
      this.callbacks.onUiHoverOrClick();
      if (this.lastState) {
        this.callbacks.onUpdateSettings({ sfxEnabled: !this.lastState.settings.sfxEnabled });
      }
    });

    // Top HUD
    this.mapToggleBtn.addEventListener('click', (e) => {
      if (!this.allowClick('map-toggle', e)) return;
      this.callbacks.onUiHoverOrClick();
      if (this.drawerOpen) this.closeDrawer();
      this.callbacks.onToggleMap();
    });
    this.bgmBtn.addEventListener('click', (e) => {
      if (!this.allowClick('bgm-btn', e)) return;
      this.callbacks.onUiHoverOrClick();
      if (this.lastState) {
        this.callbacks.onUpdateSettings({ bgmEnabled: !this.lastState.settings.bgmEnabled });
      }
    });
    this.seBtn.addEventListener('click', (e) => {
      if (!this.allowClick('se-btn', e)) return;
      this.callbacks.onUiHoverOrClick();
      if (this.lastState) {
        this.callbacks.onUpdateSettings({ sfxEnabled: !this.lastState.settings.sfxEnabled });
      }
    });
    this.settingsBtn.addEventListener('click', (e) => {
      if (!this.allowClick('settings-btn', e)) return;
      this.callbacks.onUiHoverOrClick();
      this.setSettingsOpen(true);
    });

    // Diegetic World Prompt (Golden Lucky Can)
    this.goldenPromptBtn.addEventListener('click', (e) => {
      if (!this.allowClick('prompt-golden', e)) return;
      this.callbacks.onUiHoverOrClick();
      this.callbacks.onClaimGoldenCan();
    });

    // Network Map 2D Site Pins
    this.mapPinsLayer.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-map-site]');
      if (!btn) return;
      if (!this.allowClick(`map-pin:${btn.dataset.mapSite}`, e)) return;
      const siteId = btn.dataset.mapSite as SiteId;
      const unlocked = btn.dataset.unlocked === '1';
      this.callbacks.onUiHoverOrClick();
      if (unlocked) {
        this.callbacks.onSelectMachineBySite(siteId);
      } else {
        this.openDrawer('expansion');
      }
    });

    // Machine Switcher
    this.prevMachineBtn.addEventListener('click', (e) => {
      if (!this.allowClick('prev-machine', e)) return;
      this.callbacks.onUiHoverOrClick();
      this.callbacks.onCycleMachine(-1);
    });
    this.nextMachineBtn.addEventListener('click', (e) => {
      if (!this.allowClick('next-machine', e)) return;
      this.callbacks.onUiHoverOrClick();
      this.callbacks.onCycleMachine(1);
    });
    this.switchPlateBtn.addEventListener('click', (e) => {
      if (!this.allowClick('switch-plate', e)) return;
      this.callbacks.onUiHoverOrClick();
      this.openDrawer('machine');
    });

    // Instant Vend Hero Button (no 150ms block so rapid tapping feels super snappy!)
    this.vendBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onVendInstant();
    });

    // 1-Tap Quick-Buy Button (no drawer needed!)
    this.quickBuyBtn.addEventListener('click', (e) => {
      if (!this.allowClick('quick-buy', e)) return;
      const cand = this.lastGlobalMetrics?.quickBuyCandidate;
      if (cand && cand.affordable) {
        this.callbacks.onUiHoverOrClick();
        this.callbacks.onQuickBuy(cand);
      } else {
        this.callbacks.onUiHoverOrClick();
        if (cand?.targetType === 'site') this.openDrawer('expansion');
        else this.openDrawer('machine');
      }
    });

    // Guide pill (2-step onboarding: STEP 1/2 vend -> STEP 2/2 first upgrade)
    this.guideBtn.addEventListener('click', (e) => {
      if (!this.allowClick('guide-btn', e)) return;
      this.callbacks.onUiHoverOrClick();
      if (!this.lastState) return;
      const step = getOnboardingStep(this.lastState);
      if (step === 1) {
        this.callbacks.onVendInstant();
      } else if (step >= 2) {
        const cand = this.lastGlobalMetrics?.quickBuyCandidate;
        if (cand && cand.affordable) {
          this.callbacks.onQuickBuy(cand);
        } else {
          this.openDrawer('machine');
        }
      }
    });

    this.drawerToggleBtn.addEventListener('click', (e) => {
      if (!this.allowClick('drawer-toggle', e)) return;
      this.callbacks.onUiHoverOrClick();
      if (this.drawerOpen) this.closeDrawer();
      else this.openDrawer();
    });

    // Drawer Controls & Delegation
    this.drawerScrim.addEventListener('click', () => {
      this.callbacks.onUiHoverOrClick();
      this.closeDrawer();
    });
    this.drawerCloseBtn.addEventListener('click', () => {
      this.callbacks.onUiHoverOrClick();
      this.closeDrawer();
    });
    (['machine', 'expansion', 'archive'] as DrawerTabId[]).forEach((tabId) => {
      const btn = this.tabButtons[tabId];
      if (!btn) return;
      btn.addEventListener('click', () => {
        this.callbacks.onUiHoverOrClick();
        this.openDrawer(tabId);
      });
    });

    this.drawerBody.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
      if (!target || !this.lastState) return;
      const action = target.dataset.action;
      if (!action) return;

      this.callbacks.onUiHoverOrClick();
      const selectedMachine = this.getSelectedMachine(this.lastState);

      switch (action) {
        case 'cycle-machine': {
          const dir = target.dataset.dir === '-1' ? -1 : 1;
          this.callbacks.onCycleMachine(dir);
          break;
        }
        case 'upgrade-chassis': {
          const tier = target.dataset.tier as ChassisTier;
          if (tier) this.callbacks.onUpgradeChassis(selectedMachine.id, tier);
          break;
        }
        case 'jump-tech-tab': {
          this.openDrawer('machine');
          break;
        }
        case 'buy-mod': {
          const modId = target.dataset.mod as MachineModId;
          if (modId) this.callbacks.onBuyMachineMod(selectedMachine.id, modId);
          break;
        }
        case 'buy-upgrade': {
          const upgId = target.dataset.upgrade as GlobalUpgradeId;
          if (upgId) this.callbacks.onBuyGlobalUpgrade(upgId);
          break;
        }
        case 'unlock-site': {
          const siteId = target.dataset.site as SiteId;
          if (siteId) this.callbacks.onUnlockSite(siteId);
          break;
        }
        case 'visit-site': {
          const siteId = target.dataset.site as SiteId;
          if (siteId) {
            this.callbacks.onSelectMachineBySite(siteId);
            this.closeDrawer();
          }
          break;
        }
        case 'select-machine': {
          const machineId = target.dataset.machine;
          if (machineId) {
            this.callbacks.onSelectMachine(machineId);
            this.closeDrawer();
          }
          break;
        }
      }
    });

    // Offline Modal
    this.offlineCloseBtn.addEventListener('click', () => {
      this.callbacks.onUiHoverOrClick();
      this.setOfflineOpen(false);
    });

    // Milestone Modal & video error fallback
    this.milestoneVideo.addEventListener('error', () => {
      this.milestoneVideoFailed = true;
      this.milestoneVideo.classList.add('is-hidden');
      this.milestoneFallback.classList.remove('is-hidden');
    });
    this.milestoneContinueBtn.addEventListener('click', () => {
      this.callbacks.onUiHoverOrClick();
      this.callbacks.onDismissMilestone();
      this.setMilestoneModalOpen(false);
    });

    // Settings Modal
    this.settingsCloseBtn.addEventListener('click', () => {
      this.callbacks.onUiHoverOrClick();
      this.setSettingsOpen(false);
    });
    this.settingsModal.addEventListener('click', (e) => {
      if (e.target === this.settingsModal) {
        this.callbacks.onUiHoverOrClick();
        this.setSettingsOpen(false);
      }
    });
    this.settingsBgmToggle.addEventListener('click', () => {
      this.callbacks.onUiHoverOrClick();
      if (this.lastState) {
        this.callbacks.onUpdateSettings({ bgmEnabled: !this.lastState.settings.bgmEnabled });
      }
    });
    this.settingsBgmSlider.addEventListener('input', () => {
      this.callbacks.onUpdateSettings({ bgmVolume: Number(this.settingsBgmSlider.value) });
    });
    this.settingsSeToggle.addEventListener('click', () => {
      this.callbacks.onUiHoverOrClick();
      if (this.lastState) {
        this.callbacks.onUpdateSettings({ sfxEnabled: !this.lastState.settings.sfxEnabled });
      }
    });
    this.settingsSeSlider.addEventListener('input', () => {
      this.callbacks.onUpdateSettings({ sfxVolume: Number(this.settingsSeSlider.value) });
    });
    this.settingsMotionToggle.addEventListener('click', () => {
      this.callbacks.onUiHoverOrClick();
      if (this.lastState) {
        this.callbacks.onUpdateSettings({ reducedMotion: !this.lastState.settings.reducedMotion });
      }
    });
    this.settingsExportBtn.addEventListener('click', () => {
      this.callbacks.onUiHoverOrClick();
      const json = this.callbacks.onExportSave();
      this.settingsSaveArea.value = json;
      this.settingsSaveMsg.style.color = '#059669';
      if (navigator.clipboard?.writeText) {
        navigator.clipboard
          .writeText(json)
          .then(() => {
            this.settingsSaveMsg.textContent = 'コピーしました！';
          })
          .catch(() => {
            this.settingsSaveMsg.textContent = '書き出し完了';
          });
      } else {
        this.settingsSaveMsg.textContent = '書き出し完了';
      }
    });
    this.settingsImportBtn.addEventListener('click', () => {
      this.callbacks.onUiHoverOrClick();
      const raw = this.settingsSaveArea.value.trim();
      const ok = raw.length > 0 && this.callbacks.onImportSave(raw);
      if (ok) {
        this.settingsSaveMsg.style.color = '#059669';
        this.settingsSaveMsg.textContent = '復元しました！';
      } else {
        this.settingsSaveMsg.style.color = '#dc2626';
        this.settingsSaveMsg.textContent = 'データ形式が不正です';
      }
    });
    this.settingsResetInitBtn.addEventListener('click', () => {
      this.callbacks.onUiHoverOrClick();
      this.settingsResetInitBtn.classList.add('is-hidden');
      this.settingsResetConfirmBox.classList.remove('is-hidden');
    });
    this.settingsResetCancelBtn.addEventListener('click', () => {
      this.callbacks.onUiHoverOrClick();
      this.settingsResetConfirmBox.classList.add('is-hidden');
      this.settingsResetInitBtn.classList.remove('is-hidden');
    });
    this.settingsResetDoBtn.addEventListener('click', () => {
      this.callbacks.onUiHoverOrClick();
      this.settingsResetConfirmBox.classList.add('is-hidden');
      this.settingsResetInitBtn.classList.remove('is-hidden');
      this.setSettingsOpen(false);
      this.closeDrawer();
      this.callbacks.onResetSave();
    });

    // Global safety listener
    document.addEventListener('keydown', this.handleKeyDown);
  }

  private getSelectedMachine(state: GameState): VendingMachineState {
    return state.machines.find((m) => m.id === state.selectedMachineId) ?? state.machines[0];
  }

  private setText(key: string, el: HTMLElement, value: string): void {
    if (this.cacheMap.get(key) === value) return;
    this.cacheMap.set(key, value);
    el.textContent = value;
  }

  private setHtml(key: string, el: HTMLElement, html: string): void {
    if (this.cacheMap.get(key) === html) return;
    this.cacheMap.set(key, html);
    el.innerHTML = html;
  }

  private setAttr(key: string, el: HTMLElement, prop: 'width' | 'transform' | 'bg', value: string): void {
    if (this.cacheMap.get(key) === value) return;
    this.cacheMap.set(key, value);
    if (prop === 'width') el.style.width = value;
    else if (prop === 'transform') el.style.transform = value;
    else el.style.background = value;
  }

  public render(
    state: GameState,
    viewMode: ViewMode,
    machineMetrics: MachineMetrics,
    globalMetrics: GlobalMetrics,
    anchors: WorldAnchors2D,
    isContinueAvailable: boolean,
  ): void {
    this.lastState = state;
    this.lastMachineMetrics = machineMetrics;
    this.lastGlobalMetrics = globalMetrics;

    const eraDef = ERAS[state.era];
    this.root.style.setProperty('--jh-era-accent', eraDef.accentColor);
    this.root.classList.toggle('is-reduced-motion', state.settings.reducedMotion);

    const isTitle = viewMode === 'title';
    this.titleLayer.classList.toggle('is-layer-hidden', !isTitle);
    this.hudTop.classList.toggle('is-layer-hidden', isTitle);
    this.dockWrap.classList.toggle('is-layer-hidden', isTitle);

    if (isTitle) {
      this.worldPromptsLayer.classList.add('is-hidden');
      this.mapPinsLayer.classList.add('is-hidden');
      this.mapBannerEl.classList.add('is-hidden');
      this.frostVignetteEl.classList.remove('is-active', 'is-super', 'is-ending');
      this.hideAllToastsImmediate();

      this.setText('titleCta', this.titleCtaLabel, isContinueAvailable ? 'つづきから営業' : '営業スタート');
      if (!isContinueAvailable) {
        this.titleNewGameBtn.classList.add('is-hidden');
        this.titleNewConfirmBox.classList.add('is-hidden');
      } else {
        const confirming = !this.titleNewConfirmBox.classList.contains('is-hidden');
        this.titleNewGameBtn.classList.toggle('is-hidden', confirming);
      }
      this.titleBgmBtn.classList.toggle('is-muted', !state.settings.bgmEnabled);
      this.titleBgmBtn.setAttribute('aria-pressed', String(state.settings.bgmEnabled));
      this.titleSeBtn.classList.toggle('is-muted', !state.settings.sfxEnabled);
      this.titleSeBtn.setAttribute('aria-pressed', String(state.settings.sfxEnabled));
      this.setHtml('titleSeIcon', this.titleSeBtn, state.settings.sfxEnabled ? ICON.speakerOn : ICON.speakerOff);
      return;
    }

    const machine = this.getSelectedMachine(state);
    const site = SITE_MAP[machine.siteId];
    const step = getOnboardingStep(state);
    const expansionUnlocked = isExpansionFeatureUnlocked(state);
    const multiUnlocked = isMultiMachineUiUnlocked(state);

    // Flush deferred toasts once onboarding is complete and no overlay is blocking
    if (this.canDisplayToastNow(step)) {
      this.flushNextDeferredToast();
    }

    // Top HUD Left (Cash, Rate, Auto-Fever Active Pill, Era Plate)
    this.setText('cashVal', this.cashValueEl, formatYen(state.cash));
    this.setText('rateVal', this.rateValueEl, formatRateYen(globalMetrics.totalRevenuePerSec));

    const feverActive = state.feverRemainingSec > 0;
    const superFever = Boolean(globalMetrics.superFeverActive && feverActive);
    this.feverPillEl.classList.toggle('is-hidden', !feverActive);
    this.superFeverPillEl.classList.toggle('is-hidden', !superFever);
    this.frostVignetteEl.classList.toggle('is-active', feverActive);
    this.frostVignetteEl.classList.toggle('is-super', superFever);
    this.frostVignetteEl.classList.toggle('is-ending', feverActive && state.feverRemainingSec <= 3.0);
    if (feverActive) {
      const remSec = Math.ceil(state.feverRemainingSec);
      this.setHtml(
        'feverPill',
        this.feverPillEl,
        `<span class="jh-label-full">${superFever ? '超・極冷 ' : '極冷 '}</span>×${globalMetrics.feverMultiplier.toFixed(1)} (${remSec}s)`,
      );
    }

    const showEraPlate = state.era >= 2 || (step === 0 && state.stats.totalSold >= 10);
    this.eraPlateEl.classList.toggle('is-hidden', !showEraPlate);
    this.setText('eraTag', this.eraTagEl, `第${state.era}章`);
    this.setText('eraName', this.eraNameEl, eraDef.name.replace(/^第\d+章\s*/, ''));
    const eraPct = `${Math.max(0, Math.min(100, globalMetrics.eraProgressRatio * 100)).toFixed(1)}%`;
    this.setAttr('eraFill', this.eraFillEl, 'width', eraPct);

    // 2-Step Onboarding Guide Pill (hidden once first upgrade is bought)
    const isMap = viewMode === 'map';
    if (isMap || step === 0) {
      this.guideBtn.classList.add('is-hidden');
    } else {
      this.guideBtn.classList.remove('is-hidden');
      const displayStep = step === 1 ? 1 : 2;
      this.setText('guideStep', this.guideStepEl, `STEP ${displayStep}/2`);
      const guideMsg =
        displayStep === 1
          ? '「ガコンと売る」か自販機をタップして売ろう！'
          : '下の「すぐ買う」で最初のパワーアップを買おう！';
      this.setText('guideText', this.guideTextEl, guideMsg);
    }

    // Top HUD Right
    this.mapBannerEl.classList.toggle('is-hidden', !isMap);
    this.mapToggleBtn.classList.toggle('is-hidden', !multiUnlocked && !isMap);
    this.setHtml(
      'mapToggle',
      this.mapToggleBtn,
      isMap
        ? `${ICON.door}<span class="jh-label-full">自販機に戻る</span><span class="jh-label-short">自販機</span>`
        : `${ICON.map}<span class="jh-label-full">全体マップ</span><span class="jh-label-short">マップ</span>`,
    );

    this.bgmBtn.classList.toggle('is-muted', !state.settings.bgmEnabled);
    this.bgmBtn.setAttribute('aria-pressed', String(state.settings.bgmEnabled));
    this.seBtn.classList.toggle('is-muted', !state.settings.sfxEnabled);
    this.seBtn.setAttribute('aria-pressed', String(state.settings.sfxEnabled));
    this.setHtml('seIcon', this.seBtn, state.settings.sfxEnabled ? ICON.speakerOn : ICON.speakerOff);

    // Diegetic 3D World Prompts (Golden Lucky Can) & Network Map Pins
    const overlayClosed = !this.drawerOpen && !this.settingsOpen && !this.offlineOpen && !this.milestoneOpen;
    const showPrompts = !isMap && overlayClosed;
    this.worldPromptsLayer.classList.toggle('is-hidden', !showPrompts);
    if (showPrompts) {
      this.renderWorldPrompts(state, anchors);
    }

    const showMapPins = isMap && overlayClosed;
    this.mapPinsLayer.classList.toggle('is-hidden', !showMapPins);
    if (showMapPins) {
      this.renderMapPins(anchors.mapPins);
    }

    // Bottom Machine Switcher (hidden until >= 2 machines)
    this.switcherEl.classList.toggle('is-hidden', !multiUnlocked);
    if (multiUnlocked) {
      this.prevMachineBtn.disabled = false;
      this.nextMachineBtn.disabled = false;
      this.setAttr('switchDot', this.switchSiteDot, 'bg', site.signatureColor);
      this.setText('switchName', this.switchNameEl, machine.customName);
      this.setText(
        'switchStats',
        this.switchStatsEl,
        `在庫 ${Math.floor(machine.stock)}/${machineMetrics.maxStock}本 • ${formatRateYen(machineMetrics.revenuePerSec)}`,
      );
    }

    // Full-Width 1-Tap Quick-Buy Strip (no separate fever button)
    const quickCand = globalMetrics.quickBuyCandidate;
    const showQuickBuy = Boolean(!isMap && quickCand && (step === 0 || step >= 2));
    this.quickStripEl.classList.toggle('is-hidden', !showQuickBuy);
    this.quickBuyBtn.classList.toggle('is-hidden', !showQuickBuy);
    if (showQuickBuy && quickCand) {
      this.quickBuyBtn.classList.toggle('is-affordable', quickCand.affordable);
      this.quickBuyBtn.classList.toggle('is-tutorial-pulse', step >= 2 && quickCand.affordable);
      this.setText('quickBuyTitle', this.quickBuyTitleEl, quickCand.label);
      this.setText('quickBuyEffect', this.quickBuyEffectEl, quickCand.effectHint);
      this.setText(
        'quickBuyCta',
        this.quickBuyCtaEl,
        quickCand.affordable ? `すぐ買う ${formatYen(quickCand.cost)}` : formatYen(quickCand.cost),
      );
      this.setAttr('quickBuyFill', this.quickBuyFillEl, 'width', `${Math.max(0, Math.min(100, quickCand.progressRatio * 100)).toFixed(1)}%`);
    }

    // Main Hero Button: ガコンと売る (auto-flips to glowing cyan 満タン補充！ when stock < 1)
    const stockFloor = Math.floor(machine.stock);
    const maxComboBonus = getMaxComboBonus(state);
    const comboMult = 1 + Math.min(maxComboBonus, Math.max(0, state.vendComboCount - 1) * 0.08);
    const vendBatch = Math.max(1, Math.min(Math.max(1, stockFloor), Math.max(1, Math.ceil(machineMetrics.salesPerSec * 0.35))));
    const vendEarnEst = Math.round(vendBatch * machineMetrics.avgPrice * comboMult);
    const isRefillMode = stockFloor < 1;
    this.vendBtn.classList.toggle('is-refill-mode', isRefillMode);
    this.vendBtn.classList.toggle('jh-btn--cyan', isRefillMode);
    this.vendBtn.classList.toggle('jh-btn--crimson', !isRefillMode);
    this.vendBtn.classList.toggle('is-fever-active', feverActive);
    if (isRefillMode) {
      this.setText('vendTitle', this.vendTitleEl, '満タン補充！（無料）');
      this.vendComboEl.classList.add('is-hidden');
      this.setHtml(
        'vendSub',
        this.vendSubEl,
        `<span class="jh-label-full">タップで${machineMetrics.maxStock}本一気に補充！</span><span class="jh-label-short">${machineMetrics.maxStock}本一気に補充</span>`,
      );
      this.vendBtn.classList.toggle('is-ready-pulse', true);
    } else {
      this.setText('vendTitle', this.vendTitleEl, 'ガコンと売る');
      const showCombo = state.vendComboCount >= 2;
      this.vendComboEl.classList.toggle('is-hidden', !showCombo);
      if (showCombo) {
        this.setText('vendCombo', this.vendComboEl, `×${formatMultiplier(comboMult, 1)}`);
      }
      this.setHtml(
        'vendSub',
        this.vendSubEl,
        `<span class="jh-label-full">+${formatYen(vendEarnEst)} • 在庫 ${stockFloor}/${machineMetrics.maxStock}本</span><span class="jh-label-short">+${formatYen(vendEarnEst)} • ${stockFloor}/${machineMetrics.maxStock}</span>`,
      );
      this.vendBtn.classList.toggle('is-ready-pulse', false);
    }
    this.vendBtn.classList.toggle('is-tutorial-pulse', step === 1);

    // Embedded 3px auto-fever anticipation spark bar
    const sparkPct = feverActive
      ? Math.max(0, Math.min(100, (state.feverRemainingSec / 18) * 100))
      : Math.max(0, Math.min(100, state.feverCharge));
    this.setAttr('vendFeverFill', this.vendFeverFillEl, 'width', `${sparkPct.toFixed(1)}%`);

    this.setHtml(
      'drawerSub',
      this.drawerSubEl,
      expansionUnlocked
        ? '<span class="jh-label-full">強化・拠点・記録</span><span class="jh-label-short">強化・拠点</span>'
        : '<span class="jh-label-full">パワーアップ</span><span class="jh-label-short">強化</span>',
    );
    this.drawerToggleBtn.classList.toggle('is-tutorial-pulse', step >= 2 && !quickCand?.affordable);
    this.tabButtons.expansion?.classList.toggle('is-hidden', !expansionUnlocked);

    // Throttled upgrade notification pip check (4 Hz)
    const now = performance.now();
    if (now - this.lastPipCheckAt > 250) {
      this.lastPipCheckAt = now;
      const anyAfford = hasAnyAffordableAction(state, machine);
      if (anyAfford !== this.lastPipState) {
        this.lastPipState = anyAfford;
        this.drawerPipEl.classList.toggle('is-hidden', !anyAfford);
      }
    }

    // Drawer live refresh if open
    if (this.drawerOpen) {
      this.setText('drawerCash', this.drawerCashEl, formatYen(state.cash));
      this.setText('drawerRate', this.drawerRateEl, formatRateYen(globalMetrics.totalRevenuePerSec));
      this.refreshDrawerBodyIfOpen();
    }

    // Settings Modal live state sync if open
    if (this.settingsOpen) {
      this.syncSettingsControls(state.settings);
    }

    // Milestone Modal live stats refresh if open
    if (this.milestoneOpen) {
      this.refreshMilestoneStats(state);
    }
  }

  private renderWorldPrompts(state: GameState, anchors: WorldAnchors2D): void {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const isNarrow = vw <= 680;
    const isLandscapeShort = vh <= 460 && vw > vh;
    const minY = isNarrow ? 128 : isLandscapeShort ? 72 : 110;
    const maxY = Math.max(minY, vh - (isNarrow ? 218 : isLandscapeShort ? 96 : 168));

    const clampPos = (pt: { x: number; y: number }, btn: HTMLElement, minMarginX: number) => {
      const measuredHalf = Math.ceil((btn.offsetWidth || 0) / 2) + 12;
      const mx = Math.min(Math.max(minMarginX, measuredHalf), Math.floor(vw * 0.48));
      const maxX = Math.max(mx, vw - mx);
      return {
        x: Math.round(Math.max(mx, Math.min(maxX, pt.x))),
        y: Math.round(Math.max(minY, Math.min(maxY, pt.y))),
      };
    };

    // Golden Lucky Can prompt only
    const showGolden = Boolean(anchors.golden?.visible && state.goldenCan.active);
    this.goldenPromptBtn.classList.toggle('is-hidden', !showGolden);
    if (showGolden && anchors.golden) {
      this.setText(
        'goldenPromptText',
        this.goldenPromptText,
        isNarrow
          ? `黄金缶！(${Math.ceil(state.goldenCan.remainingSec)}s)`
          : `ラッキー黄金缶！タップ (${Math.ceil(state.goldenCan.remainingSec)}s)`,
      );
      const p = clampPos(anchors.golden, this.goldenPromptBtn, isNarrow ? 96 : 104);
      const goldenY = Math.max(minY, p.y - 12);
      this.setAttr('goldenPromptPos', this.goldenPromptBtn, 'transform', `translate3d(${p.x}px, ${goldenY}px, 0) translate(-50%, -100%)`);
    }
  }

  private renderMapPins(pins?: WorldAnchors2D['mapPins']): void {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const isNarrow = vw <= 680;
    const marginX = isNarrow ? 54 : 68;
    const minX = Math.min(marginX, Math.floor(vw * 0.45));
    const maxX = Math.max(minX, vw - minX);
    const minY = isNarrow ? 196 : 114;
    const maxY = Math.max(minY, vh - (isNarrow ? 148 : 144));

    const pinBySite = new Map((pins ?? []).map((p) => [p.siteId, p]));

    for (const site of SITES) {
      const btn = this.mapPinButtons.get(site.id);
      if (!btn) continue;
      const pin = pinBySite.get(site.id);
      if (!pin || !pin.visible) {
        btn.classList.add('is-hidden');
        continue;
      }

      btn.classList.remove('is-hidden');
      btn.dataset.unlocked = pin.unlocked ? '1' : '0';
      btn.classList.toggle('is-selected', pin.selected);
      btn.classList.toggle('is-unlocked', pin.unlocked && !pin.selected);
      btn.classList.toggle('is-locked', !pin.unlocked);
      btn.classList.toggle('is-affordable', !pin.unlocked && pin.affordable);

      const x = Math.round(Math.max(minX, Math.min(maxX, pin.x)));
      const y = Math.round(Math.max(minY, Math.min(maxY, pin.y)));
      this.setAttr(`mapPinPos:${site.id}`, btn, 'transform', `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`);

      const labelEl = btn.querySelector<HTMLSpanElement>('[data-role="pin-label"]');
      if (labelEl) {
        this.setText(`mapPinTxt:${site.id}`, labelEl, pin.name);
      }
    }
  }

  public showOfflineReport(report: OfflineReport): void {
    this.offlineDurationEl.textContent = formatDuration(report.elapsedSec);
    this.offlineBottlesEl.textContent = formatCount(report.soldBottles);
    this.offlineCashEl.textContent = `+${formatYen(report.earnedCash)}`;
    this.offlineNoteEl.textContent = report.automationNote;
    this.setOfflineOpen(true);
  }

  public triggerSceneFade(durationMs = 180): void {
    if (this.lastState?.settings.reducedMotion) return;
    if (this.sceneFadeTimer !== null) {
      window.clearTimeout(this.sceneFadeTimer);
      this.sceneFadeTimer = null;
    }
    this.sceneFadeEl.classList.add('is-active');
    this.sceneFadeTimer = window.setTimeout(() => {
      this.sceneFadeEl.classList.remove('is-active');
      this.sceneFadeTimer = null;
    }, Math.max(80, durationMs));
  }

  private canDisplayToastNow(stepOverride?: number): boolean {
    if (this.drawerOpen || this.settingsOpen || this.offlineOpen || this.milestoneOpen) {
      return false;
    }
    const step = stepOverride ?? (this.lastState ? getOnboardingStep(this.lastState) : 1);
    return step === 0;
  }

  private isAnyToastVisible(): boolean {
    return !this.unlockToastEl.classList.contains('is-hidden');
  }

  private hideAllToastsImmediate(): void {
    if (this.unlockToastTimeoutId !== null) {
      window.clearTimeout(this.unlockToastTimeoutId);
      this.unlockToastTimeoutId = null;
    }
    this.unlockToastEl.classList.remove('is-visible');
    this.unlockToastEl.classList.add('is-hidden');
  }

  private flushNextDeferredToast(): void {
    if (!this.canDisplayToastNow() || this.isAnyToastVisible()) return;
    if (this.pendingUnlockQueue.length > 0) {
      const nextUnlock = this.pendingUnlockQueue.shift()!;
      this.displayUnlockBannerNow(nextUnlock);
    }
  }

  private setOfflineOpen(open: boolean): void {
    this.offlineOpen = open;
    this.offlineModal.classList.toggle('is-hidden', !open);
    if (open) {
      this.hideAllToastsImmediate();
    }
  }

  public showUnlockBanner(text: string): void {
    if (!this.canDisplayToastNow()) {
      if (this.pendingUnlockQueue.length < 3) {
        this.pendingUnlockQueue.push(text);
      }
      return;
    }
    this.displayUnlockBannerNow(text);
  }

  private displayUnlockBannerNow(text: string): void {
    this.unlockToastEl.innerHTML = `${ICON.sparkle}<span>${escapeHtml(text)}</span>`;
    this.unlockToastEl.classList.remove('is-hidden');
    requestAnimationFrame(() => {
      this.unlockToastEl.classList.add('is-visible');
    });
    if (this.unlockToastTimeoutId !== null) {
      window.clearTimeout(this.unlockToastTimeoutId);
    }
    this.unlockToastTimeoutId = window.setTimeout(() => {
      this.unlockToastEl.classList.remove('is-visible');
      this.unlockToastTimeoutId = null;
      window.setTimeout(() => {
        if (!this.unlockToastEl.classList.contains('is-visible')) {
          this.unlockToastEl.classList.add('is-hidden');
          this.flushNextDeferredToast();
        }
      }, 220);
    }, 3600);
  }

  public showFloatingCallout(text: string, x: number, y: number, tone: 'yen' | 'cool' | 'gold' | 'era'): void {
    // Cap active floating nodes to keep DOM lean during hyper-speed late-game
    while (this.calloutLayer.childElementCount >= 12) {
      this.calloutLayer.firstElementChild?.remove();
    }
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const clampedX = Math.max(44, Math.min(vw - 44, x));
    const clampedY = Math.max(56, Math.min(vh - 70, y));

    const el = document.createElement('div');
    el.className = `jh-callout jh-callout--${tone} jh-num`;
    el.textContent = text;
    el.style.left = `${clampedX}px`;
    el.style.top = `${clampedY}px`;
    this.calloutLayer.appendChild(el);

    const dur = this.lastState?.settings.reducedMotion ? 400 : 960;
    const tid = window.setTimeout(() => {
      this.calloutTimeouts.delete(tid);
      el.remove();
    }, dur);
    this.calloutTimeouts.add(tid);
  }

  public openDrawer(tab?: DrawerTabId): void {
    if (tab) {
      this.activeTab = tab === 'automation' ? 'machine' : tab;
    }
    this.drawerOpen = true;
    this.hideAllToastsImmediate();
    this.worldPromptsLayer.classList.add('is-hidden');
    this.mapPinsLayer.classList.add('is-hidden');
    this.drawerScrim.classList.remove('is-hidden');
    requestAnimationFrame(() => {
      this.drawerScrim.classList.add('is-open');
      this.drawerEl.classList.add('is-open');
    });

    const expUnlocked = this.lastState ? isExpansionFeatureUnlocked(this.lastState) : false;
    this.tabButtons.expansion?.classList.toggle('is-hidden', !expUnlocked);

    (['machine', 'expansion', 'archive'] as DrawerTabId[]).forEach((t) => {
      const btn = this.tabButtons[t];
      if (!btn) return;
      const isAct = t === this.activeTab;
      btn.classList.toggle('is-active', isAct);
      btn.setAttribute('aria-selected', String(isAct));
    });

    if (this.lastState && this.lastGlobalMetrics) {
      this.setText('drawerCash', this.drawerCashEl, formatYen(this.lastState.cash));
      this.setText('drawerRate', this.drawerRateEl, formatRateYen(this.lastGlobalMetrics.totalRevenuePerSec));
    }

    this.lastDrawerSignature = '';
    this.refreshDrawerBodyIfOpen();
  }

  public closeDrawer(): void {
    if (!this.drawerOpen) return;
    this.drawerOpen = false;
    this.drawerEl.classList.remove('is-open');
    this.drawerScrim.classList.remove('is-open');
    window.setTimeout(() => {
      if (!this.drawerOpen) {
        this.drawerScrim.classList.add('is-hidden');
        this.flushNextDeferredToast();
      }
    }, 240);
  }

  public isDrawerOpen(): boolean {
    return this.drawerOpen;
  }

  private refreshMilestoneStats(state: GameState): void {
    this.setHtml(
      'mileStats',
      this.milestoneStatsEl,
      `
        <div class="jh-stat-cell">
          <div class="jh-stat-label">累計売上</div>
          <div class="jh-stat-val jh-num">${formatYen(state.stats.totalRevenue)}</div>
        </div>
        <div class="jh-stat-cell">
          <div class="jh-stat-label">累計販売</div>
          <div class="jh-stat-val jh-num">${formatCount(state.stats.totalSold)}</div>
        </div>
        <div class="jh-stat-cell">
          <div class="jh-stat-label">展開拠点</div>
          <div class="jh-stat-val jh-num">${state.machines.length} / ${SITES.length}</div>
        </div>
      `,
    );
  }

  public setMilestoneModalOpen(open: boolean): void {
    this.milestoneOpen = open;
    this.milestoneModal.classList.toggle('is-hidden', !open);
    if (this.milestoneGuardTimer !== null) {
      window.clearTimeout(this.milestoneGuardTimer);
      this.milestoneGuardTimer = null;
    }
    if (open) {
      this.hideAllToastsImmediate();
      this.worldPromptsLayer.classList.add('is-hidden');
      this.mapPinsLayer.classList.add('is-hidden');
      if (this.lastState) {
        this.refreshMilestoneStats(this.lastState);
      }
      // 500ms misclick guard on celebration dismiss button
      this.milestoneContinueBtn.disabled = true;
      this.milestoneGuardTimer = window.setTimeout(() => {
        this.milestoneContinueBtn.disabled = false;
        this.milestoneGuardTimer = null;
      }, 500);
      if (!this.milestoneVideoFailed) {
        this.milestoneVideo.play().catch(() => {
          // Autoplay blocked or file unavailable; keep frame safe
        });
      }
    } else {
      this.milestoneContinueBtn.disabled = false;
      this.milestoneVideo.pause();
    }
  }

  private setSettingsOpen(open: boolean): void {
    this.settingsOpen = open;
    this.settingsModal.classList.toggle('is-hidden', !open);
    if (open) {
      this.hideAllToastsImmediate();
    }
    if (open && this.lastState) {
      this.settingsSaveMsg.textContent = '';
      this.settingsResetConfirmBox.classList.add('is-hidden');
      this.settingsResetInitBtn.classList.remove('is-hidden');
      this.syncSettingsControls(this.lastState.settings);
    }
  }

  private syncSettingsControls(settings: GameSettings): void {
    this.settingsBgmToggle.textContent = settings.bgmEnabled ? 'ON' : 'OFF';
    this.settingsBgmToggle.classList.toggle('jh-btn--crimson', settings.bgmEnabled);
    if (document.activeElement !== this.settingsBgmSlider) {
      this.settingsBgmSlider.value = String(settings.bgmVolume);
    }
    this.settingsSeToggle.textContent = settings.sfxEnabled ? 'ON' : 'OFF';
    this.settingsSeToggle.classList.toggle('jh-btn--crimson', settings.sfxEnabled);
    if (document.activeElement !== this.settingsSeSlider) {
      this.settingsSeSlider.value = String(settings.sfxVolume);
    }
    this.settingsMotionToggle.textContent = settings.reducedMotion ? 'ON' : 'OFF';
    this.settingsMotionToggle.classList.toggle('jh-btn--cyan', settings.reducedMotion);
  }

  private buildDrawerSignature(state: GameState, machine: VendingMachineState): string {
    if (this.activeTab === 'machine') {
      const modMask = MACHINE_MODS.map(
        (m) =>
          `${machine.mods[m.id] ? 1 : 0}${isModUnlocked(state, m.id) && state.cash >= getModCost(machine, m.id) ? 1 : 0}`,
      ).join('');
      const chassisMask = CHASSIS_ORDER.map((t) => {
        const d = CHASSIS_DEFS[t];
        const cost = getChassisUpgradeCost(machine, t);
        return `${isChassisUnlockedInTech(state, t) ? 1 : 0}${state.era >= d.requiredEra && state.cash >= cost ? 1 : 0}`;
      }).join('');
      const upgMask = GLOBAL_UPGRADES.map((u) => {
        const lvl = state.globalUpgrades[u.id] ?? 0;
        const cost = getGlobalUpgradeCost(u.id, lvl);
        return `${lvl}:${state.cash >= cost ? 1 : 0}`;
      }).join(',');
      return `u|${machine.id}|${machine.chassisTier}|${state.era}|${this.boughtDetailsOpen ? 1 : 0}|${modMask}|${chassisMask}|${upgMask}`;
    }

    if (this.activeTab === 'expansion') {
      const siteMask = SITES.map((s) => {
        const owned = state.machines.find((m) => m.siteId === s.id);
        return `${owned ? owned.id : '0'}:${state.cash >= s.unlockCost ? 1 : 0}`;
      }).join(',');
      return `e|${state.selectedMachineId}|${state.era}|${siteMask}`;
    }

    return `r|${state.machines.map((m) => `${m.id}:${m.chassisTier}`).join(',')}|${state.selectedMachineId}|${state.unlockedDrinkIds.length}|${state.claimedMilestoneIds.length}|${state.era}`;
  }

  private refreshDrawerBodyIfOpen(): void {
    if (!this.drawerOpen || !this.lastState || !this.lastMachineMetrics || !this.lastGlobalMetrics) return;
    const state = this.lastState;
    const machine = this.getSelectedMachine(state);
    const sig = this.buildDrawerSignature(state, machine);

    if (sig !== this.lastDrawerSignature) {
      const tabChanged = this.lastRenderedTab !== this.activeTab;
      this.lastRenderedTab = this.activeTab;
      this.lastDrawerSignature = sig;
      if (this.activeTab === 'expansion') {
        this.renderExpansionTab(state);
      } else if (this.activeTab === 'archive') {
        this.renderArchiveTab(state, this.lastGlobalMetrics);
      } else {
        this.renderMachineTab(state, machine, this.lastMachineMetrics);
      }
      if (tabChanged) {
        this.drawerBody.scrollTop = 0;
      } else {
        this.drawerBody.scrollTop = Math.min(this.drawerBody.scrollTop, this.drawerBody.scrollHeight);
      }
    } else {
      // Lightweight live patching without DOM replacement
      this.patchDrawerLiveNumbers(state, machine, this.lastMachineMetrics, this.lastGlobalMetrics);
    }
  }

  private patchDrawerLiveNumbers(
    state: GameState,
    machine: VendingMachineState,
    machineMetrics: MachineMetrics,
    globalMetrics: GlobalMetrics,
  ): void {
    if (this.activeTab === 'machine') {
      const elStock = this.drawerBody.querySelector<HTMLElement>('[data-live="m-stock"]');
      const elPace = this.drawerBody.querySelector<HTMLElement>('[data-live="m-pace"]');
      if (elStock) elStock.textContent = `${Math.floor(machine.stock)} / ${machineMetrics.maxStock}本`;
      if (elPace) elPace.textContent = formatRateYen(machineMetrics.revenuePerSec);
    } else if (this.activeTab === 'expansion') {
      for (const m of state.machines) {
        const el = this.drawerBody.querySelector<HTMLElement>(`[data-site-live="${m.siteId}"]`);
        if (el) {
          const mm = computeMachineMetrics(state, m);
          el.textContent = `在庫 ${Math.floor(m.stock)}/${mm.maxStock}本 • 売上 ${formatRateYen(mm.revenuePerSec)}`;
        }
      }
    } else if (this.activeTab === 'archive') {
      const elGoalRev = this.drawerBody.querySelector<HTMLElement>('[data-live="a-rev"]');
      const elGoalBar = this.drawerBody.querySelector<HTMLElement>('[data-live="a-bar"]');
      const elSold = this.drawerBody.querySelector<HTMLElement>('[data-live="a-sold"]');
      const elPeak = this.drawerBody.querySelector<HTMLElement>('[data-live="a-peak"]');
      const elTime = this.drawerBody.querySelector<HTMLElement>('[data-live="a-time"]');
      if (elGoalRev) {
        elGoalRev.textContent =
          state.era >= 2
            ? `${formatYen(state.stats.totalRevenue)} / ${formatYen(GRAND_GOAL_REVENUE, 0)}`
            : formatYen(state.stats.totalRevenue);
      }
      if (elGoalBar) elGoalBar.style.width = `${Math.min(100, globalMetrics.grandGoalProgressRatio * 100).toFixed(2)}%`;
      if (elSold) {
        elSold.textContent =
          state.era >= 2
            ? `${formatCount(state.stats.totalSold)} / ${formatCount(GRAND_GOAL_BOTTLES)}`
            : formatCount(state.stats.totalSold);
      }
      if (elPeak) elPeak.textContent = formatRateYen(state.stats.peakRevenuePerSec);
      if (elTime) elTime.textContent = formatDuration(state.stats.playTimeSec);
    }
  }

  private renderMachineTab(state: GameState, machine: VendingMachineState, metrics: MachineMetrics): void {
    const currentChassisIdx = CHASSIS_ORDER.indexOf(machine.chassisTier);
    const boughtRows: Array<{ title: string; badge: string }> = [
      { title: CHASSIS_DEFS[machine.chassisTier].name, badge: '現在の本体' },
    ];

    // Unified Upgrade List: Chassis + Visual Mods + Global Upgrades sorted cleanly by cost
    const unifiedEntries: Array<{ cost: number; html: string }> = [];

    const nextTier = CHASSIS_ORDER[currentChassisIdx + 1];
    if (nextTier) {
      const nextDef = CHASSIS_DEFS[nextTier];
      if (isChassisUnlockedInTech(state, nextTier) && state.era >= nextDef.requiredEra) {
        const cost = getChassisUpgradeCost(machine, nextTier);
        const canAfford = state.cash >= cost;
        const effectText = `売れる速さ ×${nextDef.rateMultiplier} • 入る本数 +${nextDef.capacityBonus}本`;
        unifiedEntries.push({
          cost,
          html: `
            <div class="jh-item-card">
              <div>
                <div class="jh-item-head">
                  <span class="jh-item-title">${ICON.crown}<span>本体を「${escapeHtml(nextDef.name)}」へ進化</span></span>
                  <span class="jh-badge jh-badge--era">筐体進化</span>
                </div>
                <div style="margin-top:5px;">
                  <span class="jh-badge" style="background:#0f766e;">${escapeHtml(effectText)}</span>
                </div>
                <div class="jh-item-desc" style="margin-top:5px;">${escapeHtml(nextDef.description)}</div>
              </div>
              <div style="display:flex;justify-content:flex-end;">
                <button type="button" class="jh-btn ${canAfford ? 'jh-btn--crimson' : ''}" ${canAfford ? '' : 'disabled'} data-action="upgrade-chassis" data-tier="${nextTier}">
                  進化する <span class="jh-num">${formatYen(cost)}</span>
                </button>
              </div>
            </div>
          `,
        });
      }
    }

    for (const mod of MACHINE_MODS) {
      if (machine.mods[mod.id]) {
        boughtRows.push({ title: mod.name, badge: '装着済み' });
        continue;
      }
      if (!isModUnlocked(state, mod.id)) continue;
      const modCost = getModCost(machine, mod.id);
      const canAfford = state.cash >= modCost;
      const iconSvg = ICON[getModIcon(mod.id)];
      const effectParts = [`売れる速さ ×${mod.rateMultiplier}`];
      if (mod.capacityBonus > 0) effectParts.push(`入る本数 +${mod.capacityBonus}本`);
      if (mod.id === 'icReader') effectParts.push('値段 +25%');

      unifiedEntries.push({
        cost: modCost,
        html: `
          <div class="jh-item-card">
            <div>
              <div class="jh-item-head">
                <span class="jh-item-title">${iconSvg}<span>${escapeHtml(mod.name)}</span></span>
                <span class="jh-badge jh-badge--warn">見た目改造</span>
              </div>
              <div style="margin-top:5px;">
                <span class="jh-badge" style="background:#0f766e;">${escapeHtml(effectParts.join(' • '))}</span>
              </div>
              <div class="jh-item-desc" style="margin-top:5px;">${escapeHtml(mod.description)}</div>
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="button" class="jh-btn ${canAfford ? 'jh-btn--gold' : ''}" ${canAfford ? '' : 'disabled'} data-action="buy-mod" data-mod="${mod.id}">
                強化する <span class="jh-num">${formatYen(modCost)}</span>
              </button>
            </div>
          </div>
        `,
      });
    }

    for (const u of GLOBAL_UPGRADES) {
      const level = state.globalUpgrades[u.id] ?? 0;
      if (level >= u.maxLevel) {
        boughtRows.push({ title: u.name, badge: u.maxLevel > 1 ? `Lv.${level} MAX` : '取得済み' });
        continue;
      }
      if (u.era > state.era) continue;
      if (u.requiresUpgrade && (state.globalUpgrades[u.requiresUpgrade] ?? 0) < 1) continue;

      const cost = getGlobalUpgradeCost(u.id, level);
      const canAfford = state.cash >= cost;
      const levelBadge = u.maxLevel > 1 ? `<span class="jh-badge jh-num">Lv.${level}/${u.maxLevel}</span>` : '';

      unifiedEntries.push({
        cost,
        html: `
          <div class="jh-item-card">
            <div>
              <div class="jh-item-head">
                <span class="jh-item-title">${getUpgradeIcon(u)}<span>${escapeHtml(u.name)}</span></span>
                ${levelBadge}
              </div>
              <div style="margin-top:5px;">
                <span class="jh-badge" style="background:#0f766e;">${escapeHtml(u.effectLabel)}</span>
              </div>
              <div class="jh-item-desc" style="margin-top:5px;">${escapeHtml(u.description)}</div>
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="button" class="jh-btn ${canAfford ? 'jh-btn--crimson' : ''}" ${canAfford ? '' : 'disabled'} data-action="buy-upgrade" data-upgrade="${u.id}">
                強化する <span class="jh-num">${formatYen(cost)}</span>
              </button>
            </div>
          </div>
        `,
      });
    }

    unifiedEntries.sort((a, b) => a.cost - b.cost);

    const boughtHtml =
      boughtRows.length > 0
        ? `
      <details class="jh-bought-details" ${this.boughtDetailsOpen ? 'open' : ''}>
        <summary>導入済みの強化（${boughtRows.length}件）</summary>
        <div class="jh-bought-list">
          ${boughtRows
            .map(
              (r) => `
            <div class="jh-bought-row">
              <span>${escapeHtml(r.title)}</span>
              <span class="jh-badge jh-badge--ok">${escapeHtml(r.badge)}</span>
            </div>
          `,
            )
            .join('')}
        </div>
      </details>
    `
        : '';

    this.drawerBody.innerHTML = `
      <div class="jh-card">
        <div class="jh-stat-strip jh-stat-strip--2">
          <div class="jh-stat-cell">
            <div class="jh-stat-label">入っている缶</div>
            <div class="jh-stat-val jh-num" data-live="m-stock">${Math.floor(machine.stock)} / ${metrics.maxStock}本</div>
            ${metrics.autoRestockPerSec > 0 ? `<div style="font-size:10px;font-weight:800;color:#059669;">自動補充 +${metrics.autoRestockPerSec.toFixed(1)}本/秒</div>` : ''}
          </div>
          <div class="jh-stat-cell">
            <div class="jh-stat-label">1秒の売上目安</div>
            <div class="jh-stat-val jh-num" data-live="m-pace">${formatRateYen(metrics.revenuePerSec)}</div>
            <div style="font-size:10px;font-weight:800;color:#0369a1;">新ドリンクは自動で棚に追加</div>
          </div>
        </div>
      </div>

      ${
        unifiedEntries.length > 0
          ? `
        <div>
          <div class="jh-section-title"><span>${ICON.wrench} 強化リスト（安い順）</span></div>
          <div class="jh-list-grid">${unifiedEntries.map((e) => e.html).join('')}</div>
        </div>
      `
          : `
        <div class="jh-card" style="text-align:center;color:#475569;font-size:12.5px;font-weight:800;">
          この章の強化はすべて完了しました！売上を伸ばして次の章へ進みましょう。
        </div>
      `
      }

      ${boughtHtml}
    `;

    const detailsEl = this.drawerBody.querySelector<HTMLDetailsElement>('.jh-bought-details');
    detailsEl?.addEventListener('toggle', () => {
      this.boughtDetailsOpen = detailsEl.open;
    });
  }

  private renderExpansionTab(state: GameState): void {
    const ownedSites = new Set(state.machines.map((m) => m.siteId));
    const ownedCards = SITES.filter((site) => ownedSites.has(site.id))
      .map((site) => {
        const ownedMachine = state.machines.find((m) => m.siteId === site.id)!;
        const isSelected = ownedMachine.id === state.selectedMachineId;
        const mMetrics = computeMachineMetrics(state, ownedMachine);
        return `
          <div class="jh-item-card ${isSelected ? 'is-active-machine' : 'is-owned'}">
            <div>
              <div class="jh-item-head">
                <span class="jh-item-title">
                  <span class="jh-site-dot" style="background:${site.signatureColor};border-color:#0f172a;"></span>
                  <span>${site.order}台目：${escapeHtml(site.name)}</span>
                </span>
                <span class="jh-badge ${isSelected ? 'jh-badge--warn' : 'jh-badge--ok'}">${isSelected ? 'いま操作中' : '営業中'}</span>
              </div>
              <div style="font-size:12px;font-weight:900;margin-top:4px;">${escapeHtml(ownedMachine.customName)}（${escapeHtml(CHASSIS_DEFS[ownedMachine.chassisTier].name)}）</div>
              <div class="jh-item-desc" style="margin-top:3px;">${escapeHtml(site.subtitle)} • 売れやすさ ×${formatMultiplier(site.trafficMultiplier, 1)}</div>
              <div class="jh-num" style="margin-top:5px;font-size:11px;font-weight:900;color:#0369a1;" data-site-live="${site.id}">
                在庫 ${Math.floor(ownedMachine.stock)}/${mMetrics.maxStock}本 • 売上 ${formatRateYen(mMetrics.revenuePerSec)}
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="button" class="jh-btn jh-btn--cyan" data-action="visit-site" data-site="${site.id}">
                ${ICON.door}<span>${isSelected ? 'ここを表示中' : '見に行く'}</span>
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    const unownedSites = SITES.filter((site) => !ownedSites.has(site.id));
    const nextSite = unownedSites[0];
    const remainingHidden = Math.max(0, unownedSites.length - 1);

    let nextSiteHtml = '';
    if (nextSite) {
      const canAfford = state.cash >= nextSite.unlockCost;
      nextSiteHtml = `
        <div class="jh-item-card">
          <div>
            <div class="jh-item-head">
              <span class="jh-item-title">
                <span class="jh-site-dot" style="background:${nextSite.signatureColor};border-color:#0f172a;"></span>
                <span>次の候補：${nextSite.order}台目「${escapeHtml(nextSite.name)}」</span>
              </span>
              <span class="jh-badge jh-badge--era">NEW</span>
            </div>
            <div class="jh-item-desc" style="margin-top:4px;">${escapeHtml(nextSite.subtitle)}</div>
            <div style="margin-top:5px;font-size:11px;font-weight:800;color:#475569;">
              売れやすさ <strong class="jh-num">×${formatMultiplier(nextSite.trafficMultiplier, 1)}</strong> • 常連さん: ${escapeHtml(nextSite.regularNpc.name)}
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="jh-btn ${canAfford ? 'jh-btn--crimson' : ''}" ${canAfford ? '' : 'disabled'} data-action="unlock-site" data-site="${nextSite.id}">
              ここに出店する <span class="jh-num">${formatYen(nextSite.unlockCost)}</span>
            </button>
          </div>
        </div>
      `;
    }

    const mysteryHtml =
      remainingHidden > 0
        ? `
        <div class="jh-card" style="background:#e2e8f0;border-style:dashed;color:#475569;">
          <div style="font-size:12px;font-weight:900;">${ICON.lock} さらに先のエリア（あと${remainingHidden}箇所）</div>
          <div class="jh-item-desc" style="margin-top:3px;">今のお店を増やすと、次の新しい出店場所が見えてきます！</div>
        </div>
      `
        : '';

    this.drawerBody.innerHTML = `
      <div>
        <div class="jh-section-title"><span>${ICON.map} 営業中のお店（${state.machines.length}台）</span></div>
        <div class="jh-list-grid">${ownedCards}</div>
      </div>
      ${
        nextSiteHtml
          ? `<div><div class="jh-section-title"><span>${ICON.sparkle} 新しいお店を出す</span></div><div class="jh-list-grid">${nextSiteHtml}</div></div>`
          : ''
      }
      ${mysteryHtml}
    `;
  }

  private renderArchiveTab(state: GameState, globalMetrics: GlobalMetrics): void {
    const goalPct = Math.min(100, globalMetrics.grandGoalProgressRatio * 100).toFixed(2);

    const summaryCardHtml =
      state.era >= 2
        ? `
      <div class="jh-card">
        <div class="jh-section-title" style="margin-top:0;">
          <span>${ICON.trophy} 大目標：累計売上 ${formatYen(GRAND_GOAL_REVENUE, 0)}${state.era >= 5 ? '（宇宙の自販機帝国）' : ''}</span>
          <span class="jh-num" data-live="a-rev">${formatYen(state.stats.totalRevenue)} / ${formatYen(GRAND_GOAL_REVENUE, 0)}</span>
        </div>
        <div class="jh-era-meter" style="height:10px;background:#cbd5e1;">
          <div class="jh-era-meter-fill" data-live="a-bar" style="width:${goalPct}%;"></div>
        </div>
        <div class="jh-stat-strip jh-stat-strip--3">
          <div class="jh-stat-cell">
            <div class="jh-stat-label">累計販売</div>
            <div class="jh-stat-val jh-num" data-live="a-sold">${formatCount(state.stats.totalSold)} / ${formatCount(GRAND_GOAL_BOTTLES)}</div>
          </div>
          <div class="jh-stat-cell">
            <div class="jh-stat-label">最高スピード</div>
            <div class="jh-stat-val jh-num" data-live="a-peak">${formatRateYen(state.stats.peakRevenuePerSec)}</div>
          </div>
          <div class="jh-stat-cell">
            <div class="jh-stat-label">プレイ時間</div>
            <div class="jh-stat-val jh-num" data-live="a-time">${formatDuration(state.stats.playTimeSec)}</div>
          </div>
        </div>
      </div>
      `
        : `
      <div class="jh-card">
        <div class="jh-section-title" style="margin-top:0;"><span>${ICON.trophy} これまでの営業記録</span></div>
        <div class="jh-stat-strip jh-stat-strip--3">
          <div class="jh-stat-cell">
            <div class="jh-stat-label">売った本数</div>
            <div class="jh-stat-val jh-num" data-live="a-sold">${formatCount(state.stats.totalSold)}</div>
          </div>
          <div class="jh-stat-cell">
            <div class="jh-stat-label">これまでの売上</div>
            <div class="jh-stat-val jh-num" data-live="a-rev">${formatYen(state.stats.totalRevenue)}</div>
          </div>
          <div class="jh-stat-cell">
            <div class="jh-stat-label">プレイ時間</div>
            <div class="jh-stat-val jh-num" data-live="a-time">${formatDuration(state.stats.playTimeSec)}</div>
          </div>
        </div>
      </div>
      `;

    const claimedSet = new Set(state.claimedMilestoneIds);
    const milestonesHtml = MINI_MILESTONES.map((ms) => {
      const done = claimedSet.has(ms.id);
      return `
        <div class="jh-item-card ${done ? 'is-owned' : ''}" style="${done ? '' : 'opacity:0.82;'}">
          <div class="jh-item-head">
            <span class="jh-item-title">${done ? ICON.trophy : ICON.star}<span>${escapeHtml(ms.title)}</span></span>
            <span class="jh-badge ${done ? 'jh-badge--ok' : ''}">${done ? '達成済み' : `ごほうび ${formatYen(ms.rewardCash)}`}</span>
          </div>
          <div class="jh-item-desc" style="margin-top:3px;">${escapeHtml(ms.description)}</div>
        </div>
      `;
    }).join('');

    const ledgerHtml =
      state.machines.length >= 2
        ? `
      <div>
        <div class="jh-section-title"><span>${ICON.can} 持っている自販機（${state.machines.length}台）</span></div>
        <div class="jh-list-grid">
          ${state.machines
            .map((m) => {
              const site = SITE_MAP[m.siteId];
              const isCurrent = m.id === state.selectedMachineId;
              return `
                <div class="jh-item-card ${isCurrent ? 'is-active-machine' : ''}">
                  <div class="jh-item-head">
                    <span class="jh-item-title">
                      <span class="jh-site-dot" style="background:${site.signatureColor};border-color:#0f172a;"></span>
                      <span>${escapeHtml(m.customName)}</span>
                    </span>
                    <span class="jh-badge">${escapeHtml(CHASSIS_DEFS[m.chassisTier].name)}</span>
                  </div>
                  <div class="jh-num" style="font-size:11.5px;font-weight:800;color:var(--jh-ink-soft);">
                    ${escapeHtml(site.name)} • 販売 ${formatCount(m.lifetimeSold)} • 売上 ${formatYen(m.lifetimeRevenue)}
                  </div>
                  <div style="display:flex;justify-content:flex-end;">
                    <button type="button" class="jh-btn jh-btn--cyan" style="min-height:38px;" data-action="select-machine" data-machine="${m.id}">
                      ${ICON.door}<span>${isCurrent ? '表示中' : '見に行く'}</span>
                    </button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
      `
        : '';

    const encycHtml = DRINKS.map((d) => {
      const unlocked = state.unlockedDrinkIds.includes(d.id);
      const t = getTempLabel(d.temperature);
      return `
        <div class="jh-item-card ${unlocked ? '' : 'is-locked'}" style="${unlocked ? '' : 'opacity:0.72;background:#e2e8f0;'}">
          <div style="display:flex;align-items:center;gap:8px;">
            ${renderDrinkSvg(d.vessel, d.primaryColor, d.accentColor, d.temperature, !unlocked)}
            <div style="min-width:0;">
              <span class="jh-temp-pill ${unlocked ? t.cls : ''}" style="${unlocked ? '' : 'background:#475569;'}">${unlocked ? t.label : '未登場'}</span>
              <div style="font-size:12px;font-weight:900;margin-top:2px;">${unlocked ? escapeHtml(d.name) : '???（ひみつ）'}</div>
              <div class="jh-num" style="font-size:11px;font-weight:800;color:#b45309;">${unlocked ? formatYen(d.basePrice) : '開発待ち'}</div>
            </div>
          </div>
          <div class="jh-item-desc">${unlocked ? escapeHtml(d.tagline) : 'お店を広げていくと自動で追加されます。'}</div>
        </div>
      `;
    }).join('');

    this.drawerBody.innerHTML = `
      ${summaryCardHtml}
      <div>
        <div class="jh-section-title"><span>${ICON.star} ミニ目標・実績（${state.claimedMilestoneIds.length}/${MINI_MILESTONES.length}）</span></div>
        <div class="jh-list-grid">${milestonesHtml}</div>
      </div>
      ${ledgerHtml}
      <div>
        <div class="jh-section-title"><span>${ICON.bottle} ドリンク図鑑（${state.unlockedDrinkIds.length}/${DRINKS.length}種）</span></div>
        <div class="jh-encyc-grid">${encycHtml}</div>
      </div>
    `;
  }

  public dispose(): void {
    if (this.unlockToastTimeoutId !== null) {
      window.clearTimeout(this.unlockToastTimeoutId);
      this.unlockToastTimeoutId = null;
    }
    if (this.sceneFadeTimer !== null) {
      window.clearTimeout(this.sceneFadeTimer);
      this.sceneFadeTimer = null;
    }
    if (this.milestoneGuardTimer !== null) {
      window.clearTimeout(this.milestoneGuardTimer);
      this.milestoneGuardTimer = null;
    }
    this.calloutTimeouts.forEach((tid) => window.clearTimeout(tid));
    this.calloutTimeouts.clear();
    document.removeEventListener('keydown', this.handleKeyDown);
    this.container.innerHTML = '';
  }
}
