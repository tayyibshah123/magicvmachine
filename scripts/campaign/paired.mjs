// Diagnostic only. Compare two policies from identical earned checkpoints.
// This uses the combat methods directly, without gesture or rendering delays.
// Neither seeded encounters nor these results are release evidence.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { appendFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { roster } from '../qa-selection.mjs';
import { findBrowser } from '../qa-browser.mjs';
import { acquireCheckLock } from '../qa-lock.mjs';
import { bundleFingerprint } from '../source-fingerprint.mjs';
import { freePort, serve } from './bundle.mjs';
import { combatAction } from './strategy.mjs';
import { createControls } from './input.mjs';

const { values } = parseArgs({ options: {
    campaign: { type: 'string' }, count: { type: 'string', default: '30' },
    jobs: { type: 'string', default: '2' }, browser: { type: 'string', default: 'chrome' },
    help: { type: 'boolean' }
} });
if (!values.campaign || values.help) {
    console.log('node scripts/campaign/paired.mjs --campaign PATH_TO_V1157_CAMPAIGN [--count 30] [--jobs 2] [--browser chrome]');
    process.exit(values.help ? 0 : 1);
}
const count = Number(values.count), jobs = Number(values.jobs);
assert(Number.isInteger(count) && count > 0 && count <= 100);
assert(Number.isInteger(jobs) && jobs > 0 && jobs <= 3);
acquireCheckLock();
const baseline = '7b25e708e0d6ee3f31b5fa1c9d3b669b8541d011';
const root = resolve(values.campaign), www = join(root, 'snapshot', 'www');
const bundle = JSON.parse(await readFile(join(root, 'snapshot.json'), 'utf8'));
assert.equal(bundle.version, '1.15.7');
assert.equal(await bundleFingerprint(www), bundle.bundleFingerprint, 'Saved game bundle has changed');

// Load both original modules together so new preview data cannot leak into
// the comparison policy. Only the fixed repository revision supplies code.
async function original(file) {
    const src = execFileSync('git', ['show', baseline + ':scripts/campaign/' + file], { windowsHide: true });
    return import('data:text/javascript;base64,' + src.toString('base64'));
}
const policies = {
    before: { ...await original('strategy.mjs'), ...await original('input.mjs') },
    after: { combatAction, createControls }
};

const fixtures = [];
for (const id of ['annihilator', 'retry', 'mirror', ...roster.filter(c => c !== 'annihilator')]) {
    const attempt = roster.includes(id) ? 1 : 2;
    const classId = attempt === 1 ? id : 'annihilator';
    const name = id === 'mirror' ? 'latest-earned-combat-storage.json' : 'sector-1-boss-earned-storage.json';
    const file = join(classId, 'attempt-0' + attempt, name);
    const { origins } = JSON.parse(await readFile(join(root, file), 'utf8'));
    assert.equal(origins.length, 1);
    const { localStorage: storage } = origins[0];
    const saved = key => JSON.parse(storage.find(item => item.name.endsWith(':' + key)).value);
    const run = saved('mvm_save_v1__A'), xp = saved('mvm_class_progress_v1').xp[classId];
    assert.equal(run.player.classId, classId);
    assert.equal(run.sector, 1);
    assert.equal(run.runRules.difficulty, 'operator');
    assert.equal(run.checkpoint.enemyName, id === 'mirror' ? 'Mirror' : 'THE PANOPTICON');
    if (id === 'mirror') assert.equal(run.checkpoint.eliteAffix, 'Reflector');
    fixtures.push({ id, classId, attempt, xp, file, storage, hp: run.player.hp, enemy: run.checkpoint.enemyName });
}

// Each navigation starts fresh. Seed only the game's dedicated gameplay
// stream. Neither policy receives the seed, next roll or later intents.
function install(storage) {
    localStorage.clear();
    sessionStorage.clear();
    for (const { name, value } of storage) localStorage.setItem(name, value);
    const timeout = window.setTimeout;
    window.setTimeout = (fn, delay, ...args) =>
        fn.name === 'dismissIntro' ? 0 : timeout(fn, delay, ...args);
}

async function start(seed) {
    const { startGauntletRolls } = await import('/src/services/gauntlet-preset.js');
    if (Game.enemy || !Game.shouldAutoResumeCampaign()) throw Error('Expected unopened campaign');
    startGauntletRolls({ seed });
    // Damage, intent selection, abilities and terminal resolution all run in
    // production code. Only waits for the visual presentation are skipped.
    Game._boundLoop = () => {};
    Game.sleep = Game.showPhaseBanner = Game._runBossDeathDissolve = async () => {};
    Game._delayCombatPresentation = async group => group.current();
    Game._finishCombatPresentation = async group => {
        group.finish(group.current());
        return group.completed;
    };
    Game._recoverFromCombatError = (where, error) => { throw Error(where + ': ' + error.stack); };
    document.querySelector('#btn-intro-continue').click();
}

// Reroll's decorative 70ms spinner consumes gameplayRandom too. Run all seven
// ticks due before the 520ms settlement, independent of machine load.
function roll() {
    const { setInterval, setTimeout } = window;
    const spinners = [], completions = [];
    window.setInterval = (fn, delay, ...args) => {
        if (delay !== 70) return setInterval(fn, delay, ...args);
        spinners.push(fn);
        return -spinners.length;
    };
    window.setTimeout = (fn, delay, ...args) => {
        if (delay !== 520) return setTimeout(fn, delay, ...args);
        completions.push(fn);
        return -completions.length;
    };
    try { Game.rerollDice(); }
    finally { Object.assign(window, { setInterval, setTimeout }); }
    if (!completions.length && Game.player.currentHp > 0) throw Error('Reroll rejected');
    for (let t = 70; t < 520; t += 70) for (const tick of spinners) tick();
    for (const done of completions) done();
}

function use({ id, target, index }) {
    const die = Game.dicePool.find(d => d.id === id);
    const entity = target === 'summon' ? null : target === 'enemy' ? Game.enemy : target === 'player' ? Game.player
        : (target === 'hostile' ? Game.enemy : Game.player).minions.filter(m => m.currentHp > 0)[index];
    const face = document.querySelector('#dice-container .die[data-die-id="' + id + '"]');
    if (!face || (target !== 'summon' && !entity)) throw Error('Missing die or target');
    Game.useDie(die, face, entity);
    if (!die.used) throw Error('Die rejected: ' + die.type);
}

async function fight(browser, url, fixture, seed, policy) {
    const context = await browser.newContext({
        viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
    });
    try {
        const page = await context.newPage(), errors = [], steps = [];
        page.on('pageerror', err => errors.push(err));
        await page.route('https://**/*', route => route.abort());
        await page.addInitScript(install, fixture.storage);
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        await page.evaluate(start, seed);
        const { inspect, visible } = await policy.createControls(page, () => {});
        const click = selector => page.evaluate(selector => {
            const button = document.querySelector(selector);
            if (!button || button.disabled || !button.getClientRects().length) throw Error('Unavailable ability ' + selector);
            button.click();
        }, selector);
        const controls = { page, visible, click, short: async () => {}, log: () => {} };
        let opening, turn, rerolls = 0;
        for (let i = 0; i < 300; i++) {
            const s = await inspect();
            if (errors.length) throw errors[0];
            if (s.state === 'GAMEOVER' || s.state === 'REWARD') {
                assert(opening);
                const won = s.state === 'REWARD';
                assert.equal(won, s.hp > 0);
                return { opening, won, turns: s.turn, hp: s.hp, enemyHp: won ? 0 : s.enemy.hp, steps };
            }
            assert.equal(s.state, 'COMBAT');
            assert.equal(s.sector, 1);
            if (s.damageLocked || !s.turn) {
                await page.waitForTimeout(10);
                continue;
            }
            if (!opening) {
                assert.equal(s.classId, fixture.classId);
                assert.equal(s.xp, fixture.xp);
                assert.equal(s.enemy.name, fixture.enemy);
                assert.equal(s.turn, 1);
                const intents = await page.evaluate(() => Game.enemy.nextIntents.map(i => ({
                    type: i.type, damage: i.effectiveVal ?? i.val, hits: i.hits,
                    target: i.target === Game.player ? 'player' : i.target?.name
                })));
                opening = { hp: s.hp, shield: s.shield, mana: s.mana, enemyHp: s.enemy.hp,
                    affixes: s.enemy.affixes, intents, hand: s.dice.map(d => d.type) };
            }
            if (turn !== s.turn) { rerolls = 0; turn = s.turn; }
            const a = await policy.combatAction(s, controls, rerolls);
            steps.push([turn, s.hp, s.enemy.hp, a.die?.type || a.ability || a.kind, a.reason]);
            if (a.kind === 'die') {
                const index = s.hostiles.indexOf(a.target);
                const target = a.target === s.summon ? 'summon' : a.target === s.enemy ? 'enemy'
                    : a.target === s.player ? 'player' : index >= 0 ? 'hostile' : 'companion';
                await page.evaluate(use, {
                    id: a.die.id, target, index: index >= 0 ? index : s.companions.indexOf(a.target)
                });
            } else if (a.kind === 'reroll') {
                rerolls++;
                await page.evaluate(roll);
            } else if (a.kind === 'end') await page.evaluate(() => {
                // The opening tap guard normally expires during the entry cinematic.
                Game._combatStartedAt = Date.now() - 1000;
                return Game.endTurn();
            });
            else assert.equal(a.kind, 'ability');
        }
        throw Error('No result within 300 steps: ' + JSON.stringify(steps.slice(-8)));
    } finally { await context.close(); }
}

const output = await mkdtemp(join('test-results', 'paired-'));
console.log('Diagnostic results in ' + output);
const server = await serve({ build: process.cwd(), www }, await freePort(), () => {});
const pending = fixtures.flatMap(fixture => Array.from({ length: count }, (_, i) => ({
    fixture, seed: Math.imul(i + 1, 0x9e3779b1) >>> 0, repeat: fixture.id === 'annihilator' && !i
})));
const results = {};
let browser;
try {
    browser = await chromium.launch({ executablePath: findBrowser(values.browser) });
    async function work() {
        while (pending.length) {
            const { fixture, seed, repeat } = pending.shift();
            const { id } = fixture;
            try {
                const before = await fight(browser, server.url, fixture, seed, policies.before);
                if (repeat) assert.deepEqual(await fight(browser, server.url, fixture, seed, policies.before),
                    before, 'Baseline decisions changed when replaying the same seed');
                const after = await fight(browser, server.url, fixture, seed, policies.after);
                assert.deepEqual(before.opening, after.opening, 'Unmatched initial combat state');
                appendFileSync(join(output, 'pairs.jsonl'), JSON.stringify({ id, seed, repeat, before, after }) + '\n');
                const stats = results[id] ??= { pairs: 0, before: 0, after: 0, gained: 0, lost: 0, hpBefore: 0, hpAfter: 0 };
                stats.pairs++;
                stats.before += +before.won;
                stats.after += +after.won;
                stats.gained += +(after.won && !before.won);
                stats.lost += +(before.won && !after.won);
                stats.hpBefore += before.hp;
                stats.hpAfter += after.hp;
                if (stats.pairs === count) console.log(id, JSON.stringify(stats));
            } catch (error) { throw Error(id + ' seed ' + seed + ': ' + error.stack); }
        }
    }
    await Promise.all(Array.from({ length: jobs }, work));
    const report = {
        mode: 'diagnostic', releaseEligible: false, baseline, campaign: root,
        bundleFingerprint: bundle.bundleFingerprint, browser: values.browser, version: browser.version(),
        fixtures: fixtures.map(({ storage, ...fixture }) => fixture), count, results
    };
    await writeFile(join(output, 'summary.json'), JSON.stringify(report, null, 2));
} finally {
    await browser?.close();
    server.stop();
}
