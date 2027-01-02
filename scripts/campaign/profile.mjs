// Run one class end to end in an isolated, temporary browser profile. A
// failed campaign can be followed by a new run with earned upgrades.
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createControls, auditDefaults } from './input.mjs';
import { createJourney } from './journey.mjs';
import { combatAction, chooseRoute, chooseEvent, chooseRest } from './strategy.mjs';
import { evidence } from './evidence.mjs';
import { attemptResults } from './diagnostics.mjs';

export async function runProfile(config) {
    const { executablePath, width, dpr } = config;
    await mkdir(config.base);
    const browser = await chromium.launch({ executablePath, headless: true, args: ['--enable-gpu'] });
    try {
        const browserVersion = browser.version();
        const userAgent =
            'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' +
            browserVersion.split('.')[0] +
            '.0.0.0 Mobile Safari/537.36';
        const viewport = { width, height: width === 360 ? 800 : 844 };
        const context = await browser.newContext({
            viewport,
            deviceScaleFactor: dpr,
            isMobile: true,
            hasTouch: true,
            userAgent,
            serviceWorkers: 'allow'
        });
        context.setDefaultTimeout(15000);
        const page = await context.newPage();
        return await play({ ...config, browser, browserVersion, viewport, context, page });
    } finally {
        await browser.close();
    }
}

async function play({
    base,
    requestedClass,
    brand,
    url,
    dpr,
    minutes,
    maxAttempts,
    stopAt,
    rematchProbe,
    shouldStop,
    snapshot,
    browser,
    browserVersion,
    viewport,
    context,
    page
}) {
    const started = Date.now();
    async function verifyReopen(stage) {
        const read = () => page.evaluate(() => {
            const saved = JSON.parse(Game._readSaveRaw());
            return {
                stage: saved?.finale?.stage,
                classId: saved?.player?.classId,
                sparks: localStorage.getItem('mvm_sparks'),
                // Includes lifetime XP, shared unlocks and the paid encounter IDs.
                progression: localStorage.getItem('mvm_class_progress_v1'),
                finale: JSON.stringify(saved?.finale),
                encrypted: localStorage.getItem('mvm_encrypted'),
                achievements: localStorage.getItem('mvm_achievements_v1'),
                history: localStorage.getItem('mvm_run_history')
            };
        });
        const before = await read();
        if (before.stage !== stage || before.classId !== requestedClass)
            throw new Error('Missing earned ' + stage + ' checkpoint for ' + requestedClass);
        await page.reload({ timeout: 60000 });
        await page.locator('#screen-' + stage + '.active').waitFor({ timeout: 45000 });
        const after = await read();
        for (const key of Object.keys(before)) {
            if (after[key] !== before[key]) throw new Error(stage + ' reload changed ' + key);
        }
        log('reopened ' + stage, { classId: after.classId, sparks: after.sparks });
    }
    const difficulty = 'operator';
    let attempt = 0,
        out = base,
        lastState = null,
        outcome = 'incomplete',
        initialEmptyProfile = false,
        firstFightWon = false;
    const attempts = [];
    const openingCampaign = { rematches: 0, firstTry: null };
    let openingEntry = null;
    const recorder = evidence({ page, context, base, requestedClass, current: () => ({ attempt, out, lastState }) });
    const { trace, log, screenshot, performanceSamples, errors, events } = recorder;
    // Keep the default graphics throughout gameplay, including on busy test hosts.
    await page.addLocatorHandler(page.locator('#graphics-prompt[open]'), async dialog => {
        await dialog.getByRole('button', { name: 'Leave unchanged' }).tap();
        log('kept high graphics');
    });
    const observed = new Set(),
        rerolled = new Map();
    const controls = await createControls(page, trace);
    const { click, drag, inspect, short, visible, wait } = controls;
    const { startRequestedClass, spendEarnedSparks, reward, shop, lesson } = createJourney({
        page,
        requestedClass,
        controls,
        log,
        screenshot
    });

    async function beginAttempt(s) {
        auditDefaults(s);
        if (s.classId !== requestedClass || s.node !== 'start')
            throw new Error('Unexpected starting map ' + JSON.stringify(s));
        if (s.runs !== attempt + 1)
            throw new Error('Profile run number mismatch ' + JSON.stringify(s));
        attempt++;
        out = base + '/attempt-' + String(attempt).padStart(2, '0');
        await mkdir(out);
        observed.clear();
        rerolled.clear();
        previousSector = 0;
        recorder.reset();
        lastAction = null;
        const opening = {
            attempt,
            runNumber: s.runs,
            started: Date.now(),
            classId: s.classId,
            xpStart: s.xp ?? 0,
            xpEnd: s.xp ?? 0,
            hp: s.hp,
            frags: s.frags,
            meta: s.meta,
            sectors: [],
            sparks: s.sparks,
            assist: s.assist,
            rules: s.rules,
            pace: s.pace,
            fastBanners: s.fastBanners,
            reducedMotion: s.reducedMotion,
            firstClassAttempt: attempt === 1
        };
        attempts.push(opening);
        log('attempt start', opening);
        await context.storageState({ path: out + '/opening-storage.json' });
    }
    async function retryOpening(s) {
        if (
            firstFightWon ||
            !openingEntry ||
            !s.opening?.pending ||
            s.opening.won ||
            s.opening.losses !== openingCampaign.rematches + 1 ||
            s.historyCount !== openingEntry.historyCount ||
            s.runs !== openingEntry.runs ||
            s.sparks !== openingEntry.sparks ||
            s.rewardReceipt ||
            s.openingResult
        )
            throw new Error('Invalid rematch handoff ' + JSON.stringify({ s, openingEntry }));
        openingCampaign.rematches++;
        log('opening rematch', {
            losses: s.opening.losses,
            interrupted: s.opening.interrupted,
            hp: s.hp,
            sparks: s.sparks,
            history: s.historyCount
        });
        await short(400);
        await screenshot('rematch-' + openingCampaign.rematches);
        await click('#opening-rematch[open] #retry-opening');
        await wait(
            () =>
                !document.querySelector('#opening-rematch[open]') &&
                Game.enemy?.name === 'Sentry Drone' &&
                !Game._opening?.pending
        );
        const after = await inspect();
        if (
            after.hp !== openingEntry.hp ||
            after.node !== openingEntry.node ||
            after.classId !== requestedClass ||
            after.stage !== 'first-fight' ||
            after.runs !== openingEntry.runs ||
            after.sparks !== openingEntry.sparks ||
            after.historyCount !== openingEntry.historyCount ||
            after.opening?.losses !== openingCampaign.rematches ||
            after.rewardReceipt
        )
            throw new Error(
                'Rematch did not restore the entry checkpoint ' + JSON.stringify({ after, openingEntry })
            );
        observed.clear();
        rerolled.clear();
        recorder.reset();
    }

    let lastAction = null,
        previousSector = 0,
        failure = null;
    const trainingRooms = new Set();
    let firstMap = false,
        firstReward = false,
        won = false;
    const timeout = started + minutes * 60 * 1000;
    const watchdog = setTimeout(
        async () => {
            writeFileSync(
                base + '/watchdog.json',
                JSON.stringify({ time: new Date().toISOString(), lastState, attempts, errors }, null, 2)
            );
            await browser.close().catch(() => {});
        },
        minutes * 60000 + 45000
    );
    log('runner', {
        base,
        requestedClass,
        brand,
        viewport,
        maxAttempts,
        minutes,
        deviceScaleFactor: dpr,
        normalSpeed: true,
        rematchProbe,
        stopAt,
        snapshot
    });
    async function startProfile() {
        await page.goto(url);
        await wait(() => !!window.Game?.ctx);
        const appVersion = await page.evaluate(
            async () => (await import(new URL('src/version.js', location.href).href)).APP_VERSION
        );
        if (appVersion !== snapshot.version) throw new Error('Unexpected app version ' + appVersion);
        const device = await page.evaluate(() => ({
            width: innerWidth,
            height: innerHeight,
            touch: navigator.maxTouchPoints,
            pointer: matchMedia('(pointer: coarse)').matches
        }));
        if (device.width !== viewport.width || !device.touch || !device.pointer)
            throw new Error('Touch viewport is not active: ' + JSON.stringify(device));
        const identity = await page.evaluate(async () => ({
            brave: (await navigator.brave?.isBrave?.()) || false,
            type: navigator.userAgent,
            dpr: devicePixelRatio
        }));
        if (identity.brave !== (brand === 'brave'))
            throw new Error('Wrong browser identity: ' + JSON.stringify(identity));
        log('native mobile input', { ...device, brand, browserVersion, ...identity });
        const initialSave = await page.evaluate(() => ({
            progress: localStorage.getItem('mvm_first_launch_v1'),
            save: Game._readSaveRaw(),
            upgrades: Game.metaUpgrades.length,
            sparks: Game.sparks
        }));
        initialEmptyProfile =
            !initialSave.progress && !initialSave.save && !initialSave.upgrades && !initialSave.sparks;
        if (!initialEmptyProfile) throw new Error('Expected clean browser profile: ' + JSON.stringify(initialSave));
        await page.locator('#btn-intro-continue').waitFor({ state: 'visible' });
        await short(480);
        await screenshot('00-prison-splash');
        await click('#btn-intro-continue');
    }

    async function recordLesson(s) {
        if (s.state === 'BREAKOUT' && s.room && s.wait && !trainingRooms.has(s.room)) {
            trainingRooms.add(s.room);
            log('tutorial lesson', { room: s.room, lesson: trainingRooms.size });
            if (!s.unexpectedPrompt) {
                await wait(
                    (lesson) => {
                        const card = document.querySelector('#first-launch-coach');
                        return (
                            card
                                ?.querySelector('.first-launch-title')
                                ?.textContent?.toUpperCase()
                                .includes('LESSON ' + lesson) &&
                            !document.querySelector('.coach-leaving') &&
                            Number(getComputedStyle(card).opacity) > 0.97
                        );
                    },
                    trainingRooms.size,
                    5000
                );
                await short(340);
                await screenshot('lesson-' + trainingRooms.size + '-' + s.room);
            }
        }
    }

    try {
        await startProfile();
        while (Date.now() < timeout) {
            if (shouldStop() || existsSync(join(base, 'STOP'))) {
                outcome = 'operator-stop';
                break;
            }
            if (errors.length) throw new Error('Uncaught browser error ' + errors[0]);
            const s = await inspect();
            lastState = s;
            if (attempt && s.classId === requestedClass && Number.isFinite(s.xp)) attempts.at(-1).xpEnd = s.xp;
            auditDefaults(s);
            await recordLesson(s);
            recorder.observe(s, lastAction);
            if (s.state === 'CHAR_SELECT') {
                if (trainingRooms.size !== 2 || attempt || s.runs || s.historyCount || s.sparks || s.meta.length)
                    throw new Error('Unexpected tutorial class selection ' + JSON.stringify(s));
                const start = await startRequestedClass({ afterTutorial: true });
                await beginAttempt(start);
                continue;
            }
            if (s.rematch) {
                await retryOpening(s);
                continue;
            }
            if (
                !openingEntry &&
                s.state === 'COMBAT' &&
                s.stage === 'first-fight' &&
                s.enemy?.name === 'Sentry Drone'
            ) {
                if (!firstMap || s.classId !== requestedClass || s.runs !== 1)
                    throw new Error('First combat started with the wrong class or run ' + JSON.stringify(s));
                openingEntry = {
                    classId: s.classId,
                    runs: s.runs,
                    hp: s.hp,
                    node: s.node,
                    sparks: s.sparks,
                    historyCount: s.historyCount
                };
                log('opening checkpoint', openingEntry);
            }
            if (s.state === 'MAP' && !firstMap) {
                if (
                    trainingRooms.size !== 2 ||
                    attempt !== 1 ||
                    s.classId !== requestedClass ||
                    !s.opening || s.opening.won || s.opening.losses || s.opening.pending || s.opening.interrupted ||
                    s.openingResult || s.historyCount ||
                    s.stat?.kills ||
                    s.meta.length ||
                    s.sparks ||
                    s.runs !== 1
                )
                    throw new Error(
                        'Unexpected initial handoff ' + JSON.stringify({ training: [...trainingRooms], s })
                    );
                firstMap = true;
                log('fresh handoff', {
                    training: [...trainingRooms],
                    classId: s.classId,
                    rules: s.rules,
                    runs: s.runs,
                    settings: { pace: s.pace, fastBanners: s.fastBanners }
                });
            }
            if (s.state === 'MAP' && firstReward && !firstFightWon) {
                if (s.stat?.kills < 1 || s.rewardReceipt)
                    throw new Error('First fight payout missing ' + JSON.stringify(s));
                if (
                    !openingEntry ||
                    s.classId !== requestedClass ||
                    !s.openingResult ||
                    s.openingResult.losses !== openingCampaign.rematches ||
                    s.openingResult.interrupted ||
                    s.openingResult.firstTry !== (openingCampaign.rematches === 0) ||
                    s.historyCount !== openingEntry.historyCount ||
                    s.runs !== openingEntry.runs ||
                    openingCampaign.rematches < rematchProbe
                )
                    throw new Error(
                        'Opening result mismatch ' + JSON.stringify({ s, openingEntry, openingCampaign })
                    );
                firstFightWon = true;
                Object.assign(openingCampaign, {
                    firstTry: s.openingResult?.firstTry ?? null,
                    recorded: s.openingResult,
                    stats: s.stat,
                    elapsedMs: Date.now() - started
                });
                log('earned first fight', {
                    classId: s.classId,
                    runs: s.runs,
                    kills: s.stat?.kills,
                    turns: s.stat?.turns,
                    relics: s.relics,
                    hp: s.hp,
                    frags: s.frags,
                    sparks: s.sparks,
                    openingCampaign
                });
                await short(360);
                await screenshot('first-fight-complete');
                if (stopAt === 'opening') {
                    outcome = 'checkpoint';
                    break;
                }
            }
            if (s.sector !== previousSector && s.sector > 0 && s.state === 'MAP') {
                if (s.sector !== previousSector + 1)
                    throw new Error('Unexpected sector transition ' + previousSector + ' to ' + s.sector);
                const sectors = attempts.at(-1)?.sectors;
                if (previousSector && !sectors?.at(-1)?.boss)
                    throw new Error('Missing previous boss in Sector ' + previousSector);
                sectors?.push({ sector: s.sector, hp: s.hp, sparks: s.sparks, frags: s.frags, started: Date.now() });
                previousSector = s.sector;
                log('sector map', { sector: s.sector, hp: s.hp, hazards: s.hazards, stat: s.stat });
                await short(550);
                await screenshot('sector-' + s.sector + '-map');
                await context.storageState({ path: out + '/sector-' + s.sector + '-earned-storage.json' });
                if ((stopAt === 'handoff' && s.sector === 1) ||
                    (stopAt === 'sector-1' && s.sector === 2) || (stopAt === 'sector-3' && s.sector === 4)) {
                    outcome = 'checkpoint';
                    break;
                }
            }
            if (s.consent) throw new Error('Unexpected consent overlay');
            if (s.pause) {
                await click('#pause-overlay.active button');
                continue;
            }
            // A final boss has no draft. Its Continue button sits over the battlefield.
            if (s.state === 'COMBAT' && !s.enemy?.hp && await visible('#game-container > .victory-reveal')) {
                await click('#game-container > .victory-reveal .victory-continue');
                await page.locator('#game-container > .victory-reveal').waitFor({ state: 'detached' });
                continue;
            }
            if (await visible('.class-briefing-overlay.active #cb-dismiss')) {
                throw new Error('Unexpected blocking class briefing');
            }
            if (s.state === 'ENDING') {
                await page.locator('#ending-title').getByText('THE LAST SIGNAL').waitFor();
                await screenshot('sector-5-ending');
                const endingStoragePath = out + '/earned-ending-storage.json';
                await context.storageState({ path: endingStoragePath });
                await verifyReopen('ending');
                await click('#btn-finish-ending');
                await page.getByRole('heading', { name: 'VICTORY', exact: true }).waitFor();
                continue;
            }
            if (s.state === 'VICTORY') {
                await page.getByRole('heading', { name: 'VICTORY', exact: true }).waitFor();
                await screenshot('sector-5-victory');
                await click('#btn-victory-details');
                await page.locator('#victory-grade').waitFor();
                await screenshot('sector-5-details');
                const victory = await page.evaluate(() => ({
                    grade: document.querySelector('#victory-grade').innerText,
                    summary: Game._resultShareSummary,
                    stats: document.querySelector('#victory-stats').innerText,
                    sparks: Game.sparks,
                    completed: localStorage.getItem('mvm_gameCompleted')
                }));
                if (
                    victory.completed !== 'true' ||
                    !victory.grade ||
                    victory.summary?.win !== true ||
                    s.classId !== requestedClass
                )
                    throw new Error('Incomplete final result ' + JSON.stringify(victory));
                const { sectors } = attempts.at(-1);
                if (sectors.length !== 5 || sectors.some((row, i) => row.sector !== i + 1 || !row.boss))
                    throw new Error('Victory missing one or more sector bosses ' + JSON.stringify(sectors));
                if (s.career?.amount !== 200 || s.career?.classId !== requestedClass
                    || s.xp !== s.career.after || s.xp !== s.career.before + 200)
                    throw new Error('Final boss XP was not credited ' + JSON.stringify(s.career));
                log('earned XP', { sector:5, ...s.career });
                log('earned victory', victory);
                await click('#btn-close-results');
                await context.storageState({ path: out + '/earned-victory-storage.json' });
                await verifyReopen('victory');
                Object.assign(attempts.at(-1), {
                    status: 'victory',
                    elapsed: Date.now() - attempts.at(-1).started,
                    sector: s.sector,
                    stat: s.stat,
                    sparksAfter: victory.sparks,
                    grade: victory.grade,
                    summary: victory.summary,
                    firstAttemptVictory: attempt === 1
                });
                outcome = 'victory';
                won = true;
                break;
            }
            if (s.state === 'GAMEOVER') {
                await page.locator('#btn-menu').waitFor();
                await short(600);
                const result = await inspect();
                const cause = await page
                    .locator('#go-desc')
                    .innerText({ timeout: 1800 })
                    .catch(() => null);
                const summary = await page.evaluate(() => Game._resultShareSummary);
                await screenshot('campaign-defeat');
                await context.storageState({ path: out + '/defeat-storage.json' });
                if (!attempt || !firstFightWon)
                    throw new Error(
                        'Opening encounter ended the campaign instead of offering a rematch ' + JSON.stringify({ cause, summary })
                    );
                const record = attempts.at(-1);
                Object.assign(record, {
                    status: 'defeat',
                    elapsed: Date.now() - record.started,
                    sector: s.sector,
                    node: s.node,
                    turn: s.turn,
                    enemy: s.enemy?.name,
                    stat: s.stat,
                    cause,
                    summary,
                    sparksAfter: result.sparks,
                    assistAfter: result.assist
                });
                log('campaign defeat', record);
                await writeFile(base + '/attempts.json', JSON.stringify(attempts, null, 2));
                if (attempt >= maxAttempts) {
                    outcome = 'attempt-limit';
                    break;
                }
                await click('#btn-menu');
                await spendEarnedSparks(record);
                const start = await startRequestedClass();
                await beginAttempt(start);
                continue;
            }
            if (s.currentRest) {
                const preferred = chooseRest(s);
                const kind = await page.locator('#screen-rest').getAttribute('data-kind');
                const candidates = [
                    ...(preferred === 'sleep' ? ['#btn-rest-sleep'] : []),
                    '[data-reward="' + (preferred === 'tinker' ? 'die' : 'module') + '"]',
                    '.rs-card', '#btn-rest-kit', '#btn-rest-apply', '#btn-rest-sleep', '#btn-rest-meditate'
                ];
                const action = await page.locator('#rest-content').evaluate((panel, choices) =>
                    choices.map(key => panel.querySelector(key)).find(b => b && !b.disabled)?.id, candidates);
                if (!action) throw new Error('No accessible reward in ' + kind);
                log('rest', { sector: s.sector, node: s.node, hp: s.hp, max: s.max, upgrades: s.upgrades,
                    action, preferred, kind });
                await click('#' + action);
                if (await visible('#rest-confirm-confirm')) await click('#rest-confirm-confirm');
                continue;
            }
            if (s.module) {
                await reward('#screen-module-pick .reward-card');
                continue;
            }
            if (s.currentShop) {
                const key = 'shop-' + s.sector + '-' + s.node;
                if (!observed.has(key)) {
                    observed.add(key);
                    await shop(s);
                } else await short(180);
                continue;
            }
            if (s.recap) {
                await click('.combat-recap.active [data-action="skip"]');
                continue;
            }
            if (s.state === 'REWARD') {
                const amount = { combat:100, elite:150, boss:200 }[s.rewardReceipt?.encounterType];
                if (!s.career || s.career.amount !== amount || s.xp !== s.career.after || s.xp !== s.career.before + amount
                    || s.career.classId !== requestedClass) throw new Error('Invalid XP receipt ' + JSON.stringify(s.career));
                log('earned XP', { sector:s.sector, ...s.career });
                if (await page.locator('#screen-reward .victory-continue').count())
                    await click('#screen-reward .victory-continue');
                await page.locator('#screen-reward .victory-reveal').waitFor({ state: 'detached' });
                if (!s.rewardReceipt.options.length) {
                    await click('#screen-reward .reward-continue');
                    continue;
                }
                if (!firstReward) {
                    if (
                        !firstMap ||
                        s.classId !== requestedClass ||
                        s.stage !== 'first-fight' ||
                        s.rewardReceipt?.killName !== 'Sentry Drone' ||
                        s.rewardReceipt?.payoutState !== 'settled'
                    )
                        throw new Error('Unexpected opening receipt ' + JSON.stringify(s));
                    firstReward = true;
                    await short(850);
                    await screenshot('first-earned-reward');
                }
                await reward('#reward-options > .reward-card');
                continue;
            }
            if (s.state === 'EVENT') {
                const buttons = await page.locator('#event-options button:not(:disabled)').allTextContents();
                if (!buttons.length) {
                    await short(150);
                    continue;
                }
                const pick = chooseEvent(buttons, s);
                await page.locator('#event-options button:not(:disabled)').nth(pick.i).tap({ timeout: 3000 });
                log('event choice', { sector: s.sector, node: s.node, text: pick.text.trim().replace(/\s+/g, ' '),
                    score: pick.score, declined: buttons.filter((_, i) => i !== pick.i) });
                await short(1250);
                continue;
            }
            if (s.state === 'COMBAT_WIN') {
                await short(120);
                continue;
            }
            if (s.state === 'MAP') {
                const node = chooseRoute(s);
                if (!node) throw new Error('No reachable route: ' + JSON.stringify(s));
                log('enter node', { sector: s.sector, node, hp: s.hp, xp: s.xp ?? 0, frags: s.frags,
                    alternatives: s.route.filter(n => n.id !== node.id && !n.iced) });
                const index = s.route.filter((n) => n.type === node.type).indexOf(node);
                const mapTarget = page.locator('.map-node-abs.available[data-type="' + node.type + '"]').nth(index);
                await mapTarget.tap({ timeout: 14000 });
                if (await page.locator('#route-confirm-confirm').isVisible()) await click('#route-confirm-confirm');
                await short(260);
                continue;
            }
            if (s.state === 'BREAKOUT') {
                await lesson(s);
                continue;
            }
            if (s.state !== 'COMBAT' || s.damageLocked || !s.dice.length || !s.enemy?.hp || s.hp <= 0 || !s.turn) {
                await short(100);
                continue;
            }
            if (rematchProbe > openingCampaign.rematches && !firstFightWon) {
                if (s.stage !== 'first-fight') throw new Error('Rematch probe left first-fight scope');
                recorder.decisions.record(s, { kind: 'end', reason: 'intentional rematch probe' }, attempt, 0);
                await click('#btn-end-turn');
                await short(480);
                continue;
            }
            const turnKey = await recorder.combat(s, observed, attempts.at(-1)?.sectors.at(-1));
            const usedRerolls = rerolled.get(turnKey) || 0;
            const action = await combatAction(s, { ...controls, page, log }, usedRerolls);
            lastAction = action;
            recorder.decisions.record(s, action, attempt, usedRerolls);
            if (action.kind === 'ability') continue;
            if (action.kind === 'die') await drag(action.die, action.target);
            else if (action.kind === 'reroll') {
                await click('#btn-reroll');
                rerolled.set(turnKey, usedRerolls + 1);
            } else await click('#btn-end-turn');
            await short(105);
        }
        if (!won && outcome === 'incomplete') outcome = 'time-limit';
        if (!won) {
            await context.storageState({ path: base + '/stop-storage.json' });
            await screenshot('stop');
        }
    } catch (error) {
        failure = error.stack || error.message;
        outcome = errors.length ? 'browser-error' : 'investigate';
        log('run interrupted', { failure, lastAction });
        await context.storageState({ path: base + '/last-observed-storage.json' }).catch(() => null);
        await screenshot('failure').catch(() => null);
    } finally {
        clearTimeout(watchdog);
        recorder.decisions.observe(null);
    }

    const final = await inspect().catch(() => lastState);
    const results = attemptResults(attempts, outcome);
    const passed =
        (won || outcome === 'checkpoint') &&
        firstMap &&
        (stopAt === 'handoff' || firstFightWon) &&
        trainingRooms.size === 2 &&
        initialEmptyProfile &&
        !errors.length;
    const result = {
        passed,
        outcome,
        elapsedMs: Date.now() - started,
        brand,
        browserVersion,
        url,
        viewport,
        dpr,
        snapshot,
        stopAt,
        rematchProbe,
        openingCampaign,
        performanceSamples,
        requestedClass,
        difficulty,
        initialEmptyProfile,
        training: [...trainingRooms],
        firstFightWon,
        firstClassAttemptVictory: won && attempt === 1,
        attemptResults: results,
        decisionTotals: recorder.decisions.totals,
        attempts,
        failure,
        final,
        events,
        errors
    };
    await writeFile(join(base, 'attempts.json'), JSON.stringify(attempts, null, 2));
    await writeFile(join(base, 'campaign-summary.json'), JSON.stringify(result, null, 2));
    return {
        passed,
        outcome,
        elapsedMs: result.elapsedMs,
        firstClassAttemptVictory: result.firstClassAttemptVictory,
        attemptResults: results,
        openingCampaign,
        attempts: attempts.length,
        defeats: attempts.filter((a) => a.status === 'defeat').length,
        failure,
        errors
    };
}
