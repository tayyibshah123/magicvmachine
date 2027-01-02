import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { Enemy } from '../entities/enemy.js';
import { Minion } from '../entities/minion.js';
import { STATE } from '../constants.js';
import { ClassAbility } from '../ui/class-ability.js';
import { Progress } from '../services/class-progress.js';
import { Hints } from '../services/hints.js';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';
import { renderFor } from './helpers/combat-renderer.js';

beforeEach(() => {
    setupCombatFixture({ maxHp: 100, profiles: ['cosmetics', 'ui', 'renderer', 'terminal-services'] });
    ClassAbility.init(Game);
});
afterEach(() => { ClassAbility.endCombat(); teardownCombatFixture(); });

function prepare(classId) {
    Game.player.classId = classId;
    ClassAbility.startCombat();
}

describe('class controls and operator poses', () => {
    let bar;
    beforeEach(() => {
        bar = document.createElement('div');
        bar.id = 'class-ability-widget';
        document.body.append(bar);
    });

    it.each([
        ['tactician', 'tact-shield', 'dice_used', { type: 'TAC_DEFEND' }],
        ['arcanist', 'arc-tap', null, {}],
        ['bloodstalker', 'tribute-minor', 'damage_taken', { amount: 10 }]
    ])('only enables earned %s controls at 300 XP', (id, action, event, payload) => {
        vi.spyOn(Progress, 'has').mockImplementation((classId, xp) => classId === id && xp <= 300);
        prepare(id);
        if (event) for (let i = 0; i < 3; i++) ClassAbility.onEvent(event, payload);
        const choices = [...bar.querySelectorAll('button:enabled')];
        expect(choices.map(b => b.dataset.action)).toEqual([action]);
        expect(choices[0].getAttribute('aria-label')).toBeTruthy();
        expect(bar.querySelectorAll('.progress-locked:disabled')).toHaveLength(2);
        if (id === 'arcanist') expect(choices[0].dataset.idx).toBe('1');
        if (id === 'tactician') expect(bar.querySelector('.ca-title').textContent).toBe('Command 3/3 · Ready');
        if (id === 'bloodstalker') {
            Game.player.currentHp = 1;
            ClassAbility.refreshTributes();
            expect(bar.querySelector('.ca-title').textContent).toContain('10/10 · Heal first');
            expect(bar.querySelector('button:enabled')).toBeNull();
        }
    });

    it('shows both Heat thresholds and replaces stale prompts when bonus Heat crosses a boundary', () => {
        const trigger = vi.spyOn(Hints, 'trigger').mockImplementation(() => {});
        const acknowledge = vi.spyOn(Hints, 'acknowledge').mockImplementation(() => {});
        prepare('annihilator');
        const reactor = bar.querySelector('.ca-heat');
        expect(reactor.disabled).toBe(true);
        expect(reactor.textContent).toContain('Overclock 50%');
        ClassAbility.onEvent('heat_add', { amount: 49 });
        expect(trigger).not.toHaveBeenCalled();
        ClassAbility.onEvent('heat_add', { amount: 5 });
        expect(reactor.disabled).toBe(false);
        expect(reactor.textContent).toContain('Vent at 80%');
        expect(trigger).toHaveBeenCalledWith('first_overheat_yellow');
        ClassAbility.onEvent('heat_add', { amount: 26 });
        expect(acknowledge).toHaveBeenCalledWith('first_overheat_yellow');
        expect(trigger).toHaveBeenCalledWith('first_overheat_red');
        expect(reactor.textContent).toContain('5 self damage');
        expect(reactor.textContent).toContain('20 to all enemies');
    });

    it('shows four growing plots without promising Apex or a summon when the team is full at 300 XP', () => {
        const trigger = vi.spyOn(Hints, 'trigger').mockImplementation(() => {});
        vi.spyOn(Progress, 'has').mockImplementation((id, xp) => id === 'summoner' && xp <= 300);
        Game.player.maxMinions = 4;
        Game.player.minions = [{}, {}, {}, {}];
        prepare('summoner');
        ClassAbility.onTurnEnd();
        expect(bar.querySelectorAll('.stage-sprout')).toHaveLength(4);
        expect(bar.querySelector('.stage-sprout').getAttribute('aria-label')).toContain('Growth 1 of 2');
        for (let i = 0; i < 4; i++) ClassAbility.onEvent('minion_summoned', {});
        expect(trigger).not.toHaveBeenCalledWith('first_grove_bloom');
        expect(bar.innerHTML).not.toContain('Apex');
        expect(bar.querySelectorAll('.stage-bloom:disabled')).toHaveLength(4);
        expect(bar.querySelector('.ca-title').textContent).toBe('Full team · 4/4 blooms');
    });

    it('keeps Ice in sync with mana, including the available glyph and used state', () => {
        Game.player.mana = 3;
        Game.player.maxMana = 10;
        prepare('arcanist');
        const ice = bar.querySelector('[data-idx="1"]');
        expect(ice.textContent).toContain('11 shield + Weak');
        Game.gainMana(7);
        expect(ice.textContent).toContain('18 shield + Weak');
        expect(ice.getAttribute('aria-label')).toContain('18 shield');
        expect(ClassAbility.getPose().mana).toBe(10);
        Game.player.mana = 1;
        ClassAbility.refreshMana();
        expect(ice.textContent).toContain('9 shield + Weak');
        ClassAbility._activate('arc-tap', ice);
        expect(Game.player.shield).toBe(9);
        expect([...bar.querySelectorAll('button:enabled')]).toHaveLength(0);
        expect(bar.querySelector('.active')).toBe(ice);
        expect(ClassAbility.getPose().action).toBe('ice');
        ClassAbility.onTurnStart();
        expect(bar.querySelectorAll('button:enabled')).toHaveLength(3);
        ClassAbility.endCombat();
        expect(ClassAbility.getPose()).toBeNull();
    });

    it('presents Command charges separately from the queued attack and next hand', () => {
        Game.player.traits = { ...Game.player.traits, pipPerAttack: 2, drawOnPipSpend: 1 };
        prepare('tactician');
        ClassAbility.onEvent('dice_used', { type: 'TAC_ATTACK' });
        const p = ClassAbility.getPose();
        expect(Object.isFrozen(p)).toBe(true);
        expect(p.pips).toBe(2);
        ClassAbility.onEvent('dice_used', { type: 'TAC_DEFEND' });
        expect(bar.querySelectorAll('.ca-pip.lit')).toHaveLength(3);
        ClassAbility._activate('tact-dmg');
        expect(p.pips).toBe(2);
        expect(ClassAbility.getPose()).toMatchObject({ pips: 0, action: 'tact-dmg' });
        const header = bar.querySelector('.ca-title');
        expect(header.textContent).toContain('+1 die next turn');
        expect(header.textContent).toContain('+5 attack');
        ClassAbility.onTurnStart();
        expect(header.textContent).not.toContain('die next turn');
        expect(ClassAbility.consumePreDamageBonus('TAC_ATTACK')).toBe(5);
        expect(header.textContent).not.toContain('+5 attack');
    });

    it('shows partial Aegis progress and spends an automatic block without a tap', () => {
        prepare('sentinel');
        ClassAbility.onEvent('shield_gained', { amount: 13 });
        expect(bar.textContent).toContain('5 more shield');
        ClassAbility.onEvent('shield_gained', { amount: 2 });
        expect(bar.textContent).toContain('3 more shield');
        expect(ClassAbility.getPose().plates).toBe(2);
        ClassAbility.onEvent('shield_gained', { amount: 3 });
        expect(bar.textContent).toContain('Perfect Block');
        expect(bar.querySelector('.ca-wall').getAttribute('aria-label')).toContain('Ready. Automatically blocks');
        expect(bar.querySelectorAll('.ca-plate.lit')).toHaveLength(3);
        expect(ClassAbility.consumeAttackBlock()).toBe(true);
        expect(ClassAbility.getPose()).toMatchObject({ plates: 0, action: 'block' });
        expect(bar.textContent).toContain('6 more shield');
    });

    it('clears reactor confirmation safely and removes a consumed Overclock preview', async () => {
        prepare('annihilator');
        ClassAbility.onEvent('heat_add', { amount: 50 });
        ClassAbility._activate('heat-vent');
        const header = bar.querySelector('.ca-title');
        expect(header.textContent).toContain('×1.4');
        expect(ClassAbility.consumeDamageMultiplier('ANH_ATTACK')).toBe(1.4);
        expect(header.textContent).not.toContain('×1.4');
        Game.player.currentHp = 4;
        ClassAbility.onEvent('heat_add', { amount: 80 });
        ClassAbility._activate('heat-vent');
        expect(bar.textContent).toContain('Confirm vent');
        await vi.advanceTimersByTimeAsync(3001);
        expect(bar.textContent).not.toContain('Confirm vent');
        expect(Game.player.currentHp).toBe(4);
        expect(ClassAbility.getPose().heat).toBe(80);
    });

    it('converts all four plots into Apex only at the ally cap and returns to slots when space opens', () => {
        Game.player.minions = [];
        Game.player.maxMinions = 4;
        prepare('summoner');
        for (let n = 0; n < 4; n++) ClassAbility.onEvent('minion_summoned', {});
        expect(bar.querySelectorAll('.ca-plot:enabled')).toHaveLength(4);
        Game.player.minions = [{}, {}, {}, {}];
        ClassAbility.refreshGrove();
        expect(ClassAbility.getPose()).toMatchObject({ blooms: 4, apex: true });
        expect(bar.querySelectorAll('.ca-plot:not([hidden])')).toHaveLength(1);
        expect(bar.textContent).toContain('Apex ×2');
        Game.player.minions.pop();
        ClassAbility.refreshGrove();
        expect(bar.querySelectorAll('.ca-plot:enabled')).toHaveLength(4);
        expect(bar.textContent).not.toContain('Apex ×2');
    });
});

describe('settled widget attacks', () => {
    it('refreshes Tribute costs and unlocks a newly affordable attack immediately after healing', () => {
        const widget = document.createElement('div');
        widget.id = 'class-ability-widget';
        document.body.append(widget);
        Game.player.maxHp = 30;
        Game.player.currentHp = 9;
        prepare('bloodstalker');
        ClassAbility.onEvent('damage_taken', { amount: 10 });
        const grand = widget.querySelector('[data-action="tribute-grand"]');
        expect(grand.disabled).toBe(true);
        expect(grand.textContent).toContain('Too low');
        expect(grand.textContent).toContain('−9 HP');
        expect(grand.title).toContain('40 base damage');
        expect(ClassAbility.getPose().pool).toBe(10);
        Game.player.heal(15);
        expect(grand.disabled).toBe(false);
        expect(grand.textContent).toContain('15 HP left');
        Game.player.heal(4);
        expect(grand.getAttribute('aria-label')).toContain('19 HP left');
        expect(grand.textContent).toContain('19 HP left');
    });

    it.each([['tribute-major', 60], ['tribute-grand', 120]])(
        'applies an armed charge once when %s commits', async (action, damage) => {
            prepare('bloodstalker');
            Game.enemy.maxHp = Game.enemy.currentHp = 200;
            Game.player.nextAttackMult = 3;
            ClassAbility.onEvent('damage_taken', { amount: 10 });
            const attack = ClassAbility._activate(action);
            expect(Game.enemy.currentHp).toBe(200 - damage);
            expect(Game.player.nextAttackMult).toBe(1);
            expect(Game.enemy.hasEffect('bleed')).toBeTruthy();
            await renderFor(2800);
            await attack;
            expect(Game.enemy.currentHp).toBe(200 - damage);
        }
    );

    it('keeps an armed charge on unaffordable and non-damaging Tributes', () => {
        prepare('bloodstalker');
        Game.player.currentHp = 30;
        Game.player.nextAttackMult = 3;
        ClassAbility.onEvent('damage_taken', { amount: 10 });
        ClassAbility._activate('tribute-grand');
        expect(ClassAbility.isBloodReady()).toBe(true);
        ClassAbility._activate('tribute-minor');
        expect(ClassAbility.isBloodReady()).toBe(false);
        expect(Game.player.nextAttackMult).toBe(3);
        expect(Game.player.currentHp).toBe(25);
    });

    it.each([[100, 30], [5, 30], [100, 8], [5, 8]])('settles Fire first and waits for its flame with enemy HP %i at %i fps', async (hp, fps) => {
        prepare('arcanist');
        Game.enemy.currentHp = hp;
        const damage = vi.spyOn(Game.enemy, 'takeDamage');
        const cleanup = vi.spyOn(ClassAbility, 'endCombat');
        const attack = ClassAbility._activate('arc-tap');
        expect(Game.enemy.currentHp).toBe(Math.max(0, hp - 12));
        expect(Game.inputLocked).toBe(true);
        expect(Game.currentState).toBe(STATE.COMBAT);
        await vi.advanceTimersByTimeAsync(0);
        expect(Game.effects.filter(effect => effect.type === 'lightning')).toMatchObject([{ flame: true, life: 72 }]);
        // At 30fps the contact animation spans 1.2s. At 8fps the capped
        // frame steps must keep the action locked until the flame ends.
        await renderFor(1100, fps);
        expect(Game.effects.some(effect => effect.flame)).toBe(true);
        expect(cleanup).not.toHaveBeenCalled();
        expect(Game.inputLocked).toBe(true);
        if (fps === 8) {
            await renderFor(1000, fps);
            expect(Game.effects.some(effect => effect.flame)).toBe(true);
            expect(cleanup).not.toHaveBeenCalled();
            expect(Game.inputLocked).toBe(true);
        } else {
            await renderFor(100, fps);
            expect(cleanup).not.toHaveBeenCalled();
            expect(Game.inputLocked).toBe(true);
        }
        await renderFor(fps === 8 ? 800 : 350, fps);
        await attack;
        expect(damage).toHaveBeenCalledTimes(1);
        expect(Game.effects.some(effect => effect.type === 'lightning')).toBe(false);
        expect(Game.currentState).toBe(hp === 5 ? STATE.COMBAT_WIN : STATE.COMBAT);
        expect(cleanup).toHaveBeenCalledTimes(hp === 5 ? 1 : 0);
        if (hp !== 5) expect(Game.inputLocked).toBe(false);
    });

    it('keeps both Grand Tribute effects after its lethal hit and does not apply damage again', async () => {
        prepare('bloodstalker');
        Game.player.takeDamage(10, Game.enemy);
        Game.enemy.currentHp = 20;
        const damage = vi.spyOn(Game.enemy, 'takeDamage');
        const cleanup = vi.spyOn(ClassAbility, 'endCombat');
        const visual = vi.spyOn(Game, 'triggerVFX');
        const attack = ClassAbility._activate('tribute-grand');
        expect(Game.player.currentHp).toBe(60);
        expect(Game.enemy.currentHp).toBe(0);
        expect(Game.currentState).toBe(STATE.COMBAT);
        await renderFor(1500);
        expect(visual.mock.calls.filter(([type, , , callback]) =>
            ['slash_heavy', 'lightning'].includes(type) && callback === null)).toHaveLength(2);
        expect(cleanup).not.toHaveBeenCalled();
        await renderFor(1000);
        await attack;
        expect(damage).toHaveBeenCalledTimes(1);
        expect(cleanup).toHaveBeenCalledTimes(1);
        expect(Game.currentState).toBe(STATE.COMBAT_WIN);
    });

    it('settles red-vent AoE and self-damage before deciding a simultaneous defeat', async () => {
        prepare('annihilator');
        ClassAbility.onEvent('heat_add', { amount: 80 });
        Game.player.currentHp = 3;
        Game.enemy.currentHp = 5;
        const escort = new Minion(300, 600, 1, false);
        escort.currentHp = 5;
        Game.enemy.minions = [escort];
        const cleanup = vi.spyOn(ClassAbility, 'endCombat');
        expect(ClassAbility._activate('heat-vent')).toBeUndefined();
        expect(Game.player.currentHp).toBe(3);
        const attack = ClassAbility._activate('heat-vent');
        expect(Game.player.currentHp).toBe(0);
        expect(Game.enemy.currentHp).toBe(0);
        expect(escort.currentHp).toBe(0);
        expect(Game.currentState).toBe(STATE.COMBAT);
        await renderFor(1190);
        expect(cleanup).not.toHaveBeenCalled();
        await renderFor(110);
        await attack;
        expect(cleanup).toHaveBeenCalledTimes(1);
        expect(Game.currentState).toBe(STATE.GAMEOVER);
    });

    it('keeps utility instant and refuses activation during another action or pause', () => {
        prepare('tactician');
        ClassAbility.onEvent('dice_used', { type: 'TAC_ATTACK' });
        ClassAbility.onEvent('dice_used', { type: 'TAC_ATTACK' });
        Game.inputLocked = true;
        ClassAbility._activate('tact-shield');
        expect(Game.player.shield).toBe(0);
        Game.inputLocked = false;
        Game.paused = true;
        ClassAbility._activate('tact-shield');
        expect(Game.player.shield).toBe(0);
        Game.paused = false;
        expect(ClassAbility._activate('tact-shield')).toBeUndefined();
        expect(Game.player.shield).toBe(8);
        expect(Game._combatActionDepth).toBe(0);
        expect(Game.inputLocked).toBe(false);
    });

    it('cancels queued widget effects on a real quit without unlocking a replacement action', async () => {
        prepare('bloodstalker');
        Game.player.takeDamage(10, Game.enemy);
        const oldEnemy = Game.enemy;
        const damage = vi.spyOn(oldEnemy, 'takeDamage');
        const attack = ClassAbility._activate('tribute-grand');
        await vi.advanceTimersByTimeAsync(0);
        expect(oldEnemy.currentHp).toBe(60);
        Game.quitRun();
        Game.enemy = new Enemy({ name: 'New encounter', hp: 100, dmg: 3 }, 0);
        Game.currentState = STATE.COMBAT;
        Game._combatActionDepth = 1;
        Game.inputLocked = true;
        await renderFor(2500);
        await attack;
        expect(Game.enemy.currentHp).toBe(100);
        expect(damage).toHaveBeenCalledTimes(1);
        expect(Game._combatActionDepth).toBe(1);
        expect(Game.inputLocked).toBe(true);
        expect(Game.effects.some(effect => effect.type === 'lightning')).toBe(false);
    });
});
