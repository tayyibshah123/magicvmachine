// Achievements service — 40+ launch achievements across combat, exploration,
// mastery, and oddball categories. Tracks unlocked set in localStorage and
// fires a screen-corner toast on unlock.

import { AudioMgr } from '../audio.js';
import { META_UPGRADES, PLAYER_CLASSES, STATE, SYNERGIES } from '../constants.js';
import { INTEL_ENTRIES } from '../data/intel-codex.js';
import { Intel } from './intel.js';
import { Streak } from './streak.js';

const KEY_UNLOCKED = 'mvm_achievements_v1';
const HISTORY_KEY = 'mvm_achievement_history_v1';
const count = n => Number.isSafeInteger(n) && n > 0 ? n : 0;
const array = value => Array.isArray(value) ? value : [];
const progress = (current, target) => ({ current: Math.min(count(current), target), target });
function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; }
}
function loreCount() {
    const normal = new Set(array(read('mvm_lore')));
    const hidden = new Set(array(read('mvm_hidden_lore')));
    return INTEL_ENTRIES.filter(entry => entry.unlockCondition === 'breach_default'
        ? normal.has(entry.id - 1) : hidden.has(entry.id)).length;
}
function metaProgress() {
    const owned = new Set(array(read('mvm_upgrades')));
    const perks = META_UPGRADES.filter(item => item.cost > 0);
    return progress(perks.filter(item => owned.has(item.id)).length, perks.length);
}
function eligible(game) {
    return game && !game._firstLaunchSession && !game._practiceSession && !game._sharedGauntletStarted
        && !game._stagedOnboarding && game.currentState !== STATE.TUTORIAL_COMBAT
        && game.currentState !== STATE.BREAKOUT && (!game._opening || game._opening.won);
}
// The profile has one active campaign. Credit only the increase since the
// last durable checkpoint of that run. Counts and the receipt share a write.
function history() {
    const prior = read(HISTORY_KEY);
    return {
        events: count(prior?.events ?? read('mvm_ach_ctr_events_resolved')),
        synergies: count(prior?.synergies ?? read('mvm_ach_ctr_synergies_triggered')),
        ids: array(prior?.ids ?? read('mvm_ach_synergy_ids')),
        receipt: prior?.receipt
    };
}

// Achievement data — `sparks` field replaces the prior `frag` reward.
// Sparks are the only persistent currency now; fragments wipe at run
// end so awarding them on achievement unlock didn't actually reward
// the player. Amounts are deliberately small (1-15) — first-step
// achievements give 1, marquee feats give up to 15, so the total
// achievement payout for the full set is ~150 ✦ instead of the prior
// 20k+ fragments.
export const ACHIEVEMENTS = [
    // ---- Onboarding / first steps
    { id: 'FIRST_KILL',          name: 'First Blood',         desc: 'Defeat your first enemy.',           cat: 'first', sparks: 1 },
    { id: 'FIRST_BOSS',          name: 'Boss Slayer',         desc: 'Defeat your first sector boss.',     cat: 'first', sparks: 3 },
    { id: 'FIRST_RELIC',         name: 'Module Online',       desc: 'Acquire your first relic.',          cat: 'first', sparks: 1 },
    { id: 'TUTORIAL_DONE',       name: 'Boot Sequence',       desc: 'Complete the tutorial.',             cat: 'first', sparks: 1 },
    { id: 'FIRST_RUN_COMPLETE',  name: 'System Restored',     desc: 'Clear all 5 sectors in one run.',    cat: 'first', sparks: 10 },

    // ---- Combat mastery
    { id: 'BIG_HIT_50',          name: 'Heavy Strike',        desc: 'Deal 50 damage in one hit.',         cat: 'combat', sparks: 1 },
    { id: 'BIG_HIT_100',         name: 'Devastator',          desc: 'Deal 100 damage in one hit.',        cat: 'combat', sparks: 2 },
    { id: 'BIG_HIT_250',         name: 'Annihilator',         desc: 'Deal 250 damage in one hit.',        cat: 'combat', sparks: 4 },
    { id: 'PERFECT_BLOCK_5',     name: 'Bulwark',             desc: 'Fully block 5 attacks in one run.',  cat: 'combat', sparks: 2 },
    { id: 'CRIT_10',             name: 'Sharpshooter',        desc: 'Land 10 critical hits in one run.',      cat: 'combat', sparks: 2 },
    { id: 'NO_HIT_COMBAT',       name: 'Untouchable',         desc: 'Win a combat without taking damage.',cat: 'combat', sparks: 2 },
    { id: 'ONE_TURN_KILL',       name: 'Overkill',            desc: 'Beat an enemy with at least 50 max HP in one turn.', cat: 'combat', sparks: 2 },
    { id: 'TURN_30_PLUS',        name: 'Marathon',            desc: 'Survive a 30+ turn combat.',          cat: 'combat', sparks: 2 },

    // ---- Class mastery
    { id: 'CLASS_TACTICIAN',     name: 'Strategist',          desc: 'Clear sector 5 with Tactician.',     cat: 'class', sparks: 5 },
    { id: 'CLASS_ARCANIST',      name: 'Magister',            desc: 'Clear sector 5 with Arcanist.',      cat: 'class', sparks: 5 },
    { id: 'CLASS_BLOODSTALKER',  name: 'Predator',            desc: 'Clear sector 5 with Blood Stalker.', cat: 'class', sparks: 5 },
    { id: 'CLASS_ANNIHILATOR',   name: 'Demolitionist',       desc: 'Clear sector 5 with Annihilator.',   cat: 'class', sparks: 5 },
    { id: 'CLASS_SENTINEL',      name: 'Bulwark',             desc: 'Clear sector 5 with Sentinel.',      cat: 'class', sparks: 5 },
    { id: 'CLASS_SUMMONER',      name: 'Conduit',             desc: 'Clear sector 5 with Summoner.',      cat: 'class', sparks: 5 },
    { id: 'ALL_CLASSES_S5',      name: 'Six-Sided Mastery',   desc: 'Clear sector 5 with every class.',   cat: 'class', sparks: 15 },

    // ---- Ascension
    { id: 'ASC_1',               name: 'Ascending',           desc: 'Unlock Ascension 1.',                cat: 'asc', sparks: 3 },
    { id: 'ASC_5',               name: 'Half-Climbed',        desc: 'Unlock Ascension 5.',                cat: 'asc', sparks: 6 },
    { id: 'ASC_10',              name: 'Apex',                desc: 'Clear the run on Ascension 10.',     cat: 'asc', sparks: 15 },

    // ---- Exploration
    { id: 'VISIT_SHOP_5',        name: 'Power Shopper',       desc: 'Buy 5 shop items in a single run.',  cat: 'expl', sparks: 2 },
    { id: 'VISIT_REST_3',        name: 'Well Rested',         desc: 'Use 3 rest sites in a single run.',  cat: 'expl', sparks: 1 },
    { id: 'EVENT_10',            name: 'Storyteller',         desc: 'Resolve 10 events across runs.',     cat: 'expl', sparks: 2 },
    { id: 'INTEL_10',            name: 'Decoded',             desc: 'Decrypt 10 lore entries.',           cat: 'expl', sparks: 2 },
    { id: 'INTEL_ALL',           name: 'Loremaster',          desc: 'Decrypt every lore entry.',          cat: 'expl', sparks: 8 },

    // ---- Relic / build
    { id: 'RELIC_10',            name: 'Stockpiler',          desc: 'Have 10+ relics at once.',           cat: 'build', sparks: 2 },
    { id: 'SYNERGY_FIRST',       name: 'Pattern Match',       desc: 'Trigger your first synergy.',        cat: 'build', sparks: 2 },
    { id: 'SYNERGY_ALL',         name: 'Tactician of Tactics',desc: 'Trigger every synergy at least once.', cat: 'build', sparks: 8 },
    { id: 'CORRUPTED_3',         name: 'Risk Tolerance',      desc: 'Hold 3 corrupted relics at once.',   cat: 'build', sparks: 3 },
    { id: 'NO_RELIC_BOSS',       name: 'Naked Power',         desc: 'Defeat a boss with 0 relics.',       cat: 'build', sparks: 4 },

    // ---- Challenge / retention (legacy DAILY_* IDs kept for save compat)
    { id: 'DAILY_FINISH',        name: 'Punch Card',          desc: 'Complete a Challenge Run.',          cat: 'daily', sparks: 1 },
    { id: 'DAILY_7',             name: 'Devoted',              desc: 'Complete 7 Challenge Runs.',         cat: 'daily', sparks: 4 },
    { id: 'DAILY_30',            name: 'Always Online',       desc: 'Complete 30 Challenge Runs.',        cat: 'daily', sparks: 12 },
    { id: 'STREAK_3',            name: 'On a Roll',           desc: 'Login streak of 3 days.',            cat: 'daily', sparks: 1 },
    { id: 'STREAK_7',            name: 'Habitual',            desc: 'Login streak of 7 days.',            cat: 'daily', sparks: 2 },
    { id: 'STREAK_30',           name: 'Devotee',             desc: 'Login streak of 30 days.',           cat: 'daily', sparks: 8 },

    // ---- Oddball
    { id: 'NO_REROLL_BOSS',      name: 'Pure Roll',           desc: 'Defeat a boss without rerolling.',    cat: 'odd', sparks: 4 },
    { id: 'FULL_HP_BOSS',        name: 'Pristine',            desc: 'Defeat a boss at full HP.',          cat: 'odd', sparks: 4 },
    { id: 'FRAGMENTS_10K',       name: 'Hoarder',             desc: 'Bank 10,000 fragments in one run.',  cat: 'odd', sparks: 4 },
    { id: 'GAMEOVER_FIRST',      name: 'Walked the Plank',    desc: 'Lose your first run.',               cat: 'odd', sparks: 1 },
    { id: 'METAGAMER',           name: 'Meta-Gamer',          desc: 'Buy every meta upgrade.',            cat: 'odd', sparks: 8 },

    // ---- Build archetypes (§4.2 expansion)
    { id: 'BUILD_PURE_MINION',   name: 'Swarm Lord',          desc: 'Win a combat with only minion damage.',     cat: 'build', sparks: 3 },
    { id: 'BUILD_NO_ATTACK',     name: 'Pacifist Path',       desc: 'Clear a sector without using an ATTACK die.', cat: 'build', sparks: 4 },
    { id: 'BUILD_NO_REROLL_RUN', name: 'Fate Accepted',       desc: 'Finish a run without rerolling.',            cat: 'build', sparks: 8 },
    { id: 'BUILD_SHIELD_1K',     name: 'Unbreakable',         desc: 'Gain 1000 total shield in a run.',          cat: 'build', sparks: 3 },
    { id: 'BUILD_COMBO_ALL',     name: 'Combo Curator',       desc: 'Roll the 7 shared hand combos and your class combo in one run. Bleed combos are optional.', cat: 'build', sparks: 4 },

    // ---- Sector / exploration
    { id: 'CLEAR_SECTOR_1',      name: 'Gatekeeper Down',     desc: 'Clear sector 1.',                    cat: 'expl', sparks: 1 },
    { id: 'CLEAR_SECTOR_2',      name: 'Void Escape',         desc: 'Clear sector 2.',                    cat: 'expl', sparks: 2 },
    { id: 'CLEAR_SECTOR_3',      name: 'Forge Ascended',      desc: 'Clear sector 3.',                    cat: 'expl', sparks: 2 },
    { id: 'CLEAR_SECTOR_4',      name: 'Hive Silenced',       desc: 'Clear sector 4.',                    cat: 'expl', sparks: 3 },
    { id: 'NO_SHOP_RUN',         name: 'Frugal Explorer',     desc: 'Finish a run without visiting a shop.', cat: 'expl', sparks: 4 },

    // ---- Feats (hidden / challenge)
    { id: 'FEAT_1HP_BOSS',       name: 'Edge of Oblivion',    desc: 'Defeat a boss while at 1 HP.',       cat: 'feat', sparks: 8 },
    { id: 'FEAT_SPEEDRUN',       name: 'Blink and Miss',      desc: 'Finish a run in under 15 minutes.',  cat: 'feat', sparks: 6, hidden: true },
    { id: 'FEAT_NO_DAMAGE_S1',   name: 'Ghost Run',           desc: 'Clear sector 1 without taking damage.', cat: 'feat', sparks: 5, hidden: true },
    { id: 'FEAT_SKIP_ALL_REWARDS', name: 'Hardcore Minimalist', desc: 'Take only instant combat rewards before beating a sector boss.', cat: 'feat', sparks: 4, hidden: true },
    { id: 'FEAT_COMBO_CATASTROPHE', name: 'Catastrophic',     desc: 'Land a single 200+ damage hit.',     cat: 'feat', sparks: 5 },
    { id: 'FEAT_FULL_HOUSE',     name: 'Full House',          desc: 'Roll 5 of the same die in one hand.', cat: 'feat', sparks: 5 },

    // ---- Relic / craft
    { id: 'RELIC_LEGENDARY',     name: 'Legendary Pull',      desc: 'Acquire a legendary relic.',         cat: 'build', sparks: 3 },
    { id: 'SYNERGY_5',           name: 'Synergy Savant',      desc: 'Trigger 5 synergies total.',         cat: 'build', sparks: 4 },

    // ---- Kill-count tiers (Intel ledger, §5 follow-up)
    { id: 'KILLS_50',            name: 'Veteran',             desc: 'Defeat 50 enemies total.',           cat: 'combat', sparks: 2 },
    { id: 'KILLS_250',           name: 'Exterminator',        desc: 'Defeat 250 enemies total.',          cat: 'combat', sparks: 6 },
    { id: 'KILLS_1000',          name: 'Legend',              desc: 'Defeat 1000 enemies total.',         cat: 'combat', sparks: 15 },

    // ---- Per-boss specialist (3 kills of the same boss)
    { id: 'SPEC_PANOPTICON',     name: 'Panopticon Specialist',desc: 'Defeat THE PANOPTICON 3 times.',    cat: 'class', sparks: 4 },
    { id: 'SPEC_NULL_POINTER',   name: 'Void Specialist',     desc: 'Defeat NULL_POINTER 3 times.',       cat: 'class', sparks: 4 },
    { id: 'SPEC_COMPILER',       name: 'Forge Specialist',    desc: 'Defeat THE COMPILER 3 times.',       cat: 'class', sparks: 4 },
    { id: 'SPEC_HIVE',           name: 'Hive Specialist',     desc: 'Defeat HIVE PROTOCOL 3 times.',      cat: 'class', sparks: 4 },
    { id: 'SPEC_TESSERACT',      name: 'Source Specialist',   desc: 'Defeat TESSERACT PRIME 3 times.',    cat: 'class', sparks: 5 },
    { id: 'SPEC_ARCHIVIST',      name: 'Archive Specialist',  desc: 'Defeat THE ARCHIVIST 3 times.',      cat: 'class', sparks: 6 }
];

let activeToast;

function _showToast(award, paid) {
    let host = document.getElementById('achievement-toast');
    if (!host) {
        host = document.createElement('div');
        host.id = 'achievement-toast';
        host.className = 'achievement-toast hidden';
        // Anchor to the game container so the toast stays inside the
        // 432px mobile-shaped canvas. Appending to document.body made the
        // toast fly in from the viewport's top-right edge, which lands
        // off-canvas on tablets/desktops where the game container is
        // narrower than the window.
        const parent = document.getElementById('game-container') || document.body;
        parent.appendChild(host);
    }
    // One victory can earn several awards. Leave the next decision unobstructed.
    const fresh = activeToast?.host !== host;
    if (fresh) {
        activeToast = { host, count: 0, sparks: 0 };
        host.setAttribute('role', 'status');
        host.innerHTML = '<div class="ach-toast-line"></div><div class="ach-toast-name"></div><div class="ach-toast-desc"></div>';
        host.classList.remove('hidden');
        const batch = activeToast;
        if (!window.Game?._winCombatRunning) {
            try { AudioMgr.playSound('upgrade'); } catch (_) {}
        }
        requestAnimationFrame(() => {
            if (batch === activeToast) host.classList.add('active');
        });
        setTimeout(() => {
            if (batch !== activeToast) return;
            activeToast = null;
            host.classList.remove('active');
            setTimeout(() => {
                if (activeToast?.host !== host) host.classList.add('hidden');
            }, 350);
        }, 2400);
    }
    const count = ++activeToast.count;
    const sparks = activeToast.sparks += paid;
    host.querySelector('.ach-toast-line').textContent =
        count + (count === 1 ? ' ACHIEVEMENT' : ' ACHIEVEMENTS') + '  +' + sparks + (sparks === 1 ? ' SPARK' : ' SPARKS');
    host.querySelector('.ach-toast-name').textContent = award.name;
    host.querySelector('.ach-toast-desc').textContent = count === 1 ? award.desc : 'View all in Achievements.';
}

export const Achievements = {
    catalog: ACHIEVEMENTS,

    getUnlocked() {
        try {
            const queued = globalThis.window?.Game?._pendingWalletValue?.('achievements_v1');
            return array(JSON.parse(queued ?? localStorage.getItem(KEY_UNLOCKED) ?? '[]'))
                .filter(id => typeof id === 'string');
        }
        catch { return []; }
    },

    isUnlocked(id) {
        return this.getUnlocked().includes(id);
    },

    unlock(id) {
        const game = globalThis.window?.Game;
        if (game?._firstLaunchSession || game?._practiceSession || game?._sharedGauntletStarted) return false;
        if (this.isUnlocked(id)) return false;
        const ach = ACHIEVEMENTS.find(a => a.id === id);
        if (!ach) return false;
        const list = this.getUnlocked();
        list.push(id);
        // Store the achievement and its payment together where supported.
        const wallet = typeof window !== 'undefined' && window.Game?._commitWallet;
        if (!wallet) {
            try { localStorage.setItem(KEY_UNLOCKED, JSON.stringify(list)); } catch (_) {}
        }
        // Achievements pay SPARKS only now — fragments wipe at run end so
        // awarding them here did nothing. The amount is the per-entry
        // `sparks` field (1-15), small numbers scaled to the achievement
        // difficulty. Silent grant so the achievement toast carries the
        // moment instead of stacking a floater on top.
        let paid = ach.sparks || 1;
        if (typeof window !== 'undefined' && window.Game && window.Game.grantSparks) {
            try {
                paid = window.Game.grantSparks(paid, 'achievement_' + id, {
                    silent: true, ...(wallet ? { wallet: { achievements_v1: JSON.stringify(list) } } : {})
                }) ?? paid;
            } catch (_) {}
        }
        _showToast(ach, paid);
        return true;
    },

    checkCampaignProgress(game) {
        const stats = game?.runStats;
        if (!stats || !eligible(game) || !game._loadedCampaign || game._saveProblem) return;
        const events = count(stats.eventsResolved);
        const names = new Set(array(stats.synergies));
        const ids = SYNERGIES.filter(s => names.has(s.name)).map(s => s.id);
        if (game.runStartedAt && (events || ids.length)) {
            const ledger = history();
            const previous = ledger.receipt?.run === game.runStartedAt ? ledger.receipt : {};
            const newEvents = Math.max(0, events - count(previous.events));
            const newSynergies = Math.max(0, ids.length - count(previous.synergies));
            if (newEvents || newSynergies) {
                ledger.events += newEvents;
                ledger.synergies += newSynergies;
                ledger.ids = [...new Set([...ledger.ids, ...ids])];
                ledger.receipt = { run: game.runStartedAt,
                    events: count(previous.events) + newEvents, synergies: count(previous.synergies) + newSynergies };
                try { localStorage.setItem(HISTORY_KEY, JSON.stringify(ledger)); }
                catch (_) {
                    game._saveFailure(() => {
                        if (!game._ownsCampaign()) return false;
                        this.checkCampaignProgress(game);
                        return !game._saveProblem;
                    });
                    return;
                }
            }
            if (ledger.events >= 10) this.unlock('EVENT_10');
            if (ledger.synergies) this.unlock('SYNERGY_FIRST');
            if (ledger.synergies >= 5) this.unlock('SYNERGY_5');
            if (SYNERGIES.every(s => ledger.ids.includes(s.id))) this.unlock('SYNERGY_ALL');
        }
        if (stats.collectedLegendary) this.unlock('RELIC_LEGENDARY');
        // Reward announcements wait for the native write. Include inventory
        // milestones in that same revision, and reconcile interrupted older
        // claims on load. unlock() also guards against a second announcement.
        const relics = array(game.player?.relics);
        if (relics.length) this.unlock('FIRST_RELIC');
        if (relics.length >= 10) this.unlock('RELIC_10');
        if (relics.filter(item => item?.rarity === 'corrupted').length >= 3) this.unlock('CORRUPTED_3');
        if (count(stats.shopPurchases) >= 5) this.unlock('VISIT_SHOP_5');
        if (count(stats.restVisits) >= 3) this.unlock('VISIT_REST_3');
        if (game.techFragments >= 10000) this.unlock('FRAGMENTS_10K');
    },

    checkFrugalRun(game) {
        if (eligible(game) && !game.challengeMode && !game.archiveMode && !game._endlessActive
            && !game.customRunModifiers?.size && game.runStartedAt && game.runStats?.visitedShop === false
            && !game.runStats.shopPurchases) this.unlock('NO_SHOP_RUN');
    },

    checkIntel(game) {
        if (!eligible(game)) return;
        const files = loreCount();
        if (files >= 10) this.unlock('INTEL_10');
        if (files === INTEL_ENTRIES.length) this.unlock('INTEL_ALL');
    },

    checkMeta(game) {
        if (!eligible(game)) return;
        const { current, target } = metaProgress();
        if (target && current === target) this.unlock('METAGAMER');
    },

    // Keep old counter values where they were the only source, without
    // adding them on top of data already present in a newer ledger.
    getCounter(key) {
        if (key === 'events_resolved') return history().events;
        if (key === 'synergies_triggered') return history().synergies;
        return count(read('mvm_ach_ctr_' + key));
    },

    getProgress(id) {
        const target = Number(id.split('_').at(-1));
        switch (id) {
            case 'KILLS_50': case 'KILLS_250': case 'KILLS_1000':
                return progress(Math.max(count(Intel.total()), this.getCounter('kills')), target);
            case 'SPEC_PANOPTICON': case 'SPEC_NULL_POINTER': case 'SPEC_COMPILER':
            case 'SPEC_HIVE': case 'SPEC_TESSERACT': case 'SPEC_ARCHIVIST': {
                const name = { SPEC_PANOPTICON: 'THE PANOPTICON', SPEC_NULL_POINTER: 'NULL_POINTER',
                    SPEC_COMPILER: 'THE COMPILER', SPEC_HIVE: 'HIVE PROTOCOL',
                    SPEC_TESSERACT: 'TESSERACT PRIME', SPEC_ARCHIVIST: 'THE ARCHIVIST' }[id];
                const before = this.getCounter('boss_' + id.slice(5).toLowerCase());
                return progress(Math.max(before, count(Intel.kills(name))), 3);
            }
            case 'DAILY_FINISH': case 'DAILY_7': case 'DAILY_30':
                return progress(array(read('mvm_challenge_history')).length, target || 1);
            case 'STREAK_3': case 'STREAK_7': case 'STREAK_30':
                return progress(read('mvm_streak_count') == null ? read('mvm_login_streak') : Streak.current(), target);
            case 'ALL_CLASSES_S5': {
                const wins = new Set(this.getUnlocked());
                return progress(PLAYER_CLASSES.filter(cls => wins.has('CLASS_' + cls.id.toUpperCase())).length, PLAYER_CLASSES.length);
            }
            case 'INTEL_10': case 'INTEL_ALL':
                return progress(Math.max(loreCount(), count(read('mvm_intel_decrypted'))), id === 'INTEL_10' ? 10 : INTEL_ENTRIES.length);
            case 'METAGAMER': return metaProgress();
            case 'EVENT_10': return progress(history().events, 10);
            case 'SYNERGY_5': return progress(history().synergies, 5);
            case 'SYNERGY_ALL': {
                const { ids } = history();
                return progress(SYNERGIES.filter(s => ids.includes(s.id)).length, SYNERGIES.length);
            }
            default: return null;
        }
    }
};

// Expose globally so non-module event hooks can fire unlocks safely.
if (typeof window !== 'undefined') window.Achievements = Achievements;
