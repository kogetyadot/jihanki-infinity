#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { chromium, devices } from '@playwright/test';

const URL = process.env.GAME_URL || 'http://127.0.0.1:4173';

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

    // Title screen check: SVG logo visible, CTA visible, no HUD before start
    const titleSvgCount = await page.locator('.jh-title-logo-wrap svg').count();
    assert(titleSvgCount === 1, 'Title screen must render authored SVG logo');
    await page.locator('[data-role="title-cta"]').click();
    await page.waitForTimeout(250);

    let summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.started === true && summary.viewMode === 'machine', 'Game should transition to active machine view');
    console.log('✓ Title -> Active Machine view transition verified');

    // Manual restock press-and-hold (opens door & stocks cans)
    const beforeStock = summary.selectedMachineStock;
    const restockBox = await page.locator('[data-role="restock-btn"]').boundingBox();
    assert(restockBox && restockBox.height >= 44, 'Restock button height >= 44px');
    await page.mouse.move(restockBox.x + restockBox.width / 2, restockBox.y + restockBox.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(650);
    await page.mouse.up();
    await page.waitForTimeout(150);

    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.selectedMachineDoorOpen === true, 'Restocking should open vending door');
    assert(summary.selectedMachineStock > beforeStock, `Stock should increase (${beforeStock} -> ${summary.selectedMachineStock})`);
    console.log(`✓ Manual press-and-hold restock verified (stock ${beforeStock} -> ${summary.selectedMachineStock})`);

    // Close door with D key and wait for real sales to occur + collect coins
    await page.keyboard.press('d');
    await page.waitForFunction(
      () => {
        const s = window.__THREE_GAME_TEST_HOOKS__?.getStateSummary();
        return Boolean(s && Number(s.selectedMachineLifetimeSold) > 0 && Number(s.selectedMachineUncollected) > 0);
      },
      null,
      { timeout: 10_000 },
    );
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.selectedMachineDoorOpen === false, 'Door should close on D key');
    assert(summary.selectedMachineLifetimeSold > 0, `Customers should buy drinks (${summary.selectedMachineLifetimeSold} sold)`);
    assert(summary.selectedMachineUncollected > 0, `Uncollected coins should accumulate (${summary.selectedMachineUncollected})`);

    const cashBeforeCollect = summary.cash;
    await page.locator('[data-role="collect-btn"]').click();
    await page.waitForTimeout(150);
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.cash > cashBeforeCollect, `Collecting should raise cash (${cashBeforeCollect} -> ${summary.cash})`);
    assert(summary.selectedMachineUncollected === 0, 'Uncollected cash should empty on collect');
    console.log(`✓ Sales & Coin Collection verified (sold=${summary.selectedMachineLifetimeSold}, cash=${Math.floor(summary.cash)})`);

    // Buy a physical 3D mod in Machine drawer -> verify 3D mod count & revenue/s grow
    await page.locator('[data-role="drawer-btn"]').click();
    await page.waitForTimeout(200);
    const rateBefore = summary.machineRevenuePerSec;
    const modsBefore = summary.selectedMachineModsCount;
    await page.locator('[data-action="buy-mod"][data-mod="ledCanopy"]').click();
    await page.waitForTimeout(200);
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.selectedMachineModsCount === modsBefore + 1, 'ledCanopy mod should be installed');
    assert(summary.machineRevenuePerSec > rateBefore, `Revenue/s should grow after mod (${rateBefore} -> ${summary.machineRevenuePerSec})`);
    console.log(`✓ Physical 3D mod purchase verified (mods=${summary.selectedMachineModsCount}, rate=${summary.machineRevenuePerSec.toFixed(1)}/s)`);

    // Rename Machine #1 and verify persistence
    await page.locator('[data-role="rename-input"]').fill('初代レジェンド1号機');
    await page.locator('[data-action="save-rename"]').click();
    await page.waitForTimeout(100);
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.selectedMachineName === '初代レジェンド1号機', 'Machine #1 rename should stick');

    // Grant expansion funds -> unlock Site #2 -> open Network Map -> return to Machine #1!
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.triggerAction('give-cash', 3000));
    await page.locator('[data-tab="expansion"]').click();
    await page.waitForTimeout(150);
    await page.locator('[data-action="unlock-site"][data-site="station"]').click();
    await page.waitForTimeout(200);
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.machinesCount === 2 && summary.selectedSiteId === 'station', 'Site #2 station should unlock and focus');

    // Open 3D Network Map & return to Machine #1 via keyboard or switcher
    await page.locator('[data-role="map-toggle"]').click();
    await page.waitForTimeout(200);
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.viewMode === 'map', 'Map toggle should enter 3D Network Map view');

    await page.locator('[data-role="prev-machine"]').click();
    await page.waitForTimeout(150);
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.selectedSiteId === 'alley' && summary.selectedMachineName === '初代レジェンド1号機' && summary.selectedMachineModsCount >= 1,
      'Returning to Machine #1 must preserve name, mods, and history');
    console.log('✓ Multi-site expansion, 3D Network Map & Machine #1 persistent return verified');

    // Active play: Fever + Golden Can
    await page.locator('[data-role="map-toggle"]').click(); // back to machine
    await page.waitForTimeout(150);
    for (let i = 0; i < 6; i++) {
      await page.locator('[data-role="fever-btn"]').click();
    }
    await page.waitForTimeout(150);
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.feverRemainingSec > 0, 'Pumping fever should activate Fever mode');

    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.triggerAction('spawn-golden-can'));
    await page.waitForTimeout(150);
    const cashBeforeGolden = (await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary())).cash;
    await page.locator('[data-role="prompt-golden"]').click();
    await page.waitForTimeout(150);
    summary = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.getStateSummary());
    assert(summary.cash > cashBeforeGolden, 'Golden Can tap should award instant bonus cash');
    console.log('✓ Active Fever & Golden Lucky Can interactions verified');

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
    await page.locator('[data-role="title-cta"]').click();
    await page.waitForTimeout(200);
    const offlineVisible = await page.locator('.jh-modal-backdrop:not(.is-hidden)').count();
    assert(offlineVisible >= 1, 'Offline report modal should appear on continue after 1h away');
    await page.locator('[data-role="off-close"]').click();
    console.log('✓ Save persistence & offline progress report verified');

    // Audio toggles + Era 5 & Milestone modal video check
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
        return { overflowX, minTouchH, innerW: window.innerWidth, scrollW: document.documentElement.scrollWidth };
      });
      assert(!layoutAudit.overflowX, `Mobile overflow on ${preset}: scrollW=${layoutAudit.scrollW} > innerW=${layoutAudit.innerW}`);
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
