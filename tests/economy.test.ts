import { describe, expect, it } from 'vitest';
import {
  CHASSIS_ORDER,
  DRINK_MAP,
  GLOBAL_UPGRADES,
  GRAND_GOAL_REVENUE,
  MACHINE_MODS,
  SITES,
} from '../src/data/catalog';
import {
  computeMachineMetrics,
  getChassisUpgradeCost,
  getGlobalUpgradeCost,
  getMaxComboBonus,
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
import { GameState } from '../src/types/game';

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
    expect(m.uncollectedCash).toBe(0);
    expect(m.masterTuneRemaining).toBe(0);
    expect(Number.isFinite(m.lifetimeSold)).toBe(true);
    expect(Number.isFinite(m.lifetimeRevenue)).toBe(true);
    const metrics = computeMachineMetrics(state, m);
    expect(Number.isFinite(metrics.avgPrice)).toBe(true);
    expect(Number.isFinite(metrics.salesPerSec)).toBe(true);
    expect(Number.isFinite(metrics.revenuePerSec)).toBe(true);
    expect(Number.isFinite(metrics.hopperCapacity)).toBe(true);
    expect(Number.isFinite(metrics.autoRestockPerSec)).toBe(true);
    expect(metrics.autoCollectRatio).toBe(1.0);
    expect(metrics.masterTuneMultiplier).toBe(1.0);
  }
}

describe('Jihanki Infinity Economy & Simulation', () => {
  it('1. Pays direct cash on ALL passive & manual sales (uncollectedCash=0), free full restock, Auto-Fever & Golden Can', () => {
    const sim = new GameSimulation(undefined, 123);
    sim.startGame();

    const initialState = sim.getState();
    expect(initialState.era).toBe(1);
    expect(initialState.machines).toHaveLength(1);
    expect(initialState.machines[0].id).toBe('m_alley');
    expect(initialState.machines[0].uncollectedCash).toBe(0);

    const startCash = initialState.cash;
    const startStock = initialState.machines[0].stock;
    const events = sim.update(4);
    const soldEvt = events.find((e) => e.type === 'sold');
    expect(soldEvt).toBeDefined();
    if (soldEvt && soldEvt.type === 'sold') {
      expect(soldEvt.isIc).toBe(true);
    }

    const m1 = sim.getSelectedMachine();
    expect(m1.stock).toBeLessThan(startStock);
    expect(m1.uncollectedCash).toBe(0);
    expect(sim.getState().cash).toBeGreaterThan(startCash);
    expect(m1.lifetimeSold).toBeGreaterThan(0);
    expect(sim.getState().stats.totalSold).toBeGreaterThan(0);
    expect(sim.getState().feverCharge).toBeGreaterThan(0);

    // collectMachine is a clean fallback stub since all revenue goes straight to cash
    const collectRes = sim.collectMachine(m1.id);
    expect(collectRes.ok).toBe(false);

    // Free full restock (spent = 0, no masterTune)
    const m1Metrics = sim.getMachineMetrics(m1.id);
    expect(m1Metrics.wholesalePerBottle).toBe(0);
    expect(m1Metrics.masterTuneMultiplier).toBe(1.0);
    const cashBeforeRestock = sim.getState().cash;
    const feverBeforeRestock = sim.getState().feverCharge;
    const restockRes = sim.restockMachine(m1.id);
    expect(restockRes.ok).toBe(true);
    expect(restockRes.message).toBe('満タン補充！');
    expect(m1.stock).toBe(m1Metrics.maxStock);
    expect(sim.getState().cash).toBeCloseTo(cashBeforeRestock, 6);
    expect(m1.masterTuneRemaining).toBe(0);
    expect(sim.getState().feverCharge).toBeCloseTo(Math.min(100, feverBeforeRestock + 14), 4);
    expect(m1.manualRestocks).toBe(1);

    // activateFever works directly as a test/preset hook
    expect(sim.activateFever().ok).toBe(true);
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

  it('2. Guarantees zero softlock: vendInstant refills to 100% full stock for free (+14 fever) on empty, and idle anti-softlock rescues stock < 1', () => {
    const sim = new GameSimulation(undefined, 77);
    sim.startGame();
    const state = sim.getState();
    const m1 = state.machines[0];

    state.cash = 0;
    m1.stock = 0;
    m1.uncollectedCash = 0;
    state.feverCharge = 20;
    sim.drainEvents();

    expect(sim.getMachineMetrics(m1.id).wholesalePerBottle).toBe(0);

    // Tapping vendInstant on an empty shelf refills to 100% full stock for free and adds +14 fever!
    const vendOnEmptyRes = sim.vendInstant(m1.id);
    expect(vendOnEmptyRes.ok).toBe(true);
    expect(vendOnEmptyRes.message).toBe('満タン補充！');
    expect(m1.stock).toBe(m1.maxStock);
    expect(m1.masterTuneRemaining).toBe(0);
    expect(state.cash).toBe(0);
    expect(state.feverCharge).toBe(34);
    const refillEvents = sim.drainEvents();
    const restockEvt = refillEvents.find((e) => e.type === 'restocked');
    expect(restockEvt).toBeDefined();
    if (restockEvt && restockEvt.type === 'restocked') {
      expect(restockEvt.spent).toBe(0);
      expect(restockEvt.manual).toBe(true);
      expect(restockEvt.added).toBe(m1.maxStock);
    }

    // Idle anti-softlock rescues empty stock when autoRestockPerSec <= 0 and not in active combo
    m1.stock = 0;
    state.vendComboRemaining = 0;
    const idleEvents = sim.update(1);
    expect(idleEvents.some((e) => e.type === 'emergency_crate')).toBe(true);
    expect(m1.stock).toBeGreaterThanOrEqual(7); // +8 minus at most 1 sold in that tick
    assertNoInvalidNumbers(state);
  });

  it('3. Preserves Machine #1 identity, auto-upgrades drinks to top-4 highest basePrice as eras progress, and supports Era 5 cosmic + all 8 mods retrofit', () => {
    const sim = new GameSimulation(undefined, 99);
    sim.startGame();

    // Rename Machine #1 and verify Era 1 top-4 distinct drinks
    expect(sim.renameMachine('m_alley', '伝説の1号機').ok).toBe(true);
    const m1Init = sim.getMachine('m_alley')!;
    expect(new Set(m1Init.slots).size).toBe(4);
    expect(m1Init.slots).toEqual(['corn_soup', 'green_tea', 'cider_spark', 'coffee_black']);

    sim.update(5);
    const earlySold = m1Init.lifetimeSold;
    expect(earlySold).toBeGreaterThan(0);

    // Unlock 2nd site -> Era 2 -> drinks automatically upgrade to top-4 Era 1-2 drinks!
    const state = sim.getState();
    state.cash = 10_000_000_000_000;
    expect(sim.unlockSite('station').ok).toBe(true);
    expect(state.era).toBe(2);
    expect(sim.getMachine('m_alley')!.slots).toEqual([
      'energy_gold',
      'matcha_latte',
      'craft_cola',
      'corn_soup',
    ]);

    // Unlock all remaining sites -> Era 5 -> drinks automatically upgrade to top-4 Era 5 drinks!
    for (const site of SITES.slice(2)) {
      expect(sim.unlockSite(site.id).ok).toBe(true);
    }
    expect(state.era).toBe(5);

    const m1 = sim.getMachine('m_alley')!;
    expect(m1).toBeDefined();
    expect(m1.customName).toBe('伝説の1号機');
    expect(m1.lifetimeSold).toBeGreaterThanOrEqual(earlySold);
    expect(m1.slots).toEqual([
      'galaxy_drop',
      'aurora_nectar',
      'quantum_espresso',
      'nebula_ramune',
    ]);
    // Verify strictly descending basePrice & 4 distinct drinks
    expect(new Set(m1.slots).size).toBe(4);
    for (let i = 0; i < 3; i++) {
      expect(DRINK_MAP[m1.slots[i]].basePrice).toBeGreaterThan(DRINK_MAP[m1.slots[i + 1]].basePrice);
    }

    // Retrofit Machine #1 to Cosmic chassis & install ALL 8 mods!
    expect(isChassisUnlockedInTech(sim.getState(), 'cosmic')).toBe(true);
    expect(sim.upgradeMachineChassis('m_alley', 'cosmic').ok).toBe(true);
    expect(m1.chassisTier).toBe('cosmic');

    for (const mod of MACHINE_MODS) {
      expect(isModUnlocked(sim.getState(), mod.id)).toBe(true);
      expect(sim.installMachineMod('m_alley', mod.id).ok).toBe(true);
      expect(m1.mods[mod.id]).toBe(true);
    }

    const m1Metrics = computeMachineMetrics(sim.getState(), m1);
    expect(m1Metrics.foundingLegendMultiplier).toBeGreaterThan(Math.pow(1.6, 4));
    expect(m1Metrics.maxStock).toBeGreaterThan(1000);
    assertNoInvalidNumbers(sim.getState());
  });

  it('4. Migrates legacy uncollectedCash into state.cash on load, supports JSON roundtrip, and deposits offline progress directly into cash', () => {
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

    // Roundtrip deserialization & sanitization
    const sanitized = deserializeAndSanitizeState(raw!);
    expect(sanitized).not.toBeNull();
    expect(sanitized!.machines.find((m) => m.id === 'm_alley')?.customName).toBe('大切な1号機');
    expect(sanitized!.machines).toHaveLength(5);
    expect(sanitized!.vendComboCount).toBe(0);
    expect(sanitized!.vendComboRemaining).toBe(0);
    expect(sanitized!.claimedMilestoneIds.length).toBeGreaterThan(0);
    expect(sanitized!.stats.totalManualVends).toBe(original.stats.totalManualVends);

    // Legacy save with leftover uncollectedCash & masterTuneRemaining migrates cleanly with zero loss!
    const legacyJson = JSON.stringify({
      version: 0,
      cash: 2500,
      era: 2,
      machines: [
        {
          siteId: 'alley',
          stock: 10,
          uncollectedCash: 750,
          masterTuneRemaining: 45,
          customName: 'レトロ君',
          lifetimeSold: 77,
        },
        {
          siteId: 'station',
          stock: 12,
          uncollectedCash: 1250,
          masterTuneRemaining: 30,
        },
      ],
      globalUpgrades: { speedLoader: 2 },
    });
    const recovered = deserializeAndSanitizeState(legacyJson);
    expect(recovered).not.toBeNull();
    expect(recovered!.cash).toBe(2500 + 750 + 1250);
    expect(recovered!.machines[0].uncollectedCash).toBe(0);
    expect(recovered!.machines[1].uncollectedCash).toBe(0);
    expect(recovered!.machines[0].masterTuneRemaining).toBe(0);
    expect(recovered!.machines[0].customName).toBe('レトロ君');
    expect(recovered!.machines[0].lifetimeSold).toBe(77);
    expect(recovered!.machines[0].slots).toEqual([
      'energy_gold',
      'matcha_latte',
      'craft_cola',
      'corn_soup',
    ]);
    expect(recovered!.globalUpgrades.partTimeRestock).toBe(0);

    // Offline report gating (< 15s -> null; >= 15s -> positive; > 8h -> capped)
    expect(computeOfflineReport(original, 10)).toBeNull();
    const report1h = computeOfflineReport(original, 3600);
    expect(report1h).not.toBeNull();
    expect(report1h!.cappedSec).toBe(3600);
    expect(report1h!.earnedCash).toBeGreaterThan(0);
    expect(report1h!.soldBottles).toBeGreaterThan(0);

    const report24h = computeOfflineReport(original, 24 * 3600);
    expect(report24h!.cappedSec).toBe(OFFLINE_MAX_ELAPSED_SEC);

    // Verify loadGame applies offline progress directly into state.cash with uncollectedCash = 0
    const savedObj = JSON.parse(serializeState(original));
    savedObj.stats.lastSavedAtMs = Date.now() - 3600 * 1000;
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(savedObj));
    const loaded = loadGame(storage, Date.now());
    expect(loaded).not.toBeNull();
    expect(loaded!.offlineReport).not.toBeNull();
    expect(loaded!.offlineReport!.earnedCash).toBeGreaterThan(0);
    expect(loaded!.state.cash).toBeGreaterThan(original.cash);
    for (const m of loaded!.state.machines) {
      expect(m.uncollectedCash).toBe(0);
    }
  });

  it('5. Progresses cleanly from Era 1 through Era 5 to >= ¥1兆 with ZERO manual collect, ZERO manual fever button, and ZERO manual drink swap', () => {
    const sim = new GameSimulation(undefined, 2026);
    sim.startGame();

    const eraUnlockTimes: Partial<Record<number, number>> = {};
    eraUnlockTimes[1] = 0;

    let timeToGrandGoal = -1;
    let autoFeversTriggered = 0;
    const maxSimSeconds = 750;

    for (let sec = 1; sec <= maxSimSeconds; sec++) {
      // Simulate realistic active player cadence WITHOUT manual collect, manual fever button, or drink swapping:
      // - Occasional tactile vendInstant taps in early game (every 2s in Era 1, every 6s in Era 2)
      // - Claim Golden Can when active
      if (sim.getState().era === 1 && sec % 2 === 0) {
        sim.vendInstant();
      } else if (sim.getState().era === 2 && sec % 6 === 0) {
        sim.vendInstant();
      }
      if (sim.getState().goldenCan.active && sec % 3 === 0) {
        sim.claimGoldenCan();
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

        // 2. Find cheapest affordable upgrade among GlobalUpgrades, Chassis, or Mods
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
        // Save up for next site if already > 75% of the way to unlocking it
        if (nextSite && state.cash >= nextSite.unlockCost * 0.75 && options[0]?.cost > nextSite.unlockCost * 0.25) {
          break;
        }
        if (options.length > 0 && options[0].exec()) {
          boughtSomething = true;
        }
      }

      const tickEvents = sim.update(1);
      autoFeversTriggered += tickEvents.filter((e) => e.type === 'fever_started').length;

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

    console.info('[Economy Balance Walk]', {
      eraUnlockTimesSec: eraUnlockTimes,
      timeToGrandGoalSec: timeToGrandGoal,
      autoFeversTriggered,
      finalRevenue: finalState.stats.totalRevenue,
      finalSold: finalState.stats.totalSold,
      finalRevenuePerSec: gm.totalRevenuePerSec,
      sitesUnlocked: finalState.machines.length,
      milestonesClaimed: finalState.claimedMilestoneIds.length,
      upgs: Object.entries(finalState.globalUpgrades).filter(([, v]) => v > 0).map(([k, v]) => `${k}:${v}`).join(','),
      machines: finalState.machines.map((m) => `${m.siteId}:${m.chassisTier}(${Object.values(m.mods).filter(Boolean).length}m)`).join(','),
    });

    expect(autoFeversTriggered).toBeGreaterThanOrEqual(5);

    expect(eraUnlockTimes[2]).toBeDefined();
    expect(eraUnlockTimes[2]!).toBeGreaterThanOrEqual(15);
    expect(eraUnlockTimes[2]!).toBeLessThanOrEqual(90);

    expect(eraUnlockTimes[3]).toBeDefined();
    expect(eraUnlockTimes[3]!).toBeGreaterThanOrEqual(70);
    expect(eraUnlockTimes[3]!).toBeLessThanOrEqual(240);

    expect(eraUnlockTimes[4]).toBeDefined();
    expect(eraUnlockTimes[4]!).toBeGreaterThanOrEqual(160);
    expect(eraUnlockTimes[4]!).toBeLessThanOrEqual(420);

    expect(eraUnlockTimes[5]).toBeDefined();
    expect(eraUnlockTimes[5]!).toBeGreaterThanOrEqual(240);
    expect(eraUnlockTimes[5]!).toBeLessThanOrEqual(520);

    expect(timeToGrandGoal).toBeGreaterThanOrEqual(300);
    expect(timeToGrandGoal).toBeLessThanOrEqual(600);
    expect(finalState.milestoneGrandReached).toBe(true);
    expect(finalState.stats.totalRevenue).toBeGreaterThanOrEqual(GRAND_GOAL_REVENUE);
    assertNoInvalidNumbers(finalState);
  });

  it('6. Builds all 8 deterministic test presets cleanly with uncollectedCash=0, auto-slotted drinks, and era5-cosmic >= ¥1兆/秒', () => {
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
    expect(cosmicSim.getSelectedMachine().slots).toEqual([
      'galaxy_drop',
      'aurora_nectar',
      'quantum_espresso',
      'nebula_ramune',
    ]);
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
      const events = sim.update(1 / 60);
      totalSoldEventsOnNexus += events.filter(
        (e) => e.type === 'sold' && e.machineId === 'm_nexus',
      ).length;
    }
    expect(totalSoldEventsOnNexus).toBeGreaterThanOrEqual(5);
    expect(totalSoldEventsOnNexus).toBeLessThanOrEqual(13);
  });

  it('8. Guides players through Steps 1->2->0 (vendInstant -> upgrade), disables manual drink swap, and exposes quickBuyCandidate', () => {
    const sim = new GameSimulation(undefined, 101);
    sim.startGame();
    const state = sim.getState();

    // Fresh start: Step 1 (vendInstant), cash=120, stock=18, uncollectedCash=0
    expect(state.cash).toBe(120);
    expect(state.machines[0].stock).toBe(18);
    expect(state.machines[0].uncollectedCash).toBe(0);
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
    expect(state.feverCharge).toBe(8);
    expect(getOnboardingStep(state)).toBe(2);
    expect(sim.getGlobalMetrics().quickBuyCandidate!.affordable).toBe(true);
    expect(isFeverFeatureUnlocked(state)).toBe(true);

    // Step 2 -> Completed (0) after purchasing first upgrade
    expect(sim.buyGlobalUpgrade('speedLoader').ok).toBe(true);
    expect(getOnboardingStep(state)).toBe(0);

    // Expansion unlocks as player approaches 2nd site
    state.stats.totalRevenue = 1800;
    expect(isExpansionFeatureUnlocked(state)).toBe(true);

    // Multi-machine UI unlocks when 2nd site opens, while manual drink swap stays disabled (auto-upgraded)
    state.cash = 20000;
    expect(sim.unlockSite('station').ok).toBe(true);
    expect(isMultiMachineUiUnlocked(state)).toBe(true);
    expect(isDrinkSwapUnlocked(state)).toBe(false);
  });

  it('9. Auto-triggers 極冷ラッシュ at feverCharge >= 100 and upgrades to 超・極冷ラッシュ (1.5x) when vendComboCount >= 10', () => {
    const sim = new GameSimulation(undefined, 321);
    sim.startGame();

    const state = sim.getState();
    const m1 = sim.getSelectedMachine();
    expect(state.feverRemainingSec).toBe(0);
    expect(state.superFeverActive).toBe(false);
    const inactiveGm = sim.getGlobalMetrics();
    expect(inactiveGm.feverMultiplier).toBe(1);
    expect(inactiveGm.feverBoostPotentialMultiplier).toBeGreaterThanOrEqual(3);
    expect(inactiveGm.superFeverActive).toBe(false);

    // 1. Passive sales hitting feverCharge >= 100 automatically trigger normal Auto-Fever (vendComboCount < 10)
    const baseRevPerSec = sim.getGlobalMetrics().totalRevenuePerSec;
    state.feverCharge = 99;
    m1.stock = 24;
    m1.saleAccumulator = 0.99;
    sim.drainEvents();
    const passiveEvents = sim.update(1);
    const normalEvt = passiveEvents.find((e) => e.type === 'fever_started');
    expect(normalEvt).toBeDefined();
    if (normalEvt && normalEvt.type === 'fever_started') {
      expect(normalEvt.superFever).toBe(false);
      expect(normalEvt.multiplier).toBeCloseTo(inactiveGm.feverBoostPotentialMultiplier, 6);
    }
    expect(state.feverRemainingSec).toBeGreaterThan(0);
    expect(state.superFeverActive).toBe(false);
    expect(sim.getGlobalMetrics().totalRevenuePerSec).toBeCloseTo(
      baseRevPerSec * inactiveGm.feverBoostPotentialMultiplier,
      4,
    );

    // 2. Expire Fever, then mash vendInstant from feverCharge=0 to reach vendComboCount >= 10 & feverCharge >= 100 -> Auto Super Fever!
    sim.update(60);
    expect(state.feverRemainingSec).toBe(0);
    expect(state.superFeverActive).toBe(false);

    // Pre-claim early mini-milestones so pure vendInstant taps drive the 0->100 Auto-Fever trigger
    state.claimedMilestoneIds = ['sold_10', 'first_upgrade', 'sold_40', 'rev_3k'];
    m1.stock = 24;
    state.feverCharge = 0;
    state.vendComboCount = 0;
    state.vendComboRemaining = 0;
    sim.drainEvents();

    // 13 taps of vendInstant -> +8*13 = 104 >= 100 AND vendComboCount reaches 13 (>= 10) -> Super Fever!
    for (let i = 0; i < 13; i++) {
      expect(sim.vendInstant(m1.id).ok).toBe(true);
    }
    const events = sim.drainEvents();
    const superEvt = events.find((e) => e.type === 'fever_started');
    expect(superEvt).toBeDefined();
    if (superEvt && superEvt.type === 'fever_started') {
      expect(superEvt.superFever).toBe(true);
      expect(superEvt.multiplier).toBeCloseTo(inactiveGm.feverBoostPotentialMultiplier * 1.5, 6);
    }

    const superGm = sim.getGlobalMetrics();
    expect(state.superFeverActive).toBe(true);
    expect(superGm.superFeverActive).toBe(true);
    expect(superGm.feverMultiplier).toBeCloseTo(inactiveGm.feverBoostPotentialMultiplier * 1.5, 6);

    // Verify Super Fever resets cleanly when Fever expires
    sim.update(60);
    expect(state.feverRemainingSec).toBe(0);
    expect(state.superFeverActive).toBe(false);
    expect(sim.getGlobalMetrics().superFeverActive).toBe(false);

    // Verify preset invariants
    const m1RetroSim = new GameSimulation(undefined, 42);
    m1RetroSim.applyPresetState('machine1-retrofitted');
    expect(m1RetroSim.getState().feverCharge).toBe(88);
    expect(m1RetroSim.getState().feverRemainingSec).toBe(0);
    expect(m1RetroSim.getGlobalMetrics().feverBoostPotentialMultiplier).toBeGreaterThanOrEqual(3);

    const doorSim = new GameSimulation(undefined, 42);
    doorSim.applyPresetState('door-open-restock');
    const doorMachine = doorSim.getSelectedMachine();
    expect(doorMachine.stock).toBeGreaterThanOrEqual(Math.ceil(doorMachine.maxStock * 0.6));
  });

  it('10. Delivers honest 1:1 multipliers for speedLoader, icReader, icNetwork, bulkDiscount, hyperFeverCore & mini-milestones', () => {
    const sim = new GameSimulation(undefined, 2027);
    sim.startGame();
    const state = sim.getState();
    const m1 = sim.getSelectedMachine();
    state.cash = 10_000_000;

    // 1. Honest 1:1 multiplier verification
    const baseMetrics = computeMachineMetrics(state, m1);
    expect(sim.installMachineMod(m1.id, 'ledCanopy').ok).toBe(true);
    const afterLed = computeMachineMetrics(state, m1);
    expect(afterLed.salesPerSec / baseMetrics.salesPerSec).toBeCloseTo(1.55, 6);

    expect(sim.buyGlobalUpgrade('coldChain1').ok).toBe(true);
    const afterCold = computeMachineMetrics(state, m1);
    expect(afterCold.avgPrice / afterLed.avgPrice).toBeCloseTo(1.3, 6);

    // speedLoader: +8 maxStock capacity AND +25% speed
    const capBeforeSpeed = afterCold.maxStock;
    expect(sim.buyGlobalUpgrade('speedLoader').ok).toBe(true);
    const afterSpeed = computeMachineMetrics(state, m1);
    expect(afterSpeed.maxStock).toBe(capBeforeSpeed + 8);
    expect(afterSpeed.salesPerSec / afterCold.salesPerSec).toBeCloseTo(1.25, 6);

    // icReader mod: 1.8x speed AND 1.25x price
    expect(sim.installMachineMod(m1.id, 'icReader').ok).toBe(true);
    const afterIcReader = computeMachineMetrics(state, m1);
    expect(afterIcReader.salesPerSec / afterSpeed.salesPerSec).toBeCloseTo(1.8, 6);
    expect(afterIcReader.avgPrice / afterSpeed.avgPrice).toBeCloseTo(1.25, 6);

    // bulkDiscount: +15% jackpot AND +25% speed
    expect(sim.buyGlobalUpgrade('bulkDiscount').ok).toBe(true);
    const afterLucky = computeMachineMetrics(state, m1);
    expect(afterLucky.jackpotChance).toBeCloseTo(0.15, 6);
    expect(afterLucky.salesPerSec / afterIcReader.salesPerSec).toBeCloseTo(1.25, 6);

    // icNetwork (Era 2): +40% speed AND +35% price (sync Era 2 drinks before measuring baseline)
    state.era = 2;
    sim.syncBestDrinksForAllMachines();
    const beforeIcNet = computeMachineMetrics(state, m1);
    expect(sim.buyGlobalUpgrade('icNetwork').ok).toBe(true);
    const afterIcNet = computeMachineMetrics(state, m1);
    expect(afterIcNet.salesPerSec / beforeIcNet.salesPerSec).toBeCloseTo(1.4, 6);
    expect(afterIcNet.avgPrice / beforeIcNet.avgPrice).toBeCloseTo(1.35, 6);

    // hyperFeverCore (Era 5): boosts fever multiplier AND combo ceiling (+0.5 per level)
    state.era = 5;
    state.cash = 10_000_000_000_000;
    const baseComboBonus = getMaxComboBonus(state);
    expect(baseComboBonus).toBeCloseTo(1.5, 6);
    expect(sim.buyGlobalUpgrade('hyperFeverCore').ok).toBe(true);
    expect(getMaxComboBonus(state)).toBeCloseTo(2.0, 6);

    // Mini-milestone first_upgrade should have fired!
    expect(state.claimedMilestoneIds).toContain('first_upgrade');

    // 2. vendInstant combo escalation & decay + sold_10 mini-milestone
    sim.drainEvents();
    m1.stock = m1.maxStock;
    state.feverCharge = 0;
    state.feverRemainingSec = 0;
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

    // Combo decays back to 0 after 3+ seconds without manual vend
    sim.update(3.5);
    expect(state.vendComboCount).toBe(0);
    expect(state.vendComboRemaining).toBe(0);
  });
});
