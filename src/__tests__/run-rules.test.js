import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abandonSession, freshSession, warmSession } from './helpers/session-fixture.js';
import { V2_SAVE } from './helpers/save-fixtures.js';
import { Ascension } from '../services/ascension.js';
import { Assist } from '../services/assist.js';
import * as rolls from '../services/gauntlet-preset.js';
import { SaveSync } from '../services/save-sync.js';

let sessions = [];
beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
});
afterEach(() => {
    for (const session of sessions) abandonSession(session);
    sessions = [];
    vi.clearAllTimers(); vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear();
});
async function game(level = 12, { difficulty = 'ascendant', corruption = 0 } = {}) {
    const context = await warmSession();
    sessions.push(context);
    Ascension.setUnlocked(20);
    Ascension.setSelected(level);
    localStorage.setItem('mvm_difficulty', difficulty);
    context.Game.corruptionLevel = corruption;
    context.Game.saveGame();
    return context;
}
async function cold(active) {
    abandonSession(active);
    const fresh = await freshSession(active);
    sessions.push(fresh);
    fresh.Game.corruptionLevel = 9;
    fresh.Game.loadGame();
    return fresh;
}

// Cold-load cases reimport the complete game dependency graph. Leave room
// for that work when the browser campaign checks run on the same machine.
const coldLoadTimeout = 15000;

describe('a run owns its selected rules', () => {
    it('keeps Data Cache and Double Edge pickups exclusive to a new run, even after browsing every class', async () => {
        const { Game, Player, PLAYER_CLASSES } = await game(0, { difficulty: 'operator' });
        Game.metaUpgrades = ['m_relic', 'm_thorn'];
        const roll = vi.spyOn(rolls, 'gameplayRandom').mockReturnValue(.23);
        const pickup = vi.spyOn(Player.prototype, 'addRelic');
        for (const config of PLAYER_CLASSES) {
            const preview = Player.preview(config);
            expect(preview).toBeInstanceOf(Player);
            expect(preview).toMatchObject({ classId: config.id, classColor: config.color, minions: [], relics: [] });
            new Player(config, false, { restoring: true });
        }
        expect(roll).not.toHaveBeenCalled();
        expect(pickup).not.toHaveBeenCalled();
        const fresh = new Player(PLAYER_CLASSES[0], true);
        expect(roll).toHaveBeenCalled();
        expect(fresh.relics).toHaveLength(2);
        expect(fresh.hasRelic('spike_armor')).toBeTruthy();
    });

    it('uses run difficulty and assistance settings for both boss losses and the next encounter', async () => {
        const { Game } = await game(0, { difficulty: 'operator' });
        for (const [key, value] of Object.entries({
            assistDisabled: true, challengeMode: true, archiveMode: true, _endlessActive: true,
            _practiceSession: true, _firstLaunchSession: true, isDailyRun: true, customRunModifiers: new Set(['night'])
        })) {
            const before = Game[key];
            Game[key] = value;
            expect(Assist.eligible(Game), key).toBe(false);
            Game[key] = before;
        }
        Ascension.setSelected(10);
        expect(Assist.eligible(Game)).toBe(true);
        Assist.recordLoss(1);
        Assist.recordLoss(1);
        expect(Assist.activeFor(Game)).toBe(false);
        Assist.recordLoss(1);
        expect(Assist.activeFor(Game)).toBe(true);
        expect(Assist.activeFor(Game, 2)).toBe(false);
        expect(document.getElementById('assist-toast')).toBeNull();
        Game.assistDisabled = true;
        expect(Assist.activeFor(Game)).toBe(false);
        Game.assistDisabled = false;
        const entered = Game.startCombat('boss');
        await vi.advanceTimersByTimeAsync(3300);
        await entered;
        expect(Game.enemy.assistActive).toBe(true);
        expect(Game.enemy.maxHp).toBe(270);
        Assist.recordWin(1);
        expect(Assist.hpMultiplier(1, 0)).toBe(1);
    });

    it('cannot activate or advertise a reduction on Ascension or when persistence fails', async () => {
        const { Game } = await game(5);
        Ascension.setSelected(0);
        expect(Assist.eligible(Game)).toBe(false);
        localStorage.setItem('mvm_assist_losses_sector1', '2');
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage full'); });
        Assist.recordLoss(1);
        expect(Assist.activeFor(Game)).toBe(false);
        expect(Assist.hpMultiplier(1, 0)).toBe(1);
    });

    it('captures real class selection, including its one A19 disabled meta upgrade', async () => {
        const { Game, PLAYER_CLASSES, STATE } = await game(19);
        Game._clearSave();
        Game.metaUpgrades = ['m_life', 'm_mana'];
        localStorage.setItem('mvm_first_run_done', '1');
        Game.currentState = STATE.CHAR_SELECT;
        vi.spyOn(Math, 'random').mockReturnValue(0);
        Game.selectClass(PLAYER_CLASSES[0]);
        expect(Game._runRules).toMatchObject({ ascension: 19, difficulty: 'ascendant', newcomer: false, origin: 'selected' });
        expect(Game._runRules.disabledMeta).toEqual(['m_life']);
        const disabled = [...Game._disabledMetaThisRun];
        Ascension.setSelected(0);
        localStorage.setItem('mvm_difficulty', 'initiate');
        Game.loadGame();
        expect([...Game._disabledMetaThisRun]).toEqual(disabled);
        expect(Game._getRunAscension()).toBe(19);
        expect(Game._isNewcomer()).toBe(false);
        expect(Game._getDifficultyTier()).toBe('initiate');
    }, coldLoadTimeout);

    it('cold-resumes actual enemy stats, shop prices and effect costs after next-run preferences change', async () => {
        const active = await game(12, { corruption: 2 });
        const { Game } = active;
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        Game.generateShop();
        const prices = Game.shopInventory.map(item => ({ id: item.id || item.key, cost: item.cost }));
        const saved = JSON.parse(Game._readSaveRaw());
        expect(saved.runRules).toMatchObject({ ascension: 12, corruption: 2, difficulty: 'ascendant' });
        Ascension.setSelected(0);
        localStorage.setItem('mvm_difficulty', 'initiate');
        const fresh = await cold(active);
        const effects = Ascension.activeEffects(12);
        expect(fresh.Game._ascEffects).toEqual(effects);
        expect(fresh.Game._getRunCorruption()).toBe(2);
        expect(fresh.Game._isNewcomer()).toBe(false);
        fresh.Game.generateShop();
        expect(fresh.Game.shopInventory.map(item => ({ id: item.id || item.key, cost: item.cost }))).toEqual(prices);
        const entered = fresh.Game.startCombat('boss');
        await vi.advanceTimersByTimeAsync(3300);
        await entered;
        expect(fresh.Game.enemy.maxHp).toBe(Math.floor(300 * effects.enemyHpMult * 1.4 * effects.bossHpMult));
        expect(fresh.Game.enemy.baseDmg).toBe(Math.floor(20 * effects.enemyDmgMult));
        expect(fresh.Game._ascEffects.relicHpCost).toBe(8);
        expect(fresh.Game._ascEffects.sectorCrossDamage).toBe(12);
    }, coldLoadTimeout);

    it('retains the actual first-run assist after later class attempts and a different next difficulty', async () => {
        const active = await game(0, { difficulty: 'operator' });
        active.Game._clearSave();
        localStorage.setItem('mvm_first_run_done', '1');
        active.Game.selectClass(active.PLAYER_CLASSES[0]);
        expect(active.Game._isNewcomer()).toBe(true);
        localStorage.setItem('mvm_runs_started', '99');
        localStorage.setItem('mvm_difficulty', 'ascendant');
        const fresh = await cold(active);
        expect(fresh.Game._isNewcomer()).toBe(true);
        const before = fresh.Game.player.currentHp;
        fresh.Game.player.takeDamage(10);
        expect(fresh.Game.player.currentHp).toBe(before - 8);
    }, coldLoadTimeout);

    it('uses the saved Ascension for a real event payout rather than the next-run selection', async () => {
        const active = await game(12);
        Ascension.setSelected(0);
        const { Game, EVENTS_DB } = await cold(active);
        const pool = EVENTS_DB.filter(event => !event.condition || event.condition(Game));
        const index = pool.findIndex(event => event.title === 'ABANDONED CACHE');
        vi.spyOn(Math, 'random').mockReturnValue((index + 0.1) / pool.length);
        Game.startEvent();
        const option = [...document.querySelectorAll('.event-option-card')].find(button =>
            button.querySelector('.event-option-headline')?.textContent === 'Open');
        expect(option).toBeTruthy();
        const before = Game.techFragments;
        option.onclick();
        expect(Game.techFragments - before).toBe(40);
    }, coldLoadTimeout);

    it('keeps Conservation Law active in the actual Rest healing caller immediately after cold load', async () => {
        const active = await game(14);
        active.Game.player.maxHp = 100;
        active.Game.player.currentHp = 80;
        active.Game.saveGame();
        Ascension.setSelected(0);
        const { Game } = await cold(active);
        const rest = Game.map.nodes.find(node => node.id === Game.map.currentIdx);
        rest.type = 'rest';
        rest.restKind = 'shrine';
        rest.status = 'available';
        Game.visitNode(rest);
        Game.handleRest('sleep');
        expect(Game.player.currentHp).toBe(100);
        expect(Game.player.hasEffect('bleed')).toBeTruthy();
    }, coldLoadTimeout);

    it('keeps the saved sector-crossing tax in the actual reward choice and sector transition', async () => {
        const active = await game(12);
        active.Game.player.maxHp = 100;
        active.Game.player.currentHp = 90;
        active.Game._rewardContext = { encounterType: 'boss', killName: 'THE PANOPTICON' };
        // Select Nano-Shield through the real draw. HP boosts and dodges
        // would change the health delta this test uses to verify both taxes.
        vi.spyOn(Math, 'random').mockReturnValue(0);
        active.Game.generateRewards({ prepareOnly: true });
        active.Game.saveGame();
        Ascension.setSelected(0);
        const { Game } = await cold(active);
        expect(Game.pendingReward.sectorCrossDamage).toBe(12);
        expect(Game.pendingReward.relicHpCost).toBe(8);
        vi.spyOn(Game, 'flyRewardToStrip').mockImplementation(() => {});
        vi.spyOn(Game, 'playSectorIntro').mockImplementation(() => {});
        const index = Game.pendingReward.options.indexOf('nano_shield');
        expect(index).toBeGreaterThanOrEqual(0);
        const before = Game.player.currentHp;
        document.querySelectorAll('#reward-options .reward-card')[index].onclick();
        expect(Game.sector).toBe(2);
        // Saved A12 also includes Brittle Hull: its +1 applies to each
        // of the 8 HP pickup and 12 HP boundary damage events.
        expect(Game.player.currentHp).toBe(before - 22);
        expect(Game._getRunAscension()).toBe(12);
    }, coldLoadTimeout);

    it('uses chosen A20 for actual final-win Sparks, promotion and forced Archivist routing', async () => {
        const active = await game(20);
        const { Game, Enemy, BOSS_DATA, STATE } = active;
        Game.sector = 5;
        Game.enemy = new Enemy(BOSS_DATA[5], 1);
        Game.enemy.currentHp = 0;
        Game.player.relics = [];
        Game.player.currentHp = Game.player.maxHp;
        Game.currentState = STATE.COMBAT;
        Game.saveGame();
        Ascension.setSelected(0);
        const promote = vi.spyOn(Ascension, 'onRunVictory');
        const payout = vi.spyOn(Game, 'grantSparks');
        vi.spyOn(Game, '_runBossDeathDissolve').mockResolvedValue();
        vi.spyOn(Game, 'triggerSystemCrash').mockResolvedValue();
        vi.spyOn(Game, 'playSectorIntro').mockImplementation(() => {});
        const won = Game.winCombat();
        await vi.advanceTimersByTimeAsync(1400);
        await won;
        expect(payout).toHaveBeenCalledWith(75, 'run_win_asc20');
        expect(promote).toHaveBeenCalledWith(20);
        expect(Game.sector).toBe(6);
        expect(Game.archiveMode).toBe(true);
        expect(Game.currentState).toBe(STATE.MAP);
        expect(Game._getRunAscension()).toBe(20);
    });
});

describe('migration and import ownership', () => {
    it('adopts missing legacy rules once, persists their provenance and cannot adopt a later preference twice', async () => {
        const { Game } = await game(12);
        localStorage.setItem(Game._saveKey(), JSON.stringify({ ...V2_SAVE, v: 4, pendingReward: null }));
        Game.loadGame();
        expect(Game._runRules).toMatchObject({ ascension: 12, origin: 'legacy' });
        expect(JSON.parse(Game._readSaveRaw()).runRules).toEqual(Game._runRules);
        Ascension.setSelected(0);
        Game.loadGame();
        expect(Game._getRunAscension()).toBe(12);
    });

    it('imports its actual current export and refuses invalid run rules without replacing existing progress', async () => {
        await game(12);
        const exported = SaveSync.exportAll();
        expect(SaveSync.importAll(exported)).toBe(true);
        const malformed = structuredClone(exported);
        const save = JSON.parse(malformed.data.save_v1__A);
        save.runRules.ascension = 999;
        malformed.data.save_v1__A = JSON.stringify(save);
        expect(SaveSync.importAll(malformed)).toBe(false);
        expect(SaveSync.exportAll().data).toEqual(exported.data);
    });
});
