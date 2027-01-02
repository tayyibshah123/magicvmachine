import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STATE } from '../constants.js';
import { Game } from '../game.js';
import { Minion } from '../entities/minion.js';
import { collectIntentPreview } from '../services/intent-preview.js';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';

beforeEach(() => setupCombatFixture({ profiles: ['cosmetics'] }));
afterEach(teardownCombatFixture);

function queue(...moves) {
    Game.enemy.nextIntents = moves;
    return collectIntentPreview(Game);
}

describe('incoming attacks', () => {
    it('shows the active Thorns stack without revealing hidden damage', () => {
        Game.enemy.thorns = 8;
        expect(queue({ type: 'attack', val: 4 }).notes).toEqual([{ kind: 'info', text: 'Thorns 8' }]);
        Game._customHideIntentNumbers = true;
        try {
            expect(queue({ type: 'attack', val: 4 }).notes).toEqual([{ kind: 'info', text: 'Thorns' }]);
        } finally { Game._customHideIntentNumbers = false; }
    });

    it('follows the target without subtracting Shield or weakening scripted attacks', () => {
        const { player } = Game;
        const ally = new Minion(0, 0, 1, true);
        player.minions = [ally];
        player.shield = 20;
        const attack = { type: 'attack', val: 9, target: ally };
        expect(queue(attack).targets).toEqual([{ target: ally, text: '9' }]);
        ally.currentHp = 0;
        expect(collectIntentPreview(Game).targets).toEqual([{ target: player, text: '5' }]);
        Game.currentState = STATE.BREAKOUT;
        expect(collectIntentPreview(Game).targets).toEqual([{ target: player, text: '9' }]);
        expect(attack.target).toBe(ally);
    });

    it('does not leak a settled death or changed intent before contact', () => {
        const { player, enemy } = Game;
        const ally = new Minion(0, 0, 1, true);
        const attack = { type: 'attack', val: 9, target: ally };
        const views = new Map([[enemy, { currentHp: 1, nextIntents: [attack] }],
            [player, { currentHp: 12, minions: [ally] }], [ally, { currentHp: 1 }]]);
        vi.spyOn(Game, '_visibleVitals').mockImplementation(actor => views.get(actor) || actor);
        ally.currentHp = 0;
        enemy.currentHp = 0;
        expect(collectIntentPreview(Game).targets).toEqual([{ target: ally, text: '9' }]);
        views.clear();
        expect(collectIntentPreview(Game).targets).toEqual([]);
    });

    it('marks the living members of a full team and scales splash once', () => {
        const { player } = Game;
        const allies = Array.from({ length: 4 }, (_, i) => new Minion(0, 0, i + 1, true));
        player.minions = [...allies, { currentHp: 0 }];
        const { targets, notes } = queue({ type: 'frost_aoe', val: 24, effectiveVal: 12 });
        expect(targets.map(item => item.target)).toEqual([player, ...allies]);
        expect(targets.map(item => item.text)).toEqual(['7', '4', '4', '4', '4']);
        expect(notes).toEqual([{ kind: 'frost', text: 'Your attacks deal half damage' }]);
    });

    it('separates shared damage from additional hits even when their values match', () => {
        const { player, enemy } = Game;
        const ally = new Minion(0, 0, 1, true);
        player.minions = [ally];
        enemy.nextIntents = [{ type: 'frost_aoe', val: 12 }, { type: 'attack', val: 4, target: ally },
            { type: 'frost_aoe', val: 12 }, { type: 'multi_attack', val: 12, hits: 3, target: player }];
        const preview = () => collectIntentPreview(Game, { groupArea: true });
        expect(preview().area).toEqual({ player: '7 × 2', ally: '4 × 2' });
        expect(preview().targets).toEqual([{ target: ally, text: '4' }, { target: player, text: '7 × 3' }]);
        Game._customHideIntentNumbers = true;
        try {
            expect(preview().area).toEqual({ player: '?', ally: '?' });
            expect(preview().targets.map(hit => hit.text)).toEqual(['?', '?']);
        } finally { Game._customHideIntentNumbers = false; }
    });

    it('only warns the team when a living ally takes positive splash damage', () => {
        const { player, enemy } = Game;
        const ally = new Minion(0, 0, 1, true);
        player.minions = [ally];
        const preview = (...moves) => {
            enemy.nextIntents = moves;
            return collectIntentPreview(Game, { groupArea: true });
        };
        const sweep = { type: 'aoe_sweep', val: 10 };
        expect(preview(sweep).area).toEqual({ player: '6', ally: '6' });
        expect(preview(sweep, { type: 'immolate', val: 10 }).area).toEqual({ player: '6 + 10', ally: '6 + 8' });
        expect(preview({ type: 'attack', val: 10 }, { type: 'attack', val: 6, target: ally }).area).toBeUndefined();
        const tiny = preview({ type: 'frost_aoe', val: 2 });
        expect(tiny.area).toBeUndefined();
        expect(tiny.targets).toEqual([{ target: player, text: '1' }]);
        ally.currentHp = 0;
        const solo = preview(sweep);
        expect(solo.area).toBeUndefined();
        expect(solo.targets).toEqual([{ target: player, text: '6' }]);
    });

    it('refreshes the Observer strike when the watched die is repeated', () => {
        const { enemy } = Game;
        Object.assign(enemy, { kind: 'observer', baseDmg: 35 });
        Game.sector = 5;
        enemy.decideTurn();
        enemy.observePlay('ATTACK');
        enemy.decideTurn();
        expect(collectIntentPreview(Game).targets[0].text).toBe('22');
        enemy.observePlay('ATTACK');
        enemy.observePlay('ATTACK');
        expect(collectIntentPreview(Game).targets[0].text).toBe('33');
    });

    it('applies queued Frail before damage and warns once per status without changing live effects', () => {
        const virus = { type: 'debuff', val: 15, secondary: { type: 'debuff', id: 'frail' } };
        const { targets, notes } = queue(virus, virus);
        expect(targets[0].text).toBe('13 × 2');
        expect(notes.map(item => item.text)).toEqual(['Your attacks deal half damage', 'You take extra damage']);
        expect(Game.player.hasEffect('frail')).toBeFalsy();
    });

    it('scales the player separately from allied splash, before spending defences', () => {
        const { player, enemy } = Game;
        const ally = new Minion(0, 0, 1, true);
        player.minions = [ally];
        Object.assign(player, { shield: 18, armorPlating: 2, ricochetStacks: 2 });
        Game.assistDisabled = false;
        Game._isNewcomer.mockReturnValue(true);
        enemy.nextIntents = [{ type: 'aoe_sweep', val: 12 }, { type: 'multi_attack', val: 12, hits: 3, target: player }];
        const preview = () => collectIntentPreview(Game, { groupArea: true });
        expect(preview().area).toEqual({ player: '5', ally: '7' });
        expect(preview().targets).toEqual([{ target: player, text: '5 × 3' }]);
        expect(player).toMatchObject({ shield: 18, armorPlating: 2, ricochetStacks: 2 });
        Game.assistDisabled = true;
        expect(preview().area).toEqual({ player: '7', ally: '7' });
    });

    it.each(['aoe_sweep', 'frost_aoe', 'immolate'])('matches %s settlement with per-actor modifiers and stacked rounding', type => {
        const { player, enemy } = Game;
        const ally = new Minion(0, 0, 1, true);
        player.minions = [ally];
        ally.currentHp = ally.maxHp = 100;
        Game.assistDisabled = false;
        Game._isNewcomer.mockReturnValue(true);
        Game._customDmgInMult = 1.25;
        Game._ascEffects.incomingFlat = 2;
        player.incomingDamageMult = 1.5;
        player.relics = [{ id: 'c_entropy' }];
        player.effects = [{ id: 'frail' }, { id: 'overcharge', val: 0 }];
        ally.effects = [{ id: 'overcharge', val: 1 }];
        const intent = { type, val: 12 };
        enemy.nextIntents = [intent];
        const { area } = collectIntentPreview(Game, { groupArea: true });
        const hit = Game._intentValue(intent);
        player.takeDamage(hit, enemy);
        ally.takeDamage(Math.floor(hit * (type === 'frost_aoe' ? .6 : type === 'immolate' ? .8 : 1)), enemy);
        expect(area).toEqual({ player: String(100 - player.currentHp), ally: String(100 - ally.currentHp) });
    });

    it('keeps one shared warning when allies have different incoming modifiers and conceals all values when hidden', () => {
        const { player, enemy } = Game;
        const a = new Minion(0, 0, 1, true), b = new Minion(0, 0, 2, true);
        a.effects = [{ id: 'frail' }];
        player.minions = [a, b];
        enemy.nextIntents = [{ type: 'aoe_sweep', val: 12 }];
        const preview = () => collectIntentPreview(Game, { groupArea: true });
        expect(preview()).toMatchObject({ targets: [], area: { player: '7', ally: '7 to 10', distribution: ['10', '7'] } });
        Game._customHideIntentNumbers = true;
        expect(preview().area).toEqual({ player: '?', ally: '?' });
    });

    it('respects Eye Lock after the last bot detonates, without doubling hostile drone damage', () => {
        const { player, enemy } = Game;
        const bot = new Minion(0, 0, 1, true);
        player.traits.minionName = 'Bomb Bot';
        player.minions = [bot];
        enemy.eyeLockTurns = 1;
        enemy.minions = [Object.assign(new Minion(0, 0, 1, false), { dmg: 10 })];
        const attack = { type: 'attack', val: 12, target: bot };
        expect(queue(attack).targets).toEqual([{ target: player, text: '14 + 6' }]);
        bot.charges = 2;
        expect(queue(attack).targets).toEqual([{ target: bot, text: '12' }]);
        Game.activePacts.add('hunger');
        expect(queue(attack).targets).toEqual([{ target: player, text: '14 + 6' }]);
    });

    it('resolves guaranteed interceptions and suppresses uncertain dimensional redirects', () => {
        const { player, enemy } = Game;
        const ally = new Minion(0, 0, 1, true);
        player.minions = [ally];
        enemy.dimensionActive = true;
        const hit = { type: 'attack', val: 10, target: ally };
        expect(queue(hit)).toMatchObject({ targets: [], notes: [{ text: 'Target may change' }] });
        expect(queue({ ...hit, intercepted: true })).toMatchObject({ targets: [{ target: ally, text: '10' }], notes: [] });
    });

    it('keeps a conditional Blood Stalker penalty separate from the amount needed to block', () => {
        const { player, enemy } = Game;
        player.traits.vulnerable = true;
        const { targets, notes } = queue({ type: 'attack', val: 10 });
        expect(targets).toEqual([{ target: player, text: '6' }]);
        expect(notes[0].text).toBe('Unblocked hits +1');
        player.shield = 6;
        player.takeDamage(6, enemy);
        expect(player.currentHp).toBe(100);
        player.takeDamage(6, enemy);
        expect(player.currentHp).toBe(93);
    });

    it('counts Compiler Bolster on the first sweep only, before and after effective values refresh', () => {
        const { player, enemy } = Game;
        Object.assign(enemy, { name: 'THE COMPILER', _bolsterDamageMult: 2 });
        expect(queue({ type: 'aoe_sweep', val: 12 }, { type: 'aoe_sweep', val: 12 }).targets)
            .toEqual([{ target: player, text: '14 + 7' }]);
        enemy.updateIntentValues();
        expect(collectIntentPreview(Game).targets).toEqual([{ target: player, text: '14 + 7' }]);
        expect(enemy._bolsterDamageMult).toBe(2);
    });

    it('separates boss targets and groups multi-hits without changing the queue', () => {
        const { player, enemy } = Game;
        const ally = new Minion(0, 0, 1, true);
        player.minions = [ally];
        const multi = Object.freeze({ type: 'multi_attack', hits: 3, val: 12, target: player });
        const { targets, notes } = queue(multi, { type: 'attack', val: 30, target: ally }, { type: 'analyse' });
        expect(targets).toEqual([{ target: player, text: '7 × 3' }, { target: ally, text: '30' }]);
        expect(notes).toEqual([{ kind: 'dice', text: 'First die cancelled next turn' }]);
        expect(enemy.nextIntents[0]).toBe(multi);
        expect(queue(multi, { type: 'attack', val: 10 }).targets[0].text).toBe('7 × 3 + 6');
    });

    it('groups marked shots with direct hits and does not invent random targets', () => {
        const { player, enemy } = Game;
        const drone = () => Object.assign(new Minion(0, 0, 1, false), { _isHiveDrone: true, dmg: 6 });
        enemy._markedDrone = drone();
        enemy.minions = [enemy._markedDrone, drone(), Object.assign(drone(), { _pacifist: true })];
        player.minions = [new Minion(0, 0, 1, true)];
        const random = vi.spyOn(Math, 'random');
        const { targets, notes } = queue({ type: 'attack', val: 18 }, { type: 'attack', random: true, val: 10 });
        expect(random).not.toHaveBeenCalled();
        expect(targets).toEqual([{ target: player, text: '10 + 5' }]);
        expect(notes.map(item => item.text)).toEqual(['Hits a random target']);
        player.minions.length = 0;
        enemy._markedDrone.currentHp = 0;
        expect(queue().targets).toEqual([{ target: player, text: '3' }]);
    });

    it('hides magnitudes, hit counts and summon counts in hidden-number challenges', () => {
        const { player, enemy } = Game;
        Game._customHideIntentNumbers = true;
        const result = queue({ type: 'summon_void', count: 2 }, { type: 'multi_attack', val: 12, hits: 3 },
            { type: 'shield', val: 30 }, { type: 'heal', val: 10 });
        expect(result.targets).toEqual([{ target: player, text: '?' }]);
        expect(result.support.map(item => item.text)).toEqual(['?', '?']);
        expect(result.notes[0].text).not.toMatch(/\d/);
        enemy.showIntent = false;
        expect(collectIntentPreview(Game)).toEqual({ targets: [], support: [], notes: [] });
    });

    it('shows a non-damaging summon and respects the living Voidling cap', () => {
        const { enemy } = Game;
        const summon = { type: 'summon_void', count: 2 };
        expect(queue(summon)).toEqual({ targets: [], support: [],
            notes: [{ kind: 'void', text: 'Summon 2 Voidlings' }] });
        enemy.minions = [{ currentHp: 5, _pacifist: true }];
        expect(queue(summon).notes[0].text).toBe('Summon a Voidling');
    });

    it('keeps certain Voidling targets separate from their random damage boost', () => {
        const { player, enemy } = Game;
        enemy.minions = [{ currentHp: 28, isVoidSpawn: true, dmg: 8 }];
        const buff = { type: 'buff_voidlings' };
        expect(queue(buff).targets).toEqual([{ target: player, text: '?' }]);
        player.minions = [new Minion(0, 0, 1, true)];
        expect(queue(buff).targets).toEqual([]);
        expect(collectIntentPreview(Game).notes.at(-1).text).toContain('consume');
    });

    it('distinguishes barrier refill, next-turn reversal and incoming damage', () => {
        const { player, enemy } = Game;
        enemy.name = 'TESSERACT PRIME';
        enemy.shield = 12;
        const result = queue({ type: 'shield', val: 60 }, { type: 'attack', val: 100 }, { type: 'reality_overwrite' });
        expect(result.targets).toEqual([{ target: player, text: '60' }]);
        expect(result.support).toEqual([{ target: enemy, kind: 'shield', text: 'to 60' }]);
        expect(result.notes).toEqual([{ kind: 'shift', text: 'Next turn · Attacks heal. Healing hurts.' }]);
        expect(queue({ type: 'shield_strip_attack', val: 25 }).notes[0].text).toBe('Breaks Shield first');
    });

    it('uses remaining shield capacity and warns when a refill is spent', () => {
        Object.assign(Game.enemy, { name: 'THE COMPILER', shield: 72, shieldCap: 90 });
        expect(queue({ type: 'shield', val: 100 }).support[0].text).toBe('+18');
        expect(queue({ type: 'shield', val: 0, worn: true }).notes[0].text).toBe('Barrier spent');
    });
});
