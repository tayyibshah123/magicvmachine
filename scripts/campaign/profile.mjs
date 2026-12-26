// Run one class end to end in an isolated, temporary browser profile. A
// failed campaign can be followed by a new run with earned upgrades.
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createControls, auditDefaults } from './input.mjs';
import { createJourney } from './journey.mjs';
import { combatAction, chooseRoute, chooseEvent } from './strategy.mjs';
import { evidence } from './evidence.mjs';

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
    const attempts = [],
        timings = { taps: 0, missedWindows: 0, timedOut: 0 };
    const openingCampaign = { rematches: 0, firstTry: null };
    let openingEntry = null;
    const recorder = evidence({ page, context, base, requestedClass, current: () => ({ attempt, out, lastState }) });
    const { trace, log, screenshot, performanceSamples, errors, events } = recorder;
    const observed = new Set(),
        rerolled = new Map();
    const controls = await createControls(page, trace, timings);
    const { click, drag, inspect, short, tapTiming, visible, wait } = controls;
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
        if (s.runs !== attempt + 1 + (requestedClass === 'tactician' ? 0 : 1))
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
            hp: s.hp,
            frags: s.frags,
            meta: s.meta,
            sectors: [],
            sparks: s.sparks,
            assist: s.assist,
            rules: s.rules,
            pace: s.pace,
            wider: s.wider,
            autoQTE: !!s.qteAuto,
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
            after.classId !== 'tactician' ||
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
        await screenshot('00-learn-to-play');
        await click('#btn-intro-continue');
    }

    async function recordLesson(s) {
        if (s.state === 'BREAKOUT' && s.room && s.wait && !trainingRooms.has(s.room)) {
            trainingRooms.add(s.room);
            log('tutorial lesson', { room: s.room, lesson: trainingRooms.size });
            if (!s.qte) {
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
            auditDefaults(s);
            await recordLesson(s);
            recorder.observe(s, lastAction);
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
                openingEntry = {
                    runs: s.runs,
                    hp: s.hp,
                    node: s.node,
                    sparks: s.sparks,
                    historyCount: s.historyCount
                };
                log('opening checkpoint', openingEntry);
            }
            if (s.qte) {
                if (rematchProbe > openingCampaign.rematches && s.stage === 'first-fight' && !firstFightWon) {
                    await short(130);
                    continue;
                }
                await tapTiming(s.qte);
                continue;
            }
            if (s.state === 'MAP' && !firstMap) {
                firstMap = true;
                if (
                    trainingRooms.size !== 6 ||
                    s.classId !== 'tactician' ||
                    s.stat?.kills ||
                    s.meta.length ||
                    s.sparks ||
                    s.runs !== 1
                )
                    throw new Error(
                        'Unexpected initial handoff ' + JSON.stringify({ training: [...trainingRooms], s })
                    );
                log('fresh handoff', {
                    training: [...trainingRooms],
                    classId: s.classId,
                    rules: s.rules,
                    runs: s.runs,
                    settings: { autoQTE: !!s.qteAuto, wider: s.wider, pace: s.pace, fastBanners: s.fastBanners }
                });
                if (requestedClass === 'tactician') await beginAttempt(s);
            }
            if (s.state === 'MAP' && firstReward && !firstFightWon) {
                if (s.stat?.kills < 1 || s.rewardReceipt)
                    throw new Error('First fight payout missing ' + JSON.stringify(s));
                if (
                    !openingEntry ||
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
                if (requestedClass !== 'tactician') {
                    log('first-run class switch', {
                        from: s.classId,
                        to: requestedClass,
                        reason: 'Normal menu after first earned reward. This counts as a run started by the game but is not a class defeat.'
                    });
                    const start = await startRequestedClass(true);
                    await beginAttempt(start);
                    if (stopAt === 'handoff') {
                        outcome = 'checkpoint';
                        break;
                    }
                    continue;
                }
                if (stopAt === 'handoff') {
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
                if (stopAt === 'sector-1' && s.sector === 2) {
                    outcome = 'checkpoint';
                    break;
                }
            }
            if (s.consent) throw new Error('Unexpected consent overlay');
            if (s.pause) {
                await click('#pause-overlay.active');
                continue;
            }
            if (await visible('.class-briefing-overlay.active #cb-dismiss')) {
                await click('#cb-dismiss');
                continue;
            }
            if (s.state === 'ENDING') {
                await page.locator('#ending-content').getByText('FATAL EXCEPTION').waitFor();
                await screenshot('sector-5-ending');
                const endingStoragePath = out + '/earned-ending-storage.json';
                await context.storageState({ path: endingStoragePath });
                await verifyReopen('ending');
                await click('#btn-finish-ending');
                await page.getByRole('heading', { name: 'SYSTEM RESTORED' }).waitFor();
                continue;
            }
            if (s.state === 'VICTORY') {
                await page.getByRole('heading', { name: 'SYSTEM RESTORED' }).waitFor();
                await screenshot('sector-5-victory');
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
                log('earned victory', victory);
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
                if (!attempt)
                    throw new Error(
                        'Mandatory first encounter failed before class handoff ' + JSON.stringify({ cause, summary })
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
                const preferModule = s.classId === 'arcanist' || s.classId === 'bloodstalker';
                const action =
                    s.hp < s.max * 0.86 || (s.hp < 30 && s.hp < s.max)
                        ? 'sleep'
                        : !preferModule && s.upgrades?.length < 2
                          ? 'tinker'
                          : 'module';
                log('rest', { sector: s.sector, node: s.node, hp: s.hp, action });
                await click('#btn-rest-' + action);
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
                if (!firstReward) {
                    if (
                        !firstMap ||
                        s.classId !== 'tactician' ||
                        s.stage !== 'first-fight' ||
                        s.rewardReceipt?.killName !== 'Sentry Drone' ||
                        s.rewardReceipt?.payoutState !== 'settled'
                    )
                        throw new Error('Unexpected opening receipt ' + JSON.stringify(s));
                    firstReward = true;
                    await short(850);
                    await screenshot('first-earned-reward');
                }
                await reward('#screen-reward .reward-card');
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
                log('event choice', { sector: s.sector, node: s.node, text: pick.text.trim().replace(/\s+/g, ' ') });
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
                log('enter node', { sector: s.sector, node, hp: s.hp });
                const index = s.route.filter((n) => n.type === node.type).indexOf(node);
                const mapTarget = page.locator('.map-node-abs.available[data-type="' + node.type + '"]').nth(index);
                await mapTarget.tap({ timeout: 14000 });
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
                await click('#btn-end-turn');
                await short(480);
                continue;
            }
            const turnKey = await recorder.combat(s, observed, attempts.at(-1)?.sectors.at(-1));
            const usedRerolls = rerolled.get(turnKey) || 0;
            const action = await combatAction(s, { ...controls, page, log }, usedRerolls);
            lastAction = action;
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
    }

    const final = await inspect().catch(() => lastState);
    const passed =
        (won || outcome === 'checkpoint') &&
        firstFightWon &&
        trainingRooms.size === 6 &&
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
        attempts,
        timings,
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
        openingCampaign,
        attempts: attempts.length,
        defeats: attempts.filter((a) => a.status === 'defeat').length,
        timings,
        failure,
        errors
    };
}
