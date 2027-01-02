import { BOSS_DATA, META_UPGRADES, PLAYER_CLASSES, STATE, UPGRADES_POOL } from '../constants.js';
import { Progress } from './class-progress.js';
import { isRegularModuleEligible } from './reward-rarity.js';
import { canOffer } from './module-ranks.js';
import { CombatStats } from './combat-stats.js';

// A return is an outcome, never a copy of a playable campaign. It stays
// available until the next eligible campaign has a durable starting map.
export const RETURN_KEY = 'return_v1';
const modules = new Map(UPGRADES_POOL.map(m => [m.id, m]));
const count = n => Number.isSafeInteger(n) && n >= 0;
const integer = n => Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
const knownClass = id => PLAYER_CLASSES.some(c => c.id === id);
const label = s => typeof s === 'string' && s.length <= 256 && !/[<>]/.test(s);
const unique = list => Array.isArray(list) && list.length === new Set(list).size;

export function standardRun(game, starting = false) {
    return !game._practiceSession && !game._firstLaunchSession && !game._sharedGauntletStarted
        && !game.challengeMode && !game.archiveMode && !game.isDailyRun
        && (starting || !game._endlessActive) && !game.customRunModifiers?.size
        && game.currentState !== STATE.TUTORIAL_COMBAT && game.currentState !== STATE.BREAKOUT;
}

export function genuineCampaign(game) {
    return standardRun(game) && count(game.runStartedAt) && game.runStartedAt > 0
        && (!game._opening || game._opening.won) && knownClass(game.player?.classId);
}

function common(id) {
    const m = modules.get(id);
    return m?.rarity === 'common' && !m.instant && !m.classLocked
        && !['ghost_cache', 'second_life', 'reflection_glass'].includes(id);
}
export function recoverable(id, player) {
    return common(id) && !player.relics.some(r => r.id === id)
        && isRegularModuleEligible(id, player.classId, player.relics, (player.baseMana || 0) + 5)
        && canOffer({ player }, modules.get(id));
}

export function recoveryOptions(game) {
    if (!genuineCampaign(game) || !(game.runStats?.kills >= 3)) return [];
    const starters = new Set(game._runBenefits?.sources || []);
    const fresh = { classId: game.player.classId, traits: game.player.traits, relics: [], moduleProgress: {} };
    // Use the canonical base module. Never copy a paid promotion or perk.
    const options = new Set();
    for (const relic of game.player.relics) {
        if (relic && !relic.fused && !relic._isFusion && !starters.has(relic.id) && recoverable(relic.id, fresh)) {
            options.add(relic.id);
            if (options.size === 2) break;
        }
    }
    return [...options];
}

const bossKey = b => [b.id, b.difficulty, b.ascension].join('/');
const remaining = (hp, maxHp) => hp > 0 ? Math.max(1, Math.round(100 * hp / maxHp)) : 0;
function validBoss(b) {
    return b && count(b.id) && b.sector === b.id && BOSS_DATA[b.id]?.name === b.name && label(b.name)
        && knownClass(b.classId) && count(b.ascension) && b.ascension <= 20
        && ['initiate','operator','ascendant'].includes(b.difficulty)
        && count(b.maxHp) && b.maxHp > 0 && count(b.hp) && b.hp <= b.maxHp
        && b.percent === remaining(b.hp,b.maxHp) && b.won === (b.hp === 0)
        && typeof b.assisted === 'boolean' && count(b.date);
}
export function validBossRecords(rows) {
    return Array.isArray(rows) && rows.every(validBoss) && unique(rows.map(bossKey));
}
export function readBossRecords() {
    try {
        const rows = JSON.parse(localStorage.getItem('mvm_boss_records_v1') || '[]');
        return validBossRecords(rows) ? rows : [];
    } catch { return []; }
}

// Keep an exact fraction for comparisons, including near ties at 1%. Wins
// stay completed even if the next class loses the same encounter.
export function bossOutcome(game, won) {
    if (!genuineCampaign(game) || !game.enemy?.isBoss) return null;
    const id = Number(Object.keys(BOSS_DATA).find(key => BOSS_DATA[key].name === game.enemy.name));
    if (!id || id !== game.sector) return null;
    const maxHp = Math.max(1, integer(game.enemy.maxHp));
    const hp = won ? 0 : Math.max(1, Math.min(maxHp, integer(game.enemy.currentHp)));
    const attempt = { id, sector: game.sector, name: BOSS_DATA[id].name, classId: game.player.classId,
        difficulty: game._getRunDifficultyTier(), ascension: game._getRunAscension(), won,
        hp, maxHp, percent: remaining(hp,maxHp), assisted: !!game.enemy.assistActive, date: Date.now() };
    const rows = readBossRecords();
    const previous = rows.find(b => bossKey(b) === bossKey(attempt));
    const best = !previous || hp * previous.maxHp < previous.hp * maxHp;
    const wallet = best ? { boss_records_v1: JSON.stringify([...rows.filter(b => b !== previous), attempt]) } : {};
    return { wallet, boss: { ...attempt, previous: previous?.percent ?? null, best, previousAssisted: !!previous?.assisted } };
}

export function validBenefits(value, items) {
    return value == null || (unique(value.sources) && value.sources.every(id => items.has(id))
        && (value.returnRun == null || (count(value.returnRun) && value.returnRun > 0))
        && (value.recovered == null || (value.returnRun && common(value.recovered) && value.sources.includes(value.recovered)))
        && count(value.oracle) && value.oracle <= 5 && (value.oracleDate == null || label(value.oracleDate)));
}

export function validReturn(r) {
    const numbers = ['run','sector','wins','xp','earned','fragments','turns','playerMaxHp'];
    return !!r && r.v === 1 && numbers.every(k => count(r[k])) && r.run > 0 && r.sector >= 1
        && ['pending','home','claimed'].includes(r.status) && knownClass(r.classId) && label(r.enemy)
        && typeof r.first === 'boolean' && typeof r.reduced === 'boolean'
        && unique(r.offers) && r.offers.length <= 2 && r.offers.every(common)
        && (!r.offers.length || (!r.first && r.wins >= 3 && !r.bonuses?.smith))
        && (r.selected == null || r.offers.includes(r.selected))
        && (r.purchased == null || META_UPGRADES.some(m => m.id === r.purchased))
        && (r.boss == null || (validBoss(r.boss) && r.boss.classId === r.classId && r.boss.sector === r.sector
            && !r.boss.won && (r.boss.previous == null || (count(r.boss.previous) && r.boss.previous <= 100))))
        && r.bonuses && count(r.bonuses.oracle) && (r.bonuses.smith == null || label(r.bonuses.smith))
        && r.stats && Object.entries(r.stats).every(([key,v]) => key === 'synergies'
            ? Array.isArray(v) && v.every(label) : count(v))
        && [r.finalHit,r.bestPartyHit,r.biggestBlow].every(hit => !hit || Number.isFinite(hit.amount))
        && r.share?.win === false && count(r.share.turns) && count(r.share.fragments)
        && r.share.sector === r.sector && r.share.classId === r.classId && !r.share.sectorLabel;
}

export function readReturn() {
    try {
        const r = JSON.parse(localStorage.getItem('mvm_' + RETURN_KEY));
        return validReturn(r) ? r : null;
    } catch { return null; }
}

export function bank() {
    try {
        return { smith: localStorage.getItem('mvm_start_relic'),
            smithReceipt: localStorage.getItem('mvm_start_receipt'),
            oracle: Math.min(5, integer(Number(localStorage.getItem('mvm_oracle_banked_reroll')))),
            oracleDate: localStorage.getItem('mvm_oracle_claim_date') };
    } catch { return null; }
}

export function makeReturn(game, first, boss) {
    const stats = {};
    for (const k of ['earlyHits','rerollsEmpty','shopShort','alliesPlayed','slowTurns','manaShort',
        'turns','totalDamage','damageTaken','rerollsUsed','kills','highestHit','perfectBlocks','criticalHits']) {
        stats[k] = integer(game.runStats?.[k]);
    }
    stats.synergies = Array.isArray(game.runStats?.synergies) ? game.runStats.synergies.filter(label) : [];
    const bonuses = bank() || { smith:null, oracle:0 };
    const { finalHit, bestPartyHit, biggestBlow } = CombatStats.snapshotCombat();
    return { v: 1, run: game.runStartedAt, status: 'pending', first, reduced: game._isReducedMotion(),
        sector: game.sector, classId: game.player.classId, xp: Progress.xp(game.player.classId),
        wins: stats.kills, playerMaxHp: integer(game.player.maxHp), enemy: game.enemy?.name || 'Unknown',
        stats, turns: stats.turns, fragments: integer(game.techFragments),
        earned: integer((game.sparksLifetime || 0) - (game._sparksAtStart || 0)),
        offers: first || bonuses.smith ? [] : recoveryOptions(game), selected: null, purchased: null,
        share: { ...game._resultShareSummary, turns: stats.turns, fragments: integer(game.techFragments) },
        finalHit, bestPartyHit, biggestBlow, boss, bonuses };
}
