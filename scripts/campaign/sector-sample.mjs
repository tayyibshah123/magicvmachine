// Independent first attempts, with no rematches beyond the game's opening
// retry. Development evidence only. Never used to approve a release.
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { findBrowser } from '../qa-browser.mjs';
import { roster } from '../qa-selection.mjs';
import { acquireCheckLock } from '../qa-lock.mjs';
import { freePort, serve, snapshot, verifySnapshot } from './bundle.mjs';

const { values } = parseArgs({ options: {
    class: { type: 'string', default: 'annihilator' },
    count: { type: 'string', default: '10' },
    jobs: { type: 'string', default: '3' }
} });
const jobs = Number(values.jobs), count = Number(values.count);
assert(Number.isInteger(count) && count >= 1 && count <= 50);
assert(Number.isInteger(jobs) && jobs >= 1 && jobs <= 3);
const requestedClass = values.class;
assert(roster.includes(requestedClass));
const brands = ['chrome', 'brave'];
const paths = Object.fromEntries(brands.map(b => [b, findBrowser(b)]));
acquireCheckLock();
const site = await snapshot();
const { output, identity } = site;
const { runProfile } = await import(pathToFileURL(join(site.build, 'scripts/campaign/profile.mjs')));
const results = Array.from({ length: count }, (_, i) => brands.map(brand => ({
    id: brand + '-' + String(i + 1).padStart(2, '0'), brand, width: i % 2 ? 390 : 360, status: 'queued'
}))).flat();
const report = { requestedClass, started: new Date(), identity, releaseEligible: false, results };
function save() {
    report.byBrowser = Object.fromEntries(brands.map(brand => {
        const completed = results.filter(r => r.brand === brand && ['won','lost'].includes(r.status));
        return [brand, {
            completed: completed.length, won: completed.filter(r => r.status === 'won').length,
            openingRematches: completed.reduce((n,r) => n + r.openingRematches, 0),
            errors: results.filter(r => r.brand === brand && r.status === 'error').length
        }];
    }));
    writeFileSync(join(output, 'sample.json'), JSON.stringify(report, null, 2));
}
let stopping = false;
const stop = () => { stopping = true; };
const shouldStop = () => stopping || existsSync(join(output, 'STOP'));
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
save();
const server = await serve(site, await freePort(), stop);
async function worker() {
    while (!shouldStop()) {
        const row = results.find(r => r.status === 'queued');
        if (!row) break;
        row.status = 'running';
        save();
        const base = join(output, row.id);
        try {
            const r = await runProfile({
                base, requestedClass, brand: row.brand, executablePath: paths[row.brand],
                width: row.width, dpr: 1, maxAttempts: 1, minutes: 12, stopAt: 'sector-1',
                rematchProbe: 0, url: server.url, snapshot: identity, shouldStop
            });
            const detail = JSON.parse(await readFile(join(base, 'campaign-summary.json'), 'utf8'));
            const a = detail.attempts[0];
            const decisions = (await readFile(join(base, 'decisions.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
            assert(decisions.length && decisions.every(d => d.reason && d.attempt === 1 && Number.isFinite(d.before.estimatedHpLoss)),
                'Missing decision evidence');
            assert(!r.errors.length && !r.failure && detail.initialEmptyProfile && detail.firstFightWon &&
                detail.training.length === 2 && detail.difficulty === 'operator' && r.attempts === 1 &&
                a.xpStart === 0 && !a.meta.length && !a.assist.length && a.pace === 1, r.failure || 'Invalid fresh profile');
            const won = r.passed && r.outcome === 'checkpoint' && detail.final.sector === 2 && detail.final.state === 'MAP';
            assert(won || (r.outcome === 'attempt-limit' && a.status === 'defeat'), r.failure || r.outcome);
            const boss = r.attemptResults[0].bosses[0];
            if (boss) assert.equal(boss.assisted, false, 'Unexpected adaptive boss assistance');
            if (won) {
                const reward = detail.final.career;
                assert(boss?.boss === 'THE PANOPTICON' && boss.assisted === false &&
                    reward?.classId === requestedClass && reward.amount === 200 && reward.before === boss.xp &&
                    reward.after === boss.xp + 200 && a.xpEnd === reward.after, 'Unverified boss or XP receipt');
            }
            assert.equal(detail.decisionTotals.decisions, decisions.length, 'Incomplete decision log');
            Object.assign(row, { status: won ? 'won' : 'lost', browserVersion: detail.browserVersion, ms: r.elapsedMs,
                decisionTotals: detail.decisionTotals,
                openingRematches: r.openingCampaign.rematches, decisions: decisions.length, boss,
                turn: detail.final.turn, hp: detail.final.hp, enemy: a.enemy,
                enemyHp: won ? 0 : detail.final.enemy?.hp ?? decisions.at(-1).after?.enemyHp,
                xp: a.xpEnd, cause: a.cause });
        } catch (err) {
            row.status = 'error';
            row.failure = err.stack;
            // Stop systematic failures before launching many more browsers.
            if (results.filter(r => r.status === 'error').length >= 2) stop();
        }
        console.log(row.id, row.status, row.failure || '');
        save();
    }
}
try {
    await Promise.all(Array.from({ length: jobs }, worker));
    await verifySnapshot(site);
    report.complete = results.every(r => ['won','lost'].includes(r.status));
    if (!report.complete) process.exitCode = 1;
} finally {
    server.stop();
    report.finished = new Date();
    save();
    console.log(output, report.byBrowser);
}
