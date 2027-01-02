import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Achievements } from '../services/achievements.js';
import { META_UPGRADES, SPARKS_UPGRADES } from '../constants.js';
import { warmSession, abandonSession } from './helpers/session-fixture.js';

let session;
beforeEach(async () => {
    localStorage.clear();
    vi.useFakeTimers();
    session = await warmSession();
    const { Game, STATE } = session;
    vi.stubGlobal('Game', Game);
    Object.assign(Game, { currentState: STATE.MAP, runStartedAt: 101, sparks: 0, sparksLifetime: 0,
        runStats: { visitedShop: false }, _pendingWallet: [], _firstLaunchSession: false, _practiceSession: false });
    Game.map.currentIdx = 'start';
});
afterEach(() => {
    abandonSession(session);
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
});

describe('checkpoint-backed milestones', () => {
    it.each(['false', '{}', 'null', '[null, 5]'])('recovers a damaged achievement list %s before settling a win', async raw => {
        const { Game } = session;
        Game.visitNode(Game.map.nodes[1]);
        localStorage.setItem('mvm_achievements_v1', raw);
        Game.runStats.kills = 1;
        Game.enemy.currentHp = 0;
        const win = Game.winCombat();
        await vi.advanceTimersByTimeAsync(1300);
        await win;
        expect(Game.pendingReward?.status).toBe('offered');
        expect(Achievements.getUnlocked()).toContain('FIRST_KILL');
        expect(Achievements.getUnlocked().every(id => typeof id === 'string')).toBe(true);
    });

    it('shows exactly the catch-up Sparks credited to returning players', () => {
        const { Game } = session;
        Game.sparks = Game.sparksLifetime = 1;
        localStorage.setItem('mvm_sparks', '1');
        localStorage.setItem('mvm_sparks_lifetime', '1');
        localStorage.setItem('mvm_sparks_last_grant_ts', String(Date.now() - 5 * 86400000));
        Achievements.unlock('FIRST_BOSS');
        expect(Game.sparks).toBe(6);
        expect(document.querySelector('.ach-toast-line').textContent).toContain('+5 SPARKS');
    });

    it('only counts purchased shop items, even when the player taps a stale card', () => {
        const { Game } = session;
        Game.map.nodes[1].type = 'shop';
        Game.techFragments = 1000;
        Game.runStats.shopPurchases = 4;
        Game.visitNode(Game.map.nodes[1]);
        Game.renderShop();
        expect(Game.runStats.visitedShop).toBe(true);
        const card = document.querySelector('#shop-grid .shop-item:enabled');
        expect(Achievements.isUnlocked('VISIT_SHOP_5')).toBe(false);
        card.click();
        card.click();
        expect(Game.runStats.shopPurchases).toBe(4);
        const confirm = document.querySelector('#shop-purchase-confirm');
        confirm.click();
        confirm.click();
        card.click();
        expect(JSON.parse(Game._readSaveRaw()).runStats.shopPurchases).toBe(5);
        expect(Achievements.isUnlocked('VISIT_SHOP_5')).toBe(true);
        Game.leaveShop();
        Achievements.checkFrugalRun(Game);
        expect(Achievements.isUnlocked('NO_SHOP_RUN')).toBe(false);
    });

    it('requires a tracked campaign with no shop visits', () => {
        const { Game } = session;
        Game.challengeMode = true;
        Achievements.checkFrugalRun(Game);
        Game.challengeMode = false;
        delete Game.runStats.visitedShop;
        Achievements.checkFrugalRun(Game);
        expect(Achievements.isUnlocked('NO_SHOP_RUN')).toBe(false);
        Game.runStats.visitedShop = false;
        Achievements.checkFrugalRun(Game);
        Achievements.checkFrugalRun(Game);
        expect(Game.sparks).toBe(4);
    });

    it('counts a rest once after it is used and tracks a banked fragment milestone', () => {
        const { Game } = session;
        Object.assign(Game.map.nodes[1], { type: 'rest', restKind: 'split' });
        Game.runStats.restVisits = 2;
        Game.techFragments = 9960;
        Game.visitNode(Game.map.nodes[1]);
        expect(Achievements.getUnlocked()).toEqual([]);
        Game.handleRest('split', 2);
        Game.handleRest('split', 2);
        Game.completeCurrentNode();
        expect(Game.runStats.restVisits).toBe(3);
        expect(Achievements.getUnlocked().sort()).toEqual(['FRAGMENTS_10K', 'VISIT_REST_3']);
        expect(Game.sparks).toBe(5);
    });

    it('credits successful events only once across retries, reloads and later runs', () => {
        const { Game } = session;
        localStorage.setItem('mvm_ach_ctr_events_resolved', '8');
        Game.map.nodes[1].type = 'event';
        Game.map.currentIdx = 'fight';
        const set = Storage.prototype.setItem;
        const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
            if (key === 'mvm_achievement_history_v1') throw new DOMException('Full', 'QuotaExceededError');
            return set.call(this, key, value);
        });
        Game.completeCurrentNode();
        expect(Game._saveProblem).toBeTruthy();
        expect(Achievements.getProgress('EVENT_10').current).toBe(8);
        blocked.mockRestore();
        expect(Game._retrySave()).toBe(true);
        expect(Game.loadGame()).toBe(true);
        Game.completeCurrentNode();
        expect(Achievements.getProgress('EVENT_10').current).toBe(9);
        Game.runStartedAt++;
        Game.saveGame();
        Game.saveGame();
        expect(Achievements.getProgress('EVENT_10')).toEqual({ current: 10, target: 10 });
        expect(Game.sparks).toBe(2);
    });

    it('does not grant for a stale tab, training or an uncommitted rematch', () => {
        const { Game } = session;
        Game.runStats = { eventsResolved: 10, shopPurchases: 5, restVisits: 3 };
        Game._opening = { won: false, pending: false, interrupted: false, losses: 1 };
        Game.saveGame();
        Game._opening = null;
        Game._practiceSession = true;
        Game.saveGame();
        Game._practiceSession = false;
        Game._loadedCampaign = 'stale';
        expect(Game.saveGame()).toBe(false);
        expect(Achievements.getProgress('EVENT_10').current).toBe(0);
        expect(Achievements.getUnlocked()).toEqual([]);
    });
});

describe('profile milestones', () => {
    it('counts the paid meta catalogue by distinct ID, including disabled perks', () => {
        const { Game } = session;
        const ids = META_UPGRADES.filter(item => item.cost > 0).map(item => item.id);
        const before = [...ids.slice(1), ids[1], 's_archive', 's_glitch_overlay', ...SPARKS_UPGRADES.map(item => item.id)];
        Game.metaUpgrades = before;
        Game.metaToggledOff.add(ids[1]);
        Game.sparks = 5;
        localStorage.setItem('mvm_upgrades', JSON.stringify(before));
        localStorage.setItem('mvm_sparks', '5');
        Achievements.checkMeta(Game);
        expect(Achievements.getProgress('METAGAMER').current).toBe(ids.length - 1);
        expect(Achievements.isUnlocked('METAGAMER')).toBe(false);
        expect(Game.spendSparks(5, 'meta_m_life', { upgrades: JSON.stringify([...before, ids[0]]) })).toBe(true);
        Achievements.checkMeta(Game);
        expect(Game.sparks).toBe(8);
        expect(Achievements.isUnlocked('METAGAMER')).toBe(true);
    });

    it('requires every distinct normal and hidden file', () => {
        const { Game } = session;
        Game.unlockedLore = Array.from({ length: 33 }, (_, i) => i);
        localStorage.setItem('mvm_hidden_lore', '[34,35,36,37,38,39,39,41]');
        localStorage.setItem('mvm_lore', JSON.stringify(Game.unlockedLore));
        Game._loadIntelProfile();
        Achievements.checkIntel(Game);
        expect(Achievements.getProgress('INTEL_ALL')).toEqual({ current: 39, target: 40 });
        expect(Achievements.getUnlocked()).toEqual(['INTEL_10']);
        expect(Game.unlockedHiddenLore).toEqual([34,35,36,37,38,39]);
        Game._unlockHiddenLore(40);
        expect(Achievements.isUnlocked('INTEL_ALL')).toBe(true);
        expect(Game.sparks).toBe(10);
    });

    it('reads real Intel, streak and class records alongside legacy counters', () => {
        localStorage.setItem('mvm_intel_kills_v1', '{"THE PANOPTICON":{"count":2},"Sentry Drone":14}');
        localStorage.setItem('mvm_ach_ctr_boss_hive', '1');
        localStorage.setItem('mvm_achievements_v1', '["CLASS_SENTINEL","CLASS_SENTINEL","CLASS_ARCANIST"]');
        localStorage.setItem('mvm_streak_count', '5');
        expect(Achievements.getProgress('SPEC_PANOPTICON').current).toBe(2);
        expect(Achievements.getProgress('SPEC_HIVE').current).toBe(1);
        expect(Achievements.getProgress('KILLS_50').current).toBe(16);
        expect(Achievements.getProgress('ALL_CLASSES_S5')).toEqual({ current: 2, target: 6 });
        expect(Achievements.getProgress('STREAK_7').current).toBe(5);
    });
});

describe('optional campaign objective', () => {
    it('keeps first-run instructions, excludes locked objectives and never draws from gameplay randomness', async () => {
        const { chooseObjective } = await import('../services/featured-objective.js');
        const { Progress } = await import('../services/class-progress.js');
        const { Game } = session;
        const roll = vi.spyOn(Math,'random');
        const shared = vi.spyOn(Progress,'shared').mockReturnValue(false);
        expect(chooseObjective(Game,true)).toBeNull();
        const available = new Set();
        for (let run=1;run<16;run++) {
            Game.runStartedAt = run;
            available.add(chooseObjective(Game,false));
        }
        expect(available).toEqual(new Set(['PERFECT_BLOCK_5','NO_HIT_COMBAT','BIG_HIT_50']));
        expect(roll).not.toHaveBeenCalled();
        shared.mockRestore();
        roll.mockRestore();
    });
    it('celebrates a real achievement on its saved offer and pays exactly once', async () => {
        const { objectiveStatus, celebrateObjective, goalName } = await import('../services/featured-objective.js');
        const { Game } = session;
        Game.runStats.featuredObjective = 'PERFECT_BLOCK_5';
        Game.runStats.perfectBlocks = 4;
        expect(objectiveStatus(Game.runStats).text).toContain('4/5');
        const offer = {};
        celebrateObjective(Game.runStats,offer);
        expect(offer.featured).toBeUndefined();
        Game.runStats.perfectBlocks++;
        expect(Achievements.unlock('PERFECT_BLOCK_5')).toBe(true);
        const paid = Game.sparks;
        expect(paid).toBe(2);
        celebrateObjective(Game.runStats,offer);
        expect(goalName(offer.featured)).toBe('Bulwark');
        const next = {};
        celebrateObjective(JSON.parse(JSON.stringify(Game.runStats)),next);
        expect(next.featured).toBeUndefined();
        expect(Game.sparks).toBe(paid);
    });
});
