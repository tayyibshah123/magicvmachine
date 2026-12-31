import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { BOSS_DATA, PLAYER_CLASSES } from '../../src/constants.js';

const read = async file => JSON.parse(await readFile(file, 'utf8'));
const sectors = [1, 2, 3, 4, 5];
const thresholds = [100, 300, 600, 1000, 1400];
const awards = new Map([['combat', 100], ['elite', 150], ['boss', 200]]);

// Lifetime XP survives defeat. Paid encounter IDs in storage belong only to
// the current run, so compare those with the winning attempt separately.
function auditXP(data, id, winner, checkpoint) {
    const completed = checkpoint ? [1] : sectors;
    const receipts = data.events.filter(e => e.name === 'earned XP');
    const runs = new Map(), ids = new Set(), bosses = [], wins = [], unlocks = [];
    let total = 0;
    for (const e of receipts) {
        const [run, mode, sector, node, type] = JSON.parse(e.id);
        assert.deepEqual([run, mode, sector, e.classId], [e.run, 'campaign', e.sector, id]);
        assert(Number.isSafeInteger(run) && completed.includes(sector) && node && awards.has(type));
        if (checkpoint && type === 'boss') assert.equal(e.attempt, winner.attempt);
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
    assert.deepEqual(unlocks, checkpoint ? thresholds.filter(x => x <= total) : thresholds);
    const battles = data.events.filter(e => e.attempt === winner.attempt && e.name === 'battle' && e.enemy.boss);
    assert.deepEqual(winner.sectors.map(s => s.sector), checkpoint ? [1, 2] : sectors);
    assert.deepEqual(battles.map(e => e.sector), completed);
    assert.deepEqual(bosses, battles.map(e => [e.sector, e.node]), 'Each winning boss needs one payment');
    for (const [i, row] of winner.sectors.slice(0, completed.length).entries()) {
        assert.equal(row.boss, BOSS_DATA[row.sector].name);
        assert.equal(battles[i].enemy.name, row.boss);
    }
    const last = receipts.at(-1);
    assert.deepEqual([last.id, last.sector, last.amount], [wins.at(-1), completed.at(-1), 200]);
    assert.equal(data.final.career.id, last.id);
    assert.equal(data.final.career.after, total);
    return { total, wins, unlocks, receipts: ids.size, bossVictories: bosses.length };
}

async function readStorage(file, url) {
    const { origins } = await read(file);
    const origin = origins.find(o => o.origin === new URL(url).origin);
    const storage = new Map(origin.localStorage.map(e => [e.name, e.value]));
    const raw = key => storage.get('mvm-edition:progression:mvm_' + key);
    return { raw, save: JSON.parse(raw('save_v1__A')), career: JSON.parse(raw('class_progress_v1')) };
}

// A checkpoint is a live campaign. Require a real boss encounter, its one
// payout and a saved Sector 2 map, without claiming a victory or a reload.
async function auditSectorOne(folder, data, id, winner, xp) {
    const { final } = data;
    assert.deepEqual([final.state, final.classId, final.sector, final.node], ['MAP', id, 2, 'start']);
    assert.deepEqual([final.runs, final.historyCount, final.xp], [winner.attempt, winner.attempt - 1, xp.total]);
    assert.equal(data.firstClassAttemptVictory, false);
    const [first, next] = winner.sectors;
    assert(first.bossTurns > 0 && !next.boss && next.hp > 0);
    assert.deepEqual([next.hp, next.sparks], [final.hp, final.sparks]);
    const milestones = data.events.filter(e => e.attempt === winner.attempt && (
        e.name === 'sector map' || (e.name === 'battle' && e.enemy.boss) || (e.name === 'earned XP' && e.amount === 200)
    ));
    assert.deepEqual(milestones.map(e => [e.name, e.sector]), [
        ['sector map', 1], ['battle', 1], ['earned XP', 1], ['sector map', 2]
    ]);
    const before = await readStorage(join(folder, 'sector-1-boss-earned-storage.json'), data.url);
    const node = milestones[1].node;
    assert.deepEqual([before.save.player.classId, before.save.sector, before.save.currentIdx], [id, 1, node]);
    const fight = before.save.checkpoint;
    assert.deepEqual([fight.kind, fight.type, fight.nodeId, fight.enemyName], ['combat', 'boss', node, first.boss]);
    assert.deepEqual([before.save.runStartedAt, before.career.run], [final.career.run, final.career.run]);
    assert.equal(before.career.xp[id], xp.total - awards.get('boss'));
    assert.deepEqual(before.career.wins, xp.wins.slice(0, -1));
    for (const path of [join(folder, 'sector-2-earned-storage.json'), join(dirname(folder), 'stop-storage.json')]) {
        const { raw, save, career } = await readStorage(path, data.url);
        assert.deepEqual([save.player.classId, save.sector, save.currentIdx, save.player.hp], [id, 2, 'start', next.hp]);
        assert.deepEqual([save.checkpoint, save.pendingReward, save.finale, save.bossDefeated], [null, null, null, false]);
        assert.deepEqual([save.runStartedAt, career.run], [final.career.run, final.career.run]);
        assert.deepEqual(save.lastClassAward, final.career);
        assert.equal(career.xp[id], xp.total);
        assert(Object.entries(career.xp).every(([name, value]) => name === id || value === 0), 'Mixed class XP');
        assert.deepEqual(career.wins, xp.wins);
        const history = JSON.parse(raw('run_history') ?? '[]');
        assert.equal(history.length, final.historyCount);
        assert(history.every(h => h.classId === id && h.sector === 1 && h.result === 'loss'), 'Unexpected run history');
        assert.equal(raw('sparks'), String(next.sparks));
    }
    const image = join(folder, 'sector-2-map.png');
    assert((await stat(image)).size > 0, 'Missing Sector 2 map image');
    return image;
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
        const { raw, save, career } = await readStorage(join(folder, 'earned-' + stage + '-storage.json'), data.url);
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
    const checkpoint = roster.config.stopAt === 'sector-1';
    const report = join(root, id, 'campaign-summary.json');
    const data = await read(report), result = roster.profiles[id];
    for (const record of [data, result]) {
        assert.equal(record.passed, true);
        assert.equal(record.outcome, checkpoint ? 'checkpoint' : 'victory');
        assert.deepEqual(record.errors, []);
        assert.equal(record.failure, null);
    }
    assert.deepEqual(data.snapshot, roster.identity);
    assert.deepEqual([data.brand, data.requestedClass, data.difficulty], [roster.config.brand, id, 'operator']);
    assert(data.initialEmptyProfile === true && data.firstFightWon === true && data.stopAt === roster.config.stopAt);
    assert.deepEqual(data.training, ['first-attack', 'shield-and-turn']);
    const input = data.events.find(e => e.name === 'native mobile input');
    assert.deepEqual([input.brand, input.brave, input.width], [data.brand, data.brand === 'brave', data.viewport.width]);
    assert(input.pointer && input.touch > 0);
    const winner = data.attempts.at(-1);
    assert.equal(data.attempts.length, result.attempts);
    assert.equal(result.defeats, data.attempts.length - 1);
    for (const [i, a] of data.attempts.entries()) {
        assert.deepEqual([a.attempt, a.classId, a.rules.difficulty, a.pace], [i + 1, id, 'operator', 1]);
        // The last attempt stays open when stopping at the map.
        assert.equal(a.status, a !== winner ? 'defeat' : checkpoint ? undefined : 'victory');
        if (checkpoint && a !== winner) assert.equal(a.sector, 1);
    }
    const xp = auditXP(data, id, winner, checkpoint);
    const folder = join(root, id, 'attempt-' + String(winner.attempt).padStart(2, '0'));
    let evidence;
    if (checkpoint) {
        const image = await auditSectorOne(folder, data, id, winner, xp);
        evidence = { checkpoint: image, reopens: 0, historyWins: 0, finalBossPayments: 0, sectorBossPayments: 1 };
    } else {
        assert.deepEqual([data.final.state, data.final.classId, data.final.sector], ['VICTORY', id, 5]);
        await auditFinale(folder, data, id, winner, xp);
        evidence = { victory: join(folder, 'sector-5-victory.png'), reopens: 2, historyWins: 1, finalBossPayments: 1 };
    }
    const abilities = data.events.filter(e => e.name === 'used class ability');
    return {
        id, browser: data.browserVersion, width: input.width, attempts: result.attempts, defeats: result.defeats,
        firstTry: data.openingCampaign.firstTry, runFirstTry: data.firstClassAttemptVictory,
        bossVictories: xp.bossVictories, bosses: winner.sectors.slice(0, xp.bossVictories).map(s => s.boss),
        xp: xp.total, receipts: xp.receipts, unlocks: xp.unlocks,
        recordedUses: abilities.length, actions: [...new Set(abilities.map(e => e.action))],
        report, ...evidence
    };
}

export async function auditRoster(pathToRosterJSON, { sourceFingerprint, bundleFingerprint, brand, campaignTarget = 'victory' }) {
    const root = dirname(pathToRosterJSON), roster = await read(pathToRosterJSON);
    assert(['brave', 'chrome'].includes(brand));
    assert.equal(roster.config.brand, brand, 'Campaign browser mismatch');
    assert.equal(roster.identity.mode, 'candidate');
    assert.equal(roster.identity.sourceFingerprint, sourceFingerprint, 'Campaign source fingerprint mismatch');
    assert.equal(roster.identity.bundleFingerprint, bundleFingerprint, 'Campaign bundle fingerprint mismatch');
    assert.deepEqual(await read(join(root, 'snapshot.json')), roster.identity);
    assert(['sector-1', 'victory'].includes(campaignTarget), 'Unknown campaign target');
    assert(roster.finished && roster.passed === true && !roster.error);
    assert.equal(roster.config.stopAt, campaignTarget);
    assert.equal(roster.allSixWon, campaignTarget === 'victory');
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
