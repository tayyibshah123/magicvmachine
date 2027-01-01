import { afterEach, describe, expect, it, vi } from 'vitest';
import { campaignSnapshot } from '../../scripts/campaign/input.mjs';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';
import { Game } from '../game.js';
import { BOSS_DATA, DICE_TYPES, PLAYER_CLASSES, REFLECT_DAMAGE, SKILL_DAMAGE, STATE } from '../constants.js';
import { ClassAbility } from '../ui/class-ability.js';
import { Progress } from '../services/class-progress.js';
import { isDirectAttack } from '../services/intent-inspection.js';

const read = () => campaignSnapshot({
    Breakout: {}, DICE_TYPES, REFLECT_DAMAGE, SKILL_DAMAGE, STATE, ClassAbility, Progress, isDirectAttack
});

function prepare(types, classId = 'annihilator') {
    vi.stubGlobal('Game', Game);
    const fight = setupCombatFixture({
        classId, maxHp: 50, enemyTemplate: BOSS_DATA[1],
        game: { metaUpgrades: [], _stagedOnboarding: false, rerolls: 0, activePacts: new Set() },
        profiles: ['cosmetics']
    });
    Game.dicePool = types.map((type, id) => ({ type, id, used: false }));
    vi.spyOn(document.getElementById('btn-reroll'), 'getClientRects').mockReturnValue([{}]);
    Game._refreshRerolls();
    return fight;
}

afterEach(() => {
    ClassAbility.endCombat();
    vi.unstubAllGlobals();
    teardownCombatFixture();
});

describe('campaign decisions use read-only combat previews', () => {
    it('preserves the turn six finishing attack, blind chance and affordable alternatives', async () => {
        const { player, enemy } = prepare(['ANH_ATTACK', 'EARTHQUAKE', 'ANH_MINION', 'EARTHQUAKE', 'METEOR']);
        Object.assign(player, { currentHp: 9, mana: 3, rerollTokens: 1, _overchargeVentBonus: 2,
            diceUpgrades: ['ANH_ATTACK'], relics: [{ id: 'dusk_protocol' }] });
        Object.assign(enemy, { currentHp: 26, phase: 3, blindProtocol: true, blindRate: 0.35 });
        Game.turnCount = 6;
        Game.invalidateStackCache();
        Game._refreshRerolls();
        const rng = vi.spyOn(Math, 'random');
        const state = await read();
        expect(state).toMatchObject({ rerollReady: true, rerollCost: 0, blindRate: 0.35,
            riskUncertain: true, enemy: { floor: 0 } });
        expect(state.dice[0]).toMatchObject({ power: 26, playable: true });
        expect(state.dice[1]).toMatchObject({ power: 11, playable: true });
        expect(state.dice[4]).toMatchObject({ cost: 5, playable: false });
        expect(state.dice[4].power).toBeGreaterThan(0);
        expect(rng).not.toHaveBeenCalled();
        expect(player.rerollTokens).toBe(1);
        expect(enemy.currentHp).toBe(26);
    });

    it('budgets for the exposed phase two volley and a spent Bomb Bot without consuming protection', async () => {
        const { player, enemy } = prepare(['ANH_MINION', 'SIGNATURE', ...Array(4).fill('ANH_MANA')]);
        Object.assign(player, { currentHp: 25, _panopticonNullifyFirst: true });
        Game.comboOverflow = true;
        Object.assign(enemy, { currentHp: 144, phase: 2, eyeLockTurns: 999,
            nextIntents: [{ type: 'multi_attack', val: 12, hits: 3, target: player }] });
        player.effects = [{ id: 'frail', duration: 2 }];
        Game.assistDisabled = false;
        Game._isNewcomer.mockReturnValue(true);
        const bot = Game._newClassMinion();
        player.minions.push(bot);
        expect(await read()).toMatchObject({
            eyeLock: true, survivingAllies: 0, overflow: true, risk: 45, incoming: 36,
            enemy: { floor: 59, nullify: true }, frail: true
        });
        expect(bot.charges).toBe(1);
        bot.charges = 2;
        player.shield = 17;
        player.ricochetStacks = 3;
        expect(await read()).toMatchObject({ survivingAllies: 1, risk: 0, remainingShield: 3 });
        expect(player.shield).toBe(17);
        expect(player.ricochetStacks).toBe(3);
    });

    it('includes damaging debuffs and subsequent Frail, then hides obscured enemy moves', async () => {
        const { player, enemy } = prepare(['ANH_DEFEND']);
        enemy.nextIntents = [
            { type: 'debuff', val: 15, secondary: { type: 'debuff', id: 'frail' } },
            { type: 'attack', val: 20, target: player }
        ];
        expect(await read()).toMatchObject({ risk: 31, incoming: 20, frail: false });
        enemy.showIntent = false;
        expect(await read()).toMatchObject({ risk: 0, riskUncertain: true, intents: [], incoming: 0 });
        enemy.showIntent = true;
        Game._customHideIntentNumbers = true;
        expect(await read()).toMatchObject({ risk: 0, riskUncertain: true, intents: [], incoming: 0 });
    });

    it('distinguishes replacement HP costs from tokens, kept faces and locked rerolls', async () => {
        const { player } = prepare(['ANH_ATTACK']);
        player.currentHp = 10;
        Game._refreshRerolls();
        expect(await read()).toMatchObject({ rerollReady: false, rerollCost: 10 });
        player.currentHp++;
        Game._refreshRerolls();
        expect(await read()).toMatchObject({ rerollReady: true, rerollCost: 10 });
        player.rerollTokens = 1;
        Game._refreshRerolls();
        expect(await read()).toMatchObject({ rerollReady: true, rerollCost: 0 });
        Game.dicePool[0].selected = true;
        Game._refreshRerolls();
        expect(await read()).toMatchObject({ rerollReady: false, rerollCost: null });
        Game.dicePool[0].selected = false;
        vi.spyOn(Progress, 'shared').mockReturnValue(false);
        expect(await read()).toMatchObject({ rerollReady: false, rerollCost: null });
    });

    it.each(PLAYER_CLASSES.map(cls => [cls.id, cls.classDice.attack]))('shows %s attack power and reflections', async (id, attack) => {
        const { player, enemy } = prepare([attack, 'SIGNATURE', 'METEOR'], id);
        Game.comboDoubleStrike = true;
        enemy.kind = 'mirror';
        enemy.shield = 5;
        player.diceUpgrades = ['METEOR'];
        const { dice, blood } = await read();
        expect(dice[0].hits).toBe(2);
        expect(dice[0].power).toBeGreaterThan(0);
        expect(dice[1].pierce).toBe(id === 'annihilator');
        expect(dice[2].hits).toBe(3);
        expect(dice[2].reflect).toBeGreaterThan(0);
        expect(enemy.shield).toBe(5);
        expect(!!blood).toBe(id === 'bloodstalker');
    });

    it('reads the live Overclock and Vent controls without consuming either', async () => {
        const { player } = prepare(['ANH_ATTACK']);
        document.body.insertAdjacentHTML('beforeend', '<div id="class-ability-widget"></div>');
        ClassAbility.init(Game);
        ClassAbility.startCombat();
        const button = document.querySelector('[data-action="heat-vent"]');
        const rects = vi.spyOn(button, 'getClientRects').mockReturnValue([{}]);
        ClassAbility.onEvent('heat_add', { amount: 50 });
        expect(await read()).toMatchObject({ heat: 50, ventReady: true, ventBonus: 1.4, ventCost: 0 });
        ClassAbility._activate('heat-vent');
        expect(await read()).toMatchObject({ heat: 0, ventReady: false, overclock: 1.4 });
        ClassAbility.onEvent('heat_add', { amount: 80 });
        player.effects = [{ id: 'frail', duration: 2 }];
        expect(await read()).toMatchObject({ heat: 80, ventReady: true, ventPower: 42, ventCost: 7 });
        expect(ClassAbility.getHeat()).toBe(80);
        expect(ClassAbility.peekDamageMultiplier('ANH_ATTACK')).toBe(1.4);
        rects.mockReturnValueOnce([]);
        expect((await read()).ventReady).toBe(false);
        vi.spyOn(Progress, 'has').mockReturnValue(false);
        expect((await read()).ventReady).toBe(false);
    });

    it('observes Sharp and accumulated Thorns even without a reflecting affix', async () => {
        const { enemy } = prepare(['ANH_ATTACK']);
        enemy.glitchMod = { id: 'thorns' };
        enemy.thorns = 4;
        expect(await read()).toMatchObject({ enemy: { thorns: 6 }, dice: [{ reflect: 6 }] });
    });

    it('keeps the two reflection costs separate and consumes simulated enemy Shield once per action', async () => {
        const { enemy } = prepare(['ANH_ATTACK', 'SIGNATURE', 'EARTHQUAKE']);
        enemy.kind = 'mirror';
        enemy.affixes = ['Reflector'];
        enemy.shield = 14;
        Game.comboDoubleStrike = true;
        const { dice } = await read();
        expect(dice[0]).toMatchObject({ power: 26, hits: 2, reflect: 10 });
        expect(dice[1]).toMatchObject({ power: 20, pierce: true, reflect: 18 });
        expect(dice[2]).toMatchObject({ power: 8, reflect: 0 });
        expect(enemy.shield).toBe(14);
    });
});
