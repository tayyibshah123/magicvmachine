import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { BOSS_DATA, PLAYER_CLASSES } from '../../src/constants.js';

const read = async file => JSON.parse(await readFile(file, 'utf8'));
const sectors = [1, 2, 3, 4, 5];
const thresholds = [100, 300, 600, 1000, 1400];
const awards = new Map([['combat', 100], ['elite', 150], ['boss', 200]]);

// Lifetime XP survives defeat. Paid encounter IDs in storage belong only to
// the current run, so compare those with the winning attempt separately.
function auditXP(data, id, winner) {
    const receipts = data.events.filter(e => e.name === 'earned XP');
    const runs = new Map(), ids = new Set(), bosses = [], wins = [], unlocks = [];
    let total = 0;
    for (const e of receipts) {
        const [run, mode, sector, node, type] = JSON.parse(e.id);
        assert.deepEqual([run, mode, sector, e.classId], [e.run, 'campaign', e.sector, id]);
        assert(Number.isSafeInteger(run) && sectors.includes(sector) && node && awards.has(type));
        assert.equal(data.attempts[e.attempt - 1]?.attempt, e.attempt);
        if (!runs.has(e.attempt)) runs.set(e.attempt, run);
        assert.equal(runs.get(e.attempt), run);
        assert(!ids.has(e.id), 'Duplicate XP receipt ' + e.id);
        ids.add(e.id);
        assert.equal(e.before, total, 'XP continuity at ' + e.id);
        assert.equal(e.amount, awards.get(type), 'XP amount for ' + type);
        total += e.amount;
        assert.equal(e.after, total);
        const earned = e.unlocks.map(u => u.xp);
        assert.deepEqual(earned, thresholds.filter(x => e.before < x && x <= total));
        unlocks.push(...earned);
        if (e.attempt === winner.attempt) {
            wins.push(e.id);
            if (type === 'boss') bosses.push([sector, node]);
        }
    }
    assert.equal(new Set(runs.values()).size, runs.size, 'Reused campaign ID');
    assert.deepEqual(unlocks, thresholds);
    const battles = data.events.filter(e => e.attempt === winner.attempt && e.name === 'battle' && e.enemy.boss);
    assert.deepEqual(winner.sectors.map(s => s.sector), sectors);
    assert.deepEqual(battles.map(e => e.sector), sectors);
    assert.deepEqual(bosses, battles.map(e => [e.sector, e.node]), 'Each winning boss needs one payment');
    for (const [i, row] of winner.sectors.entries()) {
        assert.equal(row.boss, BOSS_DATA[row.sector].name);
        assert.equal(battles[i].enemy.name, row.boss);
    }
    const last = receipts.at(-1);
    assert.deepEqual([last.id, last.sector, last.amount], [wins.at(-1), 5, 200]);
    assert.equal(data.final.career.id, last.id);
    assert.equal(data.final.career.after, total);
    return { total, wins, unlocks, receipts: ids.size, bossVictories: bosses.length };
}

async function auditFinale(folder, data, id, winner, xp) {
    // The player checks before and after each reload and only logs success
    // after the save fields match. Also compare the two on-disk captures.
    const names = ['reopened ending', 'earned victory', 'reopened victory'];
    const events = data.events.filter(e => names.includes(e.name));
    assert.deepEqual(events.map(e => e.name), names);
    for (const e of events) {
        assert.equal(e.attempt, winner.attempt);
        assert.equal(String(e.sparks), String(winner.sparksAfter));
    }
    assert.equal(events[0].classId, id);
    assert.equal(events[2].classId, id);
    assert.equal(events[1].completed, 'true');
    assert.deepEqual(events[1].summary, winner.summary);
    assert.deepEqual([winner.summary.win, winner.summary.sector, winner.summary.classId], [true, 5, id]);
    let previous;
    for (const stage of ['ending', 'victory']) {
        const { origins } = await read(join(folder, 'earned-' + stage + '-storage.json'));
        const origin = origins.find(o => o.origin === new URL(data.url).origin);
        const storage = new Map(origin.localStorage.map(e => [e.name, e.value]));
        const raw = key => storage.get('mvm-edition:progression:mvm_' + key);
        const save = JSON.parse(raw('save_v1__A'));
        const career = JSON.parse(raw('class_progress_v1'));
        const history = JSON.parse(raw('run_history'));
        assert.deepEqual([save.finale.stage, save.player.classId, save.sector, save.bossDefeated], [stage, id, 5, true]);
        assert.deepEqual(save.lastClassAward, data.final.career);
        assert.equal(save.runStartedAt, career.run);
        assert.equal(career.run, data.final.career.run);
        assert.equal(career.xp[id], xp.total);
        assert(Object.entries(career.xp).every(([name, value]) => name === id || value === 0), 'Mixed class XP');
        assert.deepEqual(career.wins, xp.wins);
        assert(history.every(h => h.classId === id), 'Mixed class history');
        assert.deepEqual(history.filter(h => h.result === 'win').map(h => h.sector), [5]);
        assert.equal(raw('sparks'), String(winner.sparksAfter));
        const stable = ['sparks', 'class_progress_v1', 'encrypted', 'achievements_v1', 'run_history'].map(raw);
        if (previous) assert.deepEqual(stable, previous, 'Finishing the ending changed progression or payouts');
        previous = stable;
    }
}

async function auditClass(root, roster, id) {
    const report = join(root, id, 'campaign-summary.json');
    const data = await read(report), result = roster.profiles[id];
    for (const record of [data, result]) {
        assert.equal(record.passed, true);
        assert.equal(record.outcome, 'victory');
        assert.deepEqual(record.errors, []);
        assert.equal(record.failure, null);
    }
    assert.deepEqual(data.snapshot, roster.identity);
    assert.deepEqual([data.brand, data.requestedClass, data.difficulty], [roster.config.brand, id, 'operator']);
    assert(data.initialEmptyProfile === true && data.firstFightWon === true && data.stopAt === 'victory');
    assert.deepEqual(data.training, ['first-attack', 'shield-and-turn']);
    const input = data.events.find(e => e.name === 'native mobile input');
    assert.deepEqual([input.brand, input.brave, input.width], [data.brand, data.brand === 'brave', data.viewport.width]);
    assert(input.pointer && input.touch > 0);
    const winner = data.attempts.at(-1);
    assert.equal(data.attempts.length, result.attempts);
    assert.equal(result.defeats, data.attempts.length - 1);
    for (const [i, a] of data.attempts.entries()) {
        assert.deepEqual([a.attempt, a.classId, a.rules.difficulty, a.pace], [i + 1, id, 'operator', 1]);
        assert.equal(a.status, a === winner ? 'victory' : 'defeat');
    }
    assert.deepEqual([data.final.state, data.final.classId, data.final.sector], ['VICTORY', id, 5]);
    const xp = auditXP(data, id, winner);
    const folder = join(root, id, 'attempt-' + String(winner.attempt).padStart(2, '0'));
    await auditFinale(folder, data, id, winner, xp);
    const abilities = data.events.filter(e => e.name === 'used class ability');
    return {
        id, browser: data.browserVersion, width: input.width, attempts: result.attempts, defeats: result.defeats,
        firstTry: data.openingCampaign.firstTry, runFirstTry: data.firstClassAttemptVictory,
        bossVictories: xp.bossVictories, bosses: winner.sectors.map(s => s.boss), reopens: 2,
        historyWins: 1, finalBossPayments: 1, xp: xp.total, receipts: xp.receipts, unlocks: xp.unlocks,
        recordedUses: abilities.length, actions: [...new Set(abilities.map(e => e.action))],
        report, victory: join(folder, 'sector-5-victory.png')
    };
}

export async function auditRoster(pathToRosterJSON, { sourceFingerprint, bundleFingerprint, brand }) {
    const root = dirname(pathToRosterJSON), roster = await read(pathToRosterJSON);
    assert(['brave', 'chrome'].includes(brand));
    assert.equal(roster.config.brand, brand, 'Campaign browser mismatch');
    assert.equal(roster.identity.mode, 'candidate');
    assert.equal(roster.identity.sourceFingerprint, sourceFingerprint, 'Campaign source fingerprint mismatch');
    assert.equal(roster.identity.bundleFingerprint, bundleFingerprint, 'Campaign bundle fingerprint mismatch');
    assert.deepEqual(await read(join(root, 'snapshot.json')), roster.identity);
    assert(roster.finished && roster.passed === true && roster.allSixWon === true && !roster.error);
    assert.equal(roster.config.stopAt, 'victory');
    const ids = PLAYER_CLASSES.map(c => c.id).sort();
    assert.deepEqual([...roster.config.classes].sort(), ids);
    assert.deepEqual(Object.keys(roster.profiles).sort(), ids);
    const classes = [];
    for (const id of ids) {
        try {
            classes.push(await auditClass(root, roster, id));
        } catch (cause) {
            throw new Error(brand + ' ' + id + ' campaign audit failed: ' + cause.message, { cause });
        }
    }
    return { brand, passed: true, sourceFingerprint, bundleFingerprint, classes };
}
