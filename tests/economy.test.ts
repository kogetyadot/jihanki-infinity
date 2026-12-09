import { describe, expect, it } from 'vitest';
import {
  DRINKS,
  GRAND_GOAL_REVENUE,
  MACHINE_MODS,
  SITES,
  GLOBAL_UPGRADES,
  CHASSIS_ORDER,
} from '../src/data/catalog';
import {
  computeGlobalMetrics,
  computeMachineMetrics,
  getChassisUpgradeCost,
  getGlobalUpgradeCost,
  getManualRestockBatch,
  getModCost,
  getOnboardingStep,
  isChassisUnlockedInTech,
  isDrinkSwapUnlocked,
  isExpansionFeatureUnlocked,
  isFeverFeatureUnlocked,
  isModUnlocked,
  isMultiMachineUiUnlocked,
} from '../src/core/EconomyEngine';
import { GamePresetId, GameSimulation } from '../src/core/GameSimulation';
import {
  computeOfflineReport,
  deserializeAndSanitizeState,
  loadGame,
  OFFLINE_MAX_ELAPSED_SEC,
  SAVE_STORAGE_KEY,
  saveGame,
  serializeState,
} from '../src/core/SaveSystem';
import { GameState, GlobalUpgradeId, MachineModId, SiteId } from '../src/types/game';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function assertNoInvalidNumbers(state: GameState): void {
  expect(Number.isFinite(state.cash)).toBe(true);
  expect(state.cash).toBeGreaterThanOrEqual(0);
  expect(Number.isFinite(state.feverCharge)).toBe(true);
  expect(Number.isFinite(state.feverRemainingSec)).toBe(true);
  expect(Number.isFinite(state.stats.totalRevenue)).toBe(true);
  expect(Number.isFinite(state.stats.totalSold)).toBe(true);
  expect(Number.isFinite(state.stats.playTimeSec)).toBe(true);
  expect(Number.isFinite(state.stats.peakRevenuePerSec)).toBe(true);

  for (const m of state.machines) {
    expect(Number.isFinite(m.stock)).toBe(true);
    expect(m.stock).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(m.uncollectedCash)).toBe(true);
    expect(m.uncollectedCash).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(m.lifetimeSold)).toBe(true);
    expect(Number.isFinite(m.lifetimeRevenue)).toBe(true);
    const metrics = computeMachineMetrics(state, m);
    expect(Number.isFinite(metrics.avgPrice)).toBe(true);
    expect(Number.isFinite(metrics.salesPerSec)).toBe(true);
    expect(Number.isFinite(metrics.revenuePerSec)).toBe(true);
    expect(Number.isFinite(metrics.hopperCapacity)).toBe(true);
    expect(Number.isFinite(metrics.autoRestockPerSec)).toBe(true);
  }
}

describe('Jihanki Infinity Economy & Simulation', () => {
  it('1. Handles initial sales, manual restock, manual collect, active Fever & Golden Can without NaN/Infinity', () => {
    const sim = new GameSimulation(undefined, 123);
    sim.startGame();

    const initialState = sim.getState();
    expect(initialState.era).toBe(1);
    expect(initialState.machines).toHaveLength(1);
    expect(initialState.machines[0].id).toBe('m_alley');

    const startStock = initialState.machines[0].stock;
    const events = sim.update(4);
    expect(events.some((e) => e.type === 'sold')).toBe(true);

    const m1 = sim.getSelectedMachine();
    expect(m1.stock).toBeLessThan(startStock);
    expect(m1.uncollectedCash).toBeGreaterThan(0);
    expect(m1.lifetimeSold).toBeGreaterThan(0);
    expect(sim.getState().stats.totalSold).toBeGreaterThan(0);

    // Manual collect transfers hopper cash to player cash
    const uncollectedBefore = m1.uncollectedCash;
    const cashBeforeCollect = sim.getState().cash;
    const collectRes = sim.collectMachine(m1.id);
    expect(collectRes.ok).toBe(true);
    expect(m1.uncollectedCash).toBe(0);
    expect(sim.getState().cash).toBeCloseTo(cashBeforeCollect + uncollectedBefore, 4);
    expect(m1.manualCollects).toBe(1);

    // Manual restock is FREE (wholesalePerBottle === 0), adds generous batch (>= 8), and grants 60s MasterTune
    const m1Metrics = sim.getMachineMetrics(m1.id);
    expect(m1Metrics.wholesalePerBottle).toBe(0);
    const batch = getManualRestockBatch(sim.getState(), m1);
    expect(batch).toBe(9); // Math.max(8, Math.ceil(24 * 0.35))
    const stockBeforeRestock = m1.stock;
    const cashBeforeRestock = sim.getState().cash;
    const restockRes = sim.restockMachine(m1.id);
    expect(restockRes.ok).toBe(true);
    expect(m1.stock).toBeGreaterThan(stockBeforeRestock);
    expect(sim.getState().cash).toBeCloseTo(cashBeforeRestock, 6);
    expect(m1.masterTuneRemaining).toBe(60);
    expect(m1.manualRestocks).toBe(1);

    // Pump fever 5 times to ignite Fever
    for (let i = 0; i < 5; i++) {
      sim.pumpFever();
    }
    expect(sim.getState().feverRemainingSec).toBeGreaterThan(0);
    expect(sim.getGlobalMetrics().feverMultiplier).toBeGreaterThanOrEqual(3);

    // Golden can spawns deterministically when cooled down and grants cash + extends fever
    sim.getState().goldenCan.cooldownSec = 0.5;
    const spawnEvents = sim.update(1);
    expect(spawnEvents.some((e) => e.type === 'golden_can_spawned')).toBe(true);
    expect(sim.getState().goldenCan.active).toBe(true);

    const cashBeforeGolden = sim.getState().cash;
    const goldenRes = sim.claimGoldenCan();
    expect(goldenRes.ok).toBe(true);
    expect(sim.getState().cash).toBeGreaterThan(cashBeforeGolden);
    expect(sim.getState().goldenCan.active).toBe(false);

    assertNoInvalidNumbers(sim.getState());
  });

  it('2. Guarantees zero softlock via free restock (wholesalePerBottle=0) and vendInstant empty-shelf refill even when cash=0, stock=0', () => {
    const sim = new GameSimulation(undefined, 77);
    sim.startGame();
    const state = sim.getState();
    const m1 = state.machines[0];

    state.cash = 0;
    m1.stock = 0;
    m1.uncollectedCash = 0;

    expect(sim.getMachineMetrics(m1.id).wholesalePerBottle).toBe(0);

    // Tapping vendInstant on an empty shelf smoothly delegates to free restock!
    const vendOnEmptyRes = sim.vendInstant(m1.id);
    expect(vendOnEmptyRes.ok).toBe(true);
    expect(m1.stock).toBeGreaterThanOrEqual(8);
    expect(m1.masterTuneRemaining).toBe(60);
    expect(state.cash).toBe(0);

    // Empty again and call restockMachine directly with cash=0
    m1.stock = 0;
    const restockRes = sim.restockMachine(m1.id);
    expect(restockRes.ok).toBe(true);
    expect(m1.stock).toBeGreaterThanOrEqual(8);
    assertNoInvalidNumbers(state);
  });

  it('3. Preserves Machine #1 identity, rename, drink swap, and supports Era 5 cosmic + all 8 mods retrofit', () => {
    const sim = new GameSimulation(undefined, 99);
    sim.startGame();

    // Rename Machine #1 and record early history
    expect(sim.renameMachine('m_alley', '伝説の1号機').ok).toBe(true);
    sim.update(5);
    const earlySold = sim.getMachine('m_alley')!.lifetimeSold;
    expect(earlySold).toBeGreaterThan(0);

    // Unlock later sites and Era 5 tech
    const state = sim.getState();
    state.cash = 10_000_000_000_000;
    for (const site of SITES.slice(1)) {
      expect(sim.unlockSite(site.id).ok).toBe(true);
    }
    expect(state.era).toBe(5);

    // Machine #1 is STILL present with its custom name & accumulated lifetime history
    const m1 = sim.getMachine('m_alley')!;
    expect(m1).toBeDefined();
    expect(m1.customName).toBe('伝説の1号機');
    expect(m1.lifetimeSold).toBeGreaterThanOrEqual(earlySold);

    // Swap drink slots to Era 5 drinks on Machine #1
    expect(sim.setMachineSlot('m_alley', 0, 'galaxy_drop').ok).toBe(true);
    expect(sim.setMachineSlot('m_alley', 1, 'aurora_nectar').ok).toBe(true);
    expect(m1.slots[0]).toBe('galaxy_drop');

    // Retrofit Machine #1 to Cosmic chassis & install ALL 8 mods!
    expect(isChassisUnlockedInTech(sim.getState(), 'cosmic')).toBe(true);
    expect(sim.upgradeMachineChassis('m_alley', 'cosmic').ok).toBe(true);
    expect(m1.chassisTier).toBe('cosmic');

    for (const mod of MACHINE_MODS) {
      expect(isModUnlocked(sim.getState(), mod.id)).toBe(true);
      expect(sim.installMachineMod('m_alley', mod.id).ok).toBe(true);
      expect(m1.mods[mod.id]).toBe(true);
    }

    // Verify legendPlaque Founding Legend bonus applies strongly to Machine #1
    const m1Metrics = computeMachineMetrics(sim.getState(), m1);
    expect(m1Metrics.foundingLegendMultiplier).toBeGreaterThan(Math.pow(1.6, 4));
    expect(m1Metrics.maxStock).toBeGreaterThan(1000);
    assertNoInvalidNumbers(sim.getState());
  });

  it('4. Supports Save/Load JSON roundtrip, corrupted/partial sanitization, and offline progress calculation', () => {
    const storage = createMemoryStorage();
    const sim = new GameSimulation(undefined, 55);
    sim.applyPresetState('network-map');
    sim.renameMachine('m_alley', '大切な1号機');
    sim.getState().vendComboCount = 7;
    sim.getState().vendComboRemaining = 2.5;

    const original = sim.getState();
    expect(saveGame(original, storage)).toBe(true);
    const raw = storage.getItem(SAVE_STORAGE_KEY);
    expect(raw).toBeTruthy();

    // Roundtrip deserialization & sanitization (resets live combo on load, preserves milestones)
    const sanitized = deserializeAndSanitizeState(raw!);
    expect(sanitized).not.toBeNull();
    expect(sanitized!.machines.find((m) => m.id === 'm_alley')?.customName).toBe('大切な1号機');
    expect(sanitized!.machines).toHaveLength(5);
    expect(sanitized!.vendComboCount).toBe(0);
    expect(sanitized!.vendComboRemaining).toBe(0);
    expect(sanitized!.claimedMilestoneIds.length).toBeGreaterThan(0);
    expect(sanitized!.stats.totalManualVends).toBe(original.stats.totalManualVends);

    // Partial/version-bumped JSON missing newer fields still loads cleanly
    const partialJson = JSON.stringify({
      version: 0,
      cash: 2500,
      era: 2,
      machines: [{ siteId: 'alley', stock: 10, customName: 'レトロ君', lifetimeSold: 77 }],
      globalUpgrades: { speedLoader: 2 },
    });
    const recovered = deserializeAndSanitizeState(partialJson);
    expect(recovered).not.toBeNull();
    expect(recovered!.machines[0].customName).toBe('レトロ君');
    expect(recovered!.machines[0].lifetimeSold).toBe(77);
    expect(recovered!.globalUpgrades.partTimeRestock).toBe(0);
    expect(recovered!.claimedMilestoneIds).toEqual([]);
    expect(recovered!.stats.totalManualVends).toBe(0);

    // Offline report gating (< 15s -> null; >= 15s -> positive; > 8h -> capped)
    expect(computeOfflineReport(original, 10)).toBeNull();
    const report1h = computeOfflineReport(original, 3600);
    expect(report1h).not.toBeNull();
    expect(report1h!.cappedSec).toBe(3600);
    expect(report1h!.earnedCash).toBeGreaterThan(0);
    expect(report1h!.soldBottles).toBeGreaterThan(0);

    const report24h = computeOfflineReport(original, 24 * 3600);
    expect(report24h!.cappedSec).toBe(OFFLINE_MAX_ELAPSED_SEC);

    // Verify loadGame applies offline progress when timestamp is 1 hour old
    const savedObj = JSON.parse(serializeState(original));
    savedObj.stats.lastSavedAtMs = Date.now() - 3600 * 1000;
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(savedObj));
    const loaded = loadGame(storage, Date.now());
    expect(loaded).not.toBeNull();
    expect(loaded!.offlineReport).not.toBeNull();
    expect(loaded!.offlineReport!.earnedCash).toBeGreaterThan(0);
    expect(loaded!.state.cash).toBeGreaterThan(original.cash);
  });

  it('5. Progresses cleanly from Era 1 through Era 5 to >= ¥1兆 cumulative revenue without stalls or walls', () => {
    const sim = new GameSimulation(undefined, 2026);
    sim.startGame();

    const eraUnlockTimes: Partial<Record<number, number>> = {};
    eraUnlockTimes[1] = 0;

    let timeToGrandGoal = -1;
    const maxSimSeconds = 750; // target 420-620s

    for (let sec = 1; sec <= maxSimSeconds; sec++) {
      // Simulate realistic active player cadence:
      // - Occasional tactile vendInstant taps in early game (every 3s in Era 1)
      // - Collect coins periodically when hopper accumulates
      // - Free restock when stock dips
      // - Pump fever every 10s, claim Golden Can when active
      if (sim.getState().era === 1 && sec % 3 === 0) {
        sim.vendInstant();
      }
      if (sec % 10 === 0) {
        sim.pumpFever();
      }
      if (sim.getState().goldenCan.active && sec % 3 === 0) {
        sim.claimGoldenCan();
      }

      // Active servicing: collect and restock any needing machine
      for (const m of sim.getState().machines) {
        const metrics = computeMachineMetrics(sim.getState(), m);
        if (m.uncollectedCash > 0 && (sec % 5 === 0 || m.uncollectedCash >= metrics.hopperCapacity * 0.5)) {
          sim.collectMachine(m.id);
        }
        if (m.stock < metrics.maxStock * 0.35 && (metrics.autoRestockPerSec < metrics.salesPerSec || sec % 20 === 0)) {
          sim.restockMachine(m.id);
        }
      }

      // Smart greedy investment loop (mirrors what an attentive player buys)
      let boughtSomething = true;
      let guard = 0;
      while (boughtSomething && guard < 12) {
        boughtSomething = false;
        guard++;
        const state = sim.getState();

        // 1. Unlock next site as soon as affordable
        const ownedSites = new Set(state.machines.map((m) => m.siteId));
        const nextSite = SITES.find((s) => !ownedSites.has(s.id));
        if (nextSite && state.cash >= nextSite.unlockCost) {
          if (sim.unlockSite(nextSite.id).ok) {
            boughtSomething = true;
            continue;
          }
        }

        // 2. Equip highest-era unlocked drinks on machines!
        const availableDrinks = DRINKS.filter((d) => d.era <= state.era).sort(
          (a, b) => b.basePrice - a.basePrice,
        );
        for (const m of state.machines) {
          for (let sIdx = 0; sIdx < 4; sIdx++) {
            const desired = availableDrinks[Math.min(sIdx, availableDrinks.length - 1)];
            if (desired && m.slots[sIdx] !== desired.id) {
              const currentDef = DRINKS.find((d) => d.id === m.slots[sIdx]);
              if (!currentDef || desired.basePrice > currentDef.basePrice) {
                sim.setMachineSlot(m.id, sIdx as 0 | 1 | 2 | 3, desired.id);
              }
            }
          }
        }

        // 3. Find cheapest affordable upgrade among GlobalUpgrades, Chassis, or Mods on active/best machines
        interface BuyOption {
          cost: number;
          exec: () => boolean;
        }
        const options: BuyOption[] = [];

        for (const upg of GLOBAL_UPGRADES) {
          const lv = state.globalUpgrades[upg.id] || 0;
          if (lv >= upg.maxLevel || upg.era > state.era) continue;
          if (upg.requiresUpgrade && (state.globalUpgrades[upg.requiresUpgrade] || 0) < 1) continue;
          const cost = getGlobalUpgradeCost(upg.id, lv);
          if (cost <= state.cash) {
            options.push({
              cost,
              exec: () => sim.buyGlobalUpgrade(upg.id).ok,
            });
          }
        }

        for (const m of state.machines) {
          const cIdx = CHASSIS_ORDER.indexOf(m.chassisTier);
          const nextTier = CHASSIS_ORDER[cIdx + 1];
          if (nextTier && isChassisUnlockedInTech(state, nextTier)) {
            const cost = getChassisUpgradeCost(m, nextTier);
            if (cost <= state.cash) {
              options.push({
                cost,
                exec: () => sim.upgradeMachineChassis(m.id, nextTier).ok,
              });
            }
          }
          for (const mod of MACHINE_MODS) {
            if (!m.mods[mod.id] && isModUnlocked(state, mod.id)) {
              const cost = getModCost(m, mod.id);
              if (cost <= state.cash) {
                options.push({
                  cost,
                  exec: () => sim.installMachineMod(m.id, mod.id).ok,
                });
              }
            }
          }
        }

        options.sort((a, b) => a.cost - b.cost);
        // Save up for next site if we're already > 75% of the way to unlocking it!
        if (nextSite && state.cash >= nextSite.unlockCost * 0.75 && options[0]?.cost > nextSite.unlockCost * 0.25) {
          break;
        }
        if (options.length > 0 && options[0].exec()) {
          boughtSomething = true;
        }
      }

      sim.update(1);

      const st = sim.getState();
      if (!eraUnlockTimes[st.era]) {
        eraUnlockTimes[st.era] = sec;
        const mNow = sim.getGlobalMetrics();
        console.info(`[Era ${st.era} @ ${sec}s]`, {
          cash: Math.round(st.cash),
          totalRev: Math.round(st.stats.totalRevenue),
          revPerSec: Math.round(mNow.totalRevenuePerSec),
          sites: st.machines.length,
          fever: st.feverRemainingSec > 0 ? mNow.feverMultiplier : 1,
          upgs: Object.entries(st.globalUpgrades).filter(([, v]) => v > 0).map(([k, v]) => `${k}:${v}`).join(','),
        });
      }
      if (timeToGrandGoal < 0 && st.stats.totalRevenue >= GRAND_GOAL_REVENUE) {
        timeToGrandGoal = sec;
        break;
      }
    }

    const finalState = sim.getState();
    const gm = sim.getGlobalMetrics();

    // Useful diagnostic output visible in Vitest stdout
    console.info('[Economy Balance Walk]', {
      eraUnlockTimesSec: eraUnlockTimes,
      timeToGrandGoalSec: timeToGrandGoal,
      finalRevenue: finalState.stats.totalRevenue,
      finalSold: finalState.stats.totalSold,
      finalRevenuePerSec: gm.totalRevenuePerSec,
      sitesUnlocked: finalState.machines.length,
      milestonesClaimed: finalState.claimedMilestoneIds.length,
      upgs: Object.entries(finalState.globalUpgrades).filter(([, v]) => v > 0).map(([k, v]) => `${k}:${v}`).join(','),
      machines: finalState.machines.map((m) => `${m.siteId}:${m.chassisTier}(${Object.values(m.mods).filter(Boolean).length}m)`).join(','),
    });

    expect(eraUnlockTimes[2]).toBeDefined();
    expect(eraUnlockTimes[2]!).toBeGreaterThanOrEqual(20);
    expect(eraUnlockTimes[2]!).toBeLessThanOrEqual(80);

    expect(eraUnlockTimes[3]).toBeDefined();
    expect(eraUnlockTimes[3]!).toBeGreaterThanOrEqual(90);
    expect(eraUnlockTimes[3]!).toBeLessThanOrEqual(220);

    expect(eraUnlockTimes[4]).toBeDefined();
    expect(eraUnlockTimes[4]!).toBeGreaterThanOrEqual(200);
    expect(eraUnlockTimes[4]!).toBeLessThanOrEqual(400);

    expect(eraUnlockTimes[5]).toBeDefined();
    expect(eraUnlockTimes[5]!).toBeGreaterThanOrEqual(310);
    expect(eraUnlockTimes[5]!).toBeLessThanOrEqual(540);

    expect(timeToGrandGoal).toBeGreaterThanOrEqual(380);
    expect(timeToGrandGoal).toBeLessThanOrEqual(660);
    expect(finalState.milestoneGrandReached).toBe(true);
    expect(finalState.stats.totalRevenue).toBeGreaterThanOrEqual(GRAND_GOAL_REVENUE);
    assertNoInvalidNumbers(finalState);
  });

  it('6. Builds all 8 deterministic test presets cleanly with era5-cosmic reaching ¥1兆+/秒 scale', () => {
    const presets: GamePresetId[] = [
      'title',
      'machine-early',
      'door-open-restock',
      'network-map',
      'era5-cosmic',
      'machine1-retrofitted',
      'upgrade-drawer',
      'milestone-clear',
    ];

    for (const preset of presets) {
      const sim = new GameSimulation(undefined, 42);
      const state = sim.applyPresetState(preset);
      assertNoInvalidNumbers(state);
      const gm = sim.getGlobalMetrics();
      expect(Number.isFinite(gm.totalRevenuePerSec)).toBe(true);
    }

    const cosmicSim = new GameSimulation(undefined, 42);
    cosmicSim.applyPresetState('era5-cosmic');
    const cosmicRevPerSec = cosmicSim.getGlobalMetrics().totalRevenuePerSec;
    console.info('[Preset era5-cosmic]', { totalRevenuePerSec: cosmicRevPerSec });
    expect(cosmicSim.getSelectedMachine().siteId).toBe('nexus');
    expect(cosmicSim.getSelectedMachine().chassisTier).toBe('cosmic');
    expect(cosmicSim.getState().goldenCan.active).toBe(true);
    expect(cosmicRevPerSec).toBeGreaterThanOrEqual(1_000_000_000_000);

    const m1Sim = new GameSimulation(undefined, 42);
    m1Sim.applyPresetState('machine1-retrofitted');
    expect(m1Sim.getSelectedMachine().id).toBe('m_alley');
    expect(m1Sim.getSelectedMachine().chassisTier).toBe('cosmic');
    for (const mod of MACHINE_MODS) {
      expect(m1Sim.getSelectedMachine().mods[mod.id]).toBe(true);
    }

    const clearSim = new GameSimulation(undefined, 42);
    clearSim.applyPresetState('milestone-clear');
    expect(clearSim.getState().milestoneGrandReached).toBe(true);
    expect(clearSim.getState().milestoneGrandDismissed).toBe(false);
    expect(clearSim.getState().stats.totalRevenue).toBeGreaterThanOrEqual(GRAND_GOAL_REVENUE);
  });

  it('7. Dynamically throttles sold visual events with 0.08s floor (<= 13/sec) even at high sales/sec', () => {
    const sim = new GameSimulation(undefined, 42);
    sim.applyPresetState('era5-cosmic');

    let totalSoldEventsOnNexus = 0;
    for (let frame = 0; frame < 60; frame++) {
      // 60 frames * (1/60)s = 1.0 second
      const events = sim.update(1 / 60);
      totalSoldEventsOnNexus += events.filter(
        (e) => e.type === 'sold' && e.machineId === 'm_nexus',
      ).length;
    }
    expect(totalSoldEventsOnNexus).toBeGreaterThanOrEqual(5);
    expect(totalSoldEventsOnNexus).toBeLessThanOrEqual(13);
  });

  it('8. Guides players through Steps 1->2->3->0 (vendInstant -> restock -> upgrade) and exposes quickBuyCandidate', () => {
    const sim = new GameSimulation(undefined, 101);
    sim.startGame();
    const state = sim.getState();

    // Fresh start: Step 1 (vendInstant), cash=120, stock=18, uncollected=150
    expect(state.cash).toBe(120);
    expect(state.machines[0].stock).toBe(18);
    expect(state.machines[0].uncollectedCash).toBe(150);
    expect(getOnboardingStep(state)).toBe(1);
    expect(isFeverFeatureUnlocked(state)).toBe(false);
    expect(isExpansionFeatureUnlocked(state)).toBe(false);
    expect(isMultiMachineUiUnlocked(state)).toBe(false);
    expect(isDrinkSwapUnlocked(state)).toBe(false);

    // Quick-Buy candidate recommends cheapest Era 1 upgrade/mod (ledCanopy ¥160) with progressRatio 120/160 = 0.75
    const initialQb = sim.getGlobalMetrics().quickBuyCandidate;
    expect(initialQb).not.toBeNull();
    expect(initialQb!.cost).toBe(160);
    expect(initialQb!.affordable).toBe(false);
    expect(initialQb!.progressRatio).toBeCloseTo(120 / 160, 4);

    // Step 1 -> Step 2 after manual vendInstant (also puts cash >= 160 so Quick-Buy becomes affordable!)
    expect(sim.vendInstant('m_alley').ok).toBe(true);
    expect(state.stats.totalManualVends).toBe(1);
    expect(getOnboardingStep(state)).toBe(2);
    expect(sim.getGlobalMetrics().quickBuyCandidate!.affordable).toBe(true);

    // Step 2 -> Step 3 after free manual restock
    expect(sim.restockMachine('m_alley').ok).toBe(true);
    expect(getOnboardingStep(state)).toBe(3);

    // Step 3 -> Completed (0) after purchasing first upgrade
    expect(sim.buyGlobalUpgrade('speedLoader').ok).toBe(true);
    expect(getOnboardingStep(state)).toBe(0);

    // Fever unlocks after 18 bottles sold (or feverCharge >= 0.01 from vendInstant)
    expect(isFeverFeatureUnlocked(state)).toBe(true);

    // Expansion unlocks as player approaches 2nd site
    state.stats.totalRevenue = 1800;
    expect(isExpansionFeatureUnlocked(state)).toBe(true);

    // Multi-machine UI and drink swap unlock when 2nd site opens
    state.cash = 20000;
    expect(sim.unlockSite('station').ok).toBe(true);
    expect(isMultiMachineUiUnlocked(state)).toBe(true);
    expect(isDrinkSwapUnlocked(state)).toBe(true);
  });

  it('9. Reports feverBoostPotentialMultiplier >= 3 when inactive and applies 1.5x Super Fever combo with MasterTune', () => {
    const sim = new GameSimulation(undefined, 321);
    sim.startGame();

    // Inactive Fever: feverMultiplier is 1, but potential multiplier is >= 3
    expect(sim.getState().feverRemainingSec).toBe(0);
    expect(sim.getState().superFeverActive).toBe(false);
    const inactiveGm = sim.getGlobalMetrics();
    expect(inactiveGm.feverMultiplier).toBe(1);
    expect(inactiveGm.feverBoostPotentialMultiplier).toBeGreaterThanOrEqual(3);
    expect(inactiveGm.superFeverActive).toBe(false);

    // Activate normal Fever (no MasterTune active)
    const m1 = sim.getSelectedMachine();
    m1.masterTuneRemaining = 0;
    const baseRevPerSec = sim.getGlobalMetrics().totalRevenuePerSec;
    for (let i = 0; i < 5; i++) {
      sim.pumpFever();
    }
    expect(sim.getState().feverRemainingSec).toBeGreaterThan(0);
    expect(sim.getState().superFeverActive).toBe(false);
    const normalFeverGm = sim.getGlobalMetrics();
    expect(normalFeverGm.feverMultiplier).toBeCloseTo(inactiveGm.feverBoostPotentialMultiplier, 6);
    expect(normalFeverGm.superFeverActive).toBe(false);
    expect(normalFeverGm.totalRevenuePerSec).toBeCloseTo(
      baseRevPerSec * normalFeverGm.feverMultiplier,
      4,
    );

    // Expire Fever, grant MasterTune via manual restock, then ignite Fever -> Super Fever!
    sim.update(60);
    expect(sim.getState().feverRemainingSec).toBe(0);
    expect(sim.getState().superFeverActive).toBe(false);

    sim.getState().cash = 10000;
    m1.stock = Math.max(0, m1.maxStock - 4);
    expect(sim.restockMachine(m1.id).ok).toBe(true);
    expect(m1.masterTuneRemaining).toBe(60);

    const tunedBaseRevPerSec = sim.getGlobalMetrics().totalRevenuePerSec;
    sim.drainEvents();
    for (let i = 0; i < 5; i++) {
      sim.pumpFever();
    }
    const events = sim.drainEvents();
    const feverEvt = events.find((e) => e.type === 'fever_started');
    expect(feverEvt).toBeDefined();
    if (feverEvt && feverEvt.type === 'fever_started') {
      expect(feverEvt.superFever).toBe(true);
      expect(feverEvt.multiplier).toBeCloseTo(inactiveGm.feverBoostPotentialMultiplier * 1.5, 6);
    }

    const superGm = sim.getGlobalMetrics();
    expect(sim.getState().superFeverActive).toBe(true);
    expect(superGm.superFeverActive).toBe(true);
    expect(superGm.feverMultiplier).toBeCloseTo(inactiveGm.feverBoostPotentialMultiplier * 1.5, 6);
    expect(superGm.totalRevenuePerSec).toBeCloseTo(
      tunedBaseRevPerSec * superGm.feverMultiplier,
      4,
    );

    // Verify Super Fever resets when Fever expires
    sim.update(60);
    expect(sim.getState().feverRemainingSec).toBe(0);
    expect(sim.getState().superFeverActive).toBe(false);
    expect(sim.getGlobalMetrics().superFeverActive).toBe(false);

    // Verify presets invariants
    const m1RetroSim = new GameSimulation(undefined, 42);
    m1RetroSim.applyPresetState('machine1-retrofitted');
    expect(m1RetroSim.getState().feverCharge).toBe(100);
    expect(m1RetroSim.getState().feverRemainingSec).toBe(0);
    expect(m1RetroSim.getGlobalMetrics().feverBoostPotentialMultiplier).toBeGreaterThanOrEqual(3);

    const doorSim = new GameSimulation(undefined, 42);
    doorSim.applyPresetState('door-open-restock');
    const doorMachine = doorSim.getSelectedMachine();
    expect(doorMachine.stock).toBeGreaterThanOrEqual(Math.ceil(doorMachine.maxStock * 0.6));
  });

  it('10. Delivers 1:1 honest multipliers, vendInstant combo/jackpot, and short-cycle mini-milestones', () => {
    const sim = new GameSimulation(undefined, 2027);
    sim.startGame();
    const state = sim.getState();
    const m1 = sim.getSelectedMachine();
    state.cash = 50000;

    // 1. Honest 1:1 multiplier verification
    const baseMetrics = computeMachineMetrics(state, m1);
    expect(sim.installMachineMod(m1.id, 'ledCanopy').ok).toBe(true);
    const afterLed = computeMachineMetrics(state, m1);
    expect(afterLed.salesPerSec / baseMetrics.salesPerSec).toBeCloseTo(1.55, 6);

    expect(sim.buyGlobalUpgrade('coldChain1').ok).toBe(true);
    const afterCold = computeMachineMetrics(state, m1);
    expect(afterCold.avgPrice / afterLed.avgPrice).toBeCloseTo(1.3, 6);

    expect(sim.buyGlobalUpgrade('speedLoader').ok).toBe(true);
    const afterSpeed = computeMachineMetrics(state, m1);
    expect(afterSpeed.salesPerSec / afterCold.salesPerSec).toBeCloseTo(1.25, 6);

    // bulkDiscount repurposed to Lucky 2x Charm (+15% jackpot, +25% speed)
    expect(sim.buyGlobalUpgrade('bulkDiscount').ok).toBe(true);
    const afterLucky = computeMachineMetrics(state, m1);
    expect(afterLucky.jackpotChance).toBeCloseTo(0.15, 6);
    expect(afterLucky.salesPerSec / afterSpeed.salesPerSec).toBeCloseTo(1.25, 6);

    // Mini-milestone first_upgrade should have fired!
    expect(state.claimedMilestoneIds).toContain('first_upgrade');

    // 2. vendInstant combo escalation & decay + sold_10 mini-milestone
    sim.drainEvents();
    m1.stock = 24;
    state.feverCharge = 0;
    const cashStart = state.cash;

    for (let i = 0; i < 10; i++) {
      expect(sim.vendInstant(m1.id).ok).toBe(true);
    }
    const events = sim.drainEvents();
    const manualSoldEvents = events.filter((e) => e.type === 'sold' && e.manual);
    expect(manualSoldEvents).toHaveLength(10);
    expect(state.vendComboCount).toBe(10);
    expect(state.vendComboRemaining).toBe(3.0);
    expect(state.cash).toBeGreaterThan(cashStart);
    expect(state.claimedMilestoneIds).toContain('sold_10');
    expect(events.some((e) => e.type === 'mini_milestone' && e.id === 'sold_10')).toBe(true);

    // Combo decays back to 0 after 3+ seconds without manual vend
    sim.update(3.5);
    expect(state.vendComboCount).toBe(0);
    expect(state.vendComboRemaining).toBe(0);
  });
});
