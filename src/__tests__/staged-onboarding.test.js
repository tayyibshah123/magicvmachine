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
        [0, 'first-attack'], [1, 'shield-and-turn'], [2, 'optional-timing'],
        [3, 'keep-and-reroll'], [4, 'mana-and-skill'], [5, 'ally-and-apply']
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
        expect(lesson.action).toBe('Drag the ATTACK die onto the lock.');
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

    it('teaches real shield absorption and a new hand before combining actions', async () => {
        resume(1, 'shield-and-turn');
        const attack = Game.dicePool.find(die => die.type === 'TAC_ATTACK');
        Game.useDie(attack, document.createElement('div'), Game.enemy);
        expect(attack.used).toBe(false);
        const rerolls = Game.rerolls;
        await use('TAC_DEFEND');
        expect(Game.player.shield).toBe(5);
        expect(Game.rerolls).toBe(rerolls);
        const oldHand = Game.dicePool;
        const pending = Game.endTurn();
        await settle(10000);
        await pending;
        expect(Game.player.currentHp).toBe(30);
        expect(Game.dicePool).not.toBe(oldHand);
        expect(Game.startQTE).toBeUndefined();
        expect(lesson.action).toContain('Use ATTACK');
        await use('TAC_ATTACK');
        expect(lesson.action).toContain('DEFEND');
        expect(Breakout._spotlightTarget).toBe('die:defend');
        await use('TAC_DEFEND');
        expect(lesson.action).toBe('Press END TURN.');
        expect(Breakout._spotlightTarget).toBe('end_turn');
        const next = Game.endTurn();
        expect(Breakout._spotlightTarget).toBeNull();
        await settle(10000);
        await next;
        expect(lesson.action).toContain('Use ATTACK');
        expect(Breakout._spotlightTarget).toBe('die:attack');
    });

    it('requires a real free keep before rerolling and replaces only the other die', async () => {
        resume(3, 'keep-and-reroll');
        const kept = Game.dicePool[0];
        const other = Game.dicePool[1];
        const available = Game.rerolls;
        Game.rerollDice();
        await settle(600);
        expect(Game.rerolls).toBe(available);
        expect(Breakout._beatIdx).toBe(0);
        select(0);
        await settle(50);
        expect(kept.selected).toBe(true);
        expect(Breakout._beatIdx).toBe(1);
        Game.rerollDice();
        expect(Breakout._beatIdx).toBe(1);
        await settle(600);
        expect(Game.rerolls).toBe(available - 1);
        expect(Game.dicePool[0]).toBe(kept);
        expect(kept).toMatchObject({ type: 'TAC_ATTACK', selected: true });
        expect(Game.dicePool[1]).toBe(other);
        expect(other.type).toBe('TAC_ATTACK');
        expect(Breakout._beatIdx).toBe(2);
        expect(Game.activeCombos).toEqual([]);
        await use('TAC_ATTACK');
        expect(lesson.action).toBe('Drag ATTACK onto the lock.');
        expect(Breakout._spotlightTarget).toBe('die:attack');
    });

    it('requires two actual Mana gains and charges the paid skill once', async () => {
        resume(4, 'mana-and-skill');
        expect(Game.player.mana).toBe(0);
        const skill = Game.dicePool[2];
        Game.useDie(skill, document.createElement('div'), Game.enemy);
        expect(skill.used).toBe(false);
        await use('TAC_MANA');
        expect(Game.player.mana).toBe(1);
        expect(Breakout._beatIdx).toBe(1);
        await use('TAC_MANA');
        expect(Game.player.mana).toBe(2);
        expect(Game.enemy.intelDebuff || 0).toBe(0);
        expect(Breakout._beatIdx).toBe(2);
        await use('EARTHQUAKE');
        expect(Game.player.mana).toBe(0);
    });

    it('blocks teaching moves while settings are open and resumes the same instruction', async () => {
        resume(3, 'keep-and-reroll');
        const settings = document.getElementById('modal-settings');
        settings.classList.remove('hidden');
        select(0);
        expect(Game.dicePool[0].selected).toBe(false);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(settings.classList.contains('hidden')).toBe(true);
        select(0);
        await settle(100);
        expect(Breakout.canReroll()).toBe(true);
        settings.classList.remove('hidden');
        Game.rerollDice();
        expect(Game._rerollTimeout).toBeNull();
        expect(Game.dicePool[0].selected).toBe(true);
        expect(Breakout._beatIdx).toBe(1);
    });

    it('does not let repeated drops spend both Mana dice on the first instruction', async () => {
        resume(4, 'mana-and-skill');
        const [first, second] = Game.dicePool;
        const tile = document.createElement('div');
        Game.useDie(first, tile, Game.player);
        for (let index = 0; index < 5; index++) Game.useDie(second, tile, Game.player);
        expect(first.used).toBe(true);
        expect(second.used).toBe(false);
        expect(Breakout._beatIdx).toBe(0);
        expect(Game.player.mana).toBe(1);
        await settle(100);
        expect(lesson.action).toContain('second MANA');
        await use('TAC_MANA');
        expect(Game.player.mana).toBe(2);
    });

    it.each([
        [4, 'mana-and-skill', 'TAC_MANA'],
        [5, 'ally-and-apply', 'TAC_MINION']
    ])('preserves the required action in lesson %i when an unlucky reroll is attempted', async (index, id, type) => {
        resume(index, id);
        const dice = Game.dicePool.map(die => ({ ...die }));
        const rerolls = Game.rerolls;
        vi.spyOn(Math, 'random').mockReturnValue(0.999);
        expect(Breakout.canReroll()).toBe(false);
        Game.rerollDice();
        await settle(600);
        expect(Game.rerolls).toBe(rerolls);
        expect(Game.dicePool).toEqual(dice);
        expect(Breakout._beatIdx).toBe(0);
        await use(type);
        expect(Breakout._beatIdx).toBe(1);
        expect(Game.dicePool.some(die => die.type === type && die.used)).toBe(true);
    });

    it('keeps only the directed Attack, even under repeated keys and turn presses', async () => {
        resume(3, 'keep-and-reroll');
        Game.restoreCombatButtons();
        const [attack, defend] = Game.dicePool;
        const rerolls = Game.rerolls;
        select(1);
        expect(defend.selected).toBe(false);
        select(0);
        for (let index = 0; index < 5; index++) select(0);
        await settle(50);
        document.getElementById('btn-end-turn').click();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
        expect(attack.selected).toBe(true);
        expect(Game.turnCount).toBe(0);
        expect(Breakout._beatIdx).toBe(1);
        // An attempted second activation while the animation is pending cannot
        // spend another charge, replace the committed result, or advance twice.
        Game.rerolls++;
        for (let index = 0; index < 5; index++) Game.rerollDice();
        await settle(600);
        expect(Game.rerolls).toBe(rerolls);
        expect(Game.dicePool.map(die => die.type)).toEqual(['TAC_ATTACK', 'TAC_ATTACK']);
        expect(Breakout._beatIdx).toBe(2);
        await Game.endTurn();
        expect(Game.turnCount).toBe(0);
        expect(Breakout.canReroll()).toBe(false);
        expect(Game.dicePool.every(die => Breakout.canUseDie(die))).toBe(true);
    });

    it('cancels an in-flight attack after settlement and clears its coach before restoring another flow', async () => {
        resume(2, 'optional-timing');
        const before = Breakout._beatIdx;
        document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
        const oldContinue = lesson.onContinue;
        for (let index = 0; index < 5; index++) oldContinue();
        expect(Breakout._beatIdx).toBe(before);
        await settle(lesson.continueDelay);
        lesson.onContinue();
        oldContinue();
        expect(Breakout._beatIdx).toBe(1);
        Game.useDie(Game.dicePool[0], document.createElement('div'), Game.enemy);
        expect(Game.inputLocked).toBe(true);
        const target = Game.enemy;
        Breakout.cancelStaged();
        await settle(4000);
        expect(target.currentHp).toBe(5);
        expect(Game.startQTE).toBeUndefined();
        expect(Game._stagedOnboarding).toBe(false);
        expect(Game._clearFirstLaunchLesson).toHaveBeenCalledTimes(1);
        expect(Breakout.isActive()).toBe(false);
    });

    it.each([
        [0, 'first-attack', 'TAC_ATTACK', 'player', 'CELL LOCK at the top'],
        [0, 'first-attack', 'TAC_ATTACK', null, 'CELL LOCK at the top'],
        [1, 'shield-and-turn', 'TAC_DEFEND', 'enemy', 'your cyan character at the bottom'],
        [4, 'mana-and-skill', 'TAC_MANA', 'enemy', 'your cyan character at the bottom'],
        [5, 'ally-and-apply', 'TAC_MINION', 'enemy', 'the open space between you and the enemy']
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
        resume(5, 'ally-and-apply');
        const enemy = Game.enemy;
        Game.player.currentHp = 0;
        Game.gameOver();
        expect(lesson.action).toBe('This lesson will restart with full health.');
        Game.useDie(Game.dicePool[0], document.createElement('div'), null);
        expect(Game.dicePool[0].used).toBe(false);
        await settle(1150);
        expect(Game.enemy).not.toBe(enemy);
        expect(Game.player.currentHp).toBe(Game.player.maxHp);
        expect(Breakout.currentRoomIdx()).toBe(5);
        expect(lesson.action).toContain('Drag MINION');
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
        expect(progress.map(value => value.roomIndex)).toEqual([0, 1, 2, 3, 4, 5, 5]);
        expect(progress.at(-1)).toEqual({ v: 1, roomIndex: 5, roomId: 'ally-and-apply', complete: true });
        expect(Game.player.currentHp).toBeGreaterThan(0);
        expect(Game._stagedOnboarding).toBe(false);
        expect(Game._breakoutForcedDice).toBeNull();
        expect(Game._clearFirstLaunchLesson).toHaveBeenCalledTimes(1);
        expect(render.mock.calls.some(([value]) => value.story.includes('timing missed'))).toBe(false);
        expect(Game.player.hasRelic('cellkey_shard')).toBeFalsy();
    }, 20000);
});
