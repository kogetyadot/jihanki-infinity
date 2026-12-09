export type EraId = 1 | 2 | 3 | 4 | 5;

export type SiteId =
  | 'alley'
  | 'station'
  | 'arcade'
  | 'office'
  | 'bayfront'
  | 'skyport'
  | 'lunar'
  | 'nexus';

export type ChassisTier = 'retro' | 'smart' | 'twin' | 'cyber' | 'cosmic';

export type MachineModId =
  | 'ledCanopy'
  | 'sideSignboard'
  | 'icReader'
  | 'dualChute'
  | 'coolingUnit'
  | 'dronePad'
  | 'quantumCore'
  | 'legendPlaque';

export type DrinkVessel = 'short_can' | 'tall_can' | 'pet_bottle' | 'crystal_flask';

export type DrinkId =
  | 'coffee_black'
  | 'cider_spark'
  | 'corn_soup'
  | 'green_tea'
  | 'craft_cola'
  | 'matcha_latte'
  | 'energy_gold'
  | 'nano_electrolyte'
  | 'plasma_tea'
  | 'zero_g_soda'
  | 'starlight_elixir'
  | 'chronos_brew'
  | 'nebula_ramune'
  | 'quantum_espresso'
  | 'aurora_nectar'
  | 'galaxy_drop';

export type GlobalUpgradeId =
  | 'speedLoader'
  | 'partTimeRestock'
  | 'coldChain1'
  | 'bulkDiscount'
  | 'keiVanRoute'
  | 'icNetwork'
  | 'smartChassisAccess'
  | 'chillEngineering'
  | 'megaWarehouse'
  | 'ownBottlingPlant'
  | 'multiChuteTech'
  | 'craftBrandLaunch'
  | 'droneSwarm'
  | 'aiDemandForecast'
  | 'cyberRetrofit'
  | 'orbitalLogistics'
  | 'matterSynthesizer'
  | 'quantumTeleport'
  | 'cosmicChassisUnlock'
  | 'hyperFeverCore'
  | 'infiniteVendingLoop';

export type ViewMode = 'title' | 'machine' | 'map';

export type DrawerTabId = 'machine' | 'automation' | 'expansion' | 'archive';

export interface DrinkDef {
  id: DrinkId;
  name: string;
  shortName: string;
  era: EraId;
  vessel: DrinkVessel;
  temperature: 'cold' | 'hot' | 'cosmic';
  basePrice: number;
  wholesaleRatio: number;
  primaryColor: string;
  accentColor: string;
  tagline: string;
}

export interface SiteDef {
  id: SiteId;
  order: number;
  era: EraId;
  name: string;
  defaultMachineName: string;
  subtitle: string;
  unlockCost: number;
  trafficMultiplier: number;
  baseDemandPerSec: number;
  signatureColor: string;
  accentColor: string;
  regularNpc: {
    name: string;
    role: string;
    outfitColor: string;
    quotesByEra: Record<EraId, string>;
  };
  mapCoords: { x: number; y: number; z: number };
}

export interface ChassisDef {
  tier: ChassisTier;
  name: string;
  requiredEra: EraId;
  cost: number;
  rateMultiplier: number;
  capacityBonus: number;
  hopperBonus: number;
  description: string;
}

export interface MachineModDef {
  id: MachineModId;
  name: string;
  requiredEra: EraId;
  baseCost: number;
  rateMultiplier: number;
  capacityBonus: number;
  hopperBonus: number;
  description: string;
}

export interface GlobalUpgradeDef {
  id: GlobalUpgradeId;
  name: string;
  era: EraId;
  category: 'logistics' | 'automation' | 'tech' | 'scale';
  baseCost: number;
  costGrowth: number;
  maxLevel: number;
  requiresUpgrade?: GlobalUpgradeId;
  description: string;
  effectLabel: string;
}

export interface EraDef {
  id: EraId;
  name: string;
  englishTag: string;
  subtitle: string;
  accentColor: string;
  bgTint: string;
  unlockRequirementLabel: string;
}

export interface NewsBeatDef {
  id: string;
  era: EraId;
  headline: string;
  source: string;
  triggerType: 'era' | 'sold' | 'site' | 'upgrade' | 'machine1';
  triggerValue: string | number;
}

export interface VendingMachineState {
  id: string;
  index: number;
  siteId: SiteId;
  customName: string;
  chassisTier: ChassisTier;
  mods: Record<MachineModId, boolean>;
  slots: [DrinkId, DrinkId, DrinkId, DrinkId];
  stock: number;
  maxStock: number;
  uncollectedCash: number;
  hopperCapacity: number;
  doorOpen: boolean;
  masterTuneRemaining: number;
  lifetimeSold: number;
  lifetimeRevenue: number;
  manualRestocks: number;
  manualCollects: number;
  unlockedAtSec: number;
  autoRestockAccumulator: number;
  saleAccumulator: number;
}

export interface GoldenCanState {
  active: boolean;
  remainingSec: number;
  cooldownSec: number;
  rewardMultiplierSec: number;
  spawnIndex: number;
}

export interface GameSettings {
  bgmEnabled: boolean;
  sfxEnabled: boolean;
  bgmVolume: number;
  sfxVolume: number;
  reducedMotion: boolean;
}

export interface MiniMilestoneDef {
  id: string;
  title: string;
  description: string;
  metric: 'sold' | 'revenue' | 'upgrades' | 'sites';
  target: number;
  rewardCash: number;
}

export interface QuickBuyCandidate {
  id: string;
  targetType: 'site' | 'upgrade' | 'mod' | 'chassis';
  label: string;
  effectHint: string;
  cost: number;
  affordable: boolean;
  progressRatio: number;
  machineId?: string;
}

export interface GameStats {
  totalRevenue: number;
  totalSold: number;
  totalManualVends: number;
  totalManualRestocks: number;
  totalManualCollects: number;
  totalGoldenCansClaimed: number;
  playTimeSec: number;
  peakRevenuePerSec: number;
  lastSavedAtMs: number;
}

export interface GameState {
  version: number;
  started: boolean;
  era: EraId;
  cash: number;
  feverCharge: number; // 0..100
  feverRemainingSec: number;
  superFeverActive: boolean;
  vendComboCount: number;
  vendComboRemaining: number;
  machines: VendingMachineState[];
  selectedMachineId: string;
  globalUpgrades: Record<GlobalUpgradeId, number>;
  seenNewsIds: string[];
  claimedMilestoneIds: string[];
  unlockedDrinkIds: DrinkId[];
  milestoneGrandReached: boolean;
  milestoneGrandDismissed: boolean;
  goldenCan: GoldenCanState;
  settings: GameSettings;
  stats: GameStats;
}

export interface OfflineReport {
  elapsedSec: number;
  cappedSec: number;
  earnedCash: number;
  soldBottles: number;
  automationNote: string;
}

export type GameActionResult = {
  ok: boolean;
  message?: string;
};

export type ActionResult = GameActionResult;

export type GameVisualEvent =
  | { type: 'door_toggled'; machineId: string; open: boolean }
  | { type: 'restocked'; machineId: string; added: number; spent: number; manual: boolean }
  | {
      type: 'sold';
      machineId: string;
      drinkId: DrinkId;
      count: number;
      amount: number;
      isIc: boolean;
      manual?: boolean;
      combo?: number;
      jackpot?: boolean;
    }
  | { type: 'collected'; machineId: string; amount: number; manual: boolean }
  | { type: 'upgraded_machine'; machineId: string; what: string }
  | { type: 'upgraded_global'; upgradeId: GlobalUpgradeId; level: number }
  | { type: 'site_unlocked'; siteId: SiteId; machineId: string }
  | { type: 'era_advanced'; era: EraId }
  | { type: 'fever_started'; multiplier: number; superFever?: boolean }
  | { type: 'golden_can_spawned' }
  | { type: 'golden_can_claimed'; amount: number }
  | { type: 'news'; beat: NewsBeatDef }
  | { type: 'mini_milestone'; id: string; title: string; rewardCash: number }
  | { type: 'emergency_crate'; machineId: string; added: number }
  | { type: 'milestone_grand' };

export interface MachineMetrics {
  avgPrice: number;
  wholesalePerBottle: number;
  salesPerSec: number;
  effectiveSalesPerSec: number;
  revenuePerSec: number;
  maxStock: number;
  hopperCapacity: number;
  autoRestockPerSec: number;
  autoCollectRatio: number;
  masterTuneMultiplier: number;
  foundingLegendMultiplier: number;
  jackpotChance: number;
}

export interface GlobalMetrics {
  totalRevenuePerSec: number;
  totalSalesPerSec: number;
  feverMultiplier: number;
  feverBoostPotentialMultiplier: number;
  superFeverActive: boolean;
  eraProgressRatio: number;
  grandGoalProgressRatio: number;
  nextGoalLabel: string;
  nextGoalTargetType: 'upgrade' | 'site' | 'mod' | 'era' | 'endless';
  nextGoalCost: number;
  nextGoalAffordable: boolean;
  quickBuyCandidate: QuickBuyCandidate | null;
}

export interface RenderDiagnostics {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  materials: number;
  activeSite: SiteId;
  viewMode: ViewMode;
  era: EraId;
  dpr: number;
}
