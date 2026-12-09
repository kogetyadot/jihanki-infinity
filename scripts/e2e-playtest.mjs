#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { chromium, devices } from '@playwright/test';

const URL = process.env.PLAYTEST_URL || process.env.GAME_URL || 'http://127.0.0.1:4173';

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function launchBrowser() {
  const executablePath = existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined;
  return chromium.launch({
    executablePath,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
      '--disable-dev-shm-usage',
    ],
  });
}

async function run() {
  const browser = await launchBrowser();
  const consoleErrors = [];
  const pageErrors = [];
  const badResponses = [];

  try {
    // =========================================================================
    // 1. DESKTOP FULL GAMEPLAY JOURNEY (1280x720)
    // =========================================================================
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();

    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400) badResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('canvas', { state: 'visible', timeout: 10_000 });
    await page.waitForFunction(() => Boolean(window.__THREE_GAME_TEST_HOOKS__), null, { timeout: 10_000 });

    // Verify all generated AI assets (textures, BGM, milestone video) are served HTTP 200
    const assetStatus = await page.evaluate(async () => {
      const paths = [
        './assets/textures/sky_day_tokyo.jpg',
        './assets/textures/sky_cosmic_orbit.jpg',
        './assets/textures/asphalt_street.jpg',
        './assets/textures/sidewalk_tiles.jpg',
        './assets/textures/vending_posters.jpg',
        './assets/audio/bgm_street.mp3',
        './assets/audio/bgm_cosmic.mp3',
        './assets/video/milestone_cosmic.mp4',
      ];
      const out = {};
      for (const p of paths) {
        const res = await fetch(p, { method: 'HEAD' });
        out[p] = res.status;
      }
      return out;
    });
    for (const [assetPath, code] of Object.entries(assetStatus)) {
      assert(code === 200, `Asset ${assetPath} returned HTTP ${code}`);
    }
    console.log('✓ All 8 generated AI assets verified HTTP 200');

    // Title screen check: SVG logo visible, CTA starts uncluttered Era 1 UI
    const titleSvgCount = await page.locator('.jh-title-logo-wrap svg').count();
    assert(titleSvgCount === 1, 'Title screen must render authored SVG logo');
    await page.locator('[data-role="title-cta"]').click();
    await page.waitForTimeout(250);

    let summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.started === true && summary.viewMode === 'machine', 'Game should transition to active machine view');

    // Minute-1 progressive disclosure check: 4 crisp dock buttons (vend/restock/collect/drawer), no door-btn/fever/map/switcher/era-plate
    const starterUiState = await page.evaluate(() => {
      const visibleDockButtons = Array.from(document.querySelectorAll('.jh-dock-console button')).filter(
        (b) => b.getBoundingClientRect().width > 0,
      );
      const isHidden = (sel) => {
        const el = document.querySelector(sel);
        return !el || el.classList.contains('is-hidden') || el.getBoundingClientRect().width === 0;
      };
      return {
        visibleDockCount: visibleDockButtons.length,
        hasDoorBtn: Boolean(document.querySelector('[data-role="door-btn"]')),
        feverHidden: isHidden('[data-role="fever-btn"]'),
        mapHidden: isHidden('[data-role="map-toggle"]'),
        switcherHidden: isHidden('[data-role="switcher"]'),
        eraPlateHidden: isHidden('[data-role="era-plate"]'),
        guideStepText: document.querySelector('[data-role="guide-step"]')?.textContent?.trim() ?? '',
      };
    });
    assert(starterUiState.visibleDockCount === 4, `Expected 4 starter dock buttons, got ${starterUiState.visibleDockCount}`);
    assert(!starterUiState.hasDoorBtn, 'Separate door-btn must not exist');
    assert(starterUiState.feverHidden && starterUiState.mapHidden && starterUiState.switcherHidden && starterUiState.eraPlateHidden,
      `Starter HUD should hide advanced controls: ${JSON.stringify(starterUiState)}`);
    assert(starterUiState.guideStepText === 'STEP 1/3', `Expected STEP 1/3 guide, got "${starterUiState.guideStepText}"`);
    console.log('✓ Minute-1 uncluttered 4-button dock & STEP 1/3 verified');

    // STEP 1 -> tap ガコンと売る (vend-btn) -> direct cash earn & combo -> STEP 2
    const cashBeforeVend = summary.cash;
    await page.locator('[data-role="vend-btn"]').click();
    await page.locator('[data-role="vend-btn"]').click();
    await page.waitForFunction(
      () => document.querySelector('[data-role="guide-step"]')?.textContent?.trim() === 'STEP 2/3',
      null,
      { timeout: 10_000 },
    );
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.cash > cashBeforeVend, 'Step 1 vend-btn should immediately earn cash');

    // STEP 2 -> hold free restock-btn -> door opens, cans stock for FREE (cash never drops), door auto-closes -> STEP 3
    const cashBeforeRestock = summary.cash;
    const beforeStock = summary.selectedMachineStock;
    const restockBox = await page.locator('[data-role="restock-btn"]').boundingBox();
    assert(restockBox && restockBox.height >= 44, 'Restock button height >= 44px');
    await page.mouse.move(restockBox.x + restockBox.width / 2, restockBox.y + restockBox.height / 2);
    await page.mouse.down();
    await page.waitForFunction(
      () => {
        const s = window.__THREE_GAME_TEST_HOOKS__?.getStateSummary();
        return Boolean(s && s.selectedMachineDoorOpen === true && s.selectedMachineStock >= 20);
      },
      null,
      { timeout: 10_000 },
    );
    await page.mouse.up();
    await page.waitForFunction(
      () =>
        window.__THREE_GAME_TEST_HOOKS__?.getStateSummary()?.selectedMachineDoorOpen === false &&
        document.querySelector('[data-role="guide-step"]')?.textContent?.trim() === 'STEP 3/3',
      null,
      { timeout: 12_000 },
    );
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.cash >= cashBeforeRestock, 'Free restock must NOT deduct player cash');
    assert(summary.selectedMachineStock > beforeStock || summary.selectedMachineStock >= summary.selectedMachineMaxStock,
      'Manual restock should fill cans cleanly');
    const quickBuyVisible = await page.locator('[data-role="quick-buy"]:not(.is-hidden)').count();
    assert(quickBuyVisible === 1, '1-Tap Quick-Buy strip should appear at STEP 3/3');
    console.log('✓ STEP 1 -> 2 -> 3 onboarding, free restock & 1-Tap Quick-Buy verified');

    // STEP 3 -> Open curated 強化 drawer: expansion tab hidden, ZERO future-era spoilers, buy first mod and verify honest >= 1.5x revenue jump
    await page.locator('[data-role="drawer-btn"]').click();
    await page.waitForSelector('.jh-drawer.is-open', { state: 'visible', timeout: 5_000 });
    const drawerCheck = await page.evaluate(() => {
      const expBtn = document.querySelector('[data-tab="expansion"]');
      const bodyText = document.querySelector('[data-role="drawer-body"]')?.textContent ?? '';
      return {
        expansionHidden: !expBtn || expBtn.classList.contains('is-hidden'),
        hasSpoilers: /宇宙パワー|ワープ|空飛ぶドローン|ホログラム/.test(bodyText),
      };
    });
    assert(drawerCheck.expansionHidden, 'Expansion tab must stay hidden at start of Era 1');
    assert(!drawerCheck.hasSpoilers, 'Era 1 upgrade drawer must NOT spoil future Era 4-5 items');

    const rateBefore = summary.machineRevenuePerSec;
    const modsBefore = summary.selectedMachineModsCount;
    await page.locator('[data-action="buy-mod"][data-mod="ledCanopy"]').click();
    await page.waitForFunction(
      () => !document.querySelector('[data-role="goal-btn"]')?.classList.contains('is-hidden'),
      null,
      { timeout: 8_000 },
    );
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.selectedMachineModsCount === modsBefore + 1, 'ledCanopy mod should install');
    assert(
      summary.machineRevenuePerSec >= rateBefore * 1.45,
      `Honest math: ledCanopy (+55%) must visibly boost revenue/s (before=${rateBefore}, after=${summary.machineRevenuePerSec})`,
    );
    console.log('✓ Curated spoiler-free Era 1 drawer & honest +55% upgrade jump verified');

    // Verify rename works in 記録 tab
    await page.locator('[data-tab="archive"]').click();
    await page.waitForSelector('[data-role="rename-input"]', { state: 'visible', timeout: 5_000 });
    await page.locator('[data-role="rename-input"]').fill('初代レジェンド1号機');
    await page.locator('[data-action="save-rename"]').click();
    await page.waitForFunction(
      () => window.__THREE_GAME_TEST_HOOKS__?.getStateSummary()?.selectedMachineName === '初代レジェンド1号機',
      null,
      { timeout: 5_000 },
    );

    // Unlock Expansion + Fever + Multi-machine UI cleanly
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__.triggerAction('give-cash', 25000);
    });
    await page.waitForFunction(
      () => !document.querySelector('[data-tab="expansion"]')?.classList.contains('is-hidden'),
      null,
      { timeout: 5_000 },
    );
    await page.locator('[data-tab="expansion"]').click();
    await page.waitForSelector('[data-action="unlock-site"][data-site="station"]', { state: 'visible', timeout: 5_000 });
    await page.locator('[data-action="unlock-site"][data-site="station"]').click();
    await page.waitForFunction(
      () => {
        const s = window.__THREE_GAME_TEST_HOOKS__?.getStateSummary();
        return Boolean(
          s &&
            s.machinesCount === 2 &&
            s.selectedSiteId === 'station' &&
            !document.querySelector('[data-role="map-toggle"]')?.classList.contains('is-hidden') &&
            !document.querySelector('[data-role="switcher"]')?.classList.contains('is-hidden') &&
            !document.querySelector('[data-role="fever-btn"]')?.classList.contains('is-hidden'),
        );
      },
      null,
      { timeout: 6_000 },
    );

    await page.locator('[data-role="map-toggle"]').click();
    await page.waitForFunction(
      () => window.__THREE_GAME_TEST_HOOKS__?.getStateSummary()?.viewMode === 'map',
      null,
      { timeout: 5_000 },
    );

    await page.locator('[data-role="prev-machine"]').click();
    await page.waitForFunction(
      () => {
        const s = window.__THREE_GAME_TEST_HOOKS__?.getStateSummary();
        return Boolean(s && s.selectedSiteId === 'alley' && s.selectedMachineName === '初代レジェンド1号機' && s.selectedMachineModsCount >= 1);
      },
      null,
      { timeout: 5_000 },
    );
    console.log('✓ Progressive Expansion, Network Map & Machine #1 return verified');

    // Active play: Fever + Golden Can
    await page.locator('[data-role="map-toggle"]').click();
    await page.waitForTimeout(150);
    for (let i = 0; i < 6; i++) {
      await page.locator('[data-role="fever-btn"]').click();
    }
    await page.waitForTimeout(150);
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.feverRemainingSec > 0, 'Pumping unlocked fever button should activate Fever');

    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.triggerAction('spawn-golden-can'));
    await page.waitForTimeout(150);
    const cashBeforeGolden = (await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary())).cash;
    await page.locator('[data-role="prompt-golden"]').click();
    await page.waitForTimeout(150);
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.cash > cashBeforeGolden, 'Golden Can tap should award instant bonus cash');
    console.log('✓ Fever & Golden Lucky Can interactions verified');

    // Anti-softlock recovery test
    const softlockRes = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.triggerAction('force-softlock-state'));
    assert(softlockRes.stockAfter > 0, 'Emergency crate must rescue stock=0 & cash=0 state');
    console.log(`✓ Anti-softlock emergency crate verified (rescued stock=${softlockRes.stockAfter})`);

    // Save/Reload + Offline Progress verification
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.triggerAction('simulate-offline-reload', 3600));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__THREE_GAME_TEST_HOOKS__), null, { timeout: 10_000 });
    const continueText = await page.locator('[data-role="title-cta-label"]').innerText();
    assert(continueText.includes('つづき'), `Returning player CTA should offer continue (got "${continueText}")`);
    const newGameVisible = await page.locator('[data-role="title-new-game"]:not(.is-hidden)').count();
    assert(newGameVisible === 1, 'Returning player Title screen should offer 最初から始める button');
    await page.locator('[data-role="title-cta"]').click();
    await page.waitForTimeout(200);
    const offlineVisible = await page.locator('.jh-modal-backdrop:not(.is-hidden)').count();
    assert(offlineVisible >= 1, 'Offline report modal should appear on continue after 1h away');
    await page.locator('[data-role="off-close"]').click();
    console.log('✓ Save persistence & offline progress report verified');

    // Title screen "最初から始める" (New Game) flow verification
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__THREE_GAME_TEST_HOOKS__), null, { timeout: 10_000 });
    await page.locator('[data-role="title-new-game"]').click();
    assert(
      (await page.locator('[data-role="title-new-confirm"]:not(.is-hidden)').count()) === 1,
      'Clicking 最初から始める should reveal inline confirmation',
    );
    await page.locator('[data-role="title-new-cancel"]').click();
    assert(
      (await page.locator('[data-role="title-new-game"]:not(.is-hidden)').count()) === 1,
      'Clicking やめる should restore 最初から始める button',
    );
    await page.locator('[data-role="title-new-game"]').click();
    await page.locator('[data-role="title-new-do"]').click();
    await page.waitForTimeout(200);
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(
      summary.viewMode === 'machine' && summary.era === 1 && summary.machinesCount === 1 && summary.cash === 120,
      `New Game should start fresh Era 1 state (got ${JSON.stringify(summary)})`,
    );
    console.log('✓ Title screen 最初から始める (New Game) flow verified');

    // Audio toggles + Milestone modal video check
    await page.locator('[data-role="bgm-btn"]').click();
    await page.locator('[data-role="se-btn"]').click();
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.settings.bgmEnabled === false && summary.settings.sfxEnabled === false, 'BGM/SE toggles should mutate settings');

    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.setState('milestone-clear'));
    await page.waitForTimeout(400);
    const videoInfo = await page.evaluate(() => {
      const v = document.querySelector('[data-role="mile-video"]');
      return v ? { src: v.currentSrc || v.getAttribute('src'), err: v.error?.code ?? null } : null;
    });
    assert(videoInfo && !videoInfo.err, `Milestone video check failed: ${JSON.stringify(videoInfo)}`);
    console.log('✓ BGM/SE toggles & Milestone celebration modal verified');

    await page.evaluate(async () => {
      const v = document.querySelector('[data-role="mile-video"]');
      if (v) {
        v.pause();
        v.removeAttribute('src');
        v.load();
      }
      await window.__THREE_GAME_TEST_HOOKS__?.setPausedForScreenshot(true);
    });
    await page.close();
    await ctx.close();

    // =========================================================================
    // 2. MOBILE VIEWPORT CHECK (390x844 iPhone 13)
    // =========================================================================
    const mCtx = await browser.newContext({ ...devices['iPhone 13'], userAgent: undefined });
    const mPage = await mCtx.newPage();
    mPage.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(`[mobile] ${m.text()}`);
    });
    mPage.on('pageerror', (err) => pageErrors.push(`[mobile] ${err.message}`));

    await mPage.goto(URL, { waitUntil: 'domcontentloaded' });
    await mPage.waitForFunction(() => Boolean(window.__THREE_GAME_TEST_HOOKS__), null, { timeout: 10_000 });

    for (const preset of ['title', 'machine-early', 'door-open-restock', 'network-map', 'era5-cosmic', 'upgrade-drawer']) {
      await mPage.evaluate(async (p) => {
        await window.__THREE_GAME_TEST_HOOKS__.setPausedForScreenshot(false);
        await window.__THREE_GAME_TEST_HOOKS__.setState(p);
        await window.__THREE_GAME_TEST_HOOKS__.setPausedForScreenshot(true);
      }, preset);
      await mPage.waitForTimeout(80);
      const layoutAudit = await mPage.evaluate(() => {
        const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
        const buttons = Array.from(document.querySelectorAll('.jh-dock-console button')).filter(
          (el) => el.getBoundingClientRect().width > 0,
        );
        const minTouchH = buttons.length ? Math.min(...buttons.map((b) => b.getBoundingClientRect().height)) : 99;
        const cashRow = document.querySelector('.jh-led-cash-row');
        const cashRowH = cashRow ? cashRow.getBoundingClientRect().height : 0;
        const subRows = Array.from(document.querySelectorAll('.jh-dock-sub-row')).filter(
          (el) => el.getBoundingClientRect().width > 0,
        );
        const clippedSubs = subRows
          .filter((el) => el.scrollWidth > el.clientWidth + 2)
          .map((el) => `${el.textContent} (${el.scrollWidth}>${el.clientWidth})`);
        const mapBanner = document.querySelector('.jh-map-banner:not(.is-hidden)');
        const goalVisible = Boolean(document.querySelector('[data-role="goal-btn"]:not(.is-hidden)'));
        const guideVisible = Boolean(document.querySelector('[data-role="guide-btn"]:not(.is-hidden)'));
        const eraPlate = document.querySelector('.jh-era-plate:not(.is-hidden)');
        let mapOverlap = false;
        if (mapBanner && eraPlate) {
          const r1 = mapBanner.getBoundingClientRect();
          const r2 = eraPlate.getBoundingClientRect();
          mapOverlap = !(r1.right <= r2.left || r1.left >= r2.right || r1.bottom <= r2.top || r1.top >= r2.bottom);
        }
        return {
          overflowX,
          minTouchH,
          cashRowH,
          clippedSubs,
          mapGoalOverlap: Boolean(mapBanner && (goalVisible || guideVisible)),
          mapOverlap,
          innerW: window.innerWidth,
          scrollW: document.documentElement.scrollWidth,
        };
      });
      assert(!layoutAudit.overflowX, `Mobile overflow on ${preset}: scrollW=${layoutAudit.scrollW} > innerW=${layoutAudit.innerW}`);
      assert(layoutAudit.cashRowH <= 28, `Mobile cash readout wrapped onto 2 lines on ${preset}: height=${layoutAudit.cashRowH}`);
      assert(layoutAudit.clippedSubs.length === 0, `Mobile dock sub-row clipped on ${preset}: ${layoutAudit.clippedSubs.join(', ')}`);
      assert(!layoutAudit.mapGoalOverlap && !layoutAudit.mapOverlap, `Mobile map banner overlapped HUD on ${preset}: ${JSON.stringify(layoutAudit)}`);
      if (preset === 'machine-early') {
        assert(layoutAudit.minTouchH >= 44, `Mobile dock button height ${layoutAudit.minTouchH} < 44px`);
      }
    }
    console.log('✓ Mobile 390x844 layout & touch target checks passed across 6 states');
    await mCtx.close();

    assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(' | ')}`);
    assert(pageErrors.length === 0, `Page errors: ${pageErrors.join(' | ')}`);
    assert(badResponses.length === 0, `Bad HTTP responses: ${badResponses.join(' | ')}`);

    console.log('ALL E2E PLAYTEST CHECKS PASSED!');
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
