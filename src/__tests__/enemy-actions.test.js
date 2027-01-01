import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { Minion } from '../entities/minion.js';
import { BOSS_DATA, ENEMIES } from '../constants.js';
import { createEnemyAction, drawEnemyAction, enemyMotion } from '../effects/enemy-actions.js';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';
import { renderFor } from './helpers/combat-renderer.js';

function battle(sector = 2) {
    const result = setupCombatFixture({
        enemyTemplate: BOSS_DATA[sector],
        game: { sector, turnCount: 3, combatPaceMult: 1, _stagedOnboarding: false },
        profiles: ['cosmetics', 'ui', 'renderer', 'class-events', 'terminal-services', 'terminal-observers'],
    });
    vi.spyOn(Game, 'rollDice').mockImplementation(() => {});
    return result;
}
afterEach(teardownCombatFixture);

it('pauses and reveals a consumed ally before the return reaches the Queen', async () => {
    const { enemy, player } = battle();
    const spawn = new Minion(135, 540, 1, false);
    spawn.isVoidSpawn = true;
    const ally = new Minion(260, 1150, 1, true);
    enemy.minions = [spawn];
    enemy.nextIntents = [];
    enemy.currentHp = 60;
    player.minions = [ally];
    const healed = enemy.currentHp + ally.currentHp;
    vi.spyOn(Game, '_resolvePlayerMinionStrike').mockResolvedValue(true);
    vi.spyOn(Game, 'sleep').mockResolvedValue();
    const action = Game.endTurn();
    await renderFor(460, 30);
    const effect = Game.effects.find((e) => e.kind === 'consume');
    expect(effect.source).toBe(spawn);
    expect(effect.target).toBe(ally);
    expect(enemy.currentHp).toBe(healed);
    expect(player.minions).toHaveLength(0);
    expect(Game._visibleVitals(player).minions).toContain(ally);
    expect(Game._visibleVitals(enemy).currentHp).toBe(60);
    expect(enemyMotion(Game.effects, ally).scale).toBeLessThan(1);
    Game.paused = true;
    await renderFor(800);
    Game.paused = false;
    await renderFor(150);
    expect(Game._visibleVitals(player).minions).toHaveLength(0);
    expect(Game._visibleVitals(enemy).currentHp).toBe(60);
    await renderFor(150);
    expect(Game._visibleVitals(enemy).currentHp).toBe(healed);
    await renderFor(250);
    await action;
    expect(enemy.currentHp).toBe(healed);
});

it('detaches only the missing spawn, preserving real positions and the other ally', async () => {
    const { enemy } = battle();
    const existing = new Minion(135, 540, 1, false);
    existing.isVoidSpawn = true;
    enemy.minions = [existing];
    enemy.nextIntents = [{ type: 'summon_void', count: 2 }];
    vi.spyOn(Game, '_resolveEnemyMinionStrike').mockResolvedValue(true);
    const action = Game.endTurn();
    await renderFor(200);
    Game.updateMinionPositions();
    const effect = Game.effects.find((e) => e.kind === 'summon_void');
    const spawned = enemy.minions[1];
    expect(effect.spawned).toEqual([spawned]);
    expect(enemyMotion(Game.effects, existing).dx).toBe(0);
    expect(enemyMotion(Game.effects, spawned).dx).toBeLessThan(0);
    expect(enemyMotion(Game.effects, spawned, true).dx).toBe(0);
    expect(enemyMotion(Game.effects, enemy).mirrored).toBe(true);
    const slot = [spawned.x, spawned.y];
    await renderFor(4000);
    await action;
    expect([spawned.x, spawned.y]).toEqual(slot);
    expect(enemyMotion(Game.effects, spawned).scale).toBe(1);
});

it('reveals Void Crush on contact only and finishes before a lethal transition', async () => {
    const { player, enemy } = battle();
    player.mana = 3;
    player.currentHp = 10;
    enemy.voidCrushTurns = 1;
    const turn = Game.startTurn();
    await renderFor(540);
    expect(player.currentHp).toBe(0);
    expect(player.mana).toBe(0);
    expect(Game._visibleVitals(player).currentHp).toBe(10);
    expect(Game._visibleVitals(player).mana).toBe(3);
    await renderFor(280);
    expect(Game._visibleVitals(player).currentHp).toBe(0);
    expect(Game.gameOver).not.toHaveBeenCalled();
    await renderFor(450);
    await turn;
    expect(Game.gameOver).toHaveBeenCalledOnce();
    expect(Game.rollDice).not.toHaveBeenCalled();
});

it('plays all three Sunwatch shots after a lethal first strike without duplicate damage', async () => {
    const { player, enemy } = battle(1);
    player.currentHp = 1;
    enemy.nextIntents = [{ type: 'multi_attack', hits: 3, val: 10, target: player }];
    const received = vi.spyOn(player, 'takeDamage');
    vi.spyOn(Game, 'sleep').mockResolvedValue();
    const turn = Game.endTurn();
    await renderFor(620);
    expect(Game.effects.filter((e) => e.type === 'enemy_action').map((e) => e.hit)).toEqual([0, 1, 2]);
    expect(player.currentHp).toBe(0);
    expect(Game._visibleVitals(player).currentHp).toBe(1);
    await renderFor(420);
    expect(Game._visibleVitals(player).currentHp).toBe(0);
    expect(Game.gameOver).not.toHaveBeenCalled();
    await renderFor(780);
    await turn;
    expect(Game.gameOver).toHaveBeenCalledOnce();
    expect(received).toHaveBeenCalledOnce();
});

it('renders each encounter, elite, boss and support technique at real off-centre target coordinates', () => {
    const { enemy, player } = battle();
    const ctx = Game.ctx;
    const target = { x: 171, y: 1103 };
    const check = (source, kind, options = {}) => {
        const contact = vi.fn();
        const e = createEnemyAction(Game, kind, source, target, { contact, ...options });
        for (const progress of [0.1, 0.4, 0.61, 0.69, 0.78, 0.95, 1, 1.4]) {
            const done = drawEnemyAction(ctx, e, false, e.startMs + e.duration * progress);
            expect(done).toBe(progress >= 1);
        }
        expect(contact).toHaveBeenCalledOnce();
    };
    for (const template of ENEMIES) check({ ...template, isElite: !!template.elite, x: 540, y: 490 }, 'attack');
    for (const template of Object.values(BOSS_DATA))
        check({ ...template, isBoss: true, x: 540, y: 490 }, 'attack');
    for (const kind of [
        'consume',
        'assimilate',
        'void_drain',
        'void_crush',
        'stinger',
        'wraith',
        'archive',
        'analyse',
        'reality_overwrite',
        'buff_voidlings',
        'rewind',
        'aoe_sweep',
        'frost_aoe',
        'immolate',
        'shield',
        'buff',
        'heal',
        'purge_attack',
        'heat',
    ]) {
        check(enemy, kind, { heal: true });
    }
    const e = createEnemyAction(Game, 'attack', enemy, player, { contact: vi.fn() });
    expect(drawEnemyAction(ctx, e, true, e.startMs + e.duration * 0.7)).toBe(false);
    expect(e.onContact).toBeNull();
    expect(enemyMotion([e], enemy, true).u).toBe(-1);
});
