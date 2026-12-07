#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RENDER_BUDGETS = {
  desktop: { calls: 300, triangles: 750_000, geometries: 300, textures: 60 },
  mobile: { calls: 150, triangles: 300_000, geometries: 200, textures: 40 },
};

const MAX_ERRORS = 20;
const MAX_ERROR_LENGTH = 500;

function validateIdentifier(value, flag) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)) {
    throw new Error(`${flag} must be a safe 1-128 character identifier starting with a letter or digit`);
  }
}

export function parseArgs(argv) {
  const args = {
    url: 'http://127.0.0.1:4173',
    out: 'artifacts/canvas-inspection',
    mobile: false,
    wait: null,
    state: null,
    seed: undefined,
    runId: null,
    manifest: null,
    json: false,
    help: false,
  };
  const singleCaptureFlags = [];

  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i];
    const takeValue = () => {
      const next = argv[++i];
      if (typeof next !== 'string' || !next.trim() || next.startsWith('--')) {
        throw new Error(`Missing value for ${value}`);
      }
      return next;
    };
    if (value === '--url') args.url = takeValue();
    else if (value === '--out') { args.out = takeValue(); singleCaptureFlags.push(value); }
    else if (value === '--mobile') { args.mobile = true; singleCaptureFlags.push(value); }
    else if (value === '--wait') args.wait = Number(takeValue());
    else if (value === '--state') { args.state = takeValue(); singleCaptureFlags.push(value); }
    else if (value === '--seed') args.seed = Number(takeValue());
    else if (value === '--run-id') { args.runId = takeValue(); singleCaptureFlags.push(value); }
    else if (value === '--manifest') args.manifest = takeValue();
    else if (value === '--json') args.json = true;
    else if (value === '-h' || value === '--help') args.help = true;
    else throw new Error(`Unknown argument: ${value}`);
  }

  if (args.state !== null) validateIdentifier(args.state, '--state');
  if (args.runId !== null) validateIdentifier(args.runId, '--run-id');
  if (args.manifest !== null && singleCaptureFlags.length > 0) {
    throw new Error(`--manifest declares each capture; remove ${singleCaptureFlags.join(', ')}`);
  }
  return args;
}

export function settleWait(wait, state) {
  return wait ?? (state ? 0 : 750);
}

export function readManifestCaptures(manifest) {
  validateIdentifier(manifest.runId, 'manifest runId');
  return manifest.captures.map((capture, index) => {
    const { mode, state, report } = capture;
    if (mode !== 'desktop' && mode !== 'mobile') throw new Error(`capture ${index} mode must be desktop or mobile`);
    if (state !== null) validateIdentifier(state, `capture ${index} state`);
    return {
      mobile: mode === 'mobile',
      state,
      runId: manifest.runId,
      reportPath: report,
      screenshotPath: report.replace(/\.json$/, '.png'),
    };
  });
}

export async function loadDependency(name, cwd = process.cwd()) {
  const project = path.resolve(cwd);
  const resolvers = [createRequire(import.meta.url), createRequire(path.join(project, 'package.json'))];
  let missing;
  for (const require of resolvers) {
    let resolved;
    try {
      resolved = require.resolve(name);
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error;
      missing = error;
      continue;
    }
    const dependency = await import(pathToFileURL(resolved).href);
    return { ...dependency.default, ...dependency };
  }
  throw new Error(`Missing inspector dependency "${name}" in ${project}`, { cause: missing });
}

async function runPreparation(page, { state = null, seed, timeoutMs = 10_000, wait = 0 }, capture) {
  if (!capture && state === null && seed === undefined) return { requestedState: null, appliedState: null };
  const message = `${capture ? 'Capture preparation' : 'Test hooks'} did not finish within ${timeoutMs}ms`;
  const deadline = Date.now() + timeoutMs;
  let hostTimer;
  try {
    return await Promise.race([
      new Promise((_, reject) => {
        hostTimer = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
      page.evaluate(async ({ state, seed, capture, wait, deadline, message }) => {
        const hooks = window.__THREE_GAME_TEST_HOOKS__;
        const namedCapture = capture && state !== null;
        if ((state !== null || seed !== undefined) && !hooks) {
          throw new Error('--state/--seed requires window.__THREE_GAME_TEST_HOOKS__');
        }
        let expired = false;
        let timer;
        let settleTimer;
        let frameId;
        const checkDeadline = () => {
          if (expired || Date.now() >= deadline) throw new Error(message);
        };
        const step = async (operation) => {
          checkDeadline();
          const result = await operation();
          checkDeadline();
          return result;
        };
        try {
          return await Promise.race([
            new Promise((_, reject) => {
              timer = setTimeout(() => {
                expired = true;
                reject(new Error(message));
              }, Math.max(0, deadline - Date.now()));
            }),
            (async () => {
              if (namedCapture) await step(() => hooks.setPausedForScreenshot(false));
              if (seed !== undefined) await step(() => hooks.seed(seed));
              if (state !== null) {
                const acknowledgement = await step(() => hooks.setState(state));
                if (!acknowledgement || acknowledgement.state !== state) {
                  throw new Error(`setState(${JSON.stringify(state)}) must acknowledge {state: ${JSON.stringify(state)}}`);
                }
                if (namedCapture) await step(() => hooks.setPausedForScreenshot(true));
              }
              if (capture) {
                if (namedCapture && typeof hooks.setReducedMotion === 'function') {
                  await step(() => hooks.setReducedMotion(true));
                }
                if (namedCapture && typeof hooks.hideDebugUi === 'function') {
                  await step(() => hooks.hideDebugUi(true));
                }
                if (wait > 0) await step(() => new Promise((resolve) => { settleTimer = setTimeout(resolve, wait); }));
                if (document.fonts) await step(() => document.fonts.ready);
                await step(() => new Promise((resolve) => {
                  frameId = requestAnimationFrame(() => {
                    if (!expired) frameId = requestAnimationFrame(resolve);
                  });
                }));
              }
              return { requestedState: state, appliedState: state };
            })(),
          ]);
        } finally {
          expired = true;
          clearTimeout(timer);
          clearTimeout(settleTimer);
          if (frameId !== undefined) cancelAnimationFrame(frameId);
        }
      }, { state, seed, capture, wait, deadline, message }),
    ]);
  } finally {
    clearTimeout(hostTimer);
  }
}

const round = (value, digits) => Number(value.toFixed(digits));

function computePixelMetrics(png) {
  const stepX = Math.max(1, Math.floor(png.width / 160));
  const stepY = Math.max(1, Math.floor(png.height / 90));
  const cols = Math.floor(png.width / stepX);
  const rows = Math.floor(png.height / stepY);
  const luminance = new Float64Array(cols * rows);
  const bucketCounts = new Map();
  let samples = 0;

  for (let gy = 0; gy < rows; gy += 1) {
    for (let gx = 0; gx < cols; gx += 1) {
      const offset = ((gy * stepY) * png.width + gx * stepX) * 4;
      const r = png.data[offset];
      const g = png.data[offset + 1];
      const b = png.data[offset + 2];
      luminance[gy * cols + gx] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const key = `${r >> 4},${g >> 4},${b >> 4}`;
      bucketCounts.set(key, (bucketCounts.get(key) ?? 0) + 1);
      samples += 1;
    }
  }

  const sorted = Array.from(luminance).sort((a, b) => a - b);
  const mean = sorted.reduce((sum, v) => sum + v, 0) / sorted.length;
  const p5 = sorted[Math.floor(sorted.length * 0.05)];
  const p95 = sorted[Math.floor(sorted.length * 0.95)];

  let entropy = 0;
  let dominant = 0;
  for (const count of bucketCounts.values()) {
    const p = count / samples;
    entropy -= p * Math.log2(p);
    dominant = Math.max(dominant, count);
  }

  let edges = 0;
  let checked = 0;
  for (let gy = 0; gy < rows - 1; gy += 1) {
    for (let gx = 0; gx < cols - 1; gx += 1) {
      const i = gy * cols + gx;
      const dx = Math.abs(luminance[i] - luminance[i + 1]);
      const dy = Math.abs(luminance[i] - luminance[i + cols]);
      if (Math.max(dx, dy) > 12) edges += 1;
      checked += 1;
    }
  }

  return {
    colorBuckets: bucketCounts.size,
    colorEntropyBits: round(entropy, 2),
    edgeDensity: round(edges / checked, 3),
    luminance: {
      mean: round(mean, 1),
      p5: round(p5, 1),
      p95: round(p95, 1),
      contrast: round(p95 - p5, 1),
    },
    dominantColorShare: round(dominant / samples, 3),
    nonBackgroundShare: round(1 - dominant / samples, 3),
  };
}

const SWIFTSHADER_ARGS = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
];

async function launchBrowser() {
  const { chromium } = await loadDependency('@playwright/test');
  const executablePath = existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined;
  return chromium.launch({
    executablePath,
    args: [...SWIFTSHADER_ARGS, '--no-sandbox', '--disable-dev-shm-usage'],
  });
}

async function readGpuInfo(page) {
  const info = await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas) return null;
    let gl = null;
    try {
      gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    } catch {
      gl = null;
    }
    if (!gl) return null;
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      vendor: debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
    };
  });
  if (!info?.renderer) return { renderer: null, vendor: null, softwareRendered: null };
  return {
    ...info,
    softwareRendered: /swiftshader|llvmpipe|software|basic render/i.test(info.renderer),
  };
}

function checkRenderBudget(renderer, mode) {
  if (!renderer) return null;
  const budget = RENDER_BUDGETS[mode];
  const rows = Object.entries(budget).map(([metric, limit]) => {
    const actual = renderer[metric];
    return {
      metric,
      actual: typeof actual === 'number' ? actual : null,
      limit,
      ok: typeof actual === 'number' ? actual <= limit : null,
    };
  });
  return {
    tier: mode,
    note: 'starting-point budget; adjust per game and document overrides',
    rows,
    withinBudget: rows.every((row) => row.ok !== false),
  };
}

function cropImage(png, rect) {
  const clamp = (value, max) => Math.min(max, Math.max(0, Math.round(value)));
  const x0 = clamp(rect.x, png.width);
  const y0 = clamp(rect.y, png.height);
  const width = clamp(rect.x + rect.width, png.width) - x0;
  const height = clamp(rect.y + rect.height, png.height) - y0;
  const data = Buffer.alloc(Math.max(0, width * height * 4));
  for (let y = 0; y < height; y += 1) {
    const from = ((y0 + y) * png.width + x0) * 4;
    png.data.copy(data, y * width * 4, from, from + width * 4);
  }
  return { width, height, data };
}

async function captureCanvas(page, mode, screenshotPath) {
  const { PNG } = await loadDependency('pngjs');
  const layout = await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    const box = canvas?.getBoundingClientRect();
    return {
      rect: box ? { x: box.left + window.scrollX, y: box.top + window.scrollY, width: box.width, height: box.height } : null,
      drawingBuffer: canvas ? { width: canvas.width, height: canvas.height } : null,
      game: window.__THREE_GAME_DIAGNOSTICS__ ?? null,
    };
  });
  await mkdir(path.dirname(screenshotPath), { recursive: true });
  const buffer = await page.screenshot({ path: screenshotPath, fullPage: true, scale: 'css' });
  const { rect } = layout;
  if (!rect || rect.width < 32 || rect.height < 32) {
    return { ok: false, reason: 'canvas-too-small', rect };
  }
  const png = cropImage(PNG.sync.read(buffer), rect);
  let min = 255;
  let max = 0;
  let alphaPixels = 0;
  const colors = new Set();
  const stride = Math.max(1, Math.floor((png.width * png.height) / 4096));
  for (let pixel = 0; pixel < png.width * png.height; pixel += stride) {
    const offset = pixel * 4;
    const r = png.data[offset];
    const g = png.data[offset + 1];
    const b = png.data[offset + 2];
    const a = png.data[offset + 3];
    min = Math.min(min, r, g, b);
    max = Math.max(max, r, g, b);
    if (a > 0) alphaPixels += 1;
    colors.add(`${r >> 4},${g >> 4},${b >> 4},${a >> 6}`);
  }
  const variance = max - min;
  const ok = alphaPixels > 256 && (variance > 8 || colors.size > 3);
  return {
    ok,
    reason: ok ? 'nonblank' : 'low-variance',
    rect,
    drawingBuffer: layout.drawingBuffer,
    alphaPixels,
    variance,
    colorBuckets: colors.size,
    metrics: computePixelMetrics(png),
    renderBudget: checkRenderBudget(layout.game?.renderer ?? null, mode),
    diagnostics: layout.game,
  };
}

function recordError(list, report, countField, text) {
  report[countField] += 1;
  const message = text.length > MAX_ERROR_LENGTH ? `${text.slice(0, MAX_ERROR_LENGTH)}…` : text;
  if (list.length < MAX_ERRORS && !list.includes(message)) list.push(message);
}

export async function inspectPage(page, args, alreadyLoaded = false) {
  const consoleErrors = [];
  const pageErrors = [];
  const mode = args.mobile ? 'mobile' : 'desktop';
  const baseName = args.state ? `${mode}-${args.state}` : mode;
  const report = {
    url: args.url,
    mode,
    state: null,
    requestedState: args.state ?? null,
    appliedState: null,
    runId: args.runId ?? null,
    seed: args.seed ?? null,
    screenshotPath: null,
    gpu: null,
    result: null,
    consoleErrors,
    pageErrors,
    consoleErrorCount: 0,
    pageErrorCount: 0,
  };

  const onConsole = (message) => {
    if (message.type() === 'error') recordError(consoleErrors, report, 'consoleErrorCount', message.text());
  };
  const onPageError = (error) => recordError(pageErrors, report, 'pageErrorCount', error.message);

  page.on('console', onConsole);
  page.on('pageerror', onPageError);

  try {
    if (!alreadyLoaded) {
      await page.goto(args.url, { waitUntil: 'load' });
      await page.waitForSelector('canvas', { state: 'visible', timeout: 10_000 });
    }
    const applied = await runPreparation(page, { ...args, wait: settleWait(args.wait, args.state) }, true);
    report.state = applied.appliedState;
    report.appliedState = applied.appliedState;
    report.gpu = await readGpuInfo(page);
    const screenshotPath = args.screenshotPath ?? path.join(args.out, `${baseName}.png`);
    report.result = await captureCanvas(page, mode, screenshotPath);
    report.screenshotPath = screenshotPath;
  } catch (error) {
    report.result = { ok: false, reason: 'capture-failed', error: error instanceof Error ? error.message : String(error) };
  } finally {
    page.off('console', onConsole);
    page.off('pageerror', onPageError);
  }
  return report;
}

function contextOptions(devices, mobile) {
  return mobile
    ? { ...devices['iPhone 13'], userAgent: undefined }
    : { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 };
}

function reportPassed(report) {
  return report.result?.ok === true && report.consoleErrorCount === 0 && report.pageErrorCount === 0;
}

export function summarize(report, reportPath) {
  const result = report.result ?? {};
  const parts = [reportPassed(report) ? 'PASS' : 'FAIL', report.mode, report.requestedState ?? 'current-view'];
  if (report.runId) parts.push(`run=${report.runId}`);
  if (!result.ok) {
    parts.push(`reason=${result.reason}`);
    if (result.error) parts.push(`error=${JSON.stringify(result.error.slice(0, 300))}`);
  }
  if (report.gpu?.renderer) parts.push(report.gpu.softwareRendered ? 'gpu=SOFTWARE(fps-invalid)' : 'gpu=hardware');
  const metrics = result.metrics;
  if (metrics) {
    parts.push(`entropy=${metrics.colorEntropyBits} edges=${metrics.edgeDensity} contrast=${metrics.luminance.contrast} dominant=${metrics.dominantColorShare}`);
  }
  if (result.renderBudget) {
    const over = result.renderBudget.rows.filter((row) => row.ok === false).map((row) => `${row.metric}:${row.actual}>${row.limit}`);
    parts.push(over.length ? `over-budget=${over.join(',')}` : 'budget=ok');
  }
  for (const [field, count] of [['consoleErrors', 'consoleErrorCount'], ['pageErrors', 'pageErrorCount']]) {
    if (report[count] > 0) parts.push(`${field}=${report[count]} first=${JSON.stringify(report[field][0].slice(0, 200))}`);
  }
  parts.push(`report=${reportPath}`);
  if (report.screenshotPath) parts.push(`png=${report.screenshotPath}`);
  return parts.join(' ');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const mode = args.mobile ? 'mobile' : 'desktop';
  const captures = args.manifest
    ? readManifestCaptures(JSON.parse(await readFile(args.manifest, 'utf8')))
    : [{ mobile: args.mobile, state: args.state, runId: args.runId, reportPath: path.join(args.out, `${args.state ? `${mode}-${args.state}` : mode}.json`) }];

  const { devices } = await loadDependency('@playwright/test');
  const browser = await launchBrowser();
  const reports = [];
  let activeKey = null;
  let activeSession = null;
  try {
    // Process in manifest order while keeping at most 1 active WebGL loop at a time
    for (const capture of captures) {
      const key = capture.mobile ? 'mobile' : 'desktop';
      let alreadyLoaded = false;
      if (activeKey === key && activeSession) {
        alreadyLoaded = true;
      } else {
        if (activeSession) {
          await activeSession.context.close();
          activeSession = null;
        }
        const context = await browser.newContext(contextOptions(devices, capture.mobile));
        const page = await context.newPage();
        activeSession = { context, page };
        activeKey = key;
      }
      const report = await inspectPage(activeSession.page, { ...args, ...capture }, alreadyLoaded);
      await mkdir(path.dirname(capture.reportPath), { recursive: true });
      await writeFile(capture.reportPath, `${JSON.stringify(report, null, 2)}\n`);
      reports.push(report);
      if (!args.json) console.log(summarize(report, capture.reportPath));
      if (!reportPassed(report)) process.exitCode = 1;
    }
  } finally {
    if (activeSession) await activeSession.context.close();
    await browser.close();
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
