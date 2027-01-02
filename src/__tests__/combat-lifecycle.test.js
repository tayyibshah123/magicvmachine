import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { Enemy } from '../entities/enemy.js';
import { Minion } from '../entities/minion.js';
import { STATE } from '../constants.js';
import { AudioMgr } from '../audio.js';
import { ClassAbility } from '../ui/class-ability.js';
import { Intel } from '../services/intel.js';
import { CombatRecap } from '../services/combat-recap.js';
import { ClassBriefing } from '../services/class-briefing.js';
import { Challenge } from '../services/dailies.js';
import { BossMinionRoster } from '../services/boss-minion-roster.js';
import { createCombatPlayer, setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';
import { trackBrowserListeners } from './helpers/browser-events.js';

function makeEnemy(boss = false) {
    return new Enemy({ name: 'Lifecycle Test', hp: 100, dmg: 5,
        ...(boss ? { actionsPerTurn: 2 } : {}) }, 0);
}

function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
}

beforeEach(() => {
    setupCombatFixture({ enemyTemplate: { name: 'Lifecycle Test', hp: 100, dmg: 5 },
        profiles: ['cosmetics', 'ui'] });
    for (const method of ['rollDice', '_resetRunCurrency', '_showVictoryTally', 'showCombatWin', 'saveGame', 'grantSparks']) {
        vi.spyOn(Game, method).mockImplementation(() => {});
    }
    vi.spyOn(ClassAbility, 'endCombat').mockImplementation(() => {});
    vi.spyOn(ClassAbility, 'onTurnStart').mockImplementation(() => {});
    vi.spyOn(Intel, 'recordKill').mockImplementation(() => {});
});

afterEach(teardownCombatFixture);

describe('combat lifecycle cancellation', () => {
    it.each([0, 100])('keeps the previous map screen hidden after entering combat at %s ms', async delay => {
        const mapScreen = document.createElement('section');
        mapScreen.id = 'screen-map';
        mapScreen.className = 'screen hidden';
        mapScreen.innerHTML = '<button>Combat node</button>';
        document.getElementById('game-container').appendChild(mapScreen);
        vi.spyOn(Game, 'renderMap').mockImplementation(() => {});
        Game.currentState = STATE.MENU;

        Game.changeState(STATE.MAP);
        await vi.advanceTimersByTimeAsync(delay);
        Game.changeState(STATE.COMBAT);
        await vi.advanceTimersByTimeAsync(700);

        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(document.getElementById('hud').classList.contains('hidden')).toBe(false);
        expect(mapScreen.classList.contains('active')).toBe(false);
        expect(mapScreen.classList.contains('hidden')).toBe(true);
    });

    it('invalidates sleeping actions and resets presentation state on a real quit', () => {
        Game._combatActionDepth = 1;
        Game._endTurnRunning = true;
        Game._winCombatRunning = true;
        const callback = vi.fn();
        Game.setTimer(callback, 500);

        Game.quitRun();
        vi.advanceTimersByTime(500);

        expect(Game.currentState).toBe(STATE.MENU);
        expect(Game._combatGen).toBe(11);
        expect(Game._combatActionDepth).toBe(0);
        expect(Game._endTurnRunning).toBe(false);
        expect(Game._winCombatRunning).toBe(false);
        expect(callback).not.toHaveBeenCalled();
    });

    it('does not resume a player turn after quitting during its banner', async () => {
        const banner = deferred();
        Game.showPhaseBanner.mockReturnValueOnce(banner.promise);
        const turn = Game.startTurn();

        Game.quitRun();
        banner.resolve();
        await turn;

        expect(Game.currentState).toBe(STATE.MENU);
        expect(Game.turnCount).toBe(3);
        expect(Game.rollDice).not.toHaveBeenCalled();
        expect(Game._recoverFromCombatError).not.toHaveBeenCalled();
    });

    it('lets a repeat notice fade while the next hand is playable and clears it on leaving combat', async () => {
        const banner = document.createElement('div');
        banner.id = 'phase-banner';
        banner.innerHTML = '<div class="banner-text"></div><div class="banner-sub"></div>';
        document.getElementById('game-container').appendChild(banner);
        Game.showPhaseBanner.mockRestore();
        Game.turnCount = 1;

        await Game.startTurn();

        expect(Game.turnCount).toBe(2);
        expect(Game.inputLocked).toBe(false);
        expect(banner.className).toContain('compact-notice');
        expect(banner.className).toContain('active');
        expect(banner.querySelector('.banner-sub').textContent).toBe('');

        await vi.advanceTimersByTimeAsync(549);
        expect(banner.className).not.toContain('exit');
        await vi.advanceTimersByTimeAsync(1);
        expect(banner.className).toContain('exit');
        await vi.advanceTimersByTimeAsync(200);
        expect(banner.className).toBe('hidden');

        await Game.startTurn();
        expect(banner.className).toContain('active');
        Game.quitRun();
        expect(banner.className).toBe('hidden');
        await vi.advanceTimersByTimeAsync(1000);
        expect(banner.className).toBe('hidden');
    });

    it('settles a Void Spawn consume before presenting the full tendril animation', async () => {
        const spawn = new Minion(260, 350, 1, false);
        spawn.isVoidSpawn = true;
        const ally = new Minion(240, 800, 1, true);
        Game.enemy.minions = [spawn];
        Game.enemy.nextIntents = [];
        Game.enemy.currentHp = 60;
        Game.player.minions = [ally];
        vi.spyOn(Game, '_resolvePlayerMinionStrike').mockResolvedValue(true);
        const tendril = { type: 'void_tendril', life: 48 };
        const presentation = vi.spyOn(Game, 'triggerVFX').mockImplementation(type => {
            if (type !== 'void_tendril') return;
            expect(ally.currentHp).toBe(0);
            expect(Game.player.minions).toEqual([]);
            expect(Game.enemy.currentHp).toBe(60 + allyHp);
            Game.effects.push(tendril);
        });
        const allyHp = ally.currentHp;

        const turn = Game.endTurn();
        await vi.advanceTimersByTimeAsync(900);

        expect(presentation).toHaveBeenCalledWith('void_tendril', spawn, ally);
        expect(Game.rollDice).not.toHaveBeenCalled();
        expect(Game._endTurnRunning).toBe(true);
        Game.effects.length = 0;
        await vi.advanceTimersByTimeAsync(2000);
        await turn;
        expect(Game.rollDice).toHaveBeenCalledOnce();
    });

    it('does not mutate a replacement combat when an older turn banner resolves', async () => {
        const banner = deferred();
        Game.showPhaseBanner.mockReturnValueOnce(banner.promise);
        const turn = Game.startTurn();
        Game._combatGen++;
        Game.enemy = makeEnemy();
        Game.turnCount = 0;
        Game.inputLocked = true;
        Game._endTurnRunning = true;

        banner.resolve();
        await turn;

        expect(Game.turnCount).toBe(0);
        expect(Game.inputLocked).toBe(true);
        expect(Game._endTurnRunning).toBe(true);
        expect(Game.rollDice).not.toHaveBeenCalled();
    });

    it('leaves a pending attack presentation intact even after its damage is lethal', async () => {
        Game._combatActionDepth = 1;
        Game.enemy.currentHp = 0;
        const win = vi.spyOn(Game, 'winCombat');

        await Game.startTurn();

        expect(Game._combatActionDepth).toBe(1);
        expect(win).not.toHaveBeenCalled();
        expect(Game.showPhaseBanner).not.toHaveBeenCalled();
        expect(Game.rollDice).not.toHaveBeenCalled();
    });

    it.each([
        ['fortified', 10, 0, 2],
        ['tight_hand', 0, 0, 1],
        ['siphon_day', 0, 1, 2]
    ])('keeps the %s twist through turn resets', async (id, shield, mana, rerolls) => {
        Game.challengeMode = true;
        Game._challengeTwist = Challenge.twists.find(twist => twist.id === id);
        Game.turnCount = 0;
        Game.player.mana = 0;
        Game.player.shield = 0;
        await Game.startTurn();
        expect(Game.player.shield).toBe(shield);
        expect(Game.player.mana).toBe(mana);
        expect(Game.rerolls).toBe(rerolls);
        Game.player.mana = 0;
        await Game.startTurn();
        expect(Game.player.shield).toBe(0);
        expect(Game.player.mana).toBe(0);
        expect(Game.rerolls).toBe(rerolls);
    });

    it('grants the Cellkey Shard reroll on turn one of every encounter', async () => {
        Game.player.relics = [{ id: 'cellkey_shard' }];
        Game.runStats = { turns: 8 };
        Game.turnCount = 0;

        await Game.startTurn();
        expect(Game.rerolls).toBe(3);
        await Game.startTurn();
        expect(Game.rerolls).toBe(2);

        Game.turnCount = 0;
        Game._combatGen++;
        Game.enemy = makeEnemy();
        await Game.startTurn();
        expect(Game.runStats.turns).toBe(11);
        expect(Game.rerolls).toBe(3);
    });

    it('rejects End Turn before combat has prepared its opening hand', async () => {
        Game.turnCount = 0;
        Game.dicePool = [];
        Game._combatStartedAt = 0;
        Game.inputLocked = false;
        const banner = deferred();
        Game.showPhaseBanner.mockReturnValueOnce(banner.promise);
        const end = Game.endTurn();
        try {
            expect(Game.showPhaseBanner).not.toHaveBeenCalled();
            expect(Game._endTurnRunning).toBe(false);
        } finally {
            Game._combatGen++;
            banner.resolve();
            await end;
        }
    });

    it('locks real combat entry throughout briefing and prepares only its opening turn', async () => {
        const briefing = deferred();
        vi.spyOn(ClassBriefing, 'show').mockReturnValueOnce(briefing.promise);
        for (const method of ['startSectorAmbient', 'setSectorMusic']) {
            vi.spyOn(AudioMgr, method).mockImplementation(() => {});
        }
        const entry = Game.startCombat('combat');
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(Game.turnCount).toBe(0);
        expect(Game.inputLocked).toBe(true);
        await Game.endTurn();
        expect(Game.showPhaseBanner).not.toHaveBeenCalled();
        briefing.resolve();
        await vi.advanceTimersByTimeAsync(700);
        await entry;
        expect(Game.turnCount).toBe(1);
        expect(Game.inputLocked).toBe(false);
        expect(Game.rollDice).toHaveBeenCalledTimes(1);
    });

    it.each(['quit', 'replacement'])('drops an old attack presentation on %s without damaging or unlocking the next fight', async route => {
        for (const method of ['startSectorAmbient', 'setSectorMusic']) {
            vi.spyOn(AudioMgr, method).mockImplementation(() => {});
        }
        const briefing = deferred();
        vi.spyOn(ClassBriefing, 'show').mockReturnValueOnce(briefing.promise);
        const oldEnemy = Game.enemy;
        const damage = vi.fn(() => oldEnemy.takeDamage(25, Game.player));
        const settled = vi.fn();
        const oldTiming = Game._runCombatAction(damage, null, { minimumPresentationMs: 1200 });
        oldTiming.then(settled);
        if (route === 'quit') {
            Game.quitRun();
            expect(Game._combatActionDepth).toBe(0);
        }
        const entry = Game.startCombat('combat');
        expect(Game._combatActionDepth).toBe(0);
        await vi.advanceTimersByTimeAsync(0);
        expect(settled).toHaveBeenCalledTimes(1);
        expect(damage).toHaveBeenCalledTimes(1);
        expect(Game.inputLocked).toBe(true);
        briefing.resolve();
        await vi.advanceTimersByTimeAsync(1000);
        await entry;
        await oldTiming;
        expect(Game.turnCount).toBe(1);
        expect(Game.rollDice).toHaveBeenCalledTimes(1);
        expect(Game.inputLocked).toBe(false);
        expect(oldEnemy.currentHp).toBe(75);
        expect(damage).toHaveBeenCalledTimes(1);
    });

    it('does not prepare a second hand while the same turn banner is pending', async () => {
        const banner = deferred();
        Game.showPhaseBanner.mockReturnValueOnce(banner.promise);
        const first = Game.startTurn();
        await Game.startTurn();
        expect(Game.showPhaseBanner).toHaveBeenCalledTimes(1);
        banner.resolve();
        await first;
        expect(Game.rollDice).toHaveBeenCalledTimes(1);
        expect(Game.inputLocked).toBe(false);
    });

    it('does not restore a stale startup lock after an older attack finishes', async () => {
        Game.player.mana = 10;
        const die = { id: 1, type: 'EARTHQUAKE', used: false, selected: false };
        Game.dicePool = [die];
        for (const method of ['triggerVFX']) {
            vi.spyOn(Game, method).mockImplementation(() => {});
        }
        Game.rollDice.mockRestore();
        const banner = deferred();
        Game.showPhaseBanner.mockReturnValueOnce(banner.promise);

        const resolution = Game.useDie(die, document.createElement('div'), Game.enemy);
        expect(Game.inputLocked).toBe(true);
        const turn = Game.startTurn();
        expect(Game._combatActionDepth).toBe(1);
        banner.resolve();
        await turn;
        await vi.advanceTimersByTimeAsync(2000);
        await resolution;

        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(Game.player.currentHp).toBeGreaterThan(0);
        expect(Game.enemy.currentHp).toBeGreaterThan(0);
        expect(Game._combatActionDepth).toBe(0);
        expect(Game._endTurnRunning).toBe(false);
        expect(Game.inputLocked).toBe(false);
    });
});

describe('start-turn deaths', () => {
    it('ticks Bleed once on each living hostile before intents and pays the killing tick once', async () => {
        const player = createCombatPlayer('bloodstalker', { hp: 50 });
        player.relics.push({ id: 'predators_mark' }, { id: 'vermilion_hunger' });
        Game.invalidateStackCache();
        Game.runStats = { kills: 0 };
        const guard = new Minion(20, 30, 1, false);
        const mech = new Minion(80, 30, 2, false, 2);
        guard.addPlayerBleed(1, 2);
        mech.addPlayerBleed(1, 2);
        mech.addPlayerBleed(1, 1);
        mech.shield = 1;
        mech.addEffect('weak', 2, 0.5, '', 'Weakened');
        const onMinionKill = vi.fn();
        Game.enemy.minions = [guard, mech];
        Game.enemy.minionRoster = new BossMinionRoster(Game.enemy, { onMinionKill });
        const intents = vi.spyOn(Game.enemy, 'decideTurn').mockImplementation(() => {
            expect(Game.enemy.minions).toEqual([mech]);
        });

        await Game.startTurn();

        expect(intents).toHaveBeenCalledTimes(1);
        expect(guard.currentHp).toBe(0);
        expect(mech.currentHp).toBe(7);
        expect(mech.hasEffect('bleed')).toMatchObject({ duration: 1, val: 2 });
        expect(mech.hasEffect('weak').duration).toBe(2);
        expect(player.bloodTier).toBe(2);
        expect(player.currentHp).toBe(55);
        expect(Game.rerolls).toBe(3);
        await Game.startTurn();
        expect(mech.currentHp).toBe(5);
        expect(mech.hasEffect('bleed')).toBeUndefined();
        expect(onMinionKill).toHaveBeenCalledTimes(1);
        expect(Game.runStats.kills).toBe(1);
        expect(player.bloodTier).toBe(2);
        expect(Game.rerolls).toBe(2);
    });

    it('credits a final Bleed tick before victory, without contact damage or ticking the defeated roster', async () => {
        const player = createCombatPlayer('bloodstalker', { hp: 50 });
        player.relics.push({ id: 'predators_mark' });
        Game.invalidateStackCache();
        Game.enemy.affixes = ['Reflector'];
        Game.enemy.currentHp = 2;
        Game.enemy.addPlayerBleed(1, 2);
        const guard = new Minion(20, 30, 1, false);
        guard.addPlayerBleed(1, 2);
        Game.enemy.minions = [guard];
        const win = vi.spyOn(Game, 'winCombat').mockResolvedValue();

        await Game.startTurn();

        expect(win).toHaveBeenCalledTimes(1);
        expect(Game.rollDice).not.toHaveBeenCalled();
        expect(player.currentHp).toBe(55);
        expect(player.bloodTier).toBe(1);
        expect(Game.rerolls).toBe(3);
        expect(guard.currentHp).toBe(2);
    });

    it('leaves unowned status damage outside player kill credit', async () => {
        const player = createCombatPlayer('bloodstalker', { hp: 50 });
        player.relics.push({ id: 'predators_mark' });
        Game.invalidateStackCache();
        const guard = new Minion(20, 30, 1, false);
        guard.addEffect('bleed', 1, 2, '', 'Bleed');
        Game.enemy.minions = [guard];
        await Game.startTurn();
        expect(Game.enemy.minions).toHaveLength(0);
        expect(player.currentHp).toBe(50);
        expect(player.bloodTier || 0).toBe(0);
        expect(Game.rerolls).toBe(2);
    });

    it('stops ticking the roster when Reality Shift turns a Mark heal lethal', async () => {
        const player = createCombatPlayer('bloodstalker', { hp: 4 });
        player.relics.push({ id: 'predators_mark' });
        Game.invalidateStackCache();
        player.addEffect('reality_shift', 1, 1, '', 'Inverted healing');
        const guards = [1, 2].map(id => new Minion(20, 30, id, false));
        for (const guard of guards) guard.addPlayerBleed(1, 2);
        Game.enemy.minions = guards;
        const death = vi.spyOn(Game, 'gameOver').mockImplementation(() => {});
        await Game.startTurn();
        expect(death).toHaveBeenCalledTimes(1);
        expect(player.currentHp).toBe(0);
        expect(guards[1].currentHp).toBe(2);
        expect(Game.rollDice).not.toHaveBeenCalled();
    });

    it.each(['c_blood_pact', 'c_overclock', 'bleed'])('resolves lethal %s before rolling a hand', async id => {
        Game.player.currentHp = 1;
        if (id === 'bleed') Game.player.effects.push({ id, duration: 1, val: 2 });
        else Game.player.relics.push({ id });
        Game.invalidateStackCache();
        const death = vi.spyOn(Game, 'gameOver').mockImplementation(() => {
            Game.changeState(STATE.GAMEOVER);
        });

        await Game.startTurn();

        expect(Game.player.currentHp).toBe(0);
        expect(death).toHaveBeenCalledTimes(1);
        expect(Game.currentState).toBe(STATE.GAMEOVER);
        expect(Game.rollDice).not.toHaveBeenCalled();
    });

    it('settles a dead enemy instead of starting a locked turn after a revive', async () => {
        Game.enemy.currentHp = 0;
        const win = vi.spyOn(Game, 'winCombat').mockResolvedValue();

        await Game.startTurn();

        expect(win).toHaveBeenCalledTimes(1);
        expect(Game.showPhaseBanner).not.toHaveBeenCalled();
        expect(Game.rollDice).not.toHaveBeenCalled();
    });
});

describe('victory continuation ownership', () => {
    it('opens the earned offer immediately and never shows a recap or a delayed state transition', () => {
        Game.showCombatWin.mockRestore();
        const recap = vi.spyOn(CombatRecap, 'show').mockResolvedValue();
        const list = document.createElement('div');
        list.id = 'reward-options';
        document.body.appendChild(list);
        const offer = { status: 'offered', killName: 'Old enemy', options: ['nano_shield'] };
        Game.pendingReward = offer;
        Game.showCombatWin();
        expect(Game.currentState).toBe(STATE.REWARD);
        Game._combatGen++;
        const replacement = { killName: 'New enemy' };
        expect(list.querySelectorAll('button.reward-card')).toHaveLength(1);
        list.remove();
        Game.pendingReward = replacement;
        Game.currentState = STATE.COMBAT;
        vi.advanceTimersByTime(4000);
        expect(recap).not.toHaveBeenCalled();
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(Game.pendingReward).toBe(replacement);
        Game.pendingReward = null;
    });

    it('waits for a saved offer before leaving combat', () => {
        Game.showCombatWin.mockRestore();
        Game.pendingReward = null;
        Game.showCombatWin();
        expect(Game.currentState).toBe(STATE.COMBAT);
        Game.pendingReward = { status: 'offered', options: [] };
        Game._saveProblem = true;
        try {
            Game.showCombatWin();
            expect(Game.currentState).toBe(STATE.COMBAT);
        } finally { Game._saveProblem = false; Game.pendingReward = null; }
    });

    it('does not award rewards after confirmed abandonment during a kill cinematic', async () => {
        Game.enemy.currentHp = 0;
        const pause = deferred();
        vi.spyOn(Game, 'sleep').mockReturnValueOnce(pause.promise);
        const win = Game.winCombat();
        expect(Intel.recordKill).not.toHaveBeenCalled();

        vi.spyOn(window, 'confirm').mockReturnValue(true);
        Game.abandonRun();
        pause.resolve();
        await win;

        expect(Game.currentState).toBe(STATE.MENU);
        expect(Game.techFragments).toBe(0);
        expect(Game.saveGame).not.toHaveBeenCalled();
        expect(Game.showCombatWin).not.toHaveBeenCalled();
        expect(Intel.recordKill).not.toHaveBeenCalled();
    });

    it.each([true, false])('commits permanent kill credit once after the kill presentation (player source=%s)', async playerSource => {
        Game.runStats = { kills: 0 };
        Game.cumulativeKills = 0;
        Game._checkHiddenLoreTriggers.mockRestore();
        Game._encounterCheckpoint = { gen: Game._combatGen, data: { runStats: { kills: 0 } }, player: Game.player };
        const killed = Game.enemy;
        killed.takeDamage(killed.currentHp, playerSource ? Game.player : null);
        expect(Game.runStats.kills).toBe(playerSource ? 1 : 0);
        expect(localStorage.getItem('mvm_cum_kills')).toBeNull();
        const fade = deferred();
        vi.spyOn(Game, 'sleep').mockReturnValueOnce(fade.promise);
        const win = Game.winCombat();
        expect(Intel.recordKill).not.toHaveBeenCalled();
        expect(Game.saveGame).not.toHaveBeenCalled();

        fade.resolve();
        await win;
        expect(Game.runStats.kills).toBe(1);
        expect(Intel.recordKill.mock.calls).toEqual([[killed.name, Game.sector, Game._getRunAscension()]]);
        expect(localStorage.getItem('mvm_cum_kills')).toBe('1');
        expect(Game.saveGame).toHaveBeenCalled();
        expect(Game.pendingReward?.killName).toBe(killed.name);
        await Game.winCombat();
        expect(Intel.recordKill).toHaveBeenCalledTimes(1);
    });

    it('does not clear a newer victory gate or award its boss rewards from an old dissolve', async () => {
        Game.enemy = makeEnemy(true);
        Game.enemy.currentHp = 0;
        const dissolve = deferred();
        vi.spyOn(Game, '_runBossDeathDissolve').mockReturnValueOnce(dissolve.promise);
        const win = Game.winCombat();
        Game._combatGen++;
        Game.enemy = makeEnemy(true);
        Game._winCombatRunning = true;

        dissolve.resolve();
        await win;

        expect(Game._winCombatRunning).toBe(true);
        expect(Game.grantSparks).not.toHaveBeenCalled();
        expect(Intel.recordKill).not.toHaveBeenCalled();
        expect(Game.saveGame).not.toHaveBeenCalled();
        expect(Game.showCombatWin).not.toHaveBeenCalled();
    });
});

describe('browser visibility and audio integration', () => {
    let hidden;
    let cleanupListeners;
    let audio;

    beforeEach(() => {
        hidden = false;
        vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
        audio = Object.fromEntries(['ctx', 'bgm', 'musicEnabled', 'bossSilence', '_sceneSuspended',
            '_bgmSceneSource', '_musicSector', 'currentTrack', '_preferredFmt', '_fadingOut',
            '_resuming', '_pendingCue', '_lastSfxAt'].map(key => [key, AudioMgr[key]]));
        AudioMgr.ctx = { state: 'suspended', resume: vi.fn().mockResolvedValue() };
        AudioMgr.bgm = { paused: true };
        AudioMgr.musicEnabled = true;
        AudioMgr.bossSilence = false;
        AudioMgr._sceneSuspended = false;
        AudioMgr.currentTrack = 'synth';
        AudioMgr._preferredFmt = 'ogg';
        AudioMgr._musicSector = null;
        AudioMgr._bgmSceneSource = './music/loaben-menu.ogg';
        vi.spyOn(AudioMgr, 'fadeMusicOut').mockImplementation(() => {});
        vi.spyOn(AudioMgr, 'fadeMusicIn').mockImplementation(() => {});
        cleanupListeners = trackBrowserListeners();
        Game.bindTabVisibility();
    });

    afterEach(() => {
        cleanupListeners();
        Object.assign(AudioMgr, audio);
    });

    function visibility(value) {
        hidden = value;
        document.dispatchEvent(new Event('visibilitychange'));
    }

    it('saves and pauses a hidden combat, then waits for an explicit resume touch', async () => {
        visibility(true);
        expect(Game.paused).toBe(true);
        expect(Game.saveGame).toHaveBeenCalledTimes(1);
        expect(AudioMgr.fadeMusicOut).toHaveBeenCalledWith(250);
        visibility(false);
        const overlay = document.getElementById('pause-overlay');
        expect(overlay).not.toBeNull();
        expect(overlay.classList.contains('hidden')).toBe(false);
        expect(Game.paused).toBe(true);
        expect(AudioMgr.ctx.resume).not.toHaveBeenCalled();
        expect(AudioMgr.fadeMusicIn).not.toHaveBeenCalled();
        window.dispatchEvent(new Event('pointerdown'));
        window.dispatchEvent(new Event('keydown'));
        expect(AudioMgr.ctx.resume).not.toHaveBeenCalled();
        const leakedTouch = vi.fn();
        document.addEventListener('touchstart', leakedTouch);
        overlay.dispatchEvent(new Event('touchstart', { bubbles: true }));
        expect(leakedTouch).not.toHaveBeenCalled();
        expect(Game.paused).toBe(true);
        expect(AudioMgr.fadeMusicIn).not.toHaveBeenCalled();
        overlay.querySelector('button').click();
        expect(Game.paused).toBe(false);
        expect(AudioMgr.ctx.resume).toHaveBeenCalledTimes(1);
        expect(AudioMgr.fadeMusicIn).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(300);
        expect(overlay.classList.contains('hidden')).toBe(true);
    });

    it('resumes the map without a combat gate and flushes pagehide only during an active run', () => {
        Game.currentState = STATE.MAP;
        visibility(true);
        visibility(false);
        expect(Game.paused).toBe(false);
        expect(document.getElementById('pause-overlay')).toBeNull();
        expect(AudioMgr.fadeMusicIn).toHaveBeenCalledTimes(1);
        expect(Game.saveGame).toHaveBeenCalledTimes(1);
        window.dispatchEvent(new Event('pagehide'));
        expect(Game.saveGame).toHaveBeenCalledTimes(2);
        Game.currentState = STATE.MENU;
        window.dispatchEvent(new Event('pagehide'));
        expect(Game.saveGame).toHaveBeenCalledTimes(2);
    });

    it('retries a refused resume on a captured click without stacking listeners or consuming a paused tap', async () => {
        AudioMgr.ctx.state = 'interrupted';
        AudioMgr.ctx.resume.mockRejectedValueOnce(new Error('Needs a gesture'))
            .mockRejectedValueOnce(new Error('Touch has not finished'))
            .mockImplementation(async () => { AudioMgr.ctx.state = 'running'; });
        window.dispatchEvent(new Event('pageshow'));
        window.dispatchEvent(new Event('pageshow'));
        expect(AudioMgr.ctx.resume).toHaveBeenCalledTimes(1);
        await Promise.resolve();
        const button = document.createElement('button');
        document.body.append(button);
        button.onclick = event => event.stopPropagation();
        button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        await Promise.resolve();
        expect(AudioMgr.ctx.resume).toHaveBeenCalledTimes(2);
        button.click();
        await Promise.resolve();
        button.click();
        expect(AudioMgr.ctx.resume).toHaveBeenCalledTimes(3);
        expect(AudioMgr.ctx.state).toBe('running');
    });

    it('resumes after closing help while the previous pause overlay is fading away', () => {
        visibility(true);
        visibility(false);
        document.querySelector('#pause-overlay button').click();
        Game._suspendForHelp();
        Game._returnFromHelp();
        expect(Game.paused).toBe(false);
        expect(AudioMgr._sceneSuspended).toBe(false);
    });
});
