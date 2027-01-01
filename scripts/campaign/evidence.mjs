// Record only observed state and browser events. The saved storage captures
// are for diagnosis and are never loaded by a live campaign profile.
import { appendFileSync } from 'node:fs';
import { decisionRecorder } from './diagnostics.mjs';

export function evidence({ page, context, base, requestedClass, current }) {
    const performanceSamples = [];
    const decisions = decisionRecorder(row =>
        appendFileSync(base + '/decisions.jsonl', JSON.stringify(row) + '\n')
    );
    const trace = (action, value = {}) => {
        const { attempt, lastState } = current();
        appendFileSync(
            base + '/steps.jsonl',
            JSON.stringify({
                time: new Date().toISOString(),
                attempt,
                action,
                state: lastState?.state,
                node: lastState?.node,
                sector: lastState?.sector,
                turn: lastState?.turn,
                hp: lastState?.hp,
                enemy: lastState?.enemy?.name,
                enemyHp: lastState?.enemy?.hp,
                ...value
            }) + '\n'
        );
    };
    const events = [],
        errors = [];
    const log = (name, value = {}) => {
        const { attempt } = current();
        const event = { time: new Date().toISOString(), attempt, name, ...value };
        events.push(event);
        appendFileSync(base + '/events.jsonl', JSON.stringify(event) + '\n');
        if (name !== 'boss turn ready')
            console.log(requestedClass, name, value.sector || '', value.enemy?.name || '');
        return event;
    };
    async function recordPerf(s) {
        const sample = await page.evaluate(async () => {
            const { PerfTrace } = await import(new URL('src/services/perf-trace.js', location.href).href);
            const { Perf } = await import(new URL('src/services/perf.js', location.href).href);
            return {
                tier: Perf.tier,
                frame: PerfTrace.frameStats(),
                canvas: [Game.canvas.width, Game.canvas.height],
                visible: document.visibilityState,
                override: localStorage.getItem('mvm_perf_override')
            };
        });
        const { attempt } = current();
        const entry = {
            time: new Date().toISOString(),
            attempt,
            sector: s.sector,
            node: s.node,
            turn: s.turn,
            enemy: s.enemy?.name,
            ...sample
        };
        performanceSamples.push(entry);
        trace('frame-sample', entry);
    }
    const screenshot = (name) => page.screenshot({ path: current().out + '/' + name + '.png', timeout: 15000 });
    page.on('pageerror', (error) => {
        errors.push(error.message);
        log('page error', { message: error.message, stack: error.stack });
    });
    page.on('crash', () => {
        errors.push('Page crash');
        log('page crash');
    });
    page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text().slice(0, 1000));
        if (['warning', 'error'].includes(message.type())) {
            trace('console', { level: message.type(), message: message.text().slice(0, 1000) });
        }
    });
    page.on('requestfailed', (request) => {
        const error = request.failure()?.errorText;
        const url = request.url();
        // The audio player cancels streams during track changes.
        if (!(error === 'net::ERR_ABORTED' && /\.(?:ogg|m4a)(?:\?|$)/.test(url))) errors.push(error + ' ' + url);
        trace('failed request', { url, error });
    });
    page.on('response', (resp) => {
        if (resp.status() < 400) return;
        errors.push(resp.status() + ' ' + resp.url());
        trace('HTTP error', { url: resp.url(), status: resp.status() });
    });

    let lastKey = '',
        lastProgress = Date.now();
    function reset() {
        lastKey = '';
        lastProgress = Date.now();
    }

    function observe(s, lastAction) {
        decisions.observe(s);
        const key = JSON.stringify([
            s.state,
            s.room,
            s.wait,
            s.sector,
            s.node,
            s.turn,
            s.hp,
            s.mana,
            s.shield,
            s.widget,
            s.enemy?.hp,
            s.enemyShield,
            s.hostiles.map((hostile) => [hostile.hp, hostile.shield]),
            s.rerolls,
            s.dice.map((d) => [d.type, d.used, d.selected]),
            s.currentRest,
            s.currentShop,
            s.module,
            s.recap,
            s.pause
        ]);
        if (key !== lastKey) {
            lastProgress = Date.now();
            lastKey = key;
            trace('observed', {
                classId: s.classId,
                room: s.state === 'BREAKOUT' ? s.room : undefined,
                wait: s.state === 'BREAKOUT' ? s.wait : undefined,
                mana: s.mana,
                shield: s.shield,
                enemyShield: s.enemyShield,
                phase: s.phase,
                incoming: s.incoming,
                estimatedHpLoss: s.blood?.risk ?? s.risk,
                tributeChoices: s.blood && Object.keys(s.blood.tributes),
                dice: s.dice.map((d) => (d.used ? 'used:' : '') + d.type),
                rerolls: s.rerolls,
                frags: s.frags,
                sparks: s.sparks,
                kills: s.stat?.kills,
                reward: s.module
            });
        }
        if (Date.now() - lastProgress > 60000)
            throw new Error('No progress for 60 seconds ' + JSON.stringify({ s, lastAction }));
        if (s.state === 'COMBAT' && s.turn > 100)
            throw new Error('More than 100 turns in a fight ' + JSON.stringify(s));
    }

    async function combat(s, observed, row) {
        const { out } = current();
        const combatKey = s.sector + '-' + s.node + '-' + s.enemy?.name;
        const sampleKey = 'perf-' + combatKey + '-' + s.turn;
        if (!observed.has(sampleKey)) {
            observed.add(sampleKey);
            await recordPerf(s);
        }
        const bossTurn = combatKey + '-' + s.turn + '-turn';
        if (s.enemy?.boss && !observed.has(bossTurn)) {
            observed.add(bossTurn);
            if (!row || row.sector !== s.sector) throw new Error('No matching sector entry for ' + s.enemy.name);
            row.boss = s.enemy.name;
            row.bossTurns = s.turn;
            row.bossStarted ??= Date.now();
            row.bossEntryXp ??= s.xp ?? 0;
            row.bossEntryHp ??= s.hp;
            row.bossMaxHp ??= s.enemy.max;
            row.bossAssisted ??= s.enemy.assistActive;
            log('boss turn ready', {
                sector: s.sector,
                status: await page
                    .locator('#boss-combat-status')
                    .textContent()
                    .catch(() => ''),
                turn: s.turn,
                hp: s.hp,
                max: s.max,
                mana: s.mana,
                enemyHp: s.enemy.hp,
                enemyShield: s.enemyShield,
                phase: s.phase,
                xp: s.xp ?? 0,
                assisted: s.enemy.assistActive,
                risk: s.risk,
                fragments: s.hostiles.length,
                damage: s.incoming,
                realityShift: s.realityShift
            });
        }
        if (!observed.has(combatKey)) {
            observed.add(combatKey);
            log('battle', {
                sector: s.sector,
                node: s.node,
                xp: s.xp ?? 0,
                upgrades: s.upgrades,
                relics: s.relics,
                hp: s.hp,
                enemy: s.enemy,
                mana: s.mana,
                stat: s.stat
            });
            if (s.enemy?.boss) {
                await screenshot('sector-' + s.sector + '-boss-opening');
            }
            if (s.enemy?.boss)
                await context.storageState({ path: out + '/sector-' + s.sector + '-boss-earned-storage.json' });
            else await context.storageState({ path: out + '/latest-earned-combat-storage.json' });
        }
        return bossTurn;
    }
    return { trace, log, errors, events, performanceSamples, observe, reset, combat, screenshot, decisions };
}
