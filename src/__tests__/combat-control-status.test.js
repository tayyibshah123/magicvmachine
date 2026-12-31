import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { Enemy } from '../entities/enemy.js';
import { Minion } from '../entities/minion.js';
import { STATE } from '../constants.js';
import { ParticleSys } from '../effects/particles.js';
import { Hints } from '../services/hints.js';
import { CombatStats } from '../services/combat-stats.js';
import { DieActions } from '../ui/die-actions.js';
import { bindPortrait, outcomePortrait, tickPortraits } from '../ui/operator-motion.js';
import { mountSectorLight, paintBackdrop, tickSectorLights } from '../effects/facets.js';
import { installCanvasContext, setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';
import { mountGamePage, trackBrowserListeners } from './helpers/browser-events.js';

let hidden;

beforeEach(() => {
    setupCombatFixture({ enemyTemplate: { name: 'Test target', hp: 100, dmg: 9, kind: 'detonator' },
        profiles: ['cosmetics'] });
    hidden = false;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    vi.spyOn(Hints, 'trigger').mockImplementation(() => {});
});

afterEach(teardownCombatFixture);

describe('sector atmosphere', () => {
    it('animates the selected class once, suspends obscured portraits and retires the defeat overlay', () => {
        const ctx = installCanvasContext();
        ctx.clearRect = vi.fn();
        ctx.globalAlpha = 1;
        const host = document.createElement('div');
        const canvas = document.createElement('canvas');
        canvas.id = 'select-portrait';
        host.append(canvas);
        document.body.append(host);
        try {
            Object.defineProperty(canvas, 'checkVisibility', { value: () => true });
            bindPortrait(canvas, 'tactician', 90);
            bindPortrait(canvas, 'arcanist', 90);
            ctx.clearRect.mockClear();
            tickPortraits(100, false, true);
            hidden = true;
            tickPortraits(100, false, false);
            hidden = false;
            expect(ctx.clearRect).not.toHaveBeenCalled();
            tickPortraits(100, false, false);
            expect(ctx.clearRect).toHaveBeenCalledOnce();
            canvas.remove();
            outcomePortrait(host, 'arcanist', 'defeat');
            const overlay = host.querySelector('canvas.defeat');
            Object.defineProperty(overlay, 'checkVisibility', { value: () => true });
            for (let i = 0; i < 7; i++) tickPortraits(100, true, false);
            expect(overlay.isConnected).toBe(true);
            tickPortraits(150, true, false);
            expect(overlay.isConnected).toBe(false);
        } finally {
            host.remove();
            tickPortraits(0, false, false);
        }
    });

    it('keeps moving lights registered to the same tile, including static and low-cost frames', () => {
        const ctx = installCanvasContext();
        for (const op of ['drawImage','translate','rotate','save','restore']) ctx[op] = vi.fn();
        const loaded = vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(0);
        expect(paintBackdrop(ctx, 1, 360, 640, 100)).toBe(false);
        loaded.mockReturnValue(1536);
        for (let sector = 0; sector <= 5; sector++) {
            ctx.translate.mockClear();
            expect(paintBackdrop(ctx,sector,360,640,0,{hit:1,boss:true})).toBe(true);
            expect(ctx.translate).not.toHaveBeenCalled();
            const [, x, y, width, height] = ctx.drawImage.mock.calls.at(-1);
            const left = sector%3 * 512, top = Math.floor(sector/3) * 512;
            expect(x).toBeGreaterThan(left);
            expect(x + width).toBeLessThan(left + 512);
            expect(y).toBeGreaterThan(top);
            expect(y + height).toBeLessThan(top + 512);
            for (const low of [false,true]) {
                ctx.translate.mockClear();
                ctx.rotate.mockClear();
                paintBackdrop(ctx,sector,360,640,1830,{low,boss:true,phase:2});
                expect(ctx.translate.mock.calls[0]).toEqual([left-x,top-y]);
                expect(ctx.translate.mock.calls.length).toBeGreaterThan(1);
                const first = [ctx.translate.mock.calls.slice(),ctx.rotate.mock.calls.slice()];
                ctx.translate.mockClear();
                ctx.rotate.mockClear();
                paintBackdrop(ctx,sector,360,640,4370,{low,boss:true,phase:2});
                expect([ctx.translate.mock.calls,ctx.rotate.mock.calls]).not.toEqual(first);
                expect(ctx.save.mock.calls.length).toBe(ctx.restore.mock.calls.length);
            }
        }
    });

    it('starts map lights only when visible and stops on removal or handoff', () => {
        const ctx = installCanvasContext();
        ctx.clearRect = vi.fn();
        const screen = document.createElement('div');
        const host = document.createElement('div');
        screen.append(host);
        document.body.append(screen);
        vi.stubGlobal('CanvasRenderingContext2D', class {});
        try {
            mountSectorLight(host, 6);
            expect(host.childElementCount).toBe(0);
            mountSectorLight(host, 2);
            mountSectorLight(host, 2);
            expect(host.childElementCount).toBe(1);
            for (let i=0; i<8; i++) tickSectorLights(50, false);
            expect(ctx.clearRect).not.toHaveBeenCalled();
            screen.classList.add('active');
            tickSectorLights(50, false);
            expect(ctx.clearRect).toHaveBeenCalledOnce();
            hidden = true;
            tickSectorLights(100, false);
            hidden = false;
            screen.classList.remove('active');
            tickSectorLights(100, false);
            expect(ctx.clearRect).toHaveBeenCalledOnce();
            screen.classList.add('active');
            host.remove();
            tickSectorLights(100, false);
            screen.append(host);
            tickSectorLights(100, false);
            expect(ctx.clearRect).toHaveBeenCalledOnce();
        } finally {
            screen.remove();
            tickSectorLights(0, false);
            vi.unstubAllGlobals();
        }
    });
});

async function advance(ms) {
    await vi.advanceTimersByTimeAsync(ms);
}

function stubTurnPresentation() {
    vi.spyOn(Game, 'sleep').mockResolvedValue();
    vi.spyOn(Game, 'updateHUD').mockImplementation(() => {});
    vi.spyOn(Game, 'startTurn').mockImplementation(() => {});
    return vi.spyOn(Game, '_recoverFromCombatError').mockImplementation(() => {});
}

describe('combat turn input', () => {
    it('opens a panel on touch release once, ignores a swipe and still accepts a keyboard click', () => {
        const button = document.createElement('button');
        button.onclick = vi.fn();
        Game._bindCombatButtonTouch(button);
        const point = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
        document.elementFromPoint = () => button;
        const send = (type, x = 12) => {
            const event = new MouseEvent(type, { clientX: x, clientY: 12, cancelable: true, detail: 1 });
            Object.assign(event, { pointerType: 'touch', pointerId: 1, isPrimary: true });
            return button.dispatchEvent(event);
        };
        try {
            send('pointerdown');
            send('pointerup');
            expect(button.onclick).toHaveBeenCalledOnce();
            expect(send('touchend')).toBe(false);
            expect(send('click')).toBe(false);
            send('pointerdown');
            send('pointermove', 45);
            send('pointerup');
            expect(send('touchend')).toBe(true);
            expect(button.onclick).toHaveBeenCalledOnce();
            button.click();
            expect(button.onclick).toHaveBeenCalledTimes(2);
        } finally {
            if (point) Object.defineProperty(document, 'elementFromPoint', point);
            else delete document.elementFromPoint;
        }
    });

    it.each(['pointercancel', 'hidden pointerup'])('does not play a die after %s interrupts its drag', async interruption => {
        const presentationVisibilityWasBound = Game._presentationVisibilityBound;
        const cleanup = trackBrowserListeners();
        try {
            Game.canvas = mountGamePage();
            for (const method of ['renderDiceUI', 'updateHUD', '_spawnDieUseBurst', 'saveGame']) {
                vi.spyOn(Game, method).mockImplementation(() => {});
            }
            vi.spyOn(Game.canvas, 'getBoundingClientRect').mockReturnValue({
                left: 0, top: 0, right: 1080, bottom: 1920, width: 1080, height: 1920
            });
            Game.bindEvents();
            Game.bindTabVisibility();
            const die = { id: 1, type: 'TAC_DEFEND', used: false, selected: false };
            Game.dicePool = [die];
            const tile = document.createElement('div');
            const ghost = document.createElement('div');
            document.body.append(tile, ghost);
            Game.dragState = { active: true, die, dieElement: tile, ghostElement: ghost,
                startX: 0, startY: 0, hoverTarget: Game.player };
            if (interruption === 'hidden pointerup') {
                hidden = true;
                document.dispatchEvent(new Event('visibilitychange'));
            }
            const event = new Event(interruption === 'pointercancel' ? 'pointercancel' : 'pointerup');
            Object.assign(event, { clientX: Game.player.x, clientY: Game.player.y });
            window.dispatchEvent(event);
            await advance(0);
            expect(die.used).toBe(false);
            expect(Game.player.shield).toBe(0);
            expect(Game.dragState.active).toBe(false);
            expect(Game.dragState.hoverTarget).toBeNull();
            expect(Game.dragState.ghostElement).toBeNull();
            expect(ghost.isConnected).toBe(false);
            expect(tile.style.opacity).toBe('1');
        } finally {
            hidden = false;
            cleanup();
            if (!presentationVisibilityWasBound) Game._presentationVisibilityBound = false;
        }
    });

    it('uses the resume touch only to dismiss a pause gate during a settled attack', async () => {
        const cleanup = trackBrowserListeners();
        try {
            Game.canvas = mountGamePage();
            Game.bindEvents();
            Game.bindTabVisibility();
            vi.spyOn(Game, 'saveGame').mockImplementation(() => {});
            let finish;
            const action = Game._runCombatAction(() => Game.player.takeDamage(6, Game.enemy),
                () => new Promise(resolve => { finish = resolve; }));
            await advance(0);
            Game.inputCooldown = 0;
            hidden = true;
            document.dispatchEvent(new Event('visibilitychange'));
            hidden = false;
            document.dispatchEvent(new Event('visibilitychange'));
            const overlay = document.getElementById('pause-overlay');
            overlay.dispatchEvent(new Event('pointerdown', { bubbles: true }));
            expect(Game.inputLocked).toBe(true);
            expect(Game.paused).toBe(true);
            overlay.dispatchEvent(new Event('touchstart', { bubbles: true }));
            expect(Game.paused).toBe(true);
            overlay.querySelector('button').click();
            expect(Game.paused).toBe(false);
            expect(Game.inputLocked).toBe(true);
            finish();
            await action;
            expect(Game.player.currentHp).toBe(94);
            expect(Game.inputLocked).toBe(false);
        } finally {
            hidden = false;
            cleanup();
        }
    });

    it.each(['pause', 'input', 'presentation', 'enemy phase'])('rejects rerolls during %s', block => {
        Game.rerolls = 2;
        const die = { id: 1, type: 'TAC_ATTACK', used: false };
        Game.dicePool = [die];
        if (block === 'pause') Game.paused = true;
        if (block === 'input') Game.inputLocked = true;
        if (block === 'presentation') Game._combatActionDepth = 1;
        if (block === 'enemy phase') Game._endTurnRunning = true;
        const render = vi.spyOn(Game, 'renderDiceUI').mockImplementation(() => {});

        Game.rerollDice();

        expect(Game.rerolls).toBe(2);
        expect(Game.dicePool).toEqual([die]);
        expect(render).not.toHaveBeenCalled();
    });

    it.each(['pause', 'input', 'presentation'])('rejects manual end turn during %s', async block => {
        if (block === 'pause') Game.paused = true;
        if (block === 'input') Game.inputLocked = true;
        if (block === 'presentation') Game._combatActionDepth = 1;
        const stop = vi.spyOn(Game, '_stopArchivistTimeControl');

        await Game.endTurn();

        expect(stop).not.toHaveBeenCalled();
        expect(Game._endTurnRunning).toBe(false);
        expect(Game.showPhaseBanner).not.toHaveBeenCalled();
    });

    it('changes phases once without either turn recap after a busy turn', async ({ onTestFinished }) => {
        const recover = stubTurnPresentation();
        onTestFinished(CombatStats.capturePracticeState());
        CombatStats.startTurn(Game.turnCount);
        CombatStats.recordDieUsed();
        Game.turnStats = { dmgDealt: 68, shieldGained: 5, rerollsUsed: 2 };
        Game.enemy.nextIntents = [{ type: 'charge', val: 0 }];

        await Game.endTurn();

        expect(recover).not.toHaveBeenCalled();
        expect(Game.showPhaseBanner).toHaveBeenCalledWith('ENEMY ACTS', expect.any(String), expect.any(Object));
        expect(Game.startTurn).toHaveBeenCalledOnce();
        expect(Game._endTurnRunning).toBe(false);
        expect(CombatStats.snapshotTurn().diceUsed).toBe(1);
        expect(document.querySelectorAll('#turn-summary-popup, .turn-digest')).toHaveLength(0);
    });

    it('restores the input lock if a presentation fails', async () => {
        const failure = new Error('visual failed');
        const action = Game._runCombatAction(() => Game.enemy.takeDamage(10, Game.player),
            () => Promise.reject(failure));
        await expect(action).rejects.toBe(failure);
        expect(Game.enemy.currentHp).toBe(90);
        expect(Game._combatActionDepth).toBe(0);
        expect(Game.inputLocked).toBe(false);
    });

    it('Starfall settles damage synchronously and presents all three meteors', async () => {
        Game.player.mana = 10;
        Game.player.diceUpgrades.push('METEOR');
        Game._customHotHandsDmg = 0;
        Game._customDmgOutMult = 1;
        Game.attacksThisTurn = 0;
        Game.diceUsedThisTurn = 0;
        Game.firstAttackDealt = false;
        for (const method of ['renderDiceUI', 'updateHUD', '_spawnDieUseBurst', '_checkHiddenLoreTriggers']) {
            vi.spyOn(Game, method).mockImplementation(() => {});
        }
        const visuals = vi.spyOn(Game, 'triggerVFX').mockImplementation(() => {});
        const win = vi.spyOn(Game, 'winCombat').mockImplementation(() => { Game.currentState = STATE.COMBAT_WIN; });
        const enemy = Game.enemy;
        const die = { id: 1, type: 'METEOR', used: false, selected: false };
        Game.dicePool = [die];

        Game.useDie(die, document.createElement('div'), enemy);
        expect(die.used).toBe(true);
        expect(enemy.currentHp).toBe(0);
        expect(visuals).not.toHaveBeenCalled();
        await advance(300);

        expect(enemy.currentHp).toBe(0);
        expect(win).not.toHaveBeenCalled();
        await advance(2000);

        expect(visuals.mock.calls.filter(call => call[0] === 'orbital_strike')).toHaveLength(3);
        expect(visuals.mock.calls.every(call => typeof call[3] !== 'function')).toBe(true);
        expect(win).toHaveBeenCalledTimes(1);
    });

});

describe('Archivist turn clock', () => {
    it('keeps a single readable clock next to End Turn while the button icon fades', async () => {
        document.body.innerHTML = '<div class="control-bar"><button id="btn-end-turn"></button></div>';
        const button = document.getElementById('btn-end-turn');
        Game.setButtonLabel(button, 'End');
        Game._startArchivistTimeControl();
        await advance(1100);
        expect(document.querySelectorAll('.control-bar > #turn-timer-overlay')).toHaveLength(1);
        expect(document.getElementById('turn-timer-overlay').textContent).toBe('29');
        expect(button.getAttribute('aria-describedby')).toBe('turn-timer-overlay');
        Game._stopArchivistTimeControl();
        expect(button.hasAttribute('aria-describedby')).toBe(false);
        expect(document.getElementById('turn-timer-overlay').classList.contains('hidden')).toBe(true);
    });

    it('does not charge committed attacks and defers an expired turn until input unlocks', async () => {
        const end = vi.spyOn(Game, 'endTurn').mockResolvedValue();
        Game._startArchivistTimeControl();
        await advance(29000);
        const action = Game._runCombatAction(() => {}, null, { minimumPresentationMs: 1500 });
        await advance(1400);
        expect(Game._archivistTimerRemaining).toBe(1000);
        expect(end).not.toHaveBeenCalled();
        await advance(200);
        await action;
        Game.inputLocked = true;
        await advance(1000);
        expect(Game._archivistTurnExpired).toBe(true);
        expect(end).not.toHaveBeenCalled();
        Game.inputLocked = false;
        expect(Game._tryResolveExpiredTurn()).toBe(true);
        Game._tryResolveExpiredTurn();
        await advance(1000);
        expect(end).toHaveBeenCalledTimes(1);
    });

    it('freezes exactly the action interval between Archivist ticks', async () => {
        Game._startArchivistTimeControl();
        await advance(245);
        let finish;
        const action = Game._runCombatAction(() => {}, () => new Promise(resolve => { finish = resolve; }));
        await advance(730);
        expect(Game._archivistTimerRemaining).toBe(29755);
        finish();
        await action;
        await advance(25);
        expect(Game._archivistTimerRemaining).toBe(29730);
    });

    it('does not charge paused time against the turn budget', async () => {
        Game._startArchivistTimeControl();
        await advance(1000);
        const remaining = Game._archivistTimerRemaining;
        Game.paused = true;
        await advance(60000);
        expect(Game._archivistTimerRemaining).toBe(remaining);
        Game.paused = false;
        await advance(100);
        expect(Game._archivistTimerRemaining).toBe(remaining);
        await advance(1000);
        expect(Game._archivistTimerRemaining).toBe(remaining - 1000);
    });

    it('rebases across hidden time even if no background interval was delivered', async () => {
        Game._startArchivistTimeControl();
        await advance(1000);
        const remaining = Game._archivistTimerRemaining;
        hidden = true;
        document.dispatchEvent(new Event('visibilitychange'));
        vi.setSystemTime(Date.now() + 60000);
        hidden = false;
        document.dispatchEvent(new Event('visibilitychange'));

        await advance(100);

        expect(Game._archivistTimerRemaining).toBe(remaining - 100);
    });

    it('drops a pending timeout when combat is replaced', async () => {
        const end = vi.spyOn(Game, 'endTurn').mockResolvedValue();
        Game._startArchivistTimeControl();
        Game.inputLocked = true;
        await advance(30000);
        Game._combatGen++;
        Game.enemy = new Enemy({ name: 'Replacement', hp: 50, dmg: 5 }, 0);
        Game.inputLocked = false;

        expect(Game._tryResolveExpiredTurn()).toBe(false);
        expect(Game._archivistTurnExpired).toBe(false);
        expect(end).not.toHaveBeenCalled();
    });

    it('shrinks successive budgets to the ten-second floor and resets for a new fight', () => {
        for (let i = 0; i < 25; i++) Game._startArchivistTimeControl();
        expect(Game._archivistTimerBudget).toBe(10000);
        Game._combatGen++;

        Game._startArchivistTimeControl();

        expect(Game._archivistTimerBudget).toBe(30000);
    });
});

it('keeps the original Core Guard number when picking a target', () => {
    const attack = {id:0, type:'TAC_ATTACK', used:false};
    Game.dicePool = [attack];
    Game.enemy.minions = [new Minion(70, 25, 1, false, 3), new Minion(140, 25, 2, false, 3)];
    Game.renderDiceUI();
    const source = document.querySelector('#dice-container [data-die-id="0"]');
    expect(DieActions.open(Game, attack, source)).toBe(true);
    const options = document.querySelectorAll('#die-action-target option');
    expect(options[1].textContent).toMatch(/^Core Guard 1 \(/);
    expect(options[2].textContent).toMatch(/^Core Guard 2 \(/);
    DieActions.close();
});

describe('Archivist hand lock', () => {
    it('locks the archived die for exactly one hand across drag, select, Apply and reroll', async () => {
        const type = 'TAC_DEFEND';
        Game.sealDice('DEFEND', 2);
        Game.player._archivedDieType = type;
        vi.spyOn(Game, '_pickDiceType').mockReturnValue('TAC_ATTACK');
        Game.rollDice(2);

        const archived = Game.dicePool[0];
        const tile = document.querySelector('#dice-container [data-die-id="0"]');
        expect(archived).toMatchObject({ type, sealed: true, archived: true, used: false });
        expect(tile.getAttribute('aria-disabled')).toBe('true');
        expect(tile.getAttribute('aria-label')).toContain('archived for this turn');
        expect(tile.querySelector('.die-archive-label').textContent).toBe('Archived');
        expect(Game._toggleDieSelection(archived)).toBe(false);
        expect(DieActions.open(Game, archived, tile)).toBe(false);
        Game.startDrag({ button: 0 }, archived, tile);
        expect(Game.dragState.active).toBe(false);
        const startingShield = Game.player.shield;
        Game.useDie(archived, tile, Game.player);
        expect(archived.used).toBe(false);
        expect(Game.player.shield).toBe(startingShield);
        expect(document.getElementById('reroll-badge').dataset.reroll).toBe('1');
        Game.rerollDice();
        await advance(520);
        expect(Game.dicePool[0]).toBe(archived);
        expect(archived.type).toBe(type);

        Game.rollDice(2);
        const nextHand = Game.dicePool[0];
        const nextTile = document.querySelector('#dice-container [data-die-id="0"]');
        expect(nextHand).toMatchObject({ type, sealed: true, used: false });
        expect(nextHand.archived).toBeFalsy();
        expect(nextTile.getAttribute('aria-disabled')).toBeNull();
        expect(DieActions.open(Game, nextHand, nextTile)).toBe(true);
        document.querySelector('#die-action-dialog [data-apply]').click();
        await advance(1000);
        expect(nextHand.used).toBe(true);
        expect(Game.player.shield).toBeGreaterThan(startingShield);
    });
});

describe('phase-bound status effects', () => {
    it('one-turn Stun replaces the queued attack and is consumed by the skipped enemy phase', async () => {
        const recover = stubTurnPresentation();
        Game.enemy.decideTurn();
        expect(Game.enemy.nextIntents[0].type).toBe('attack');
        Game.enemy.addEffect('stun', 1, 0, '', 'Skip turn');
        Game.enemy.updateEffects();
        expect(Game.enemy.hasEffect('stun').duration).toBe(1);
        expect(Game.enemy.nextIntents[0].type).toBe('stunned');

        await Game.endTurn();

        expect(recover).not.toHaveBeenCalled();
        expect(Game.player.currentHp).toBe(100);
        expect(Game.enemy.hasEffect('stun')).toBeFalsy();
        Game.enemy.decideTurn();
        expect(Game.enemy.nextIntents[0].type).toBe('attack');
    });

    it('two turns of Stun skip exactly two enemy phases', async () => {
        const recover = stubTurnPresentation();
        Game.enemy.addEffect('stun', 2, 0, '', 'Skip turns');
        await Game.endTurn();
        expect(Game.enemy.hasEffect('stun').duration).toBe(1);
        Game.enemy.updateEffects();
        Game.enemy.decideTurn();

        await Game.endTurn();

        expect(recover).not.toHaveBeenCalled();
        expect(Game.player.currentHp).toBe(100);
        expect(Game.enemy.hasEffect('stun')).toBeFalsy();
    });

    it('keeps Reality Shift through a playable turn and expires it after allied actions', async () => {
        const recover = stubTurnPresentation();
        Game.player.addEffect('reality_shift', 1, 1, '', 'Invert');
        Game.player.updateEffects();
        expect(Game.player.hasEffect('reality_shift').duration).toBe(1);
        Game.enemy.currentHp = 50;
        Game.enemy.takeDamage(5, Game.player);
        expect(Game.enemy.currentHp).toBe(55);
        Game.player.heal(10);
        expect(Game.player.currentHp).toBe(90);
        Game.enemy.nextIntents = [{ type: 'charge', val: 0 }];

        await Game.endTurn();

        expect(recover).not.toHaveBeenCalled();
        expect(Game.player.hasEffect('reality_shift')).toBeFalsy();
        expect(document.body.classList.contains('reality-shift-active')).toBe(false);
        Game.enemy.takeDamage(5, Game.player);
        expect(Game.enemy.currentHp).toBe(50);
    });
});

describe('settled enemy-minion strikes', () => {
    function attacker() {
        const minion = new Minion(400, 600, 1, false, 2);
        minion.dmg = 10;
        Game.enemy.minions = [minion];
        return minion;
    }

    it('settles before a single laser without a damage callback', async () => {
        const minion = attacker();
        Game.enemy.currentHp = 50;
        const visual = vi.spyOn(Game, 'triggerVFX').mockImplementation(() => {});
        const strike = Game._resolveEnemyMinionStrike(minion, Game.player);
        expect(Game.player.currentHp).toBe(94);
        expect(Game._combatActionDepth).toBe(1);
        expect(visual).not.toHaveBeenCalled();
        await advance(1300);
        await strike;

        expect(Game.player.currentHp).toBe(94);
        expect(Game.enemy.currentHp).toBe(52);
        expect(visual).toHaveBeenCalledWith('micro_laser', minion, Game.player, null, { settledDamage: true });
        expect(Game._combatActionDepth).toBe(0);
        expect(Game.inputLocked).toBe(false);
    });

    it('a full block prevents damage, leech and void mana drain', async () => {
        const minion = attacker();
        Game.enemy.currentHp = 50;
        Game.player.mana = 3;
        vi.spyOn(Game, 'sleep').mockResolvedValue();
        vi.spyOn(Game, 'triggerVFX').mockImplementation(() => {});

        Game.player.shield = 12;
        Game.runStats = {};
        Game.momentum = 0;
        const blocked = Game._resolveEnemyMinionStrike(minion, Game.player);
        await advance(1300);
        await blocked;
        const blockedVoid = Game._resolveEnemyMinionStrike(minion, Game.player, { voidDrain: true });
        await advance(1300);
        await blockedVoid;

        expect(Game.player.currentHp).toBe(100);
        expect(Game.runStats.perfectBlocks).toBe(2);
        expect(Game.momentum).toBe(2);
        expect(Game.player.mana).toBe(3);
        expect(Game.enemy.currentHp).toBe(50);
    });

    it('settles void damage and mana drain once, before its presentation completes', async () => {
        const minion = attacker();
        Game.player.mana = 3;
        Game.enemy.currentHp = 50;
        let finish;
        const presentation = new Promise(resolve => { finish = resolve; });
        vi.spyOn(Game, '_presentCombatHits').mockReturnValue(presentation);

        const strike = Game._resolveEnemyMinionStrike(minion, Game.player, { voidDrain: true });
        await advance(0);
        expect(Game.player.currentHp).toBe(94);
        expect(Game.player.mana).toBe(2);
        expect(Game.enemy.currentHp).toBe(50);
        expect(Game.inputLocked).toBe(true);
        finish();
        await strike;
        expect(Game.player.currentHp).toBe(94);
        expect(Game.player.mana).toBe(2);
    });

    it('defers a lethal minion hit until its complete presentation', async () => {
        const minion = attacker();
        Game.player.currentHp = 5;
        let finish;
        const presentation = new Promise(resolve => { finish = resolve; });
        vi.spyOn(Game, '_presentCombatHits').mockReturnValue(presentation);
        const death = vi.spyOn(Game, 'gameOver').mockImplementation(() => { Game.currentState = STATE.GAMEOVER; });

        const strike = Game._resolveEnemyMinionStrike(minion, Game.player);
        await advance(0);
        expect(Game.player.currentHp).toBe(0);
        expect(death).not.toHaveBeenCalled();
        finish();
        expect(await strike).toBe(false);
        expect(death).toHaveBeenCalledTimes(1);
    });

    it('drops a stale laser when combat changes immediately after settlement', async () => {
        const minion = attacker();
        const visual = vi.spyOn(Game, 'triggerVFX').mockImplementation(() => {});
        const strike = Game._resolveEnemyMinionStrike(minion, Game.player);
        const oldPlayer = Game.player;
        Game._combatGen++;
        Game.enemy = new Enemy({ name: 'Replacement', hp: 50, dmg: 5 }, 0);
        Game.inputLocked = false;
        Game._combatActionDepth = 0;

        await strike;

        expect(oldPlayer.currentHp).toBe(94);
        expect(Game.enemy.currentHp).toBe(50);
        expect(visual).not.toHaveBeenCalled();
        expect(Game._combatActionDepth).toBe(0);
        expect(Game.inputLocked).toBe(false);
    });

});

describe('settled player-minion darts', () => {
    function spirit() {
        const minion = new Minion(540, 1000, 1, true);
        minion.dmg = 10;
        Game.player.minions = [minion];
        return minion;
    }

    it('settles all allies before a staggered presentation with no repeat damage', async () => {
        const first = spirit();
        const second = new Minion(100, 1000, 1, true);
        second.dmg = 2;
        Game.player.minions.push(second);
        const visual = vi.spyOn(Game, 'triggerVFX').mockImplementation(() => {});
        const action = Game._resolveAlliedVolley([first, second]);
        expect(Game.enemy.currentHp).toBe(86);
        expect(visual).not.toHaveBeenCalled();
        await advance(100);
        expect(visual).toHaveBeenCalledOnce();
        expect(visual).toHaveBeenCalledWith('nature_dart', first, Game.enemy, null, { settledDamage: true });
        expect(Game.inputLocked).toBe(true);
        await advance(200);
        expect(await action).toBe(true);
        expect(visual).toHaveBeenCalledTimes(2);
        expect(visual).toHaveBeenLastCalledWith('nature_dart', second, Game.enemy, null, { settledDamage: true });
        expect(Game.enemy.currentHp).toBe(86);
        expect(Game.inputLocked).toBe(false);
    });

    it('keeps a lethal dart on screen until its presentation finishes', async () => {
        const minion = spirit();
        Game.enemy.currentHp = 10;
        let finish;
        vi.spyOn(Game, '_presentCombatHits').mockReturnValue(new Promise(resolve => { finish = resolve; }));
        const win = vi.spyOn(Game, 'winCombat').mockImplementation(() => { Game.currentState = STATE.COMBAT_WIN; });

        const strike = Game._resolvePlayerMinionStrike(minion, Game.enemy);
        await advance(0);
        expect(Game.enemy.currentHp).toBe(0);
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(win).not.toHaveBeenCalled();
        finish();
        await strike;

        expect(win).toHaveBeenCalledTimes(1);
        expect(Game.currentState).toBe(STATE.COMBAT_WIN);
    });

    it('drops a stale dart if the player quits immediately after settlement', async () => {
        const minion = spirit();
        const visual = vi.spyOn(Game, 'triggerVFX').mockImplementation(() => {});
        const strike = Game._resolvePlayerMinionStrike(minion, Game.enemy);
        const oldEnemy = Game.enemy;
        Game._combatGen++;
        Game.currentState = STATE.MENU;
        Game.inputLocked = false;
        Game._combatActionDepth = 0;

        await strike;

        expect(oldEnemy.currentHp).toBe(89);
        expect(visual).not.toHaveBeenCalled();
        expect(Game.currentState).toBe(STATE.MENU);
    });
});
