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

    it('warns once per effect for Weak and Frail, preserving the queued attack power', () => {
        const virus = { type: 'debuff', val: 15, secondary: { type: 'debuff', id: 'frail' } };
        const { targets, notes } = queue(virus, virus);
        expect(targets[0].text).toBe('9 × 2');
        expect(notes.map(item => item.text)).toEqual(['Your attacks deal half damage', 'You take extra damage']);
        expect(Game.player.hasEffect('frail')).toBeFalsy();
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
