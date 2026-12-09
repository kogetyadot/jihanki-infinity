import {
  CHASSIS_ORDER,
  DRINK_MAP,
  DRINKS,
  GLOBAL_UPGRADES,
  MACHINE_MODS,
  SITE_MAP,
} from '../data/catalog';
import {
  ChassisTier,
  DrinkId,
  EraId,
  GameSettings,
  GameState,
  GameStats,
  GlobalUpgradeId,
  GoldenCanState,
  MachineModId,
  OfflineReport,
  SiteId,
  VendingMachineState,
} from '../types/game';
import { computeAchievedEra, computeMachineMetrics } from './EconomyEngine';

export const SAVE_STORAGE_KEY = 'jihanki_infinity_save_v1';
export const CURRENT_SAVE_VERSION = 1;
export const OFFLINE_MIN_ELAPSED_SEC = 15;
export const OFFLINE_MAX_ELAPSED_SEC = 8 * 3600;

export function createEmptyMods(): Record<MachineModId, boolean> {
  const mods = {} as Record<MachineModId, boolean>;
  for (const mod of MACHINE_MODS) {
    mods[mod.id] = false;
  }
  return mods;
}

export function createEmptyGlobalUpgrades(): Record<GlobalUpgradeId, number> {
  const upgrades = {} as Record<GlobalUpgradeId, number>;
  for (const upg of GLOBAL_UPGRADES) {
    upgrades[upg.id] = 0;
  }
  return upgrades;
}

export function getDefaultSlotsForEra(era: EraId): [DrinkId, DrinkId, DrinkId, DrinkId] {
  const matching = DRINKS.filter((d) => d.era === era);
  const available = DRINKS.filter((d) => d.era <= era);
  const pool = matching.length >= 4 ? matching : available.slice(-4);
  return [
    pool[0]?.id ?? 'coffee_black',
    pool[1]?.id ?? pool[0]?.id ?? 'cider_spark',
    pool[2]?.id ?? pool[0]?.id ?? 'corn_soup',
    pool[3]?.id ?? pool[0]?.id ?? 'green_tea',
  ];
}

export function createMachineState(
  siteId: SiteId,
  index: number,
  unlockedAtSec = 0,
  era?: EraId,
): VendingMachineState {
  const site = SITE_MAP[siteId];
  const slots = getDefaultSlotsForEra(era ?? site.era);
  return {
    id: `m_${siteId}`,
    index,
    siteId,
    customName: site.defaultMachineName,
    chassisTier: 'retro',
    mods: createEmptyMods(),
    slots,
    stock: 12,
    maxStock: 24,
    uncollectedCash: 0,
    hopperCapacity: 1500,
    doorOpen: false,
    masterTuneRemaining: 0,
    lifetimeSold: 0,
    lifetimeRevenue: 0,
    manualRestocks: 0,
    manualCollects: 0,
    unlockedAtSec,
    autoRestockAccumulator: 0,
    saleAccumulator: index === 1 ? 0.7 : 0.4,
  };
}

export function createInitialGameState(): GameState {
  const machine1 = createMachineState('alley', 1, 0, 1);
  machine1.stock = 18;
  machine1.uncollectedCash = 150;
  return {
    version: CURRENT_SAVE_VERSION,
    started: false,
    era: 1,
    cash: 120,
    feverCharge: 0,
    feverRemainingSec: 0,
    superFeverActive: false,
    vendComboCount: 0,
    vendComboRemaining: 0,
    machines: [machine1],
    selectedMachineId: machine1.id,
    globalUpgrades: createEmptyGlobalUpgrades(),
    seenNewsIds: [],
    claimedMilestoneIds: [],
    unlockedDrinkIds: DRINKS.filter((d) => d.era <= 1).map((d) => d.id),
    milestoneGrandReached: false,
    milestoneGrandDismissed: false,
    goldenCan: {
      active: false,
      remainingSec: 0,
      cooldownSec: 40,
      rewardMultiplierSec: 35,
      spawnIndex: 0,
    },
    settings: {
      bgmEnabled: true,
      sfxEnabled: true,
      bgmVolume: 0.45,
      sfxVolume: 0.65,
      reducedMotion: false,
    },
    stats: {
      totalRevenue: 0,
      totalSold: 0,
      totalManualVends: 0,
      totalManualRestocks: 0,
      totalManualCollects: 0,
      totalGoldenCansClaimed: 0,
      playTimeSec: 0,
      peakRevenuePerSec: 0,
      lastSavedAtMs: Date.now(),
    },
  };
}

function safeNonNeg(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, value);
}

function safeClamp(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function sanitizeMachine(raw: unknown, fallbackIndex: number): VendingMachineState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const siteId = typeof obj.siteId === 'string' && obj.siteId in SITE_MAP
    ? (obj.siteId as SiteId)
    : null;
  if (!siteId) return null;

  const site = SITE_MAP[siteId];
  const mods = createEmptyMods();
  if (obj.mods && typeof obj.mods === 'object') {
    const rawMods = obj.mods as Record<string, unknown>;
    for (const mod of MACHINE_MODS) {
      mods[mod.id] = Boolean(rawMods[mod.id]);
    }
  }

  const chassisTier: ChassisTier =
    typeof obj.chassisTier === 'string' && CHASSIS_ORDER.includes(obj.chassisTier as ChassisTier)
      ? (obj.chassisTier as ChassisTier)
      : 'retro';

  const defaultSlots = getDefaultSlotsForEra(site.era);
  const rawSlots = Array.isArray(obj.slots) ? obj.slots : [];
  const slots: [DrinkId, DrinkId, DrinkId, DrinkId] = [0, 1, 2, 3].map((i) => {
    const candidate = rawSlots[i];
    return typeof candidate === 'string' && candidate in DRINK_MAP
      ? (candidate as DrinkId)
      : defaultSlots[i];
  }) as [DrinkId, DrinkId, DrinkId, DrinkId];

  const customName =
    typeof obj.customName === 'string' && obj.customName.trim().length > 0
      ? obj.customName.trim().slice(0, 24)
      : site.defaultMachineName;

  const index =
    typeof obj.index === 'number' && Number.isFinite(obj.index) && obj.index >= 1
      ? Math.floor(obj.index)
      : fallbackIndex;

  return {
    id: typeof obj.id === 'string' && obj.id.length > 0 ? obj.id : `m_${siteId}`,
    index,
    siteId,
    customName,
    chassisTier,
    mods,
    slots,
    stock: safeNonNeg(obj.stock, 12),
    maxStock: safeNonNeg(obj.maxStock, 24),
    uncollectedCash: safeNonNeg(obj.uncollectedCash, 0),
    hopperCapacity: safeNonNeg(obj.hopperCapacity, 1500),
    doorOpen: Boolean(obj.doorOpen),
    masterTuneRemaining: safeClamp(obj.masterTuneRemaining, 0, 120, 0),
    lifetimeSold: safeNonNeg(obj.lifetimeSold, 0),
    lifetimeRevenue: safeNonNeg(obj.lifetimeRevenue, 0),
    manualRestocks: Math.floor(safeNonNeg(obj.manualRestocks, 0)),
    manualCollects: Math.floor(safeNonNeg(obj.manualCollects, 0)),
    unlockedAtSec: safeNonNeg(obj.unlockedAtSec, 0),
    autoRestockAccumulator: safeClamp(obj.autoRestockAccumulator, 0, 0.9999, 0),
    saleAccumulator: safeClamp(obj.saleAccumulator, 0, 0.9999, 0),
  };
}

export function sanitizeLoadedState(raw: unknown): GameState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const base = createInitialGameState();

  const globalUpgrades = createEmptyGlobalUpgrades();
  if (obj.globalUpgrades && typeof obj.globalUpgrades === 'object') {
    const rawUpg = obj.globalUpgrades as Record<string, unknown>;
    for (const def of GLOBAL_UPGRADES) {
      globalUpgrades[def.id] = Math.min(
        def.maxLevel,
        Math.floor(safeNonNeg(rawUpg[def.id], 0)),
      );
    }
  }

  const machines: VendingMachineState[] = [];
  const seenSites = new Set<SiteId>();
  if (Array.isArray(obj.machines)) {
    for (let i = 0; i < obj.machines.length; i++) {
      const m = sanitizeMachine(obj.machines[i], i + 1);
      if (m && !seenSites.has(m.siteId)) {
        seenSites.add(m.siteId);
        machines.push(m);
      }
    }
  }

  // Always guarantee Machine #1 ('alley') exists and retains index 1
  if (!seenSites.has('alley')) {
    machines.unshift(createMachineState('alley', 1, 0, 1));
  }
  machines.sort((a, b) => SITE_MAP[a.siteId].order - SITE_MAP[b.siteId].order);
  machines.forEach((m, i) => {
    if (m.siteId === 'alley') {
      m.index = 1;
      m.id = 'm_alley';
    } else if (m.index < 2) {
      m.index = i + 1;
    }
  });

  const rawEra = typeof obj.era === 'number' && obj.era >= 1 && obj.era <= 5
    ? (Math.floor(obj.era) as EraId)
    : 1;

  const rawSettings = (obj.settings && typeof obj.settings === 'object'
    ? obj.settings
    : {}) as Record<string, unknown>;
  const settings: GameSettings = {
    bgmEnabled: typeof rawSettings.bgmEnabled === 'boolean' ? rawSettings.bgmEnabled : base.settings.bgmEnabled,
    sfxEnabled: typeof rawSettings.sfxEnabled === 'boolean' ? rawSettings.sfxEnabled : base.settings.sfxEnabled,
    bgmVolume: safeClamp(rawSettings.bgmVolume, 0, 1, base.settings.bgmVolume),
    sfxVolume: safeClamp(rawSettings.sfxVolume, 0, 1, base.settings.sfxVolume),
    reducedMotion: Boolean(rawSettings.reducedMotion),
  };

  const rawStats = (obj.stats && typeof obj.stats === 'object'
    ? obj.stats
    : {}) as Record<string, unknown>;
  const stats: GameStats = {
    totalRevenue: safeNonNeg(rawStats.totalRevenue, 0),
    totalSold: safeNonNeg(rawStats.totalSold, 0),
    totalManualVends: Math.floor(safeNonNeg(rawStats.totalManualVends, 0)),
    totalManualRestocks: Math.floor(safeNonNeg(rawStats.totalManualRestocks, 0)),
    totalManualCollects: Math.floor(safeNonNeg(rawStats.totalManualCollects, 0)),
    totalGoldenCansClaimed: Math.floor(safeNonNeg(rawStats.totalGoldenCansClaimed, 0)),
    playTimeSec: safeNonNeg(rawStats.playTimeSec, 0),
    peakRevenuePerSec: safeNonNeg(rawStats.peakRevenuePerSec, 0),
    lastSavedAtMs:
      typeof rawStats.lastSavedAtMs === 'number' && Number.isFinite(rawStats.lastSavedAtMs)
        ? rawStats.lastSavedAtMs
        : Date.now(),
  };

  const rawGolden = (obj.goldenCan && typeof obj.goldenCan === 'object'
    ? obj.goldenCan
    : {}) as Record<string, unknown>;
  const goldenCan: GoldenCanState = {
    active: Boolean(rawGolden.active),
    remainingSec: safeClamp(rawGolden.remainingSec, 0, 30, 0),
    cooldownSec: safeClamp(rawGolden.cooldownSec, 0, 120, 40),
    rewardMultiplierSec: safeClamp(rawGolden.rewardMultiplierSec, 15, 300, 35),
    spawnIndex: Math.floor(safeNonNeg(rawGolden.spawnIndex, 0)),
  };

  const selectedMachineId =
    typeof obj.selectedMachineId === 'string' &&
    machines.some((m) => m.id === obj.selectedMachineId)
      ? obj.selectedMachineId
      : machines[0].id;

  const seenNewsIds = Array.isArray(obj.seenNewsIds)
    ? obj.seenNewsIds.filter((x): x is string => typeof x === 'string')
    : [];

  const claimedMilestoneIds = Array.isArray(obj.claimedMilestoneIds)
    ? obj.claimedMilestoneIds.filter((x): x is string => typeof x === 'string')
    : [];

  const feverRemainingSec = safeClamp(obj.feverRemainingSec, 0, 120, 0);

  const state: GameState = {
    version: CURRENT_SAVE_VERSION,
    started: typeof obj.started === 'boolean' ? obj.started : true,
    era: rawEra,
    cash: safeNonNeg(obj.cash, base.cash),
    feverCharge: safeClamp(obj.feverCharge, 0, 100, 0),
    feverRemainingSec,
    superFeverActive: feverRemainingSec > 0 ? Boolean(obj.superFeverActive) : false,
    vendComboCount: 0,
    vendComboRemaining: 0,
    machines,
    selectedMachineId,
    globalUpgrades,
    seenNewsIds,
    claimedMilestoneIds,
    unlockedDrinkIds: [],
    milestoneGrandReached: Boolean(obj.milestoneGrandReached),
    milestoneGrandDismissed: Boolean(obj.milestoneGrandDismissed),
    goldenCan,
    settings,
    stats,
  };

  state.era = computeAchievedEra(state);
  const unlockedSet = new Set<DrinkId>(
    Array.isArray(obj.unlockedDrinkIds)
      ? obj.unlockedDrinkIds.filter((d): d is DrinkId => typeof d === 'string' && d in DRINK_MAP)
      : [],
  );
  for (const drink of DRINKS) {
    if (drink.era <= state.era) {
      unlockedSet.add(drink.id);
    }
  }
  state.unlockedDrinkIds = Array.from(unlockedSet);

  for (const m of state.machines) {
    const metrics = computeMachineMetrics(state, m);
    m.maxStock = metrics.maxStock;
    m.hopperCapacity = metrics.hopperCapacity;
    m.stock = Math.min(m.stock, metrics.maxStock);
    m.uncollectedCash = Math.min(m.uncollectedCash, metrics.hopperCapacity);
  }

  return state;
}

export function serializeState(state: GameState): string {
  const snapshot: GameState = {
    ...state,
    stats: {
      ...state.stats,
      lastSavedAtMs: Date.now(),
    },
  };
  return JSON.stringify(snapshot);
}

export function deserializeAndSanitizeState(rawJson: string): GameState | null {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    return sanitizeLoadedState(parsed);
  } catch {
    return null;
  }
}

interface OfflineMachineBreakdown {
  machineId: string;
  sold: number;
  remainingStock: number;
  directCash: number;
  hopperAdded: number;
  welcomeBonus: number;
  netRevenue: number;
}

function evaluateOffline(
  state: GameState,
  elapsedSec: number,
): { report: OfflineReport; perMachine: OfflineMachineBreakdown[] } | null {
  if (!Number.isFinite(elapsedSec) || elapsedSec < OFFLINE_MIN_ELAPSED_SEC) {
    return null;
  }

  const cappedSec = Math.min(OFFLINE_MAX_ELAPSED_SEC, Math.max(0, elapsedSec));
  const hasQuantum = (state.globalUpgrades.quantumTeleport || 0) >= 1;
  const offlineRateFactor = hasQuantum ? 1.0 : 0.8;

  const perMachine: OfflineMachineBreakdown[] = [];
  let totalEarnedCash = 0;
  let totalSoldBottles = 0;
  let anyAutoRestock = false;
  let anyStockLimited = false;
  let anyDirectCollect = false;

  for (const machine of state.machines) {
    const metrics = computeMachineMetrics(state, machine, { ignoreFever: true });
    const offlineSalesRate = metrics.salesPerSec * offlineRateFactor;
    const potentialSales = Math.floor(offlineSalesRate * cappedSec);

    let sold = 0;
    let remainingStock = machine.stock;

    if (metrics.autoRestockPerSec > 0) {
      anyAutoRestock = true;
      const autoSupply = hasQuantum
        ? potentialSales
        : Math.floor(metrics.autoRestockPerSec * offlineRateFactor * cappedSec);
      const maxSupply = machine.stock + autoSupply;
      sold = Math.min(potentialSales, maxSupply);
      remainingStock = Math.min(metrics.maxStock, Math.max(0, maxSupply - sold));
    } else if (machine.stock > 0) {
      anyStockLimited = true;
      sold = Math.min(potentialSales, machine.stock);
      remainingStock = Math.max(0, machine.stock - sold);
    }

    const gross = sold * metrics.avgPrice * (1 + metrics.jackpotChance);
    const restockedNeeded = Math.max(0, sold - machine.stock);
    const wholesaleCost = restockedNeeded * metrics.wholesalePerBottle;
    const netRevenue = Math.max(0, gross - wholesaleCost);

    const directCash = netRevenue * metrics.autoCollectRatio;
    if (metrics.autoCollectRatio > 0) anyDirectCollect = true;

    const hopperRoom = Math.max(0, metrics.hopperCapacity - machine.uncollectedCash);
    const hopperAdded = Math.min(hopperRoom, Math.max(0, netRevenue - directCash));

    // Small welcome bonus if early-game stock existed and no auto-collection was active yet
    const welcomeBonus =
      sold > 0 && directCash === 0 ? Math.min(350, Math.max(30, Math.round(gross * 0.15))) : 0;

    const machineEarned = directCash + hopperAdded + welcomeBonus;
    totalEarnedCash += machineEarned;
    totalSoldBottles += sold;

    perMachine.push({
      machineId: machine.id,
      sold,
      remainingStock,
      directCash,
      hopperAdded,
      welcomeBonus,
      netRevenue: netRevenue + welcomeBonus,
    });
  }

  if (totalEarnedCash <= 0 && totalSoldBottles <= 0) {
    return null;
  }

  let automationNote = '自動補充と電子決済が稼働し、不在中も収益を積み上げました！';
  if (hasQuantum) {
    automationNote = '量子転送ネットワークにより全拠点が100%フル稼働しました！';
  } else if (!anyAutoRestock) {
    automationNote = '残っていた在庫を販売しました（自動補充を導入すると放置収益が激増します）。';
  } else if (!anyDirectCollect) {
    automationNote = '自動補充スタッフが稼働しました！硬貨投入口に売上が貯まっています。';
  } else if (anyStockLimited) {
    automationNote = '一部拠点は自動補充が稼働し、堅実に売上を確保しました。';
  }

  return {
    report: {
      elapsedSec,
      cappedSec,
      earnedCash: Math.round(totalEarnedCash),
      soldBottles: totalSoldBottles,
      automationNote,
    },
    perMachine,
  };
}

export function computeOfflineReport(state: GameState, elapsedSec: number): OfflineReport | null {
  const result = evaluateOffline(state, elapsedSec);
  return result ? result.report : null;
}

export function applyOfflineProgress(state: GameState, elapsedSec: number): OfflineReport | null {
  const result = evaluateOffline(state, elapsedSec);
  if (!result) return null;

  for (const item of result.perMachine) {
    const machine = state.machines.find((m) => m.id === item.machineId);
    if (!machine) continue;
    machine.stock = item.remainingStock;
    machine.uncollectedCash += item.hopperAdded;
    machine.lifetimeSold += item.sold;
    machine.lifetimeRevenue += item.netRevenue;
    state.cash += item.directCash + item.welcomeBonus;
    state.stats.totalSold += item.sold;
    state.stats.totalRevenue += item.netRevenue;
  }

  return result.report;
}

function getDefaultStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore restricted storage access
  }
  return null;
}

export function saveGame(
  state: GameState,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): boolean {
  const target = storage ?? getDefaultStorage();
  if (!target) return false;
  try {
    const serialized = serializeState(state);
    target.setItem(SAVE_STORAGE_KEY, serialized);
    state.stats.lastSavedAtMs = Date.now();
    return true;
  } catch {
    return false;
  }
}

export function loadGame(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  nowMs = Date.now(),
): { state: GameState; offlineReport: OfflineReport | null } | null {
  const target = storage ?? getDefaultStorage();
  if (!target) return null;
  try {
    const raw = target.getItem(SAVE_STORAGE_KEY);
    if (!raw) return null;
    const state = deserializeAndSanitizeState(raw);
    if (!state) return null;

    let offlineReport: OfflineReport | null = null;
    if (state.started && state.stats.lastSavedAtMs > 0) {
      const elapsedSec = Math.max(0, (nowMs - state.stats.lastSavedAtMs) / 1000);
      offlineReport = applyOfflineProgress(state, elapsedSec);
    }
    state.stats.lastSavedAtMs = nowMs;
    return { state, offlineReport };
  } catch {
    return null;
  }
}

export function clearSave(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): void {
  const target = storage ?? getDefaultStorage();
  if (!target) return;
  try {
    target.removeItem(SAVE_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
