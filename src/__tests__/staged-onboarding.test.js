import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { STATE } from '../constants.js';
import { Breakout } from '../services/breakout.js';
import { Hints } from '../services/hints.js';
import { Unlocks } from '../services/unlocks.js';
import { ClassAbility } from '../ui/class-ability.js';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';
import { mountGamePage, trackBrowserListeners } from './helpers/browser-events.js';
import { renderFrames } from './helpers/combat-renderer.js';

let cleanup;
let lesson;
beforeEach(() => {
    setupCombatFixture({ maxHp: 30, state: STATE.MENU, profiles: ['cosmetics', 'ui', 'renderer'] });
    Game.canvas = mountGamePage();
    Game.renderDiceUI.mockRestore();
    Game._combatStartedAt = 0;
    Game._saveProblem = null;
    Game._stagedOnboarding = false;
    Game._renderFirstLaunchLesson = vi.fn(value => { lesson = value; });
    Game._clearFirstLaunchLesson = vi.fn();
    cleanup = trackBrowserListeners();
    Game.bindKeyboardShortcuts();
    ClassAbility.init(Game);
    ClassAbility.endCombat();
    Object.assign(Breakout, { _active: false, _staged: false, _room: null, _advancing: false });
    window.Game = Game;
    vi.spyOn(Game, '_startMenuPulse').mockImplementation(() => {});
    vi.stubGlobal('requestAnimationFrame', fn => setTimeout(fn, 0));
});

afterEach(() => {
    Breakout.cancelStaged();
    cleanup();
    ClassAbility.endCombat();
    Hints._dismiss(false);
    Unlocks._pending = [];
    if (Hints._visibilityHandler) document.removeEventListener('visibilitychange', Hints._visibilityHandler);
    Hints._visibilityHandler = null;
    delete Game._renderFirstLaunchLesson;
    delete Game._clearFirstLaunchLesson;
    delete window.Game;
    vi.unstubAllGlobals();
    teardownCombatFixture();
});

async function settle(ms) {
    for (let elapsed = 0; elapsed < ms; elapsed += 50) {
        await renderFrames([Math.min(50, ms - elapsed)]);
    }
}

function select(index) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: String(index + 1), bubbles: true }));
}

async function use(type) {
    const die = Game.dicePool.find(item => item.type === type && !item.used);
    expect(die, 'usable ' + type).toBeTruthy();
    Game.useDie(die, document.createElement('div'), Game._isAttackSlot(type) ? Game.enemy
        : Game._dieSlot(type) === 'minion' ? null : Game.player);
    await settle(2200);
    expect(die.used, type + ' consumed').toBe(true);
}

function resume(roomIndex, roomId, options = {}) {
    return Breakout.start(Game, { staged: true, progress: { v: 1, roomIndex, roomId }, ...options });
}

describe('first-launch combat curriculum', () => {
    it.each([
        [0, 'first-attack'], [1, 'shield-and-turn']
    ])('resumes lesson %i from its versioned room checkpoint', (roomIndex, roomId) => {
        const progress = vi.fn();
        expect(resume(roomIndex, roomId, { onProgress: progress })).toBe(true);
        expect(Breakout.currentRoomIdx()).toBe(roomIndex);
        expect(progress).toHaveBeenCalledWith({ v: 1, roomIndex, roomId });
        expect(Game.turnCount).toBe(0);
        expect(Game.enemy.currentHp).toBe(Game.enemy.maxHp);
        expect(Game.dicePool.every(die => !die.used)).toBe(true);
    });

    it('starts at the first lesson when checkpoint identity is stale', () => {
        resume(3, 'old-lesson');
        expect(Breakout.getProgress()).toEqual({ v: 1, roomIndex: 0, roomId: 'first-attack' });
    });

    it.each(['before', 'after'])('requires both the saved lesson and the full kill animation when retrying %s impact', async when => {
        const saved = [];
        let full = false;
        Breakout.start(Game, { staged: true, onProgress: progress => {
            if (full) return false;
            saved.push(progress.roomIndex);
            return true;
        } });
        full = true;
        const dead = Game.enemy;
        Game.useDie(Game.dicePool[0], document.createElement('div'), dead);
        await settle(when === 'before' ? 50 : 2400);
        expect(dead.currentHp).toBe(0);
        expect(Breakout.currentRoomIdx()).toBe(0);
        expect(saved).toEqual([0]);
        const retry = document.querySelector('#save-recovery[open] #retry-save');
        retry.click();
        expect(saved).toEqual([0]);
        full = false;
        retry.click();
        retry.click();
        expect(saved).toEqual([0, 1]);
        if (when === 'before') expect(Breakout.currentRoomIdx()).toBe(0);
        await settle(2500);
        expect(Game.enemy).not.toBe(dead);
        expect(Breakout.currentRoomIdx()).toBe(1);
        expect(Breakout.getProgress().roomId).toBe('shield-and-turn');
        expect(saved).toEqual([0, 1]);
    });

    it('opens with exactly one attack and no timing, reroll selection, or enemy phase', async () => {
        const progress = vi.fn();
        Breakout.start(Game, { staged: true, onProgress: progress });
        expect(progress).toHaveBeenCalledWith({ v: 1, roomIndex: 0, roomId: 'first-attack' });
        expect(Game.dicePool.map(die => die.type)).toEqual(['TAC_ATTACK']);
        expect(document.querySelector('.first-launch-die-label').textContent).toBe('ATTACK');
        expect(lesson.action).toBe('Drag ATTACK onto the lock.');
        expect(Breakout.allowsFeature('timing')).toBe(false);
        expect(Game._canSelectDie(Game.dicePool[0])).toBe(false);
        const target = Game.enemy;
        await Game.endTurn();
        expect(Game.turnCount).toBe(0);
        expect(Game.enemy).toBe(target);
        await use('TAC_ATTACK');
        expect(target.currentHp).toBe(0);
        expect(Game.startQTE).toBeUndefined();
        expect(Breakout.currentRoomIdx()).toBe(1);
    });

    it('blocks the full strike and deals one decisive counterattack', async () => {
        const complete = vi.fn();
        const save = vi.fn();
        resume(1, 'shield-and-turn', { onComplete: complete, onProgress: save });
        const target = Game.enemy;
        expect(target.currentHp).toBe(5);
        expect(Game.dicePool.map(d => d.type)).toEqual(['TAC_DEFEND']);
        const rerolls = Game.rerolls;
        await Game.endTurn();
        expect(Game.turnCount).toBe(0);
        await use('TAC_DEFEND');
        expect(Game.player.shield).toBe(5);
        expect(Game.rerolls).toBe(rerolls);
        expect(lesson.action).toBe('Press END TURN.');
        expect(Breakout._spotlightTarget).toBe('end_turn');
        const pending = Game.endTurn();
        expect(Breakout._spotlightTarget).toBeNull();
        for (let i = 0; i < 5; i++) Game.endTurn();
        await settle(10000);
        await pending;
        expect(Game.player.currentHp).toBe(30);
        expect(Game.turnCount).toBe(1);
        expect(Game.dicePool.map(d => d.type)).toEqual(['TAC_ATTACK']);
        expect(lesson.action).toContain('Drag ATTACK');
        expect(Breakout._spotlightTarget).toBe('die:attack');
        expect(Breakout.canEndTurn()).toBe(false);
        await use('TAC_ATTACK');
        expect(target.currentHp).toBe(0);
        expect(complete).toHaveBeenCalledTimes(1);
        expect(save).toHaveBeenLastCalledWith({ v: 1, roomIndex: 1, roomId: 'shield-and-turn', complete: true });
    });

    it('accepts the loop, body and keyhole while rejecting a drop on the wall', () => {
        resume(0, 'first-attack');
        expect(Game.enemy.shape).toBe('lock');
        for (const [x,y] of [[0,-292],[-99,-231],[0,0],[182,136],[-181,-88]]) {
            Game.mouseX = Game.enemy.x + x;
            Game.mouseY = Game.enemy.y + y;
            expect(Game.getDropTarget()).toBe(Game.enemy);
        }
        Game.mouseX = 80;
        expect(Game.getDropTarget()).toBeNull();
    });

    it.each([[0,'first-attack'],[1,'shield-and-turn']])('keeps lesson %i gated through pauses, stray keys and repeat taps', async (index,id) => {
        resume(index,id);
        const die = Game.dicePool[0];
        const settings = document.getElementById('modal-settings');
        settings.classList.remove('hidden');
        Game.useDie(die,document.createElement('div'),index ? Game.player : Game.enemy);
        expect(die.used).toBe(false);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(settings.classList.contains('hidden')).toBe(true);
        const oldRerolls = Game.rerolls;
        for (let i = 0; i < 5; i++) {
            Game.endTurn();
            Game.rerollDice();
            lesson.onContinue();
            document.dispatchEvent(new MouseEvent('pointerdown',{bubbles:true}));
        }
        await settle(750);
        expect(Game.turnCount).toBe(0);
        expect(Game.dicePool[0]).toBe(die);
        expect(Game.rerolls).toBe(oldRerolls);
        expect(die.used).toBe(false);
        expect(Breakout._beatIdx).toBe(0);
        expect(Breakout.canSelectDie(die)).toBe(false);
        expect(Breakout.canUseDie(die)).toBe(true);
        expect(Breakout.canReroll()).toBe(false);
        expect(Breakout.canEndTurn()).toBe(false);
        for (let i = 0; i < 5; i++) Game.useDie(die,document.createElement('div'),index ? Game.player : Game.enemy);
        await settle(2500);
        expect(die.used).toBe(true);
        expect(Game.player.shield).toBe(index ? 5 : 0);
        expect(Breakout.currentRoomIdx()).toBe(1);
        expect(Breakout._beatIdx).toBe(index);
    });

    it('cancels an in-flight attack after settlement and clears its coach before restoring another flow', async () => {
        resume(0, 'first-attack');
        Game.useDie(Game.dicePool[0], document.createElement('div'), Game.enemy);
        expect(Game.inputLocked).toBe(true);
        const target = Game.enemy;
        Breakout.cancelStaged();
        await settle(4000);
        expect(target.currentHp).toBe(0);
        expect(Game.startQTE).toBeUndefined();
        expect(Game._stagedOnboarding).toBe(false);
        expect(Game._clearFirstLaunchLesson).toHaveBeenCalledTimes(1);
        expect(Breakout.isActive()).toBe(false);
    });

    it.each([
        [0, 'first-attack', 'TAC_ATTACK', 'player', 'CELL LOCK at the top'],
        [0, 'first-attack', 'TAC_ATTACK', null, 'CELL LOCK at the top'],
        [1, 'shield-and-turn', 'TAC_DEFEND', 'enemy', 'your cyan character at the bottom'],
        [1, 'shield-and-turn', 'TAC_DEFEND', null, 'your cyan character at the bottom']
    ])('corrects lesson %i %s %s drops on %s without consuming the die', (index, id, type, target, expected) => {
        resume(index, id);
        const feedback = Game._firstLaunchWrongDrop = vi.fn();
        const die = Game.dicePool.find(item => item.type === type);
        const hp = Game.player.currentHp;
        const mana = Game.player.mana;
        Game.useDie(die, document.createElement('div'), target ? Game[target] : null);
        expect(feedback).toHaveBeenCalledWith({ target: expected, dieName: Game._dieSlot(type).toUpperCase() });
        expect(die.used).toBe(false);
        expect(Game.player.currentHp).toBe(hp);
        expect(Game.player.mana).toBe(mana);
        expect(Game.startQTE).toBeUndefined();
        delete Game._firstLaunchWrongDrop;
    });

    it('restarts a lost practice lesson at full health without letting stale actions through', async () => {
        resume(1, 'shield-and-turn');
        const enemy = Game.enemy;
        Game.player.currentHp = 0;
        Game.gameOver();
        expect(lesson.action).toBe('This lesson will restart with full health.');
        Game.useDie(Game.dicePool[0], document.createElement('div'), null);
        expect(Game.dicePool[0].used).toBe(false);
        await settle(1150);
        expect(Game.enemy).not.toBe(enemy);
        expect(Game.player.currentHp).toBe(Game.player.maxHp);
        expect(Breakout.currentRoomIdx()).toBe(1);
        expect(lesson.action).toContain('Drag DEFEND');
    });

    it.each([1, 1.5, 2])('completes every real lesson at %sx pace without prompts or synthetic kills', async pace => {
        Game.combatPaceMult = pace;
        const progress = [];
        const complete = vi.fn();
        const render = Game._renderFirstLaunchLesson;
        Breakout.start(Game, { staged: true, onProgress: value => progress.push(value), onComplete: complete });
        for (let step = 0; step < 80 && Breakout.isActive(); step++) {
            const beat = Breakout._room.sequence[Breakout._beatIdx];
            if (beat.wait === 'tap') { await settle(lesson.continueDelay); lesson.onContinue(); }
            else if (beat.wait === 'die_selected:attack') { select(0); await settle(50); }
            else if (beat.wait === 'reroll') { Game.rerollDice(); await settle(600); }
            else if (beat.wait === 'enemy_turn') {
                const pending = Game.endTurn();
                await settle(10000);
                await pending;
            } else {
                const required = beat.wait.startsWith('die_used:') ? beat.wait.slice('die_used:'.length) : null;
                const die = Game.dicePool.find(item => !item.used && (!required || Game._dieSlot(item.type) === required));
                if (die) await use(die.type);
                else {
                    const pending = Game.endTurn();
                    await settle(10000);
                    await pending;
                }
            }
        }
        expect(complete).toHaveBeenCalledTimes(1);
        expect(progress.map(value => value.roomIndex)).toEqual([0, 1, 1]);
        expect(progress.at(-1)).toEqual({ v: 1, roomIndex: 1, roomId: 'shield-and-turn', complete: true });
        expect(Game.player.currentHp).toBeGreaterThan(0);
        expect(Game._stagedOnboarding).toBe(false);
        expect(Game._breakoutForcedDice).toBeNull();
        expect(Game._clearFirstLaunchLesson).toHaveBeenCalledTimes(1);
        expect(render.mock.calls.some(([value]) => value.story.includes('timing missed'))).toBe(false);
        expect(Game.player.hasRelic('cellkey_shard')).toBeFalsy();
    }, 20000);
});
