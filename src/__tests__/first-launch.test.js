import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { STATE, PLAYER_CLASSES, DICE_TYPES, SIGNATURE_DICE } from '../constants.js';
import { FirstLaunch } from '../services/first-launch.js';
import { OperatorMenu } from '../ui/operator-menu.js';
import { Achievements } from '../services/achievements.js';
import { Breakout } from '../services/breakout.js';
import { Onboarding } from '../services/onboarding.js';
import { Hints } from '../services/hints.js';
import { Unlocks } from '../services/unlocks.js';
import { createEditionStorage, beginPracticeStorage } from '../services/edition-storage.js';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';
import { mountGamePage } from './helpers/browser-events.js';

const KEY = 'mvm_first_launch_v1';

function chooseClass(id = 'tactician') {
    expect(Game.currentState).toBe(STATE.CHAR_SELECT);
    document.querySelector(`#char-grid [data-class-id="${id}"]`).click();
    expect(document.getElementById('char-detail-overlay').classList.contains('hidden')).toBe(true);
    const start = document.getElementById('btn-view-operator');
    expect(start.dataset.classId).toBe(id);
    start.click();
}
let backing;
let scopeDescriptor;
let localDescriptor;
let sessionDescriptor;

function storage() {
    const values = new Map();
    return { get length() { return values.size; }, key: index => [...values.keys()][index] ?? null,
        getItem: key => values.get(String(key)) ?? null,
        setItem: (key, value) => values.set(String(key), String(value)),
        removeItem: key => values.delete(String(key)), clear: () => values.clear() };
}

function blockWrite(target) {
    const write = backing.setItem;
    return vi.spyOn(backing, 'setItem').mockImplementation((key, value) => {
        if (key === target) throw new DOMException('Full', 'QuotaExceededError');
        return write(key, value);
    });
}

beforeEach(() => {
    setupCombatFixture({ state: STATE.MENU, profiles: ['cosmetics', 'ui', 'renderer'] });
    Object.assign(Game, { _loadedCampaign: undefined, _completedNode: null, _opening: null,
        _saveProblem: null, _protectedSaveError: null, _restoredMap: false, _skipClassicPrologue: false });
    Game.canvas = mountGamePage();
    window.Game = Game;
    vi.stubGlobal('requestAnimationFrame', fn => setTimeout(fn, 0));
    vi.spyOn(Game, '_startMenuPulse').mockImplementation(() => {});
    scopeDescriptor = Object.getOwnPropertyDescriptor(window, '__MVM_PROFILE_SCOPE__');
    localDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
    sessionDescriptor = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
    backing = storage();
    const local = createEditionStorage(backing, 'stable');
    const session = createEditionStorage(storage(), 'stable');
    Object.defineProperty(window, 'localStorage', { configurable: true, value: local });
    Object.defineProperty(window, 'sessionStorage', { configurable: true, value: session });
    Object.defineProperty(window, '__MVM_PROFILE_SCOPE__', { configurable: true, value: {
        beginPractice: () => beginPracticeStorage(local, session)
    } });
    Object.assign(Breakout, { _active: false, _staged: false, _room: null, _advancing: false });
    Object.assign(Hints, { _seen: null, _queue: [], _active: false, _activeId: null,
        _closing: false, _root: null, _dismissTimer: null, _closeTimer: null, _suspended: false });
    Object.assign(Unlocks, { _state: null, _pending: [], _announcing: null, _announcementsSuspended: false });
});

afterEach(() => {
    if (FirstLaunch.active) FirstLaunch.exit();
    Breakout.cancelStaged();
    if (Hints._visibilityHandler) document.removeEventListener('visibilitychange', Hints._visibilityHandler);
    Hints._visibilityHandler = null;
    Hints.suspend();
    Hints.release();
    Unlocks.suspendAnnouncements();
    Unlocks.releaseAnnouncements();
    Object.defineProperty(window, 'localStorage', localDescriptor);
    Object.defineProperty(window, 'sessionStorage', sessionDescriptor);
    if (scopeDescriptor) Object.defineProperty(window, '__MVM_PROFILE_SCOPE__', scopeDescriptor);
    else delete window.__MVM_PROFILE_SCOPE__;
    delete window.Game;
    vi.unstubAllGlobals();
    teardownCombatFixture();
});

describe('launch and resume presentation', () => {
    it.each([
        [{}, 'Map', 'Opening map'],
        [{ checkpoint: { kind: 'combat', type: 'boss' } }, 'Boss', 'Restarting fight'],
        [{ checkpoint: { kind: 'combat', type: 'elite' } }, 'Battle', 'Restarting fight'],
        [{ checkpoint: { type: 'shop', shop: { maze: {} } } }, 'Fabricator', 'Restoring hack'],
        [{ checkpoint: { type: 'shop' } }, 'Shop', 'Returning to shop'],
        [{ checkpoint: { kind: 'combat' }, pendingReward: { cards: [] } }, 'Reward', 'Restoring reward'],
        [{ opening: { pending: true } }, 'Rematch', 'Returning to your first fight'],
        [{ finale: { stage: 'victory' } }, 'Finale', 'Restoring ending']
    ])('identifies the saved destination without modifying it for %j', (fields, area, action) => {
        const save = JSON.stringify({ player: { classId: 'sentinel', hp: 21 }, sector: 2, ...fields });
        const game = { _readSaveRaw: () => save };
        expect(OperatorMenu.launch(game, true, false, false, false)).toBe(1050);
        expect(document.getElementById('launch-title').textContent).toBe('Sector 2 · ' + area);
        expect(document.getElementById('launch-sub').textContent).toBe('Sentinel · Cryo Docks');
        expect(document.getElementById('btn-intro-continue').textContent).toBe(action);
        expect(document.getElementById('intro-overlay').classList.contains('launch-formation')).toBe(false);
        expect(Game._readSaveRaw()).toBeNull();
    });

    it('shows the formation when reopening class choice, and keeps a first visit focused on Play', () => {
        const cover = document.getElementById('intro-overlay');
        expect(OperatorMenu.launch(Game, false, true, false, false)).toBe(0);
        expect(cover.classList.contains('launch-formation')).toBe(false);
        expect(document.getElementById('btn-intro-continue').textContent).toBe('Play');
        expect(OperatorMenu.launch(Game, false, true, true, true)).toBe(1050);
        expect(cover.classList.contains('launch-formation')).toBe(true);
        expect(document.getElementById('launch-title').textContent).toBe('Escape complete');
    });
});

describe('first-launch eligibility and durable room checkpoints', () => {
    it('waits for the first lesson write and keeps the player in practice on repeated failures', () => {
        const fault = blockWrite(KEY);
        expect(Game.startFirstLaunchTutorial()).toBe(true);
        const die = Game.dicePool[0];
        expect(Breakout.canUseDie(die)).toBe(false);
        expect(backing.getItem(KEY)).toBeNull();
        const retry = document.querySelector('#save-recovery[open] #retry-save');
        retry.click();
        expect(Breakout.canUseDie(die)).toBe(false);
        expect(document.getElementById('first-launch-coach')).toBeNull();
        fault.mockRestore();
        retry.click();
        expect(FirstLaunch.readProgress()).toEqual({ v: 1, roomIndex: 0, roomId: 'first-attack' });
        expect(document.getElementById('first-launch-coach').textContent).toContain('ATTACK');
        expect(Breakout.canUseDie(die)).toBe(true);
        expect(FirstLaunch.active).toBe(true);
    });

    it('resumes Save and Return after retrying the lesson write', () => {
        expect(Game.startFirstLaunchTutorial()).toBe(true);
        const fault = blockWrite(KEY);
        expect(Game.saveAndReturn()).toBe(false);
        expect(Game.currentState).toBe(STATE.BREAKOUT);
        expect(FirstLaunch.active).toBe(true);
        fault.mockRestore();
        document.querySelector('#save-recovery[open] #retry-save').click();
        expect(FirstLaunch.active).toBe(false);
        expect(Game.currentState).toBe(STATE.MENU);
        expect(Game._suppressAutoResume).toBe(true);
        expect(FirstLaunch.readProgress().roomIndex).toBe(0);
    });

    it('writes the earned next lesson after recovering an earlier lifecycle save', () => {
        expect(Game.startFirstLaunchTutorial()).toBe(true);
        const fault = blockWrite(KEY);
        expect(Game.saveGame()).toBe(false);
        Breakout.onCombatWin();
        expect(Breakout.currentRoomIdx()).toBe(0);
        fault.mockRestore();
        document.querySelector('#save-recovery[open] #retry-save').click();
        expect(FirstLaunch.readProgress()).toEqual({ v: 1, roomIndex: 1, roomId: 'shield-and-turn' });
        vi.advanceTimersByTime(350);
        expect(Breakout.currentRoomIdx()).toBe(1);
    });

    it('teaches a fresh player before class selection and preserves veteran entry', () => {
        expect(Game.shouldStartFirstLaunchTutorial()).toBe(true);
        for (const key of ['mvm_onboarding_done', 'mvm_breakout_done', 'mvm_first_run_done', 'mvm_runs_started']) {
            localStorage.setItem(key, '1');
            expect(Game.shouldStartFirstLaunchTutorial(), key).toBe(false);
            localStorage.removeItem(key);
        }
        const save = vi.spyOn(Game, '_readSaveRaw').mockReturnValue('existing checkpoint');
        expect(Game.shouldStartFirstLaunchTutorial()).toBe(false);
        expect(Game.hasFirstLaunchCheckpoint()).toBe(false);
        save.mockRestore();
        localStorage.setItem(KEY, '{broken');
        expect(Game.hasFirstLaunchCheckpoint()).toBe(false);
    });

    it('restores the actual course from its lesson checkpoint with a fresh Tactician hand', () => {
        localStorage.setItem(KEY, JSON.stringify({ v: 1, roomIndex: 1, roomId: 'shield-and-turn' }));
        expect(Game.hasFirstLaunchCheckpoint()).toBe(true);
        expect(Game.startFirstLaunchTutorial()).toBe(true);
        expect(Game.currentState).toBe(STATE.BREAKOUT);
        expect(Game.player.classId).toBe('tactician');
        expect(Game.player.mana).toBe(0);
        expect(Game.dicePool.map(die => die.type)).toEqual(['TAC_DEFEND']);
        expect(Breakout.getProgress()).toEqual({ v: 1, roomIndex: 1, roomId: 'shield-and-turn' });
        expect(document.getElementById('first-launch-coach').textContent).toContain('DEFEND');
    });

    it('persists only the lesson while training profile writes and runtime changes remain disposable', () => {
        localStorage.setItem('mvm_sparks', '200');
        Game.metaUpgrades = ['owned-meta'];
        Game.runStats = { turns: 12, nested: { kills: 9 } };
        const priorPlayer = Game.player;
        expect(Game.startFirstLaunchTutorial()).toBe(true);
        localStorage.setItem('mvm_sparks', '999');
        localStorage.setItem('mvm_achievements', '["fake-training-win"]');
        Game.runStats = { turns: 900 };
        const progress = { v: 1, roomIndex: 1, roomId: 'shield-and-turn' };
        Game._firstLaunchProgress = progress;
        Game._saveFirstLaunchLesson();
        expect(backing.getItem('mvm_sparks')).toBe('200');
        expect(backing.getItem('mvm_achievements')).toBeNull();
        expect(JSON.parse(backing.getItem(KEY))).toEqual(progress);
        expect(Game._exitFirstLaunchTutorial()).toBe(true);
        expect(Game.player).toBe(priorPlayer);
        expect(Game.metaUpgrades).toEqual(['owned-meta']);
        expect(Game.runStats).toEqual({ turns: 12, nested: { kills: 9 } });
        expect(localStorage.getItem('mvm_sparks')).toBe('200');
        expect(Game._firstLaunchSession).toBeFalsy();
        expect(Game.startFirstLaunchTutorial()).toBe(true);
        expect(Breakout.currentRoomIdx()).toBe(1);
    });
});

describe('course completion and replay isolation', () => {
    it('keeps achievements out of lessons and awards them after entering the campaign', () => {
        expect(Game.startFirstLaunchTutorial()).toBe(true);
        expect(Game.enemy.takeDamage(Game.enemy.currentHp, Game.player)).toBe(true);
        expect(Game.runStats.kills).toBe(1);
        expect(Achievements.isUnlocked('FIRST_KILL')).toBe(false);
        expect(document.getElementById('achievement-toast')).toBeNull();
        expect(backing.getItem('mvm_achievements_v1')).toBeNull();

        FirstLaunch.finish();
        chooseClass();
        expect(Game.currentState).toBe(STATE.MAP);
        expect(Achievements.unlock('FIRST_KILL')).toBe(true);
        expect(Achievements.isUnlocked('FIRST_KILL')).toBe(true);
        expect(document.getElementById('achievement-toast').textContent).toContain('First Blood');
        expect(Achievements.unlock('FIRST_KILL')).toBe(false);
    });

    it.each(PLAYER_CLASSES.map(cls => cls.id))('starts the first campaign as %s only after the player confirms', id => {
        vi.spyOn(Game, 'renderMap').mockImplementation(() => {});
        expect(Game.startFirstLaunchTutorial()).toBe(true);
        FirstLaunch.finish();
        expect(Game.currentState).toBe(STATE.CHAR_SELECT);
        expect(Game._readSaveRaw()).toBeNull();
        expect(FirstLaunch.readProgress().complete).toBe(true);
        expect(localStorage.getItem('mvm_runs_started')).toBeNull();
        expect(document.querySelectorAll('#char-grid .char-card')).toHaveLength(6);
        expect(document.getElementById('screen-char-select').classList.contains('first-class-choice')).toBe(true);
        chooseClass(id);
        Game.confirmCharDetail();
        expect(Game.currentState).toBe(STATE.MAP);
        expect(Game.player.classId).toBe(id);
        expect(Game.sector).toBe(1);
        expect(Game._firstLaunchSession).toBeFalsy();
        expect(Game._practiceSession).toBeFalsy();
        expect(Onboarding.isComplete()).toBe(true);
        expect(localStorage.getItem(KEY)).toBeNull();
        const save = JSON.parse(Game._readSaveRaw());
        expect(save.player.classId).toBe(id);
        expect(save.sector).toBe(1);
        expect(save.opening).toEqual({ losses: 0, pending: false, interrupted: false, won: false });
        expect(save.map.nodes.find(node => node.layer === 1)).toMatchObject({
            enemyName: 'Sentry Drone', type: 'combat', teachDiceLabels: true
        });
        expect(localStorage.getItem('mvm_runs_started')).toBe('1');
    });

    it.each(PLAYER_CLASSES.map(cls => cls.id))('teaches the chosen %s signature when the die is ready', id => {
        const previous = DICE_TYPES.SIGNATURE;
        try {
            Game.player.classId = id;
            Game.currentState = STATE.COMBAT;
            Game.sector = 1;
            Game.map = { currentIdx: '3-0', nodes: [{ id: '3-0', layer: 3, teachDiceLabels: true }] };
            Game.dicePool = [{ type: 'SIGNATURE', used: false }];
            Game._syncSignatureDie();
            const render = vi.spyOn(Hints, '_render').mockImplementation(() => {});
            vi.spyOn(Hints, '_canShow').mockReturnValue(true);
            vi.spyOn(Hints, '_screenDefersHints').mockReturnValue(false);
            Hints.trigger('first_volley');
            const signature = SIGNATURE_DICE[id][0];
            expect(render).toHaveBeenCalledWith(expect.objectContaining({
                title: signature.name.toUpperCase(), body: expect.stringContaining('SPECIAL')
            }));
        } finally {
            if (previous) DICE_TYPES.SIGNATURE = previous;
            else delete DICE_TYPES.SIGNATURE;
        }
    });

    it('restores profile before creating one real campaign and clears progress only after its save succeeds', () => {
        Game.metaUpgrades = ['retained-meta'];
        const select = vi.spyOn(Game, 'selectClass').mockImplementation(config => {
            expect(Game._practiceSession).toBeFalsy();
            expect(Game._firstLaunchSession).toBeFalsy();
            expect(Game.metaUpgrades).toEqual(['retained-meta']);
            expect(config.id).toBe('tactician');
            localStorage.setItem(Game._saveKey(), JSON.stringify({
                v: 6, sector: 1, currentIdx: 'start',
                map: { nodes: [{ id: 'start', type: 'start', connections: [] }] },
                player: { classId: 'tactician', hp: 30, maxHp: 30 }
            }));
        });
        expect(Game.startFirstLaunchTutorial()).toBe(true);
        FirstLaunch.finish();
        FirstLaunch.finish();
        expect(select).not.toHaveBeenCalled();
        chooseClass();
        expect(select).toHaveBeenCalledTimes(1);
        expect(Onboarding.isComplete()).toBe(true);
        expect(localStorage.getItem('mvm_breakout_done')).toBe('1');
        expect(localStorage.getItem(KEY)).toBeNull();
    });

    it('keeps the last practice room until the completion marker is durable', () => {
        const select = vi.spyOn(Game, 'selectClass');
        localStorage.setItem(KEY, JSON.stringify({ v: 1, roomIndex: 1, roomId: 'shield-and-turn' }));
        Game.startFirstLaunchTutorial();
        const fault = blockWrite(KEY);
        Breakout.onCombatWin();
        Breakout.onCombatWin();
        vi.advanceTimersByTime(500);
        expect(Breakout.currentRoomIdx()).toBe(1);
        expect(FirstLaunch.readProgress().complete).toBeUndefined();
        expect(Game._firstLaunchProgress.complete).toBeUndefined();
        expect(select).not.toHaveBeenCalled();
        expect(Game.saveAndReturn()).toBe(false);
        expect(FirstLaunch.active).toBe(true);
        fault.mockRestore();
        document.querySelector('#save-recovery[open] #retry-save').click();
        expect(FirstLaunch.readProgress().complete).toBe(true);
        vi.advanceTimersByTime(350);
        expect(select).not.toHaveBeenCalled();
        chooseClass();
        expect(select).toHaveBeenCalledTimes(1);
        expect(Game.currentState).toBe(STATE.MAP);
        expect(localStorage.getItem(KEY)).toBeNull();
    });

    it.each(['mvm_save_v1__A', 'mvm_campaign_state_v1'])('retains the completed lesson until the first campaign write to %s succeeds', key => {
        const select = vi.spyOn(Game, 'selectClass');
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        Game.startFirstLaunchTutorial();
        const fault = blockWrite(key);
        FirstLaunch.finish();
        chooseClass('arcanist');
        expect(Onboarding.isComplete()).toBe(false);
        expect(localStorage.getItem('mvm_first_run_done')).toBeNull();
        expect(localStorage.getItem('mvm_breakout_done')).toBeNull();
        expect(localStorage.getItem('mvm_runs_started')).toBeNull();
        expect(FirstLaunch.readProgress().complete).toBe(true);
        expect(Game.hasFirstLaunchCheckpoint()).toBe(true);
        const retry = document.querySelector('#save-recovery[open] #retry-save');
        retry.click();
        expect(FirstLaunch.readProgress().complete).toBe(true);
        expect(Game.currentState).not.toBe(STATE.MAP);
        fault.mockRestore();
        retry.click();
        retry.click();
        expect(Game.currentState).toBe(STATE.MAP);
        expect(JSON.parse(Game._readSaveRaw()).player.classId).toBe('arcanist');
        expect(localStorage.getItem('mvm_runs_started')).toBe('1');
        expect(localStorage.getItem('mvm_first_run_done')).toBe('1');
        expect(Onboarding.isComplete()).toBe(true);
        expect(localStorage.getItem(KEY)).toBeNull();
        expect(FirstLaunch.active).toBe(false);
        if (key === Game._saveKey()) expect(select).toHaveBeenCalledTimes(1);
    });

    it('resumes a saved completion after reloading before the initial campaign write', () => {
        localStorage.setItem(KEY, JSON.stringify({ v: 1, roomIndex: 1, roomId: 'shield-and-turn', complete: true }));
        const start = vi.spyOn(Breakout, 'start');
        expect(Game.startFirstLaunchTutorial()).toBe(true);
        expect(start).not.toHaveBeenCalled();
        expect(Game.currentState).toBe(STATE.CHAR_SELECT);
        expect(Game._readSaveRaw()).toBeNull();
        expect(Game._practiceSession).toBeFalsy();
        Game.changeState(STATE.MENU);
        expect(document.getElementById('btn-start-label').textContent).toBe('CHOOSE CLASS');
        expect(Game.startFirstLaunchTutorial()).toBe(true);
        expect(start).not.toHaveBeenCalled();
        chooseClass('sentinel');
        expect(Game.currentState).toBe(STATE.MAP);
        expect(Game.player.classId).toBe('sentinel');
        expect(localStorage.getItem('mvm_runs_started')).toBe('1');
        expect(localStorage.getItem(KEY)).toBeNull();
    });

    it('cannot overwrite a campaign confirmed by another tab while comparing classes', () => {
        Game.startFirstLaunchTutorial();
        FirstLaunch.finish();
        const select = vi.spyOn(Game, 'selectClass');
        localStorage.removeItem(KEY);
        localStorage.setItem(Game._saveKey(), JSON.stringify({ v: Game.SAVE_SCHEMA_VERSION + 1 }));
        chooseClass('summoner');
        expect(select).not.toHaveBeenCalled();
        expect(document.querySelector('#save-recovery[open]')).not.toBeNull();
        expect(localStorage.getItem(Game._saveKey())).toBe(JSON.stringify({ v: Game.SAVE_SCHEMA_VERSION + 1 }));
    });

    it('retries the onboarding flag without starting a second campaign', () => {
        const select = vi.spyOn(Game, 'selectClass');
        Game.startFirstLaunchTutorial();
        const fault = blockWrite('mvm_onboarding_done');
        FirstLaunch.finish();
        chooseClass();
        const saved = Game._readSaveRaw();
        expect(saved).toBeTruthy();
        expect(FirstLaunch.readProgress().complete).toBe(true);
        expect(Onboarding.isComplete()).toBe(false);
        fault.mockRestore();
        document.querySelector('#save-recovery[open] #retry-save').click();
        expect(Game._readSaveRaw()).toBe(saved);
        expect(Onboarding.isComplete()).toBe(true);
        expect(localStorage.getItem(KEY)).toBeNull();
        expect(select).toHaveBeenCalledTimes(1);
    });

    it.each(['cancel', 'complete'])('leaves an existing campaign and profile unchanged on replay %s', outcome => {
        localStorage.setItem('mvm_save_v1__A', '{"existing":"campaign"}');
        localStorage.setItem('mvm_sparks', '123');
        Onboarding.markComplete();
        Game._runRules = { v: 1, ascension: 20, difficulty: 'ascendant', corruption: 5,
            newcomer: false, disabledMeta: [], origin: 'selected' };
        Game._customHotHandsDmg = 3;
        const before = JSON.stringify([...Array(backing.length)].map((_, index) => [backing.key(index), backing.getItem(backing.key(index))]));
        const select = vi.spyOn(Game, 'selectClass');
        const player = Game.player;
        expect(Game.startMenuTutorial()).toBe(true);
        expect(Game._getRunAscension()).toBe(0);
        expect(Game._getRunDifficultyTier()).toBe('operator');
        expect(Game._customHotHandsDmg).toBe(0);
        localStorage.setItem('mvm_save_v1__A', 'training must not replace campaign');
        localStorage.setItem('mvm_sparks', '999');
        Game._saveFirstLaunchLesson();
        if (outcome === 'complete') FirstLaunch.finish(); else Game._exitFirstLaunchTutorial();
        expect(select).not.toHaveBeenCalled();
        expect(Game.player).toBe(player);
        expect(Game._getRunAscension()).toBe(20);
        expect(Game._customHotHandsDmg).toBe(3);
        expect(Game.currentState).toBe(STATE.MENU);
        expect(JSON.stringify([...Array(backing.length)].map((_, index) => [backing.key(index), backing.getItem(backing.key(index))]))).toBe(before);
    });
});

describe('one explicit coaching action', () => {
    it('uses explicit Continue without consuming unrelated taps or interrupting an action', () => {
        Game.startFirstLaunchTutorial();
        const next = vi.fn();
        Game._renderFirstLaunchLesson({ title: 'One step', story: 'Keep your attack.', action: 'Tap CONTINUE when ready.', canContinue: true, onContinue: next });
        document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        expect(next).not.toHaveBeenCalled();
        Game._combatActionDepth = 1;
        document.getElementById('first-launch-continue').click();
        expect(next).not.toHaveBeenCalled();
        Game._combatActionDepth = 0;
        document.getElementById('first-launch-continue').click();
        document.getElementById('first-launch-continue').click();
        expect(next).toHaveBeenCalledTimes(1);
        Game._firstLaunchWrongDrop({ target: 'CELL LOCK at the top', dieName: 'ATTACK' });
        expect(document.querySelector('.first-launch-feedback').textContent).toBe('Drag ATTACK onto CELL LOCK at the top.');
    });

    it('suppresses queued hints and menu unlock announcements without acknowledging them', () => {
        localStorage.setItem('mvm_hints_pending_v1', '["first_shield"]');
        localStorage.setItem('mvm_unlock_announcements_v1', '["daily"]');
        Game.startFirstLaunchTutorial();
        Hints.trigger('first_shield');
        Unlocks.applyMenuVisibility();
        expect(document.querySelector('.hint-toast.open')).toBeNull();
        expect(document.querySelector('.just-unlocked')).toBeNull();
        Game._exitFirstLaunchTutorial();
        expect(localStorage.getItem('mvm_hints_seen')).toBeNull();
        expect(Hints._queue).toEqual(['first_shield']);
        expect(Hints._activeId).toBeNull();
        expect(Unlocks._pending).toEqual(['daily']);
        expect(Hints._suspended).toBe(false);
        expect(Unlocks._announcementsSuspended).toBe(false);
    });
});
