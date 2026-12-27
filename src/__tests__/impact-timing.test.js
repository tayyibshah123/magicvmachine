import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { Minion } from '../entities/minion.js';
import { ParticleSys } from '../effects/particles.js';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';
import { renderFor, renderFrames } from './helpers/combat-renderer.js';

function battle(classId = 'tactician') {
    return setupCombatFixture({
        classId, hp: 50,
        profiles: ['cosmetics', 'ui', 'renderer', 'class-events', 'terminal-services', 'terminal-observers']
    });
}

function signature() {
    const die = { id: 0, type: 'SIGNATURE', used: false, selected: false };
    Game.dicePool = [die];
    return Game.useDie(die, document.createElement('div'), Game.enemy);
}

afterEach(teardownCombatFixture);

it.each([
    ['tactician', 1130], ['sentinel', 1040], ['arcanist', 980],
    ['bloodstalker', 1050], ['annihilator', 1000], ['summoner', 1080]
])('reveals %s signature damage only on the frame of contact', async (classId, contact) => {
    const { player, enemy } = battle(classId);
    const damage = vi.spyOn(enemy, 'takeDamage');
    const action = signature();
    const settled = enemy.currentHp;
    expect(settled).toBeLessThan(100);
    await renderFrames([contact - 1]);
    // The animation clock can cross the impact between two paints.
    await vi.advanceTimersByTimeAsync(1);
    expect(Game._visibleVitals(enemy).currentHp).toBe(100);
    expect(ParticleSys.createDamageText).not.toHaveBeenCalled();
    await renderFrames([0]);
    expect(Game._visibleVitals(enemy).currentHp).toBe(settled);
    expect(ParticleSys.createDamageText).toHaveBeenCalledOnce();
    if (classId === 'bloodstalker') {
        expect(player.currentHp).toBeGreaterThan(50);
        await renderFrames([344]);
        expect(Game._visibleVitals(player).currentHp).toBe(50);
        await renderFrames([1]);
        expect(Game._visibleVitals(player).currentHp).toBe(player.currentHp);
    }
    await renderFor(1000, 60);
    await action;
    expect(damage).toHaveBeenCalledOnce();
    expect(ParticleSys.createDamageText).toHaveBeenCalledOnce();
    expect(Game.inputLocked).toBe(false);
});

it('reveals shield loss and health separately on each of three Compiler impacts', async () => {
    const { player, enemy } = battle();
    player.shield = 8;
    enemy.name = 'THE COMPILER';
    enemy.nextIntents = [{ type: 'multi_attack', hits: 3, val: 10, target: player }];
    vi.spyOn(Game, 'startTurn').mockResolvedValue();
    const turn = Game.endTurn();
    await vi.advanceTimersByTimeAsync(400);
    expect([player.currentHp, player.shield]).toEqual([40, 0]);
    const bars = () => {
        const { currentHp, shield } = Game._visibleVitals(player);
        return [currentHp, shield];
    };
    // At 144 Hz the falling fist takes more than 30 frames to reach the player.
    await renderFor(799, 144);
    expect(bars()).toEqual([50, 8]);
    await renderFrames([1]);
    expect(bars()).toEqual([50, 2]);
    await renderFrames([200]);
    expect(bars()).toEqual([46, 0]);
    await renderFrames([200]);
    expect(bars()).toEqual([40, 0]);
    await renderFor(2200, 60);
    await turn;
    expect(Game.startTurn).toHaveBeenCalledOnce();
});

it('shows the lost Bomb Bot on laser contact and enemy casualties on missile contact', async () => {
    const { player, enemy } = battle('annihilator');
    const bot = new Minion(320, 800, 1, true);
    const drone = new Minion(320, 580, 1, false);
    player.minions = [bot];
    enemy.minions = [drone];
    enemy.currentHp = 8;
    const action = Game._resolveEnemyMinionStrike(drone, bot);
    expect([bot.currentHp, enemy.currentHp, drone.currentHp]).toEqual([0, 0, 0]);
    await renderFor(100, 60);
    expect(Game._visibleVitals(player).minions).toContain(bot);
    expect(Game._visibleVitals(bot).currentHp).toBeGreaterThan(0);
    await renderFor(300, 60);
    expect(Game.effects.some(e => e.type === 'bomb_missile')).toBe(true);
    expect(Game._visibleVitals(player).minions).toHaveLength(0);
    expect(Game._visibleVitals(enemy).minions).toContain(drone);
    expect(Game._visibleVitals(enemy).currentHp).toBe(8);
    await renderFor(500, 60);
    expect(Game.effects.some(e => e.type === 'bomb_missile')).toBe(false);
    expect(Game._visibleVitals(enemy).currentHp).toBe(0);
    expect(Game._visibleVitals(enemy).minions).toHaveLength(0);
    expect(Game.winCombat).not.toHaveBeenCalled();
    await renderFor(900, 60);
    await action;
    expect(Game.winCombat).toHaveBeenCalledOnce();
});

it('discards a cancelled signature without replaying damage feedback in the next combat', async () => {
    const { enemy } = battle();
    const action = signature();
    await renderFor(800);
    expect(Game._visibleVitals(enemy).currentHp).toBe(100);
    Game._combatGen++;
    await renderFor(1000);
    await action;
    expect(Game._visibleVitals(enemy).currentHp).toBe(enemy.currentHp);
    expect(ParticleSys.createDamageText).not.toHaveBeenCalled();
});

it('holds a consumed ally and the missing HP until the tendril reaches it', async () => {
    const { player, enemy } = battle();
    const ally = new Minion(260, 800, 1, true);
    player.minions = [ally];
    enemy.currentHp = 96;
    enemy.nextIntents = [{ type: 'consume' }];
    vi.spyOn(Game, '_resolveAlliedVolley').mockResolvedValue(true);
    vi.spyOn(Game, 'startTurn').mockResolvedValue();
    const turn = Game.endTurn();
    await vi.advanceTimersByTimeAsync(1000);
    expect(enemy.currentHp).toBe(100);
    expect(player.minions).toHaveLength(0);
    await renderFrames(Array(23).fill(16));
    expect(Game._visibleVitals(enemy).currentHp).toBe(96);
    expect(Game._visibleVitals(player).minions).toContain(ally);
    await renderFrames([16]);
    expect(Game._visibleVitals(enemy).currentHp).toBe(100);
    expect(Game._visibleVitals(player).minions).toHaveLength(0);
    await renderFor(2000, 60);
    await turn;
    expect(Game.startTurn).toHaveBeenCalledOnce();
});

it('displays just the actual recovery once when a healing link hits the cap', async () => {
    const { player, enemy } = battle();
    player.currentHp = player.maxHp - 2;
    player.heal(10);
    expect(ParticleSys.createFloatingText.mock.calls.map(call => call[2])).toEqual(['+2']);
    player.heal(10);
    expect(ParticleSys.createFloatingText).toHaveBeenCalledOnce();
    const ally = new Minion(260, 350, 1, false);
    ally.currentHp = ally.maxHp - 1;
    enemy.nextIntents = [{ type: 'heal_ally', val: 10, target: ally }];
    vi.spyOn(Game, 'startTurn').mockResolvedValue();
    const turn = Game.endTurn();
    await vi.advanceTimersByTimeAsync(100);
    expect(Game.effects.some(e => e.type === 'beam')).toBe(true);
    expect(ParticleSys.createFloatingText.mock.calls.map(call => call[2]).filter(label => label.startsWith('+'))).toEqual(['+2', '+1']);
    await renderFor(2000, 60);
    await turn;
    expect(Game.effects.some(e => e.type === 'beam')).toBe(false);
});

it('sends Flurry to every target together and reveals the area hit once', async () => {
    const { enemy } = battle();
    const drone = new Minion(260, 350, 1, false);
    enemy.minions = [drone];
    Game.comboFlurry = true;
    const die = { id: 0, type: 'TAC_ATTACK', used: false, selected: false };
    Game.dicePool = [die];
    const action = Game.useDie(die, document.createElement('div'), enemy);
    await renderFrames([479]);
    expect(Game.effects.filter(e => e.type === 'attack_blade')).toHaveLength(2);
    expect(Game._visibleVitals(enemy).currentHp).toBe(100);
    expect(ParticleSys.createDamageText).not.toHaveBeenCalled();
    await renderFrames([1]);
    expect(Game._visibleVitals(enemy).currentHp).toBeLessThan(100);
    expect(ParticleSys.createDamageText).toHaveBeenCalledTimes(2);
    await renderFor(1800, 60);
    await action;
    expect(ParticleSys.createDamageText).toHaveBeenCalledTimes(2);
});
