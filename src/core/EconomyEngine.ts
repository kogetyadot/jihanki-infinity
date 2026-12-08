import {
  CHASSIS_DEFS,
  CHASSIS_ORDER,
  DRINK_MAP,
  GLOBAL_UPGRADE_MAP,
  GLOBAL_UPGRADES,
  GRAND_GOAL_REVENUE,
  MACHINE_MOD_MAP,
  MACHINE_MODS,
  SITE_MAP,
  SITES,
} from '../data/catalog';
import {
  ChassisTier,
  EraId,
  GameState,
  GlobalMetrics,
  GlobalUpgradeId,
  MachineMetrics,
  MachineModId,
  VendingMachineState,
} from '../types/game';

export function getGlobalUpgradeCost(id: GlobalUpgradeId, currentLevel: number): number {
  const def = GLOBAL_UPGRADE_MAP[id];
  const level = Math.max(0, Math.floor(currentLevel));
  if (def.maxLevel <= 1 && level === 0) return def.baseCost;
  return Math.floor(def.baseCost * Math.pow(def.costGrowth, level));
}

export function getModCost(machine: VendingMachineState, modId: MachineModId): number {
  const site = SITE_MAP[machine.siteId];
  const def = MACHINE_MOD_MAP[modId];
  // Scale gently by site order so late sites match late income,
  // while Machine #1 (order === 1) remains 1.0x and always affordable to retrofit.
  const orderScale = Math.pow(1.6, Math.max(0, site.order - 1));
  return Math.round(def.baseCost * orderScale);
}

export function getChassisUpgradeCost(machine: VendingMachineState, targetTier: ChassisTier): number {
  const site = SITE_MAP[machine.siteId];
  const def = CHASSIS_DEFS[targetTier];
  if (def.cost <= 0) return 0;
  const orderScale = Math.pow(1.45, Math.max(0, site.order - 1));
  return Math.round(def.cost * orderScale);
}

export function isChassisUnlockedInTech(state: GameState, tier: ChassisTier): boolean {
  switch (tier) {
    case 'retro':
      return true;
    case 'smart':
      return state.globalUpgrades.smartChassisAccess >= 1 || state.era >= 2;
    case 'twin':
      return state.globalUpgrades.multiChuteTech >= 1 || state.era >= 3;
    case 'cyber':
      return state.globalUpgrades.cyberRetrofit >= 1 || state.era >= 4;
    case 'cosmic':
      return state.globalUpgrades.cosmicChassisUnlock >= 1 || state.era >= 5;
  }
}

export function isModUnlocked(state: GameState, modId: MachineModId): boolean {
  return state.era >= MACHINE_MOD_MAP[modId].requiredEra;
}

export function computeMachineMaxStock(state: GameState, machine: VendingMachineState): number {
  const chassisBonus = CHASSIS_DEFS[machine.chassisTier].capacityBonus;
  let modBonus = 0;
  for (const mod of MACHINE_MODS) {
    if (machine.mods[mod.id]) {
      modBonus += mod.capacityBonus;
    }
  }
  const warehouseBonus = 40 * (state.globalUpgrades.megaWarehouse || 0);
  const synthBonus = 200 * (state.globalUpgrades.matterSynthesizer || 0);
  const quantumBonus = 1000 * (state.globalUpgrades.quantumTeleport || 0);
  return Math.max(24, 24 + chassisBonus + modBonus + warehouseBonus + synthBonus + quantumBonus);
}

export function getManualRestockBatch(state: GameState, machine: VendingMachineState): number {
  const maxStock = computeMachineMaxStock(state, machine);
  const speedLoader = state.globalUpgrades.speedLoader || 0;
  const megaWarehouse = state.globalUpgrades.megaWarehouse || 0;
  const extraCapacity = Math.max(0, maxStock - 24);
  const batch =
    4 +
    2 * speedLoader +
    6 * megaWarehouse +
    Math.floor(extraCapacity * 0.18) +
    (speedLoader > 0 ? Math.floor(maxStock * 0.05 * speedLoader) : 0);
  return Math.max(4, batch);
}

export const SUPER_FEVER_BONUS_MULTIPLIER = 1.5;

export function getFeverMultiplier(state: GameState): number {
  const chill = state.globalUpgrades.chillEngineering || 0;
  const hyper = state.globalUpgrades.hyperFeverCore || 0;
  const base = 3.0 + 1.5 * chill;
  if (hyper <= 0) return base;
  return (base + hyper) * Math.pow(2.4, hyper);
}

/**
 * Total active Fever multiplier:
 * - 1.0 when Fever is inactive (feverRemainingSec <= 0)
 * - getFeverMultiplier(state) during normal Fever
 * - getFeverMultiplier(state) * 1.5 during Super Fever (MasterTune + Fever combo)
 */
export function getActiveFeverMultiplier(state: GameState): number {
  if (state.feverRemainingSec <= 0) return 1.0;
  const base = getFeverMultiplier(state);
  return state.superFeverActive ? base * SUPER_FEVER_BONUS_MULTIPLIER : base;
}

export function getFeverDurationSec(state: GameState): number {
  const chill = state.globalUpgrades.chillEngineering || 0;
  const hyper = state.globalUpgrades.hyperFeverCore || 0;
  return 22 + 3 * chill + 4 * hyper;
}

export function getMasterTuneMultiplier(state: GameState): number {
  const hyper = state.globalUpgrades.hyperFeverCore || 0;
  const base = 1.6 + 0.3 * hyper;
  if (hyper <= 0) return base;
  return base * Math.pow(1.6, hyper);
}

export function getGoldenCanRewardMultiplierSec(state: GameState): number {
  const craft = state.globalUpgrades.craftBrandLaunch || 0;
  const hyper = state.globalUpgrades.hyperFeverCore || 0;
  return 35 + 20 * craft + 15 * hyper;
}

export function getGoldenCanCooldownRange(state: GameState): [number, number] {
  const craft = state.globalUpgrades.craftBrandLaunch || 0;
  const reduction = Math.min(18, craft * 3.5);
  return [Math.max(16, 35 - reduction), Math.max(26, 55 - reduction * 1.1)];
}

export function computeAchievedEra(state: GameState): EraId {
  let era: EraId = state.era || 1;
  if (state.machines.length >= 2 || state.stats.totalRevenue >= 4000) {
    era = Math.max(era, 2) as EraId;
  }
  if (state.machines.length >= 4 || (state.globalUpgrades.ownBottlingPlant || 0) >= 1) {
    era = Math.max(era, 3) as EraId;
  }
  if (
    state.machines.some((m) => m.siteId === 'skyport') ||
    state.machines.length >= 6 ||
    (state.globalUpgrades.droneSwarm || 0) >= 1
  ) {
    era = Math.max(era, 4) as EraId;
  }
  if (
    state.machines.some((m) => m.siteId === 'lunar' || m.siteId === 'nexus') ||
    state.machines.length >= 7 ||
    (state.globalUpgrades.quantumTeleport || 0) >= 1
  ) {
    era = Math.max(era, 5) as EraId;
  }
  return era;
}

export function computeMachineMetrics(
  state: GameState,
  machine: VendingMachineState,
  options?: { ignoreFever?: boolean },
): MachineMetrics {
  const site = SITE_MAP[machine.siteId];
  const chassis = CHASSIS_DEFS[machine.chassisTier];
  const u = state.globalUpgrades;

  // 1. Slot average base price & wholesale ratio
  let priceSum = 0;
  let wholesaleRatioSum = 0;
  for (const drinkId of machine.slots) {
    const d = DRINK_MAP[drinkId] ?? DRINK_MAP.coffee_black;
    priceSum += d.basePrice;
    wholesaleRatioSum += d.wholesaleRatio;
  }
  const baseAvgPrice = priceSum / 4;
  const avgWholesaleRatio = wholesaleRatioSum / 4;

  // Global price/value multipliers (calibrated to work harmoniously with Drink Era jumps)
  const priceMult =
    Math.pow(1.03, u.coldChain1 || 0) *
    (1 + 0.025 * (u.icNetwork || 0)) *
    ((u.smartChassisAccess || 0) >= 1 ? 1.06 : 1) *
    Math.pow(1.045, u.ownBottlingPlant || 0) *
    ((u.multiChuteTech || 0) >= 1 ? 1.08 : 1) *
    Math.pow(1.045, u.craftBrandLaunch || 0) *
    Math.pow(1.045, u.droneSwarm || 0) *
    Math.pow(1.04, u.aiDemandForecast || 0) *
    ((u.cyberRetrofit || 0) >= 1 ? 1.12 : 1) *
    Math.pow(1.045, u.orbitalLogistics || 0) *
    Math.pow(1.26, u.matterSynthesizer || 0) *
    Math.pow(1.3, u.quantumTeleport || 0) *
    ((u.cosmicChassisUnlock || 0) >= 1 ? 1.9 : 1) *
    Math.pow(5.0, u.infiniteVendingLoop || 0);

  const avgPrice = baseAvgPrice * priceMult;

  // 2. Wholesale cost per bottle (0 once ownBottlingPlant or matterSynthesizer >= 1)
  let wholesalePerBottle = 0;
  if ((u.ownBottlingPlant || 0) < 1 && (u.matterSynthesizer || 0) < 1) {
    const bulkFactor = Math.pow(0.88, u.bulkDiscount || 0);
    // Keep wholesale tied to base price * discount so coldChain margin gains feel great!
    wholesalePerBottle = Math.max(1, Math.round(baseAvgPrice * avgWholesaleRatio * bulkFactor));
  }

  // 3. Sales rate (cans/sec)
  const effectiveTraffic = Math.pow(site.trafficMultiplier, 0.12);
  const chassisMultMap: Record<ChassisTier, number> = {
    retro: 1.0,
    smart: 1.22,
    twin: 1.55,
    cyber: 2.15,
    cosmic: 26.0,
  };
  const chassisMult = chassisMultMap[machine.chassisTier] ?? Math.pow(chassis.rateMultiplier, 0.45);

  let modMult = 1;
  let modHopper = 0;
  for (const mod of MACHINE_MODS) {
    if (machine.mods[mod.id]) {
      modMult *= mod.id === 'quantumCore'
        ? 4.4
        : Math.pow(mod.rateMultiplier, 0.12);
      modHopper += mod.hopperBonus;
    }
  }

  const foundingLegendMultiplier = machine.mods.legendPlaque
    ? (machine.index === 1 ? 2.5 : 1.0) * Math.pow(1.6, Math.max(0, state.era - 1))
    : 1.0;

  const globalRateMult =
    Math.pow(1.03, u.speedLoader || 0) *
    Math.pow(1.035, u.keiVanRoute || 0) *
    ((u.smartChassisAccess || 0) >= 1 ? 1.06 : 1) *
    Math.pow(1.04, u.megaWarehouse || 0) *
    ((u.multiChuteTech || 0) >= 1 ? 1.08 : 1) *
    Math.pow(1.045, u.droneSwarm || 0) *
    Math.pow(1.04, u.aiDemandForecast || 0) *
    ((u.cyberRetrofit || 0) >= 1 ? 1.12 : 1) *
    Math.pow(1.045, u.orbitalLogistics || 0) *
    Math.pow(1.22, u.matterSynthesizer || 0) *
    Math.pow(1.24, u.quantumTeleport || 0) *
    ((u.cosmicChassisUnlock || 0) >= 1 ? 1.9 : 1);

  // Price elasticity for luxury/cosmic drinks (> ¥500) prevents sudden 571x Era jumps
  // while guaranteeing higher-priced drinks ALWAYS increase revenue/sec monotonically.
  const luxuryElasticity = baseAvgPrice > 500 ? Math.pow(500 / baseAvgPrice, 0.65) : 1.0;

  const masterTuneMultiplier =
    machine.masterTuneRemaining > 0 ? getMasterTuneMultiplier(state) : 1.0;

  const feverMult =
    !options?.ignoreFever && state.feverRemainingSec > 0 ? getActiveFeverMultiplier(state) : 1.0;

  const salesPerSec =
    site.baseDemandPerSec *
    effectiveTraffic *
    chassisMult *
    modMult *
    foundingLegendMultiplier *
    globalRateMult *
    luxuryElasticity *
    masterTuneMultiplier *
    feverMult;

  // 4. Stock capacity & Auto-restock rate
  const maxStock = computeMachineMaxStock(state, machine);

  let autoRestockPerSec = 0;
  const hasAnyRestockSource =
    (u.partTimeRestock || 0) > 0 ||
    (u.keiVanRoute || 0) > 0 ||
    (u.megaWarehouse || 0) > 0 ||
    (u.droneSwarm || 0) > 0 ||
    machine.mods.dronePad ||
    (u.matterSynthesizer || 0) > 0 ||
    (u.quantumTeleport || 0) > 0;

  if (hasAnyRestockSource) {
    if ((u.quantumTeleport || 0) >= 1) {
      // Quantum teleportation keeps every machine supplied effortlessly
      autoRestockPerSec = Math.max(10000, salesPerSec * 4);
    } else {
      const kenjiBase = 1.5 * (u.partTimeRestock || 0);
      const siteScale = effectiveTraffic * chassisMult;
      const vanBase = (u.keiVanRoute || 0) > 0 ? (3.5 + 1.1 * siteScale) * u.keiVanRoute : 0;
      const warehouseBase =
        (u.megaWarehouse || 0) > 0 ? (10 + 2.8 * siteScale) * u.megaWarehouse : 0;
      const droneBase =
        ((u.droneSwarm || 0) > 0 ? (25 + 6 * siteScale) * u.droneSwarm : 0) +
        (machine.mods.dronePad ? 18 + 3.5 * siteScale : 0);
      const synthBase =
        (u.matterSynthesizer || 0) > 0 ? (120 + 20 * siteScale) * u.matterSynthesizer : 0;

      const restockMult =
        Math.pow(1.45, u.keiVanRoute || 0) *
        Math.pow(1.55, u.megaWarehouse || 0) *
        Math.pow(1.85, u.droneSwarm || 0) *
        Math.pow(1.9, u.orbitalLogistics || 0) *
        (machine.mods.dronePad ? 2.2 : 1) *
        (machine.mods.quantumCore ? 4.0 : 1);

      autoRestockPerSec = (kenjiBase + vanBase + warehouseBase + droneBase + synthBase) * restockMult;
    }
  }

  // 5. Auto-collect ratio
  const autoCollectRatio = Math.min(
    1.0,
    (machine.mods.icReader ? 0.6 : 0) + 0.2 * (u.icNetwork || 0),
  );

  // 6. Effective sales & revenue
  let effectiveSalesPerSec = 0;
  if (machine.stock > 0 || autoRestockPerSec > 0) {
    if (machine.stock > 0) {
      effectiveSalesPerSec = salesPerSec;
    } else {
      effectiveSalesPerSec = Math.min(salesPerSec, autoRestockPerSec);
    }
  }
  const revenuePerSec = avgPrice * effectiveSalesPerSec;

  // 7. Coin hopper capacity (scales smoothly so coin hopper doesn't unfairly bottleneck late eras)
  const baseHopper = 1500 + chassis.hopperBonus + modHopper;
  const dynamicHopper = Math.round(Math.max(0, (avgPrice * salesPerSec) / feverMult * 25));
  const hopperCapacity = Math.max(baseHopper, baseHopper + dynamicHopper);

  return {
    avgPrice,
    wholesalePerBottle,
    salesPerSec,
    effectiveSalesPerSec,
    revenuePerSec,
    maxStock,
    hopperCapacity,
    autoRestockPerSec,
    autoCollectRatio,
    masterTuneMultiplier,
    foundingLegendMultiplier,
  };
}

interface NextGoalCandidate {
  label: string;
  targetType: GlobalMetrics['nextGoalTargetType'];
  cost: number;
}

export function computeGlobalMetrics(state: GameState): GlobalMetrics {
  let totalRevenuePerSec = 0;
  let totalSalesPerSec = 0;
  for (const machine of state.machines) {
    const m = computeMachineMetrics(state, machine);
    totalRevenuePerSec += m.revenuePerSec;
    totalSalesPerSec += m.effectiveSalesPerSec;
  }

  const feverBoostPotentialMultiplier = getFeverMultiplier(state);
  const superFeverActive = state.feverRemainingSec > 0 && Boolean(state.superFeverActive);
  const feverMultiplier = getActiveFeverMultiplier(state);

  let eraProgressRatio = 1;
  switch (state.era) {
    case 1:
      eraProgressRatio = Math.min(
        1,
        Math.max(state.stats.totalRevenue / 4000, state.cash / 1600, state.machines.length >= 2 ? 1 : 0),
      );
      break;
    case 2:
      eraProgressRatio = Math.min(
        1,
        Math.max(
          (state.machines.length - 1) / 3,
          state.cash / 350000,
          state.stats.totalRevenue / 350000,
        ),
      );
      break;
    case 3:
      eraProgressRatio = Math.min(
        1,
        Math.max(
          (state.machines.length - 3) / 3,
          state.cash / 22000000,
          state.stats.totalRevenue / 48000000,
        ),
      );
      break;
    case 4:
      eraProgressRatio = Math.min(
        1,
        Math.max(
          (state.machines.length - 5) / 2,
          state.cash / 1500000000,
          state.stats.totalRevenue / 3000000000,
        ),
      );
      break;
    case 5:
      eraProgressRatio = Math.min(1, state.stats.totalRevenue / GRAND_GOAL_REVENUE);
      break;
  }

  const grandGoalProgressRatio = Math.min(1, state.stats.totalRevenue / GRAND_GOAL_REVENUE);

  // Recommend smartest next goal
  const candidates: NextGoalCandidate[] = [];

  // Next unowned site (show once nearby or after early progress)
  const ownedSites = new Set(state.machines.map((m) => m.siteId));
  const nextSite = SITES.find((s) => !ownedSites.has(s.id));
  if (nextSite && isExpansionFeatureUnlocked(state)) {
    candidates.push({
      label: `${nextSite.order}台目「${nextSite.name}」を出店`,
      targetType: 'site',
      cost: nextSite.unlockCost,
    });
  }

  // Available global upgrades
  for (const upg of GLOBAL_UPGRADES) {
    const lv = state.globalUpgrades[upg.id] || 0;
    if (lv >= upg.maxLevel) continue;
    if (upg.era > state.era) continue;
    if (upg.requiresUpgrade && (state.globalUpgrades[upg.requiresUpgrade] || 0) < 1) continue;
    // Skip endless loop unless other milestones are well underway
    if (upg.id === 'infiniteVendingLoop' && candidates.length > 0 && state.stats.totalRevenue < GRAND_GOAL_REVENUE) {
      continue;
    }
    candidates.push({
      label: lv > 0 ? `${upg.name} (Lv.${lv + 1})` : upg.name,
      targetType: 'upgrade',
      cost: getGlobalUpgradeCost(upg.id, lv),
    });
  }

  // Selected machine mods and chassis
  const selected =
    state.machines.find((m) => m.id === state.selectedMachineId) ?? state.machines[0];
  if (selected) {
    const currentChassisIdx = CHASSIS_ORDER.indexOf(selected.chassisTier);
    const nextTier = CHASSIS_ORDER[currentChassisIdx + 1];
    if (nextTier && isChassisUnlockedInTech(state, nextTier)) {
      candidates.push({
        label: `本体を「${CHASSIS_DEFS[nextTier].name}」へ`,
        targetType: 'mod',
        cost: getChassisUpgradeCost(selected, nextTier),
      });
    }
    for (const mod of MACHINE_MODS) {
      if (!selected.mods[mod.id] && isModUnlocked(state, mod.id)) {
        candidates.push({
          label: mod.name,
          targetType: 'mod',
          cost: getModCost(selected, mod.id),
        });
      }
    }
  }

  if (candidates.length === 0 && nextSite) {
    candidates.push({
      label: `${nextSite.order}台目「${nextSite.name}」を出店`,
      targetType: 'site',
      cost: nextSite.unlockCost,
    });
  }

  candidates.sort((a, b) => a.cost - b.cost);

  const liquidCash = state.cash;
  let chosen: NextGoalCandidate | undefined;

  // Prefer the best affordable site or milestone, otherwise cheapest upcoming target
  const affordable = candidates.filter((c) => c.cost <= liquidCash);
  if (affordable.length > 0) {
    // Prioritize unlocking a new site if affordable, otherwise highest-impact affordable item
    chosen = affordable.find((c) => c.targetType === 'site') ?? affordable[affordable.length - 1];
  } else if (candidates.length > 0) {
    chosen = candidates[0];
  }

  if (!chosen) {
    if (state.stats.totalRevenue < GRAND_GOAL_REVENUE) {
      return {
        totalRevenuePerSec,
        totalSalesPerSec,
        feverMultiplier,
        feverBoostPotentialMultiplier,
        superFeverActive,
        eraProgressRatio,
        grandGoalProgressRatio,
        nextGoalLabel: '大目標：累計売上 ¥1兆を達成しよう',
        nextGoalTargetType: 'era',
        nextGoalCost: GRAND_GOAL_REVENUE,
        nextGoalAffordable: false,
      };
    }
    const loopLv = state.globalUpgrades.infiniteVendingLoop || 0;
    const loopCost = getGlobalUpgradeCost('infiniteVendingLoop', loopLv);
    return {
      totalRevenuePerSec,
      totalSalesPerSec,
      feverMultiplier,
      feverBoostPotentialMultiplier,
      superFeverActive,
      eraProgressRatio,
      grandGoalProgressRatio,
      nextGoalLabel: `宇宙ぐるっと無限チェーン (Lv.${loopLv + 1})`,
      nextGoalTargetType: 'endless',
      nextGoalCost: loopCost,
      nextGoalAffordable: liquidCash >= loopCost,
    };
  }

  return {
    totalRevenuePerSec,
    totalSalesPerSec,
    feverMultiplier,
    feverBoostPotentialMultiplier,
    superFeverActive,
    eraProgressRatio,
    grandGoalProgressRatio,
    nextGoalLabel: chosen.label,
    nextGoalTargetType: chosen.targetType,
    nextGoalCost: chosen.cost,
    nextGoalAffordable: liquidCash >= chosen.cost,
  };
}

/**
 * First-minute onboarding step:
 * 1: Collect gleaming coins from coin hopper
 * 2: Tap "補充する" to restock & taste speed bonus
 * 3: Buy first upgrade in the "強化" menu
 * 0: Done (or Era 2+ / >= 2 machines)
 */
export function getOnboardingStep(state: GameState): 0 | 1 | 2 | 3 {
  if (state.era >= 2 || state.machines.length >= 2) return 0;
  if (state.stats.totalManualCollects < 1) return 1;
  if (state.stats.totalManualRestocks < 1) return 2;
  const totalUpgrades =
    Object.values(state.globalUpgrades).reduce((acc, lv) => acc + (lv || 0), 0) +
    state.machines.reduce(
      (acc, m) => acc + Object.values(m.mods).filter(Boolean).length + (m.chassisTier === 'retro' ? 0 : 1),
      0,
    );
  if (totalUpgrades < 1) return 3;
  return 0;
}

export function isFeverFeatureUnlocked(state: GameState): boolean {
  if (state.feverRemainingSec > 0 || state.feverCharge >= 0.01) return true;
  if (getOnboardingStep(state) > 0) return false;
  return state.era >= 2 || state.machines.length >= 2 || state.stats.totalSold >= 18;
}

export function isExpansionFeatureUnlocked(state: GameState): boolean {
  if (state.era >= 2 || state.machines.length >= 2) return true;
  if (getOnboardingStep(state) > 0) return false;
  const secondSite = SITES[1];
  const uncollectedTotal = state.machines.reduce((sum, m) => sum + m.uncollectedCash, 0);
  return (
    state.stats.totalRevenue >= 1800 ||
    (secondSite ? state.cash + uncollectedTotal >= secondSite.unlockCost * 0.45 : false)
  );
}

export function isMultiMachineUiUnlocked(state: GameState): boolean {
  return state.machines.length >= 2;
}

export function isDrinkSwapUnlocked(state: GameState): boolean {
  return state.unlockedDrinkIds.length > 4 || state.era >= 2;
}
