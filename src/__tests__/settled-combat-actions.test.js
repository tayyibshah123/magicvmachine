import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';
import { Game } from '../game.js';
import { Enemy } from '../entities/enemy.js';
import { Minion } from '../entities/minion.js';
import { BOSS_DATA, STATE } from '../constants.js';
import { ClassAbility } from '../ui/class-ability.js';
import { CombatStats } from '../services/combat-stats.js';
import { collectIntentPreview } from '../services/intent-preview.js';

let visuals;
let storedCallbacks;

function makeEnemy() {
    return new Enemy({ name: 'Action Test', hp: 100, dmg: 20 }, 0);
}

function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
}

function tripleAttack() {
    const enemy = new Enemy(BOSS_DATA[1], 0);
    enemy.phase = 3;
    enemy.nextIntents = [{ type: 'multi_attack', hits: 3, val: 20, effectiveVal: 20, target: Game.player }];
    Game.enemy = enemy;
    return enemy;
}

beforeEach(() => {
    setupCombatFixture({
        enemyTemplate: { name: 'Action Test', hp: 100, dmg: 20 },
        profiles: ['cosmetics', 'ui', 'terminal-services', 'class-events']
    });
    Game.player.mana = 10;
    vi.spyOn(Game, 'rollDice').mockImplementation(() => {});
    visuals = [];
    storedCallbacks = [];
    vi.spyOn(Game, 'triggerVFX').mockImplementation((type, source, target, callback) => {
        visuals.push({ type, source, target, playerHp: Game.player.currentHp, enemyHp: Game.enemy?.currentHp });
        if (typeof callback === 'function') storedCallbacks.push(callback);
    });
});

afterEach(teardownCombatFixture);


describe('settled action helpers', () => {
    it('matches the Sector 4 damage cue and final damage for enemy minions summoned after combat starts', async () => {
        Game._activeSectorMech = { minionDmgMult: 1.2 };
        const drone = new Minion(0, 0, 1, false);
        const wisp = new Minion(0, 0, 1, true);
        drone.dmg = wisp.dmg = 10;
        expect(wisp.getEffectiveDamage()).toBe(10);
        expect(drone.getEffectiveDamage()).toBe(12);
        const hp = Game.player.currentHp;
        const strike = Game._resolveEnemyMinionStrike(drone, Game.player);
        await vi.runAllTimersAsync();
        await strike;
        expect(Game._intentValue({ type: 'minion_strike', val: drone.getEffectiveDamage() })).toBe(7);
        expect(Game.player.currentHp).toBe(hp - 7);
    });

    it('resolves callback-backed damage synchronously and queues a pure visual', async () => {
        // Exercise the real VFX entry: it separates its logical callback
        // from the later visual descriptor while an action is settling.
        Game.triggerVFX.mockRestore();
        const enemy = Game.enemy;
        const damageCallback = vi.fn(() => enemy.takeDamage(5, Game.player));
        const action = Game._runCombatAction(() => {
            enemy.takeDamage(10, Game.player);
            Game.triggerVFX('orbital_strike', Game.player, enemy, damageCallback);
        });

        expect(enemy.currentHp).toBe(85);
        expect(damageCallback).toHaveBeenCalledTimes(1);
        expect(Game.effects).toHaveLength(0);
        expect(Game._combatActionDepth).toBe(1);
        expect(Game.inputLocked).toBe(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(Game.effects).toHaveLength(1);
        expect(Game.effects[0].type).toBe('orbital_strike');
        const visualEffect = Game.effects[0];
        // Replaying an impact cannot apply the original damage a second time.
        visualEffect.onHit();
        expect(enemy.currentHp).toBe(85);
        await vi.runAllTimersAsync();
        await action;

        visualEffect.onHit();
        expect(damageCallback).toHaveBeenCalledTimes(1);
        expect(enemy.currentHp).toBe(85);
        expect(Game._combatActionDepth).toBe(0);
        expect(Game.inputLocked).toBe(false);
    });

    it('presents all committed hits before a lethal action awards victory', async () => {
        const enemy = Game.enemy;
        enemy.currentHp = 5;
        const action = Game._runCombatAction(() => enemy.takeDamage(10, Game.player),
            current => Game._presentCombatHits('test_strike', Game.player, enemy, 3, current));
        await vi.advanceTimersByTimeAsync(0);

        expect(enemy.currentHp).toBe(0);
        expect(visuals).toHaveLength(1);
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(ClassAbility.endCombat).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(400);
        expect(visuals).toHaveLength(3);
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(ClassAbility.endCombat).not.toHaveBeenCalled();
        await vi.runAllTimersAsync();
        await action;

        expect(Game.showCombatWin).toHaveBeenCalledTimes(1);
        expect(Game.currentState).toBe(STATE.COMBAT_WIN);
        expect(storedCallbacks).toHaveLength(0);
    });

    it('cancels remaining visuals on quit without unlocking a replacement action', async () => {
        const source = Game.player;
        const target = Game.enemy;
        const action = Game._runCombatAction(() => target.takeDamage(5, source),
            current => Game._presentCombatHits('test_strike', source, target, 3, current));
        await vi.advanceTimersByTimeAsync(0);
        expect(visuals).toHaveLength(1);
        Game.quitRun();
        Game._combatGen++;
        Game.currentState = STATE.COMBAT;
        Game.enemy = makeEnemy();
        Game._combatActionDepth = 1;
        Game.inputLocked = true;

        await vi.runAllTimersAsync();
        await action;

        expect(visuals).toHaveLength(1);
        expect(Game._combatActionDepth).toBe(1);
        expect(Game.inputLocked).toBe(true);
        expect(Game.enemy.currentHp).toBe(100);
    });

    it('waits until the presentation finishes before honoring an expired turn', async () => {
        const gate = deferred();
        const end = vi.spyOn(Game, 'endTurn').mockResolvedValue();
        Game._archivistTurnExpired = true;
        Game._archivistClockEnemy = Game.enemy;
        Game._archivistClockGen = Game._combatGen;
        const action = Game._runCombatAction(() => Game.enemy.takeDamage(5, Game.player), () => gate.promise);

        expect(Game._tryResolveExpiredTurn()).toBe(false);
        expect(end).not.toHaveBeenCalled();
        gate.resolve();
        await action;

        expect(end).toHaveBeenCalledTimes(1);
        expect(Game.inputLocked).toBe(false);
    });
});

describe('defence previews and rewards', () => {
    it.each([
        ['ordinary strike', 5, 1, 1, 0],
        ['shield', 6, 1, 0, 1],
        ['partial chain', 17, 3, 1, 0],
        ['full chain', 18, 3, 0, 1],
        ['Aegis', 0, 3, 0, 1],
        ['Ricochet', 0, 1, 0, 1],
        ['Ricochet', 6, 3, 6, 0],
        ['newcomer', 5, 1, 0, 1],
        ['Frail', 5, 1, 4, 0],
        ['The Compiler', 6, 1, 3, 0],
        ['Null Priest', 6, 1, 6, 0]
    ])('%s with %i Shield and %i hits matches actual damage and pays once', async (scenario, shield, hits, loss, blocks) => {
        const { player, enemy } = Game;
        const type = hits > 1 ? 'multi_attack' : scenario === 'Null Priest' ? 'shield_strip_attack' : 'attack';
        const move = { type, hits, target: player, val: 10 };
        enemy.nextIntents = [move];
        player.shield = shield;
        if (scenario === 'Aegis') {
            vi.spyOn(ClassAbility, 'peekBuffs').mockReturnValue([{ id: 'aegis_primed' }]);
            ClassAbility.consumeAttackBlock.mockReturnValueOnce(true);
        }
        if (scenario === 'Ricochet') player.ricochetStacks = 3;
        if (scenario === 'Frail') player.addEffect('frail', 1);
        if (scenario === 'The Compiler') Object.assign(enemy, { name: 'THE COMPILER', armorProjectileMode: true });
        if (scenario === 'newcomer') {
            Game.assistDisabled = false;
            Game._isNewcomer.mockReturnValue(true);
        }
        CombatStats.startCombat();
        Game.momentum = 0;
        Game.runStats = {};
        vi.spyOn(Game, 'startTurn').mockResolvedValue();
        expect(Game._intentValue(move)).toBe(6);
        expect(Game._intentShieldSplit(move, 6).bleed).toBe(loss);
        expect(Game.describeIntent(move, enemy)).toContain(loss + ' HP at risk');
        expect(player.shield).toBe(shield);
        const turn = Game.endTurn();
        await vi.runAllTimersAsync();
        await turn;
        expect([100 - player.currentHp, Game.runStats.perfectBlocks || 0, CombatStats.snapshotCombat().blocks,
            Game.momentum]).toEqual([loss, blocks, blocks, blocks]);
        expect(visuals).toHaveLength(hits);
    });

    it('carries spent Shield and Frail across a boss sequence without changing the player', async () => {
        const first = { type: 'attack', val: 10, target: Game.player };
        const second = { type: 'debuff', val: 10, target: Game.player, secondary: { type: 'debuff', id: 'frail' } };
        const third = { type: 'attack', val: 10, target: Game.player };
        Game.enemy.nextIntents = [first, second, third];
        Game.player.shield = 8;
        for (const [i, move] of Game.enemy.nextIntents.entries()) {
            expect(Game.describeIntent(move, Game.enemy, i + 1, 3)).toContain([0, 7, 9][i] + ' HP at risk');
        }
        expect(Game.player.hasEffect('frail')).toBeFalsy();
        expect(Game.player.shield).toBe(8);
        vi.spyOn(Game, 'startTurn').mockResolvedValue();
        const turn = Game.endTurn();
        await vi.runAllTimersAsync();
        await turn;
        expect(Game.player.currentHp).toBe(84);
        expect(Game.player.shield).toBe(0);
    });

    it('preserves hidden moves, hazards and targeted ally attack power', () => {
        const ally = new Minion(100, 300, 1, true);
        const move = { type: 'attack', val: 10, target: ally };
        expect(Game._intentValue(move)).toBe(10);
        expect(Game._intentShieldSplit(move, 10)).toBeNull();
        ally.currentHp = 0;
        expect(Game._intentValue(move)).toBe(6);
        expect(Game._intentValue({ type: 'self_destruct', val: 22 })).toBe(22);
        expect(Game._intentValue({ type: 'immolate', val: 12 })).toBe(12);
        Game._customHideIntentNumbers = true;
        expect(Game._intentShieldSplit(move, 6)).toBeNull();
        expect(Game.describeIntent(move, Game.enemy)).not.toContain('HP at risk');
    });
});

describe('real enemy multi-hit resolution', () => {
    it('commits all logical damage before the first of three callback-free visuals', async () => {
        const enemy = tripleAttack();
        const next = vi.spyOn(Game, 'startTurn').mockResolvedValue();
        const damage = vi.spyOn(Game.player, 'takeDamage');
        const turn = Game.endTurn();
        await vi.advanceTimersByTimeAsync(400);

        expect(Game.player.currentHp).toBe(64);
        expect(damage).toHaveBeenCalledTimes(3);
        expect(visuals).toHaveLength(1);
        expect(visuals[0].playerHp).toBe(64);
        expect(visuals[0].source).toBe(enemy);
        await vi.runAllTimersAsync();
        await turn;

        expect(visuals).toHaveLength(3);
        expect(storedCallbacks).toHaveLength(0);
        expect(Game.player.currentHp).toBe(64);
        expect(next).toHaveBeenCalledTimes(1);
    });

    it('keeps all three visuals after first-hit thorns kill the attacker and does not land ghost hits', async () => {
        const enemy = tripleAttack();
        enemy.currentHp = 5;
        Game.player.tempThorns = 10;
        const damage = vi.spyOn(Game.player, 'takeDamage');
        const turn = Game.endTurn();
        await vi.advanceTimersByTimeAsync(400);

        expect(enemy.currentHp).toBe(0);
        expect(Game.player.currentHp).toBe(100);
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(ClassAbility.endCombat).not.toHaveBeenCalled();
        expect(visuals).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(400);
        expect(visuals).toHaveLength(3);
        expect(Game.currentState).toBe(STATE.COMBAT);
        await vi.runAllTimersAsync();
        await turn;

        expect(damage).not.toHaveBeenCalled();
        expect(Game.player.currentHp).toBe(100);
        expect(storedCallbacks).toHaveLength(0);
        expect(Game.showCombatWin).toHaveBeenCalledTimes(1);
    });

    it('keeps all three visuals after a lethal first hit and delays the death screen until they finish', async () => {
        tripleAttack();
        Game.player.currentHp = 1;
        const damage = vi.spyOn(Game.player, 'takeDamage');
        const turn = Game.endTurn();
        await vi.advanceTimersByTimeAsync(400);

        expect(Game.player.currentHp).toBe(0);
        expect(damage).toHaveBeenCalledTimes(1);
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(ClassAbility.endCombat).not.toHaveBeenCalled();
        expect(visuals).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(400);
        expect(visuals).toHaveLength(3);
        expect(Game.currentState).toBe(STATE.COMBAT);
        await vi.runAllTimersAsync();
        await turn;

        expect(Game.currentState).toBe(STATE.GAMEOVER);
        expect(storedCallbacks).toHaveLength(0);
        expect(damage).toHaveBeenCalledTimes(1);
        expect(Game.showCombatWin).not.toHaveBeenCalled();
    });
});

describe('enemy area strikes', () => {
    function addMinion(hp = 30) {
        const minion = new Minion(100, 200, 1, true);
        minion.maxHp = 30;
        minion.currentHp = hp;
        Game.player.minions.push(minion);
        return minion;
    }

    it.each([
        ['aoe_sweep', 94, 24], ['frost_aoe', 94, 27], ['immolate', 90, 22]
    ])('settles %s damage to all targets before its callback-free presentation', async (type, playerHp, minionHp) => {
        const minion = addMinion();
        const enemy = Game.enemy;
        const move = { type, val: 10, effectiveVal: 10 };
        enemy.nextIntents = [move];
        const forecast = collectIntentPreview(Game, { groupArea: true });
        const action = Game._resolveEnemyAreaStrike(move);
        await vi.advanceTimersByTimeAsync(type === 'immolate' ? 0 : 300);

        expect(Game.player.currentHp).toBe(playerHp);
        expect(minion.currentHp).toBe(minionHp);
        expect(forecast.area).toEqual({ player: String(100 - playerHp), ally: String(30 - minionHp) });
        expect(forecast.targets).toHaveLength(0);
        expect(visuals).toHaveLength(2);
        expect(visuals.every(effect => effect.playerHp === playerHp)).toBe(true);
        expect(visuals.map(effect => effect.target)).toEqual([Game.player, minion]);
        expect(storedCallbacks).toHaveLength(0);
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(ClassAbility.endCombat).not.toHaveBeenCalled();
        if (type === 'frost_aoe') expect(Game.player.hasEffect('weak')?.duration).toBe(2);
        if (type === 'immolate') expect(enemy.currentHp).toBe(0);

        await vi.runAllTimersAsync();
        await action;

        expect(Game.player.currentHp).toBe(playerHp);
        expect(minion.currentHp).toBe(minionHp);
        expect(storedCallbacks).toHaveLength(0);
        expect(Game.showCombatWin).toHaveBeenCalledTimes(type === 'immolate' ? 1 : 0);
    });

    it('consumes Compiler Bolster once and applies the defence modifier to the charged sweep', async () => {
        Game.enemy.name = 'THE COMPILER';
        Game.enemy._bolsterDamageMult = 2;
        const minion = addMinion();
        const intent = { type: 'aoe_sweep', val: 10 };

        const first = Game._resolveEnemyAreaStrike(intent);
        await vi.runAllTimersAsync();
        await first;
        expect(Game.player.currentHp).toBe(88);
        expect(minion.currentHp).toBe(18);
        expect(Game.enemy._bolsterDamageMult).toBe(0);

        const second = Game._resolveEnemyAreaStrike(intent);
        await vi.runAllTimersAsync();
        await second;
        expect(Game.player.currentHp).toBe(82);
        expect(minion.currentHp).toBe(12);
    });

    it('keeps a fully shielded sweep harmless for a newcomer', async () => {
        const minion = addMinion();
        Game._isNewcomer.mockReturnValue(true);
        Game.assistDisabled = false;
        Game.player.shield = 5;
        minion.shield = 6;

        const action = Game._resolveEnemyAreaStrike({ type: 'aoe_sweep', val: 10 });
        await vi.runAllTimersAsync();
        await action;

        expect(Game.player.currentHp).toBe(100);
        expect(minion.currentHp).toBe(30);
        expect(visuals).toHaveLength(2);
    });

    it('finishes the complete immolation visual before settling simultaneous deaths', async () => {
        Game.player.currentHp = 1;
        const minion = addMinion(1);
        const enemy = Game.enemy;
        const action = Game._resolveEnemyAreaStrike({ type: 'immolate', val: 10 });
        await vi.advanceTimersByTimeAsync(0);

        expect(Game.player.currentHp).toBe(0);
        expect(minion.currentHp).toBe(0);
        expect(enemy.currentHp).toBe(0);
        expect(visuals).toHaveLength(2);
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(ClassAbility.endCombat).not.toHaveBeenCalled();
        await vi.runAllTimersAsync();
        await action;

        expect(Game.currentState).toBe(STATE.GAMEOVER);
        expect(Game.showCombatWin).not.toHaveBeenCalled();
        expect(storedCallbacks).toHaveLength(0);
    });

    it('settles every target in a committed sweep even when retaliation kills its source', async () => {
        const minion = addMinion();
        const enemy = Game.enemy;
        enemy.currentHp = 1;
        Game.player.relics.push({ id: 'spike_armor' });
        Game.invalidateStackCache();
        const action = Game._resolveEnemyAreaStrike({ type: 'aoe_sweep', val: 10 });
        await vi.advanceTimersByTimeAsync(300);

        expect(enemy.currentHp).toBe(0);
        expect(Game.player.currentHp).toBe(94);
        expect(minion.currentHp).toBe(24);
        expect(visuals).toHaveLength(2);
        expect(Game.currentState).toBe(STATE.COMBAT);
        await vi.runAllTimersAsync();
        await action;

        expect(Game.showCombatWin).toHaveBeenCalledTimes(1);
        expect(Game.player.currentHp).toBe(94);
        expect(minion.currentHp).toBe(24);
    });

    it('cancels an area presentation without damaging or unlocking its replacement combat', async () => {
        const action = Game._resolveEnemyAreaStrike({ type: 'frost_aoe', val: 10 });
        await vi.advanceTimersByTimeAsync(300);
        Game.quitRun();
        Game._combatGen++;
        Game.currentState = STATE.COMBAT;
        Game.enemy = makeEnemy();
        Game._combatActionDepth = 1;
        Game.inputLocked = true;

        await vi.runAllTimersAsync();
        await action;

        expect(Game.player.currentHp).toBe(94);
        expect(Game.player.hasEffect('weak')).toBeTruthy();
        expect(Game.enemy.currentHp).toBe(100);
        expect(visuals).toHaveLength(1);
        expect(Game.inputLocked).toBe(true);
        expect(Game._combatActionDepth).toBe(1);
    });

    it('routes the real enemy sweep through settlement before starting another turn', async () => {
        const intent = { type: 'aoe_sweep', val: 10, effectiveVal: 10 };
        Game.enemy.nextIntents = [intent];
        const next = vi.spyOn(Game, 'startTurn').mockResolvedValue();
        const area = vi.spyOn(Game, '_resolveEnemyAreaStrike');
        const turn = Game.endTurn();
        await vi.advanceTimersByTimeAsync(300);

        expect(Game.player.currentHp).toBe(94);
        expect(visuals).toHaveLength(1);
        expect(next).not.toHaveBeenCalled();
        expect(storedCallbacks).toHaveLength(0);
        await vi.runAllTimersAsync();
        await turn;

        expect(area).toHaveBeenCalledWith(intent);
        expect(next).toHaveBeenCalledTimes(1);
        expect(Game.player.currentHp).toBe(94);
    });
});

describe('shared attack skills', () => {
    it.each(['METEOR', 'EARTHQUAKE'])('%s counts a lethal hit towards the run before presenting it', async type => {
        Game.triggerVFX.mockRestore();
        const enemy = Game.enemy;
        enemy.currentHp = 4;
        Game.runStats = {};
        const die = { id: 0, type, used: false, selected: false };
        Game.dicePool = [die];
        const resolution = Game.useDie(die, document.createElement('div'), enemy);
        expect(enemy.currentHp).toBe(0);
        expect(visuals).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(0);

        expect(enemy.currentHp).toBe(0);
        expect(Game.runStats.kills).toBe(1);
        expect(Game.runStats.totalDamage).toBeGreaterThan(0);
        expect(Game.currentState).toBe(STATE.COMBAT);
        await vi.runAllTimersAsync();
        await resolution;
        expect(Game.showCombatWin).toHaveBeenCalledTimes(1);
    });

    it.each(['METEOR', 'EARTHQUAKE'])('%s heals the enemy during Reality Shift', async type => {
        Game.triggerVFX.mockRestore();
        const enemy = Game.enemy;
        enemy.currentHp = 30;
        Game.runStats = {};
        Game.player.addEffect('reality_shift', 1, 1, '', 'Reality Shift');
        const die = { id: 0, type, used: false, selected: false };
        Game.dicePool = [die];
        const resolution = Game.useDie(die, document.createElement('div'), enemy);
        expect(enemy.currentHp).toBeGreaterThan(30);
        expect(visuals).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(0);

        expect(enemy.currentHp).toBeGreaterThan(30);
        expect(Game.runStats.kills || 0).toBe(0);
        expect(Game.runStats.totalDamage || 0).toBe(0);
        await vi.runAllTimersAsync();
        await resolution;
        expect(Game.showCombatWin).not.toHaveBeenCalled();
    });
});

describe('Starfall committed action', () => {
    it.each([false, true])('immediately settles lethal damage and completes all three meteors with Unstable Core = %s', async unstable => {
        if (unstable) {
            Game.player.relics.push({ id: 'c_unstable_core' });
            vi.spyOn(Math, 'random').mockReturnValue(0.25);
        }
        Game.player.diceUpgrades.push('METEOR');
        Game.enemy.currentHp = 20;
        const enemy = Game.enemy;
        const die = { id: 0, type: 'METEOR', used: false, selected: false };
        Game.dicePool = [die];
        const resolution = Game.useDie(die, document.createElement('div'), enemy);
        expect(enemy.currentHp).toBe(0);
        expect(visuals).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(0);

        expect(enemy.currentHp).toBe(0);
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(ClassAbility.endCombat).not.toHaveBeenCalled();
        await vi.runAllTimersAsync();
        await resolution;

        expect(visuals.filter(v => v.type === 'orbital_strike')).toHaveLength(3);
        expect(storedCallbacks).toHaveLength(0);
        expect(Game.showCombatWin).toHaveBeenCalledTimes(1);
        expect(enemy.currentHp).toBe(0);
    });
});

describe('signature presentation lifetime', () => {
    it('keeps a lethal real signature action open until its direct animation has finished', async () => {
        Game.player.signatureTier = 1;
        Game._syncSignatureDie();
        const enemy = Game.enemy;
        enemy.currentHp = 1;
        const die = { id: 0, type: 'SIGNATURE', used: false, selected: false };
        Game.dicePool = [die];
        const action = Game.useDie(die, document.createElement('div'), enemy);
        expect(enemy.currentHp).toBe(0);
        expect(visuals).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(0);

        expect(die.used).toBe(true);
        expect(enemy.currentHp).toBe(0);
        expect(Game._combatActionDepth).toBe(1);
        expect(Game.inputLocked).toBe(true);
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(Game.effects).toContainEqual(expect.objectContaining({ type: 'signature', classId: 'tactician', duration: 1500 }));
        expect(ClassAbility.endCombat).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1499);

        expect(Game.effects.filter(effect => effect.type === 'signature')).toHaveLength(1);
        expect(Game._combatActionDepth).toBe(1);
        expect(ClassAbility.endCombat).not.toHaveBeenCalled();
        expect(Game.showCombatWin).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(Game.inputLocked).toBe(true);
        expect(ClassAbility.endCombat).not.toHaveBeenCalled();
        // This fixture has no renderer. Retire the completed volley
        // explicitly; timer expiry alone must not finish the presentation.
        Game.effects = [];
        await vi.advanceTimersByTimeAsync(20);
        await action;

        expect(Game._combatActionDepth).toBe(0);
        expect(ClassAbility.endCombat).toHaveBeenCalledTimes(1);
        await vi.runAllTimersAsync();
        expect(Game.showCombatWin).toHaveBeenCalledTimes(1);
        expect(Game.currentState).toBe(STATE.COMBAT_WIN);
        expect(enemy.currentHp).toBe(0);
    });
});
