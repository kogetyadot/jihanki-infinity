import {
  CHASSIS_ORDER,
  DRINK_MAP,
  DRINKS,
  GLOBAL_UPGRADE_MAP,
  GRAND_GOAL_REVENUE,
  MACHINE_MODS,
  MINI_MILESTONES,
  NEWS_BEATS,
  SITE_MAP,
  SITES,
} from '../data/catalog';
import {
  ChassisTier,
  DrinkId,
  EraId,
  GameActionResult,
  GameSettings,
  GameState,
  GameVisualEvent,
  GlobalMetrics,
  GlobalUpgradeId,
  MachineMetrics,
  MachineModId,
  SiteId,
  VendingMachineState,
} from '../types/game';
import { createSeededRandom, SeededRandom } from '../utils/random';
import {
  computeAchievedEra,
  computeGlobalMetrics,
  computeMachineMaxStock,
  computeMachineMetrics,
  getActiveFeverMultiplier,
  getChassisUpgradeCost,
  getFeverDurationSec,
  getGlobalUpgradeCost,
  getGoldenCanCooldownRange,
  getGoldenCanRewardMultiplierSec,
  getManualRestockBatch,
  getModCost,
  isChassisUnlockedInTech,
  isModUnlocked,
} from './EconomyEngine';
import {
  createInitialGameState,
  createMachineState,
  getDefaultSlotsForEra,
  sanitizeLoadedState,
} from './SaveSystem';

export type GamePresetId =
  | 'title'
  | 'machine-early'
  | 'door-open-restock'
  | 'network-map'
  | 'era5-cosmic'
  | 'machine1-retrofitted'
  | 'upgrade-drawer'
  | 'milestone-clear';

export class GameSimulation {
  private state: GameState;
  private rng: SeededRandom;
  private pendingEvents: GameVisualEvent[] = [];
  private soldVisualCooldowns: Map<string, number> = new Map();

  constructor(initialState?: GameState, seed = 42) {
    this.rng = createSeededRandom(seed);
    this.state = initialState
      ? (sanitizeLoadedState(initialState) ?? createInitialGameState())
      : createInitialGameState();
    this.syncAllMachineCapacities();
  }

  getState(): GameState {
    return this.state;
  }

  replaceState(nextState: GameState, seed?: number): void {
    if (seed !== undefined) {
      this.rng = createSeededRandom(seed);
    }
    this.state = sanitizeLoadedState(nextState) ?? createInitialGameState();
    this.pendingEvents = [];
    this.soldVisualCooldowns.clear();
    this.syncAllMachineCapacities();
  }

  reset(seed = 42): GameState {
    this.rng = createSeededRandom(seed);
    this.state = createInitialGameState();
    this.pendingEvents = [];
    this.soldVisualCooldowns.clear();
    this.syncAllMachineCapacities();
    return this.state;
  }

  startGame(): void {
    if (!this.state.started) {
      this.state.started = true;
    }
    this.checkEraAndNews();
  }

  drainEvents(): GameVisualEvent[] {
    if (this.pendingEvents.length === 0) return [];
    const copy = this.pendingEvents;
    this.pendingEvents = [];
    return copy;
  }

  getSelectedMachine(): VendingMachineState {
    return (
      this.state.machines.find((m) => m.id === this.state.selectedMachineId) ??
      this.state.machines[0]
    );
  }

  getMachine(machineId: string): VendingMachineState | undefined {
    return this.state.machines.find((m) => m.id === machineId);
  }

  getMachineMetrics(machineId?: string): MachineMetrics {
    const machine = machineId ? (this.getMachine(machineId) ?? this.getSelectedMachine()) : this.getSelectedMachine();
    return computeMachineMetrics(this.state, machine);
  }

  getGlobalMetrics(): GlobalMetrics {
    return computeGlobalMetrics(this.state);
  }

  update(dtSec: number): GameVisualEvent[] {
    if (!Number.isFinite(dtSec) || dtSec <= 0) {
      return [];
    }
    if (!this.state.started) {
      return [];
    }

    // Clamp overly huge single frames while sub-stepping up to 60s smoothly for deterministic tests
    const clampedTotal = Math.min(dtSec, 60);
    let remaining = clampedTotal;
    while (remaining > 0) {
      const step = Math.min(remaining, 1.0);
      this.stepSingle(step);
      remaining -= step;
    }

    return this.drainEvents();
  }

  private stepSingle(dt: number): void {
    this.state.stats.playTimeSec += dt;

    // 1. Fever timer & active vend combo decay
    if (this.state.feverRemainingSec > 0) {
      this.state.feverRemainingSec = Math.max(0, this.state.feverRemainingSec - dt);
      if (this.state.feverRemainingSec <= 0) {
        this.state.superFeverActive = false;
      }
    } else if (this.state.superFeverActive) {
      this.state.superFeverActive = false;
    }

    if (this.state.vendComboRemaining > 0) {
      this.state.vendComboRemaining = Math.max(0, this.state.vendComboRemaining - dt);
      if (this.state.vendComboRemaining <= 0) {
        this.state.vendComboCount = 0;
      }
    } else if (this.state.vendComboCount > 0) {
      this.state.vendComboCount = 0;
    }

    // 2. Golden Can lifecycle
    const gc = this.state.goldenCan;
    if (gc.active) {
      gc.remainingSec -= dt;
      if (gc.remainingSec <= 0) {
        gc.active = false;
        gc.remainingSec = 0;
        const [minCd, maxCd] = getGoldenCanCooldownRange(this.state);
        gc.cooldownSec = this.rng.range(minCd, maxCd);
      }
    } else {
      gc.cooldownSec -= dt;
      if (gc.cooldownSec <= 0) {
        gc.active = true;
        gc.remainingSec = 18;
        gc.rewardMultiplierSec = getGoldenCanRewardMultiplierSec(this.state);
        gc.spawnIndex += 1;
        this.pendingEvents.push({ type: 'golden_can_spawned' });
      }
    }

    // 3. Machine simulation
    const hasQuantumTeleport = (this.state.globalUpgrades.quantumTeleport || 0) >= 1;
    const hasIcNetwork = (this.state.globalUpgrades.icNetwork || 0) >= 1;

    for (const machine of this.state.machines) {
      if (machine.masterTuneRemaining > 0) {
        machine.masterTuneRemaining = Math.max(0, machine.masterTuneRemaining - dt);
      }

      const metrics = computeMachineMetrics(this.state, machine);
      machine.maxStock = metrics.maxStock;
      machine.hopperCapacity = metrics.hopperCapacity;

      // Continuous auto-restock + sales calculation (handles both 0.3/s and 100,000+/s cleanly)
      const rawSales = machine.saleAccumulator + metrics.salesPerSec * dt;
      const wantSalesInt = Math.floor(rawSales);

      let restocked = 0;
      if (metrics.autoRestockPerSec > 0) {
        if (hasQuantumTeleport) {
          restocked = Math.max(0, metrics.maxStock - machine.stock) + wantSalesInt;
          machine.autoRestockAccumulator = 0;
        } else {
          const rawAuto = machine.autoRestockAccumulator + metrics.autoRestockPerSec * dt;
          const capNeed = Math.max(0, metrics.maxStock - machine.stock) + wantSalesInt;
          const desiredInt = Math.min(Math.floor(rawAuto), capNeed);
          const affordableInt =
            metrics.wholesalePerBottle > 0
              ? Math.min(desiredInt, Math.floor(this.state.cash / metrics.wholesalePerBottle))
              : desiredInt;
          restocked = Math.max(0, affordableInt);

          if (restocked > 0 && metrics.wholesalePerBottle > 0) {
            this.state.cash = Math.max(0, this.state.cash - restocked * metrics.wholesalePerBottle);
          }

          if (desiredInt < Math.floor(rawAuto)) {
            // Machine & demand completely satisfied: prevent unbounded accumulator growth
            machine.autoRestockAccumulator = Math.min(0.999, Math.max(0, rawAuto - Math.floor(rawAuto)));
          } else if (affordableInt < desiredInt) {
            // Cash constrained: keep only fractional progress
            machine.autoRestockAccumulator = Math.min(0.999, Math.max(0, rawAuto - Math.floor(rawAuto)));
          } else {
            machine.autoRestockAccumulator = Math.min(0.999, Math.max(0, rawAuto - restocked));
          }

          if (restocked > 0) {
            this.pendingEvents.push({
              type: 'restocked',
              machineId: machine.id,
              added: restocked,
              spent: restocked * metrics.wholesalePerBottle,
              manual: false,
            });
          }
        }
      }

      const availableStock = machine.stock + restocked;
      const soldInt = Math.min(wantSalesInt, availableStock);

      if (soldInt < wantSalesInt) {
        // Stock ran out: reset accumulator so there's no phantom backlog
        machine.saleAccumulator = 0;
      } else {
        machine.saleAccumulator = Math.max(0, rawSales - soldInt);
      }

      machine.stock = Math.min(metrics.maxStock, Math.max(0, availableStock - soldInt));

      const prevCooldown = this.soldVisualCooldowns.get(machine.id) ?? 0;
      const nextCooldown = Math.max(0, prevCooldown - dt);
      this.soldVisualCooldowns.set(machine.id, nextCooldown);

      if (soldInt > 0) {
        const jackpot = metrics.jackpotChance > 0 && this.rng() < metrics.jackpotChance;
        const revenue = soldInt * metrics.avgPrice * (jackpot ? 2 : 1);
        const directCash = revenue * metrics.autoCollectRatio;
        const hopperShare = revenue - directCash;

        this.state.cash += directCash;

        const hopperRoom = Math.max(0, metrics.hopperCapacity - machine.uncollectedCash);
        if (hopperShare <= hopperRoom) {
          machine.uncollectedCash += hopperShare;
        } else {
          machine.uncollectedCash = metrics.hopperCapacity;
          // If IC network is established, overflow routes straight to account rather than being lost
          if (hasIcNetwork) {
            this.state.cash += hopperShare - hopperRoom;
          }
        }

        machine.lifetimeSold += soldInt;
        machine.lifetimeRevenue += revenue;
        this.state.stats.totalSold += soldInt;
        this.state.stats.totalRevenue += revenue;

        // Passive sales contribute a small trickle to fever gauge
        if (this.state.feverRemainingSec <= 0) {
          this.state.feverCharge = Math.min(100, this.state.feverCharge + dt * 1.2);
        }

        // Dynamic visual throttle: accelerates into faster can waterfalls at higher sales/sec
        if (nextCooldown <= 0) {
          const drinkId = this.rng.pick(machine.slots);
          this.pendingEvents.push({
            type: 'sold',
            machineId: machine.id,
            drinkId,
            count: soldInt,
            amount: revenue,
            isIc: metrics.autoCollectRatio >= 0.5,
            manual: false,
            jackpot,
          });
          const cooldown = Math.max(0.08, 0.25 / Math.max(1, Math.log2(1 + metrics.salesPerSec)));
          this.soldVisualCooldowns.set(machine.id, cooldown);
        }
      }
    }

    // 4. Anti-softlock guarantee ("緊急応援クレート")
    this.checkAntiSoftlock();

    // 5. Peak revenue tracking & milestone / era / news checks
    const gm = computeGlobalMetrics(this.state);
    if (gm.totalRevenuePerSec > this.state.stats.peakRevenuePerSec) {
      this.state.stats.peakRevenuePerSec = gm.totalRevenuePerSec;
    }

    this.checkMiniMilestones();
    this.checkEraAndNews();
  }

  private checkAntiSoftlock(): void {
    let totalUncollected = 0;
    let totalStock = 0;
    for (const m of this.state.machines) {
      totalUncollected += m.uncollectedCash;
      totalStock += m.stock;
    }

    for (const machine of this.state.machines) {
      if (machine.stock > 0) continue;
      const metrics = computeMachineMetrics(this.state, machine);
      if (metrics.autoRestockPerSec > 0) continue;

      const minNeed = Math.max(1, metrics.wholesalePerBottle);
      const noCash = this.state.cash < minNeed;
      const noUncollected = totalUncollected < minNeed;
      const isGlobalStall = totalStock <= 0;
      const isActiveStall = machine.id === this.state.selectedMachineId;

      if (noCash && noUncollected && (isGlobalStall || isActiveStall)) {
        const added = Math.min(8, Math.max(1, metrics.maxStock - machine.stock));
        machine.stock += added;
        totalStock += added;
        this.pendingEvents.push({
          type: 'emergency_crate',
          machineId: machine.id,
          added,
        });
      }
    }
  }

  private checkEraAndNews(): void {
    const achievedEra = computeAchievedEra(this.state);
    if (achievedEra > this.state.era) {
      for (let e = this.state.era + 1; e <= achievedEra; e++) {
        this.state.era = e as EraId;
        this.pendingEvents.push({ type: 'era_advanced', era: this.state.era });
      }
      const unlockedSet = new Set<DrinkId>(this.state.unlockedDrinkIds);
      for (const drink of DRINKS) {
        if (drink.era <= this.state.era) {
          unlockedSet.add(drink.id);
        }
      }
      this.state.unlockedDrinkIds = Array.from(unlockedSet);
      this.syncAllMachineCapacities();
    }

    // News beats
    const seen = new Set(this.state.seenNewsIds);
    const machine1 = this.state.machines.find((m) => m.index === 1 || m.siteId === 'alley');
    for (const beat of NEWS_BEATS) {
      if (seen.has(beat.id)) continue;
      let triggered = false;
      switch (beat.triggerType) {
        case 'era':
          triggered = this.state.era >= Number(beat.triggerValue);
          break;
        case 'sold':
          triggered = this.state.stats.totalSold >= Number(beat.triggerValue);
          break;
        case 'site':
          triggered = this.state.machines.some((m) => m.siteId === beat.triggerValue);
          break;
        case 'upgrade':
          triggered = (this.state.globalUpgrades[beat.triggerValue as GlobalUpgradeId] || 0) >= 1;
          break;
        case 'machine1':
          triggered = Boolean(machine1 && machine1.chassisTier === beat.triggerValue);
          break;
      }
      if (triggered) {
        seen.add(beat.id);
        this.state.seenNewsIds.push(beat.id);
        this.pendingEvents.push({ type: 'news', beat });
      }
    }

    // Grand Goal Milestone
    if (!this.state.milestoneGrandReached && this.state.stats.totalRevenue >= GRAND_GOAL_REVENUE) {
      this.state.milestoneGrandReached = true;
      this.pendingEvents.push({ type: 'milestone_grand' });
    }
  }

  private syncAllMachineCapacities(): void {
    for (const m of this.state.machines) {
      const metrics = computeMachineMetrics(this.state, m);
      m.maxStock = metrics.maxStock;
      m.hopperCapacity = metrics.hopperCapacity;
      m.stock = Math.min(m.stock, metrics.maxStock);
      m.uncollectedCash = Math.min(m.uncollectedCash, metrics.hopperCapacity);
    }
  }

  // ===== PLAYER ACTIONS =====

  selectMachine(machineId: string): GameActionResult {
    const machine = this.getMachine(machineId);
    if (!machine) {
      return { ok: false, message: '指定された自販機が見つかりません' };
    }
    this.state.selectedMachineId = machine.id;
    return { ok: true };
  }

  toggleDoor(machineId: string, open?: boolean): GameActionResult {
    const machine = this.getMachine(machineId);
    if (!machine) {
      return { ok: false, message: '自販機が見つかりません' };
    }
    const nextOpen = open !== undefined ? open : !machine.doorOpen;
    if (machine.doorOpen !== nextOpen) {
      machine.doorOpen = nextOpen;
      this.pendingEvents.push({
        type: 'door_toggled',
        machineId: machine.id,
        open: nextOpen,
      });
    }
    return { ok: true };
  }

  renameMachine(machineId: string, name: string): GameActionResult {
    const machine = this.getMachine(machineId);
    if (!machine) {
      return { ok: false, message: '自販機が見つかりません' };
    }
    const trimmed = name.trim().slice(0, 24);
    if (!trimmed) {
      return { ok: false, message: '名前を入力してください' };
    }
    machine.customName = trimmed;
    return { ok: true };
  }

  setMachineSlot(
    machineId: string,
    slotIndex: 0 | 1 | 2 | 3,
    drinkId: DrinkId,
  ): GameActionResult {
    const machine = this.getMachine(machineId);
    if (!machine) {
      return { ok: false, message: '自販機が見つかりません' };
    }
    const drink = DRINK_MAP[drinkId];
    if (!drink) {
      return { ok: false, message: '不正な商品です' };
    }
    if (drink.era > this.state.era && !this.state.unlockedDrinkIds.includes(drinkId)) {
      return { ok: false, message: `Era ${drink.era} で解放される商品です` };
    }
    machine.slots[slotIndex] = drinkId;
    this.syncAllMachineCapacities();
    return { ok: true };
  }

  private countTotalUpgrades(state: GameState = this.state): number {
    const globalCount = Object.values(state.globalUpgrades).reduce((acc, lv) => acc + (lv || 0), 0);
    const machineCount = state.machines.reduce(
      (acc, m) =>
        acc +
        Object.values(m.mods).filter(Boolean).length +
        (m.chassisTier === 'retro' ? 0 : 1),
      0,
    );
    return globalCount + machineCount;
  }

  private checkMiniMilestones(): void {
    const claimed = new Set(this.state.claimedMilestoneIds);
    const totalUpgrades = this.countTotalUpgrades();
    const siteCount = this.state.machines.length;

    for (const ms of MINI_MILESTONES) {
      if (claimed.has(ms.id)) continue;
      let met = false;
      switch (ms.metric) {
        case 'sold':
          met = this.state.stats.totalSold >= ms.target;
          break;
        case 'revenue':
          met = this.state.stats.totalRevenue >= ms.target;
          break;
        case 'upgrades':
          met = totalUpgrades >= ms.target;
          break;
        case 'sites':
          met = siteCount >= ms.target;
          break;
      }
      if (met) {
        claimed.add(ms.id);
        this.state.claimedMilestoneIds.push(ms.id);
        this.state.cash += ms.rewardCash;
        this.state.stats.totalRevenue += ms.rewardCash;
        if (this.state.feverRemainingSec <= 0) {
          this.state.feverCharge = Math.min(100, this.state.feverCharge + 35);
        }
        this.pendingEvents.push({
          type: 'mini_milestone',
          id: ms.id,
          title: ms.title,
          rewardCash: ms.rewardCash,
        });
      }
    }
  }

  public vendInstant(machineId?: string): GameActionResult {
    const machine = machineId ? this.getMachine(machineId) : this.getSelectedMachine();
    if (!machine) {
      return { ok: false, message: '自販機が見つかりません' };
    }
    if (machine.stock < 1) {
      return this.restockMachine(machine.id);
    }

    const metrics = computeMachineMetrics(this.state, machine);
    this.state.vendComboCount = Math.min(25, this.state.vendComboCount + 1);
    this.state.vendComboRemaining = 3.0;
    const comboMult = 1 + Math.min(1.5, (this.state.vendComboCount - 1) * 0.08);
    const batch = Math.max(
      1,
      Math.min(Math.floor(machine.stock), Math.max(1, Math.ceil(metrics.salesPerSec * 0.35))),
    );
    const jackpot = metrics.jackpotChance > 0 && this.rng() < metrics.jackpotChance;
    const revenue = batch * metrics.avgPrice * comboMult * (jackpot ? 2 : 1);

    machine.stock = Math.max(0, machine.stock - batch);
    this.state.cash += revenue;
    machine.lifetimeSold += batch;
    machine.lifetimeRevenue += revenue;
    this.state.stats.totalSold += batch;
    this.state.stats.totalRevenue += revenue;
    this.state.stats.totalManualVends += 1;

    if (this.state.feverRemainingSec <= 0) {
      this.state.feverCharge = Math.min(100, this.state.feverCharge + 6);
    }

    this.pendingEvents.push({
      type: 'sold',
      machineId: machine.id,
      drinkId: this.rng.pick(machine.slots),
      count: batch,
      amount: revenue,
      isIc: metrics.autoCollectRatio >= 0.5,
      manual: true,
      combo: this.state.vendComboCount,
      jackpot,
    });

    this.checkMiniMilestones();
    this.checkEraAndNews();
    return { ok: true };
  }

  restockMachine(machineId: string, requestedAmount?: number): GameActionResult {
    const machine = this.getMachine(machineId);
    if (!machine) {
      return { ok: false, message: '自販機が見つかりません' };
    }
    const metrics = computeMachineMetrics(this.state, machine);
    const room = Math.max(0, metrics.maxStock - machine.stock);
    if (room <= 0) {
      return { ok: false, message: '在庫はすでに満タンです' };
    }

    const batch = requestedAmount ?? getManualRestockBatch(this.state, machine);
    const wanted = Math.min(room, Math.max(1, Math.floor(batch)));
    const affordable =
      metrics.wholesalePerBottle > 0
        ? Math.floor(this.state.cash / metrics.wholesalePerBottle)
        : wanted;

    if (affordable <= 0) {
      this.checkAntiSoftlock();
      if (machine.stock > 0) {
        return { ok: true, message: '緊急応援クレートが補充されました！' };
      }
      return { ok: false, message: '仕入れ資金が不足しています' };
    }

    const added = Math.min(wanted, affordable);
    const spent = added * metrics.wholesalePerBottle;
    this.state.cash = Math.max(0, this.state.cash - spent);
    machine.stock += added;
    machine.manualRestocks += 1;
    this.state.stats.totalManualRestocks += 1;
    machine.masterTuneRemaining = 60;

    this.pendingEvents.push({
      type: 'restocked',
      machineId: machine.id,
      added,
      spent,
      manual: true,
    });
    return { ok: true };
  }

  collectMachine(machineId: string): GameActionResult {
    const machine = this.getMachine(machineId);
    if (!machine) {
      return { ok: false, message: '自販機が見つかりません' };
    }
    if (machine.uncollectedCash <= 0) {
      return { ok: false, message: '回収できる売上がありません' };
    }
    const amount = machine.uncollectedCash;
    this.state.cash += amount;
    machine.uncollectedCash = 0;
    machine.manualCollects += 1;
    this.state.stats.totalManualCollects += 1;

    this.pendingEvents.push({
      type: 'collected',
      machineId: machine.id,
      amount,
      manual: true,
    });
    return { ok: true };
  }

  collectAllMachines(): GameActionResult {
    let total = 0;
    for (const machine of this.state.machines) {
      if (machine.uncollectedCash > 0) {
        const amt = machine.uncollectedCash;
        this.state.cash += amt;
        machine.uncollectedCash = 0;
        machine.manualCollects += 1;
        this.state.stats.totalManualCollects += 1;
        total += amt;
        this.pendingEvents.push({
          type: 'collected',
          machineId: machine.id,
          amount: amt,
          manual: true,
        });
      }
    }
    if (total <= 0) {
      return { ok: false, message: '回収できる売上がありません' };
    }
    return { ok: true };
  }

  upgradeMachineChassis(machineId: string, targetTier: ChassisTier): GameActionResult {
    const machine = this.getMachine(machineId);
    if (!machine) {
      return { ok: false, message: '自販機が見つかりません' };
    }
    if (!isChassisUnlockedInTech(this.state, targetTier)) {
      return { ok: false, message: '筐体技術がまだ解放されていません' };
    }
    const currentIdx = CHASSIS_ORDER.indexOf(machine.chassisTier);
    const targetIdx = CHASSIS_ORDER.indexOf(targetTier);
    if (targetIdx <= currentIdx) {
      return { ok: false, message: 'すでに同等以上の筐体です' };
    }
    const cost = getChassisUpgradeCost(machine, targetTier);
    if (this.state.cash < cost) {
      return { ok: false, message: '資金が不足しています' };
    }

    this.state.cash -= cost;
    machine.chassisTier = targetTier;
    this.syncAllMachineCapacities();
    this.pendingEvents.push({
      type: 'upgraded_machine',
      machineId: machine.id,
      what: targetTier,
    });
    this.checkMiniMilestones();
    this.checkEraAndNews();
    return { ok: true };
  }

  installMachineMod(machineId: string, modId: MachineModId): GameActionResult {
    const machine = this.getMachine(machineId);
    if (!machine) {
      return { ok: false, message: '自販機が見つかりません' };
    }
    if (machine.mods[modId]) {
      return { ok: false, message: 'すでに導入済みの改造です' };
    }
    if (!isModUnlocked(this.state, modId)) {
      return { ok: false, message: '現在のEraでは未解放の改造です' };
    }
    const cost = getModCost(machine, modId);
    if (this.state.cash < cost) {
      return { ok: false, message: '資金が不足しています' };
    }

    this.state.cash -= cost;
    machine.mods[modId] = true;
    this.syncAllMachineCapacities();
    this.pendingEvents.push({
      type: 'upgraded_machine',
      machineId: machine.id,
      what: modId,
    });
    this.checkMiniMilestones();
    this.checkEraAndNews();
    return { ok: true };
  }

  buyGlobalUpgrade(upgradeId: GlobalUpgradeId): GameActionResult {
    const def = GLOBAL_UPGRADE_MAP[upgradeId];
    if (!def) {
      return { ok: false, message: '不正な強化IDです' };
    }
    const currentLv = this.state.globalUpgrades[upgradeId] || 0;
    if (currentLv >= def.maxLevel) {
      return { ok: false, message: '最大レベルに達しています' };
    }
    if (def.era > this.state.era) {
      return { ok: false, message: `Era ${def.era} で解放されます` };
    }
    if (def.requiresUpgrade && (this.state.globalUpgrades[def.requiresUpgrade] || 0) < 1) {
      return { ok: false, message: '前提技術が必要です' };
    }
    const cost = getGlobalUpgradeCost(upgradeId, currentLv);
    if (this.state.cash < cost) {
      return { ok: false, message: '資金が不足しています' };
    }

    this.state.cash -= cost;
    const nextLv = currentLv + 1;
    this.state.globalUpgrades[upgradeId] = nextLv;
    this.syncAllMachineCapacities();
    this.pendingEvents.push({
      type: 'upgraded_global',
      upgradeId,
      level: nextLv,
    });
    this.checkMiniMilestones();
    this.checkEraAndNews();
    return { ok: true };
  }

  unlockSite(siteId: SiteId): GameActionResult {
    const site = SITE_MAP[siteId];
    if (!site) {
      return { ok: false, message: '拠点が見つかりません' };
    }
    if (this.state.machines.some((m) => m.siteId === siteId)) {
      return { ok: false, message: 'すでに設置済みの拠点です' };
    }
    if (this.state.cash < site.unlockCost) {
      return { ok: false, message: '設置資金が不足しています' };
    }

    this.state.cash -= site.unlockCost;
    const newIndex = this.state.machines.length + 1;
    const machineEra = Math.max(this.state.era, site.era) as EraId;
    const machine = createMachineState(
      siteId,
      newIndex,
      this.state.stats.playTimeSec,
      site.era,
    );
    // Keep starter drinks appropriate to unlocked era if site.era is higher/lower
    if (machineEra >= site.era) {
      machine.slots = getDefaultSlotsForEra(site.era);
    }

    this.state.machines.push(machine);
    this.state.machines.sort((a, b) => SITE_MAP[a.siteId].order - SITE_MAP[b.siteId].order);
    this.state.selectedMachineId = machine.id;
    this.syncAllMachineCapacities();
    machine.stock = Math.min(machine.maxStock, 12);

    this.pendingEvents.push({
      type: 'site_unlocked',
      siteId,
      machineId: machine.id,
    });
    this.checkMiniMilestones();
    this.checkEraAndNews();
    return { ok: true };
  }

  pumpFever(): GameActionResult {
    if (this.state.feverRemainingSec > 0) {
      const maxDur = getFeverDurationSec(this.state);
      this.state.feverRemainingSec = Math.min(maxDur, this.state.feverRemainingSec + 0.5);
      return {
        ok: true,
        message: this.state.superFeverActive ? '超極冷SUPER FEVER持続中！' : '極冷FEVER持続中！',
      };
    }

    this.state.feverCharge = Math.min(100, this.state.feverCharge + 20);
    if (this.state.feverCharge >= 100) {
      this.state.feverCharge = 0;
      this.state.feverRemainingSec = getFeverDurationSec(this.state);
      const hasMasterTune = this.state.machines.some((m) => m.masterTuneRemaining > 0);
      this.state.superFeverActive = hasMasterTune;
      const mult = getActiveFeverMultiplier(this.state);
      this.pendingEvents.push({
        type: 'fever_started',
        multiplier: mult,
        superFever: hasMasterTune,
      });
    }
    return { ok: true };
  }

  claimGoldenCan(): GameActionResult {
    if (!this.state.goldenCan.active) {
      return { ok: false, message: 'ゴールデン缶は出現していません' };
    }
    let baseRevenuePerSec = 0;
    for (const m of this.state.machines) {
      baseRevenuePerSec += computeMachineMetrics(this.state, m, { ignoreFever: true }).revenuePerSec;
    }
    const multSec = this.state.goldenCan.rewardMultiplierSec;
    const reward = Math.round(Math.max(150, baseRevenuePerSec) * multSec);

    this.state.cash += reward;
    this.state.stats.totalRevenue += reward;
    this.state.stats.totalGoldenCansClaimed += 1;

    // Also trigger or extend Fever!
    if (this.state.feverRemainingSec > 0) {
      const maxDur = getFeverDurationSec(this.state);
      this.state.feverRemainingSec = Math.min(maxDur + 10, this.state.feverRemainingSec + 10);
    } else {
      this.state.feverCharge = 0;
      this.state.feverRemainingSec = getFeverDurationSec(this.state);
      const hasMasterTune = this.state.machines.some((m) => m.masterTuneRemaining > 0);
      this.state.superFeverActive = hasMasterTune;
      this.pendingEvents.push({
        type: 'fever_started',
        multiplier: getActiveFeverMultiplier(this.state),
        superFever: hasMasterTune,
      });
    }

    this.state.goldenCan.active = false;
    this.state.goldenCan.remainingSec = 0;
    const [minCd, maxCd] = getGoldenCanCooldownRange(this.state);
    this.state.goldenCan.cooldownSec = this.rng.range(minCd, maxCd);

    this.pendingEvents.push({ type: 'golden_can_claimed', amount: reward });
    this.checkMiniMilestones();
    this.checkEraAndNews();
    return { ok: true };
  }

  dismissMilestoneGrand(): void {
    this.state.milestoneGrandDismissed = true;
  }

  updateSettings(partial: Partial<GameSettings>): void {
    this.state.settings = {
      ...this.state.settings,
      ...partial,
    };
  }

  // ===== DETERMINISTIC TEST PRESETS =====

  applyPresetState(preset: GamePresetId | string): GameState {
    const state = createInitialGameState();

    const addSiteMachine = (
      siteId: SiteId,
      tier: ChassisTier,
      mods: Partial<Record<MachineModId, boolean>>,
      slots?: [DrinkId, DrinkId, DrinkId, DrinkId],
      stock = 24,
    ): VendingMachineState => {
      const existing = state.machines.find((m) => m.siteId === siteId);
      const site = SITE_MAP[siteId];
      const machine =
        existing ?? createMachineState(siteId, state.machines.length + 1, 60 * site.order, site.era);
      machine.chassisTier = tier;
      for (const mod of MACHINE_MODS) {
        if (mods[mod.id] !== undefined) {
          machine.mods[mod.id] = Boolean(mods[mod.id]);
        }
      }
      if (slots) machine.slots = slots;
      machine.stock = stock;
      if (!existing) {
        state.machines.push(machine);
      }
      return machine;
    };

    const allModsTrue = (): Record<MachineModId, boolean> => {
      const m = {} as Record<MachineModId, boolean>;
      for (const mod of MACHINE_MODS) m[mod.id] = true;
      return m;
    };

    switch (preset) {
      case 'title': {
        state.started = false;
        state.era = 1;
        state.cash = 600;
        state.machines[0].stock = 12;
        break;
      }

      case 'machine-early': {
        state.started = true;
        state.era = 1;
        state.cash = 420;
        state.feverCharge = 0;
        state.feverRemainingSec = 0;
        state.machines[0].mods.ledCanopy = true;
        state.machines[0].stock = 10;
        state.machines[0].uncollectedCash = 390;
        state.machines[0].lifetimeSold = 8;
        state.machines[0].lifetimeRevenue = 1200;
        state.machines[0].manualCollects = 2;
        state.machines[0].manualRestocks = 2;
        state.stats.totalSold = 8;
        state.stats.totalRevenue = 1200;
        state.stats.totalManualVends = 4;
        state.stats.totalManualCollects = 2;
        state.stats.totalManualRestocks = 2;
        state.stats.playTimeSec = 18;
        break;
      }

      case 'door-open-restock': {
        state.started = true;
        state.era = 1;
        state.cash = 950;
        const maxStock = computeMachineMaxStock(state, state.machines[0]);
        state.machines[0].doorOpen = true;
        state.machines[0].stock = Math.max(16, Math.floor(maxStock * 0.65));
        state.machines[0].uncollectedCash = 280;
        state.machines[0].lifetimeSold = 14;
        state.machines[0].lifetimeRevenue = 2030;
        state.stats.totalSold = 14;
        state.stats.totalRevenue = 2030;
        state.stats.totalManualVends = 6;
        state.stats.playTimeSec = 22;
        break;
      }

      case 'upgrade-drawer': {
        state.started = true;
        state.era = 2;
        state.cash = 28000;
        state.globalUpgrades.speedLoader = 2;
        state.globalUpgrades.coldChain1 = 2;
        state.globalUpgrades.partTimeRestock = 2;
        state.globalUpgrades.keiVanRoute = 1;
        state.globalUpgrades.smartChassisAccess = 1;
        state.machines[0].chassisTier = 'smart';
        state.machines[0].mods.ledCanopy = true;
        state.machines[0].mods.sideSignboard = true;
        state.machines[0].mods.icReader = true;
        state.machines[0].stock = 32;
        const m2 = addSiteMachine(
          'station',
          'smart',
          { ledCanopy: true, icReader: true },
          ['craft_cola', 'matcha_latte', 'energy_gold', 'cider_spark'],
          38,
        );
        m2.unlockedAtSec = 30;
        m2.lifetimeSold = 180;
        m2.lifetimeRevenue = 54000;
        state.selectedMachineId = m2.id;
        state.stats.totalSold = 420;
        state.stats.totalRevenue = 92000;
        state.stats.totalManualVends = 18;
        state.stats.playTimeSec = 115;
        break;
      }

      case 'network-map': {
        state.started = true;
        state.era = 3;
        state.cash = 1450000;
        state.globalUpgrades.speedLoader = 4;
        state.globalUpgrades.coldChain1 = 4;
        state.globalUpgrades.partTimeRestock = 4;
        state.globalUpgrades.bulkDiscount = 3;
        state.globalUpgrades.keiVanRoute = 3;
        state.globalUpgrades.icNetwork = 3;
        state.globalUpgrades.smartChassisAccess = 1;
        state.globalUpgrades.chillEngineering = 2;
        state.globalUpgrades.megaWarehouse = 2;
        state.globalUpgrades.ownBottlingPlant = 1;
        state.globalUpgrades.multiChuteTech = 1;

        const m1 = addSiteMachine(
          'alley',
          'twin',
          { ledCanopy: true, sideSignboard: true, icReader: true, dualChute: true, legendPlaque: true },
          ['nano_electrolyte', 'plasma_tea', 'coffee_black', 'energy_gold'],
          96,
        );
        m1.lifetimeSold = 1850;
        m1.lifetimeRevenue = 2100000;

        addSiteMachine(
          'station',
          'twin',
          { ledCanopy: true, icReader: true, dualChute: true },
          ['craft_cola', 'energy_gold', 'nano_electrolyte', 'plasma_tea'],
          110,
        );
        addSiteMachine(
          'arcade',
          'smart',
          { ledCanopy: true, sideSignboard: true, icReader: true },
          ['matcha_latte', 'craft_cola', 'nano_electrolyte', 'green_tea'],
          68,
        );
        addSiteMachine(
          'office',
          'twin',
          { ledCanopy: true, icReader: true, dualChute: true, coolingUnit: true },
          ['energy_gold', 'nano_electrolyte', 'plasma_tea', 'coffee_black'],
          120,
        );
        const m5 = addSiteMachine(
          'bayfront',
          'twin',
          { ledCanopy: true, sideSignboard: true, icReader: true, dualChute: true, coolingUnit: true },
          ['nano_electrolyte', 'plasma_tea', 'energy_gold', 'craft_cola'],
          140,
        );
        state.selectedMachineId = m5.id;
        state.stats.totalSold = 24000;
        state.stats.totalRevenue = 28500000;
        state.stats.totalManualVends = 42;
        state.stats.playTimeSec = 260;
        break;
      }

      case 'era5-cosmic': {
        state.started = true;
        state.era = 5;
        state.cash = 350_000_000_000;
        state.globalUpgrades.speedLoader = 4;
        state.globalUpgrades.coldChain1 = 4;
        state.globalUpgrades.partTimeRestock = 3;
        state.globalUpgrades.bulkDiscount = 3;
        state.globalUpgrades.keiVanRoute = 3;
        state.globalUpgrades.icNetwork = 3;
        state.globalUpgrades.smartChassisAccess = 1;
        state.globalUpgrades.chillEngineering = 2;
        state.globalUpgrades.megaWarehouse = 2;
        state.globalUpgrades.ownBottlingPlant = 2;
        state.globalUpgrades.multiChuteTech = 1;
        state.globalUpgrades.craftBrandLaunch = 1;
        state.globalUpgrades.droneSwarm = 1;
        state.globalUpgrades.aiDemandForecast = 1;
        state.globalUpgrades.cyberRetrofit = 1;
        state.globalUpgrades.orbitalLogistics = 1;
        state.globalUpgrades.matterSynthesizer = 1;
        state.globalUpgrades.quantumTeleport = 1;
        state.globalUpgrades.cosmicChassisUnlock = 1;
        state.globalUpgrades.hyperFeverCore = 1;

        const era5Slots: [DrinkId, DrinkId, DrinkId, DrinkId] = [
          'galaxy_drop',
          'aurora_nectar',
          'quantum_espresso',
          'nebula_ramune',
        ];
        const m1 = addSiteMachine('alley', 'cosmic', allModsTrue(), era5Slots, 1800);
        m1.lifetimeSold = 120000;
        m1.lifetimeRevenue = 82_000_000_000;

        for (const site of SITES.slice(1, 7)) {
          addSiteMachine(
            site.id,
            site.era >= 5 ? 'cosmic' : 'cyber',
            allModsTrue(),
            era5Slots,
            1600,
          );
        }
        const m8 = addSiteMachine('nexus', 'cosmic', allModsTrue(), era5Slots, 2500);
        m8.lifetimeSold = 180000;
        m8.lifetimeRevenue = 290_000_000_000;

        state.selectedMachineId = m8.id;
        state.goldenCan = {
          active: true,
          remainingSec: 25,
          cooldownSec: 0,
          rewardMultiplierSec: getGoldenCanRewardMultiplierSec(state),
          spawnIndex: 1,
        };
        state.stats.totalSold = 620000;
        state.stats.totalRevenue = 450_000_000_000;
        state.stats.totalManualVends = 85;
        state.stats.playTimeSec = 580;
        break;
      }

      case 'machine1-retrofitted': {
        state.started = true;
        state.era = 5;
        state.cash = 120_000_000_000;
        state.feverCharge = 100;
        state.feverRemainingSec = 0;
        state.superFeverActive = false;
        state.globalUpgrades.speedLoader = 5;
        state.globalUpgrades.coldChain1 = 4;
        state.globalUpgrades.partTimeRestock = 4;
        state.globalUpgrades.bulkDiscount = 4;
        state.globalUpgrades.keiVanRoute = 4;
        state.globalUpgrades.icNetwork = 4;
        state.globalUpgrades.smartChassisAccess = 1;
        state.globalUpgrades.chillEngineering = 3;
        state.globalUpgrades.megaWarehouse = 3;
        state.globalUpgrades.ownBottlingPlant = 3;
        state.globalUpgrades.multiChuteTech = 1;
        state.globalUpgrades.craftBrandLaunch = 2;
        state.globalUpgrades.droneSwarm = 2;
        state.globalUpgrades.aiDemandForecast = 2;
        state.globalUpgrades.cyberRetrofit = 1;
        state.globalUpgrades.orbitalLogistics = 2;
        state.globalUpgrades.matterSynthesizer = 1;
        state.globalUpgrades.quantumTeleport = 1;
        state.globalUpgrades.cosmicChassisUnlock = 1;

        const m1 = addSiteMachine(
          'alley',
          'cosmic',
          allModsTrue(),
          ['galaxy_drop', 'aurora_nectar', 'quantum_espresso', 'coffee_black'],
          1600,
        );
        m1.customName = '1号機「あけぼの角」';
        m1.masterTuneRemaining = 52;
        m1.lifetimeSold = 148000;
        m1.lifetimeRevenue = 96_000_000_000;
        m1.manualRestocks = 46;
        m1.manualCollects = 31;

        for (const site of SITES.slice(1)) {
          addSiteMachine(site.id, 'cyber', { ledCanopy: true, icReader: true, dronePad: true });
        }
        state.selectedMachineId = m1.id;
        state.stats.totalSold = 510000;
        state.stats.totalRevenue = 380_000_000_000;
        state.stats.totalManualVends = 72;
        state.stats.totalManualRestocks = 64;
        state.stats.totalManualCollects = 45;
        state.stats.playTimeSec = 540;
        break;
      }

      case 'milestone-clear': {
        this.applyPresetState('era5-cosmic');
        this.state.stats.totalRevenue = 1_250_000_000_000;
        this.state.stats.totalSold = 1_520_000;
        this.state.milestoneGrandReached = true;
        this.state.milestoneGrandDismissed = false;
        this.state.goldenCan.active = false;
        return this.state;
      }

      default:
        break;
    }

    state.era = computeAchievedEra(state);
    state.unlockedDrinkIds = DRINKS.filter((d) => d.era <= state.era).map((d) => d.id);
    const totalUpg = this.countTotalUpgrades(state);
    state.claimedMilestoneIds = MINI_MILESTONES.filter((ms) => {
      switch (ms.metric) {
        case 'sold':
          return state.stats.totalSold >= ms.target;
        case 'revenue':
          return state.stats.totalRevenue >= ms.target;
        case 'upgrades':
          return totalUpg >= ms.target;
        case 'sites':
          return state.machines.length >= ms.target;
      }
    }).map((ms) => ms.id);
    this.replaceState(state, 42);
    this.state.stats.peakRevenuePerSec = Math.max(
      this.state.stats.peakRevenuePerSec,
      computeGlobalMetrics(this.state).totalRevenuePerSec,
    );
    return this.state;
  }
}
