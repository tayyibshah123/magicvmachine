// Run separately from campaigns and other browser tests on a quiet desktop.
// node scripts/qa-performance.mjs --root <frozen-www> --output <dir> [--ios-root <frozen-ios-www>] [--diagnostic]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { freePort, serve } from './campaign/bundle.mjs';
import { bundleFingerprint } from './source-fingerprint.mjs';
import { configureEncounter } from '../tests/browser/game-driver.js';
import { captureBrowserErrors } from '../tests/helpers/browser-errors.js';
import { installPerformanceProbe } from '../tests/helpers/performance.js';

import { acquireCheckLock } from './qa-lock.mjs';
acquireCheckLock();
const { values } = parseArgs({ options: {
  root: { type: 'string' }, output: { type: 'string' }, 'ios-root': { type: 'string' },
  diagnostic: { type: 'boolean', default: false }
} });
if (!values.root || !values.output) throw new Error('Specify --root <built www> and --output <report directory>');
const output = resolve(values.output);
const build = fileURLToPath(new URL('../', import.meta.url));
const roots = [values.root, values['ios-root']].filter(Boolean).map(path => resolve(path));
const { diagnostic } = values;
const durationMs = diagnostic ? 1700 : 30000, repeats = diagnostic ? 1 : 3;
const selectors = {
  menu: '#screen-start.active #btn-start', carousel: '#screen-char-select.active #operator-next',
  map: '#screen-map.active #map-nodes', reward: '#screen-reward.active .reward-card'
};
const scenes = [...Object.keys(selectors), 'route', 'swipe', 'allies', 'boss'];
const viewport = { width: 428, height: 926 };
const launch = {
  headless: true, args: ['--enable-gpu', '--disable-background-networking'],
  channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  executablePath: process.env.MVM_BROWSER_EXECUTABLE || undefined
};
const report = {
  status: 'running', passed: false, diagnostic, startedAt: new Date().toISOString(), durationMs, repeats,
  host: { platform: process.platform, cpu: cpus()[0]?.model, node: process.version, viewport, deviceScaleFactor: 1, launch },
  scope: 'One desktop Chromium browser with mobile touch emulation. Measures game frame intervals. Device presentation, power consumption and thermal performance require a phone. External requests blocked. iOS runs use a memory save bridge.',
  targets: { 60: { minFps: 58, maxFps: 62, p95Ms: 20 }, 30: { minFps: 28, maxFps: 32, p95Ms: 37 } },
  bundles: [], errors: [], samples: [], quality: [], worst: {}
};
const save = () => writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2));
const check = (value, message) => { if (!value) throw new Error(message); };
const fail = error => {
  const message = error?.stack || String(error);
  report.errors.push(message);
  console.error(message);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
for (const root of roots) {
  const path = relative(root, output);
  check(isAbsolute(path) || path.startsWith('..' + sep) || path === '..', 'Keep evidence outside the frozen assets');
}
await mkdir(output, { recursive: true });
await writeFile(join(output, 'report.json'), JSON.stringify(report), { flag: 'wx' });

// A stalled promise in a browser evaluation does not use Playwright's action timeout.
async function bounded(task, timeoutMs, description) {
  let timer;
  try {
    return await Promise.race([task, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Timeout waiting for ' + description)), timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
}

function initPlayer(ios) {
  if (location.hostname !== '127.0.0.1' || window !== top) return;
  const prefix = 'mvm-edition:progression:';
  const ids = ['tactician', 'arcanist', 'bloodstalker', 'annihilator', 'sentinel', 'summoner'];
  const data = {
    mvm_onboarding_done: '1', mvm_first_run_done: '1', mvm_profile_ready: '1',
    mvm_class_progress_v1: JSON.stringify({ v: 1, revision: 1, run: null, wins: [],
      xp: Object.fromEntries(ids.map(id => [id, 1400])), shared: ['reroll', 'mana', 'ally', 'combo'],
      seen: ['skill', 'ally', ...ids.map(id => 'used-' + id)] })
  };
  if (!ios) {
    try {
      for (const [key, value] of Object.entries({ ...data, mvm_perf_override: 'high' })) {
        localStorage.setItem(prefix + key, value);
      }
    } catch (error) { throw new Error('Cannot seed the performance profile', { cause: error }); }
    return;
  }
  let save = { schema: 1, revision: 1, values: Object.fromEntries(Object.entries(data).map(([k, v]) => [prefix + k, v])) };
  window.Capacitor = { getPlatform: () => 'ios', isNativePlatform: () => true, Plugins: {
    App: { addListener: async () => ({}) }, SaveBridge: {
      load: async () => save,
      commit: async ({ snapshot }) => { save = JSON.parse(snapshot); return { revision: save.revision }; }
    }
  } };
}

async function swipe(page, session) {
  const box = await page.locator('#select-portrait').boundingBox();
  check(box, 'Carousel portrait missing');
  const name = page.locator('#operator-name'), before = await name.textContent();
  const send = (type, pos) => session.send('Input.dispatchTouchEvent', {
    type, touchPoints: pos ? [{ x: box.x + box.width * pos, y: box.y + box.height * 0.52, id: 1 }] : []
  });
  await send('touchStart', 0.68);
  for (const x of [0.55, 0.42, 0.32]) await send('touchMove', x);
  await send('touchEnd');
  check(before && before !== await name.textContent(), 'Touch swipe did not advance ' + before);
}

async function captureQuality(page, scene, modes) {
  let reference;
  for (const mode of modes) {
    await page.evaluate(mode => profile.selectMode(mode), mode);
    if (mode === 'adaptive') await page.waitForFunction(() => Game._framePacing.idle);
    const controls = await page.locator(selectors[scene]).evaluateAll(elements => elements.map(el => {
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      return { text: el.innerText, font: [s.fontSize, s.fontFamily, s.lineHeight, s.fontWeight], color: s.color,
        box: [r.x, r.y, r.width, r.height] };
    }));
    const screenshot = 'quality-' + mode + '-' + scene + '.png';
    await page.screenshot({ path: join(output, screenshot) });
    const entry = { scene, mode, screenshot, controls };
    report.quality.push(entry);
    check(controls.length && controls.every(t => t.box[2] > 0 && t.box[3] > 0), 'Missing controls on ' + scene);
    if (reference) {
      check(controls.length === reference.length, 'Different control count on ' + scene);
      entry.maxDeltaPx = Math.max(...controls.flatMap(({ box, ...style }, i) => {
        const { box: original, ...baseline } = reference[i];
        check(same(style, baseline), 'Text or style changed on ' + scene);
        return box.map((v, k) => Math.abs(v - original[k]));
      }));
      check(entry.maxDeltaPx <= 1, 'Controls moved between frame modes on ' + scene);
    }
    reference = controls;
  }
}

async function measure(page, session, key) {
  const { mode, kind, scene } = key;
  const idle = mode === 'adaptive' && kind === 'settled';
  const target = idle ? 30 : 60;
  let finished = false, swipes = 0;
  const measurement = page.evaluate(o => profile.sample(o), { ...key, durationMs }).finally(() => { finished = true; });
  const inputs = async () => {
    if (scene !== 'swipe') return;
    while (!finished) {
      const start = performance.now();
      await swipe(page, session);
      swipes++;
      await page.waitForTimeout(Math.max(1, 360 - (performance.now() - start)));
    }
  };
  const [{ raw, ...result }] = await Promise.all([measurement, inputs()]);
  const detail = [mode, scene, kind, key.repeat].join('-') + '.json';
  await writeFile(join(output, detail), JSON.stringify(raw));
  const sorted = [...raw.gaps].sort((a, b) => a - b);
  const percentile = p => sorted[Math.ceil(sorted.length * p) - 1];
  const elapsedMs = raw.gaps.reduce((sum, v) => sum + v, 0);
  const fps = raw.gaps.length * 1000 / elapsedMs;
  const sample = { ...key, ...result, detail, swipes, target, elapsedMs, fps, intervals: raw.gaps.length, p95: percentile(.95),
    p99: percentile(.99), max: sorted.at(-1), gapsOver100: sorted.filter(v => v > 100).length,
    gapsOver500: sorted.filter(v => v > 500).length, workMeanMs: raw.work.reduce((a, b) => a + b, 0) / raw.work.length };
  report.samples.push(sample);
  const { checks } = sample;
  const limits = report.targets[target];
  checks.interval = fps >= limits.minFps && fps <= limits.maxFps && sample.p95 <= limits.p95Ms;
  checks.window = elapsedMs >= durationMs - 0.001 && raw.work.length === raw.gaps.length + 1 &&
    sorted.length > 0 && sorted[0] >= 0;
  if (mode !== 'web') {
    const trace = sample.measured;
    const actual = trace?.[idle ? 'idle' : 'active'];
    checks.diagnostics = !!actual && !trace.truncated && !trace[idle ? 'active' : 'idle'] &&
      Math.abs(actual.fps - fps) < 1;
  }
  if (kind === 'busy') {
    checks.activity = scene === 'swipe' ? swipes >= 2 : result.actions.length >= (diagnostic ? 1 : 2);
  } else {
    await page.evaluate(() => profile.resetTouch());
    if (scene === 'carousel') await page.locator('#operator-next').tap();
    else await page.touchscreen.tap(2, 2);
    const wake = sample.wake = await page.evaluate(() => profile.afterTouch());
    const title = scene === 'menu' || scene === 'reward';
    checks.wake = wake.awake && wake.delayMs <= 100 && (!title || wake.title === 'running') &&
      (!idle || (wake.idle && wake.idleMs >= 1450 && wake.idleMs < 3500 &&
        (!title || (wake.idleTitle === 'paused' && wake.premiumTitle === 'running'))));
  }
  const group = [mode, scene, kind].join('-');
  const worst = report.worst[group] ??= { minFps: Infinity, p95: 0, max: 0, gapsOver100: 0, gapsOver500: 0, count: 0 };
  worst.minFps = Math.min(worst.minFps, fps);
  if (sample.p95 > worst.p95) { worst.p95 = sample.p95; worst.repeat = key.repeat; }
  worst.max = Math.max(worst.max, sample.max);
  worst.gapsOver100 += sample.gapsOver100;
  worst.gapsOver500 += sample.gapsOver500;
  worst.count++;
  const failures = Object.keys(checks).filter(key => !checks[key]);
  sample.passed = failures.length === 0;
  console.log(group, key.repeat, fps.toFixed(2), 'FPS, p95', sample.p95.toFixed(2), 'ms, max', sample.max.toFixed(2), 'ms');
  if (failures.length) fail(detail + ' failed checks ' + failures.join(', '));
  await save();
}

async function runWindows(page, modes) {
  const session = await page.context().newCDPSession(page);
  for (const scene of scenes) {
    const combat = scene === 'allies' || scene === 'boss';
    const setup = async () => {
      if (scene === 'allies') await configureEncounter(page, {
        classId: 'summoner', enemyHp: 9999, dice: ['SUM_ATTACK', 'SUM_MINION', 'SUM_ATTACK', 'SUM_MANA', 'SUM_DEFEND'],
        minions: Array.from({ length: 6 }, (_, i) => ({ playerSide: i < 4, hp: i < 4 ? 18 : 9999, dmg: 5 }))
      });
      if (scene === 'boss') await configureEncounter(page, {
        classId: 'tactician', enemyHp: 9999, dice: ['SIGNATURE', 'TAC_ATTACK', 'TAC_DEFEND', 'TAC_MANA', 'TAC_ATTACK']
      });
      await page.evaluate(scene => profile.setup(scene), scene);
    };
    const selector = selectors[scene];
    if (selector) {
      await setup();
      await page.locator(selector).first().waitFor({ state: 'visible' });
      await page.waitForTimeout(1150);
      await captureQuality(page, scene, modes);
    }
    for (let repeat = 1; repeat <= repeats; repeat++) {
      for (const mode of repeat % 2 ? modes : [...modes].reverse()) {
        if (!selector) {
          await setup();
          await page.waitForTimeout(diagnostic ? 600 : 1100);
        }
        await page.evaluate(mode => profile.selectMode(mode), mode);
        if (scene === 'swipe') {
          await swipe(page, session);
          await swipe(page, session);
        } else if (combat || scene === 'route') {
          await bounded(page.evaluate(async scene => {
            await profile.exercise(scene, 0);
            await profile.exercise(scene, 1);
          }, scene), 15000, scene + ' warm-up');
        }
        if (repeat === 1 && !selector) {
          await page.screenshot({ path: join(output, mode + '-' + scene + '.png') });
        }
        for (const kind of selector ? ['busy', 'settled'] : ['busy']) {
          if (kind === 'settled') {
            await page.waitForTimeout(diagnostic ? 500 : 2050);
            if (mode === 'adaptive') await page.waitForFunction(() => Game._framePacing.idle);
          }
          const key = { scene, mode, kind, repeat };
          await bounded(measure(page, session, key), durationMs + 15000, JSON.stringify(key));
        }
      }
    }
  }
}

async function runBundle(browser, root, index) {
  const fingerprint = await bundleFingerprint(root);
  const ios = /<script\b[^>]*\bsrc=["'](?:\.\/)?ios-start\.js["']/i.test(await readFile(join(root, 'index.html'), 'utf8'));
  if (roots.length === 2) check(ios === (index === 1), 'Expected web --root followed by packaged --ios-root');
  const modes = ios ? ['premium', 'adaptive'] : ['web'];
  const bundle = { root, bundleFingerprint: fingerprint, modes, expectedWindows: 12 * repeats * modes.length };
  report.bundles.push(bundle);
  const server = await serve({ build, www: root }, await freePort(), () => fail('QA server stopped'));
  const baseURL = new URL(server.url).origin;
  let context, collector, page;
  const start = report.samples.length;
  try {
    context = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    context.setDefaultTimeout(12000);
    collector = await captureBrowserErrors(context, baseURL);
    await context.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
    await context.addInitScript(initPlayer, ios);
    page = await context.newPage();
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.Game?.canvas && Game.ctx);
    await page.locator('#btn-intro-continue').tap();
    await page.waitForFunction(() => !document.getElementById('intro-overlay'));
    await bounded(page.evaluate(() => document.fonts.ready), 12000, 'fonts');
    bundle.version = await page.evaluate(installPerformanceProbe, ios);
    await runWindows(page, modes);
  } catch (error) {
    if (page && !page.isClosed()) await page.screenshot({ path: join(output, modes[0] + '-error.png') }).catch(() => {});
    throw error;
  } finally {
    if (collector) {
      await collector.collectUnhandled();
      for (const error of collector.errors) fail(error);
    }
    server.stop();
    await context?.close();
    bundle.windows = report.samples.length - start;
    bundle.unchanged = fingerprint === await bundleFingerprint(root);
    if (!bundle.unchanged) fail('Bundle changed while measuring ' + root);
    if (bundle.windows !== bundle.expectedWindows) fail('Incomplete measurement count for ' + root);
    for (const mode of modes) {
      if (report.quality.filter(entry => entry.mode === mode).length !== Object.keys(selectors).length) {
        fail('Missing quality evidence for ' + mode);
      }
      const groups = Object.entries(report.worst).filter(([group]) => group.startsWith(mode + '-'));
      if (groups.length !== 12 || groups.some(([, entry]) => entry.count !== repeats)) {
        fail('Incomplete timing groups for ' + mode);
      }
    }
  }
}

let browser;
try {
  await save();
  browser = await chromium.launch(launch);
  report.browser = {
    name: launch.executablePath ? basename(launch.executablePath) : launch.channel || browser.browserType().name(),
    version: browser.version()
  };
  for (const [index, root] of roots.entries()) await runBundle(browser, root, index);
} catch (error) { fail(error); }
finally {
  await browser?.close().catch(fail);
  report.windows = report.samples.length;
  report.gapsOver100 = report.samples.reduce((n, item) => n + item.gapsOver100, 0);
  report.gapsOver500 = report.samples.reduce((n, item) => n + item.gapsOver500, 0);
  const success = report.errors.length === 0 && report.windows > 0 && report.samples.every(item => item.passed);
  report.status = (diagnostic ? 'diagnostic-' : '') + (success ? 'passed' : 'failed');
  report.passed = success && !diagnostic;
  report.finishedAt = new Date().toISOString();
  await save();
  console.log(report.status, report.samples.length, 'windows,', report.quality.length, 'quality frames', join(output, 'report.json'));
  if (!success) process.exitCode = 1;
}
