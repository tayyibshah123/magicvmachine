import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCombatPlayer, installCanvasContext, setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';
import { renderFor } from './helpers/combat-renderer.js';
import { Game } from '../game.js';
import { Enemy } from '../entities/enemy.js';
import { Minion } from '../entities/minion.js';
import { STATE } from '../constants.js';
import { Progress } from '../services/class-progress.js';
import { ParticleSys } from '../effects/particles.js';

function makeEnemy(hp = 40) {
    return new Enemy({ name: 'Secondary Effect Test', hp, dmg: 5, sector: 1 }, 0);
}

beforeEach(() => {
    setupCombatFixture({
        maxHp: 30,
        enemyTemplate: { name: 'Secondary Effect Test', hp: 40, dmg: 5, sector: 1 },
        game: { _combatGen: 40, turnCount: 2 },
        profiles: ['cosmetics', 'ui', 'class-events']
    });
    vi.spyOn(Game, 'rollDice').mockImplementation(() => {});
    vi.spyOn(Game, 'winCombat').mockImplementation(() => {});
    vi.spyOn(Game, 'gameOver').mockImplementation(() => {});
});

afterEach(teardownCombatFixture);

function setXp(classId, xp) {
    vi.spyOn(Progress, 'has').mockImplementation((id, threshold) => id === classId && xp >= threshold);
}

describe('ally casualties across damaging actions', () => {
    it.each([999, 1000])('processes a reflected Spirit casualty once at %i XP', async xp => {
        installCanvasContext();
        const player = createCombatPlayer('summoner');
        setXp(player.classId, xp);
        vi.spyOn(Math, 'random').mockReturnValue(0.1);
        const spirit = new Minion(320, 800, 1, true);
        spirit.dmg = 10;
        spirit.currentHp = 1;
        spirit.maxHp = 6;
        player.minions = [spirit];
        Game.enemy.kind = 'mirror';
        const cull = vi.spyOn(Game, '_cullPlayerMinions');
        const action = Game._resolvePlayerMinionStrike(spirit, Game.enemy);
        expect(cull).toHaveBeenCalledOnce();
        expect([spirit.currentHp, player.minions.length, Game.deadMinionsThisTurn])
            .toEqual(xp === 1000 ? [3, 1, 0] : [0, 0, 1]);
        expect(Game._visibleVitals(spirit).currentHp).toBe(1);
        const revivals = () => ParticleSys.createFloatingText.mock.calls.filter(call => call[2] === 'REVIVED!');
        await renderFor(1100, 60);
        expect(Game.effects.some(e => e.type === 'ricochet')).toBe(true);
        expect(Game._visibleVitals(spirit).currentHp).toBe(1);
        expect(revivals()).toHaveLength(0);
        await renderFor(1800, 60);
        expect(await action).toBe(true);
        expect(revivals()).toHaveLength(xp === 1000 ? 1 : 0);
        expect(cull).toHaveBeenCalledOnce();
    });

    it('counts a passive poison death once without firing a stray counter', async () => {
        const player = createCombatPlayer('annihilator');
        setXp(player.classId, 1000);
        const bot = new Minion(320, 800, 1, true);
        player.minions = [bot];
        bot.effects = [{ id: 'poison', val: 5, duration: 2 }];
        await bot.updateEffects();
        Game._cullPlayerMinions();
        expect([player.minions.length, Game.deadMinionsThisTurn, Game.enemy.currentHp]).toEqual([0, 1, 40]);
        expect(Game.effects.some(e => e.type === 'bomb_missile')).toBe(false);
    });

    it.each([999, 1000])('keeps reflected volley casualties and counters in shot order at %i XP', async xp => {
        installCanvasContext();
        const player = createCombatPlayer('annihilator');
        setXp(player.classId, xp);
        const bots = [210, 870].map(x => {
            const bot = new Minion(x, 800, 1, true);
            bot.currentHp = 1;
            bot.dmg = 5;
            return bot;
        });
        player.minions = bots;
        Game.enemy.affixes = ['Reflector'];
        const returns = [];
        const launch = Game._launchRicochet.bind(Game);
        vi.spyOn(Game, '_launchRicochet').mockImplementation((...args) => {
            launch(...args);
            returns.push(Game.effects.at(-1).tx);
        });
        const launches = [];
        const realVfx = Game.triggerVFX.bind(Game);
        vi.spyOn(Game, 'triggerVFX').mockImplementation((type, source, ...args) => {
            if (type === 'nature_dart' || type === 'bomb_missile') {
                launches.push([type, source.x, Game._visibleVitals(Game.enemy).currentHp]);
            }
            return realVfx(type, source, ...args);
        });
        const action = Game._resolveAlliedVolley(bots);
        expect([player.minions.length, Game.deadMinionsThisTurn, Game.enemy.currentHp])
            .toEqual([0, 2, xp === 1000 ? 8 : 28]);
        expect(Game._visibleVitals(player).minions).toHaveLength(2);
        bots[1].x = 540;
        await renderFor(1100, 60);
        expect(Game._visibleVitals(player).minions).toHaveLength(2);
        expect(Game.effects.some(e => e.type === 'ricochet')).toBe(true);
        expect(Game.effects.some(e => e.type === 'bomb_missile')).toBe(false);
        await renderFor(6500, 60);
        expect(await action).toBe(true);
        expect(returns).toEqual([210, 870]);
        expect(launches).toEqual(xp === 1000 ? [
            ['nature_dart', 210, 40], ['bomb_missile', 210, 34],
            ['nature_dart', 870, 24], ['bomb_missile', 870, 18]
        ] : [['nature_dart', 210, 40], ['nature_dart', 870, 40]]);
        expect(Game._visibleVitals(Game.enemy).currentHp).toBe(xp === 1000 ? 8 : 28);
        expect(Game.inputLocked).toBe(false);
    });

    it.each([999, 1000])('settles both bots before the sweep and reveals counters only on contact at %i XP', async xp => {
        installCanvasContext();
        const player = createCombatPlayer('annihilator');
        setXp(player.classId, xp);
        player.minions = [new Minion(210, 800, 1, true), new Minion(870, 800, 2, true)];
        player.minions[1].upgrade();
        const action = Game._resolveEnemyAreaStrike({ type: 'aoe_sweep', val: 20 });
        const hp = xp === 1000 ? 15 : 40;
        expect([player.minions.length, Game.deadMinionsThisTurn, Game.enemy.currentHp]).toEqual([0, 2, hp]);
        expect(Game._visibleVitals(player).minions).toHaveLength(2);
        await renderFor(500, 60);
        expect(Game._visibleVitals(player).minions).toHaveLength(0);
        expect(Game._visibleVitals(Game.enemy).currentHp).toBe(40);
        await renderFor(800, 60);
        expect(Game.effects.filter(e => e.type === 'bomb_missile').map(e => e.sx))
            .toEqual(xp === 1000 ? [210, 870] : []);
        expect(Game._visibleVitals(Game.enemy).currentHp).toBe(40);
        await renderFor(1500, 60);
        expect(await action).toBe(true);
        expect(Game._visibleVitals(Game.enemy).currentHp).toBe(hp);
        expect(Game.inputLocked).toBe(false);
    });

    it('finishes both counter missiles on a lethal first hit without applying damage twice', async () => {
        installCanvasContext();
        const player = createCombatPlayer('annihilator');
        player.minions = [new Minion(210, 800, 1, true), new Minion(870, 800, 2, true)];
        Game.enemy.currentHp = 8;
        const damage = vi.spyOn(Game.enemy, 'takeDamage');
        const action = Game._resolveEnemyAreaStrike({ type: 'aoe_sweep', val: 20 });
        expect(Game.enemy.currentHp).toBe(0);
        await renderFor(1300, 60);
        expect(Game.effects.filter(e => e.type === 'bomb_missile')).toHaveLength(2);
        expect(Game.winCombat).not.toHaveBeenCalled();
        await renderFor(1600, 60);
        expect(await action).toBe(false);
        expect(damage).toHaveBeenCalledOnce();
        expect(Game.winCombat).toHaveBeenCalledOnce();
    });

    it.each(['heat', 'void'])('waits for a lethal %s counter before victory and skips the next hand', async kind => {
        installCanvasContext();
        const player = createCombatPlayer('annihilator');
        setXp(player.classId, 1000);
        player.minions = [new Minion(230, 800, 1, true)];
        Game.enemy.currentHp = 8;
        if (kind === 'heat') {
            Game._activeSectorMech = { playerHeatDmg: 2 };
            player.shield = player.minions[0].shield = 5;
        } else {
            Game.enemy.name = 'NULL_POINTER';
            Game.enemy.voidPullCount = 1;
        }
        const turn = kind === 'heat' ? Game.endTurn() : Game.startTurn();
        await renderFor(100, 60);
        expect([player.currentHp, player.minions.length, Game.enemy.currentHp]).toEqual([98, 0, 0]);
        expect(Game._visibleVitals(Game.enemy).currentHp).toBe(8);
        expect(Game.effects.filter(e => e.type === 'bomb_missile')).toHaveLength(1);
        expect(Game.winCombat).not.toHaveBeenCalled();
        await renderFor(2000, 60);
        await turn;
        expect(Game.winCombat).toHaveBeenCalledOnce();
        expect(Game.rollDice).not.toHaveBeenCalled();
        expect(Game._combatActionDepth).toBe(0);
    });

    it.each([999, 1000])('applies Spirit revival at %i XP before reporting heat casualties', async xp => {
        const player = createCombatPlayer('summoner');
        setXp(player.classId, xp);
        vi.spyOn(Math, 'random').mockReturnValue(0.1);
        const spirit = new Minion(320, 800, 1, true);
        player.minions = [spirit];
        const action = Game._resolvePartyHazard('heat', 3);
        await vi.runAllTimersAsync();
        expect(await action).toBe(true);
        expect([spirit.currentHp, player.minions.length, Game.deadMinionsThisTurn])
            .toEqual(xp === 1000 ? [1, 1, 0] : [0, 0, 1]);
    });

    it.each([999, 1000])('counts a Wisp and Shard Reactor once after heat at %i XP', async xp => {
        const player = createCombatPlayer('arcanist');
        setXp(player.classId, xp);
        player.mana = 0;
        player.addRelic({ id: 'shard_reactor' });
        player.minions = [new Minion(210, 800, 1, true)];
        await Game._resolvePartyHazard('heat', 3);
        await Game.startTurn();
        expect(Game.deadMinionsThisTurn).toBe(0);
        // Flux Regen and Shard Reactor give one each, plus the unlocked Wisp.
        expect(player.mana).toBe(xp === 1000 ? 3 : 2);
        await Game.startTurn();
        expect(player.mana).toBe(xp === 1000 ? 4 : 3);
    });

    it('counts exactly one lost Pawn from Pull of Void, preserving the shielded ally', async () => {
        const player = Game.player;
        Game.enemy.name = 'NULL_POINTER';
        Game.enemy.voidPullCount = 1;
        player.minions = [new Minion(210, 800, 1, true), new Minion(870, 800, 2, true)];
        player.minions[1].shield = 2;
        const turn = Game.startTurn();
        await vi.runAllTimersAsync();
        await turn;
        expect(player.minions).toHaveLength(1);
        expect([player.minions[0].currentHp, player.minions[0].shield, Game.rerolls, Game.deadMinionsThisTurn])
            .toEqual([2, 0, 3, 0]);
    });
});

describe('Bomb Bot settled damage', () => {
    async function renderMissile() {
        installCanvasContext();
        await renderFor(1200, 30);
    }

    it.each([
        [1000, 1, [10]],     // No counter on natural expiry.
        [999, 2, [10]],      // Destroying the bot costs its remaining charge.
        [1000, 2, [10, 15]]  // Destruction now triggers the final blast.
    ])('checks the counter at %i XP with %i starting charge(s) on one Bomb Bot', async (xp, count, blasts) => {
        installCanvasContext();
        vi.spyOn(Math, 'random').mockReturnValue(0.75);
        const player = createCombatPlayer('annihilator');
        setXp(player.classId, xp);
        Game.dicePool = Array.from({ length: count }, (_, id) => ({ id, type: 'ANH_MINION', used: false }));
        for (const die of Game.dicePool) {
            await Game.useDie(die, document.createElement('div'), player.minions[0] || null);
            expect(die.used).toBe(true);
        }
        expect(player.minions).toHaveLength(1);
        const [bot] = player.minions;
        expect(bot.charges).toBe(count);
        Game.enemy.nextIntents = count === 2 ? [{ type: 'attack', target: bot, val: 10 }] : [];
        const damage = vi.spyOn(Game.enemy, 'takeDamage');
        const turn = Game.endTurn();
        await renderFor(5000, 30);
        await turn;
        expect(damage.mock.calls.map(([amount]) => amount)).toEqual(blasts);
        expect(player.minions).toHaveLength(0);
        expect(bot.currentHp).toBe(0);
        expect(Game.rollDice).toHaveBeenCalledOnce();
    });

    it('shows the counter after a Swarm Beacon arrival shot kills its own bot on Thorns', async () => {
        installCanvasContext();
        vi.spyOn(Math, 'random').mockReturnValue(0.75);
        const player = createCombatPlayer('annihilator');
        setXp(player.classId, 1000);
        player.moduleProgress = { v:1, drafts:0, rotation:[] };
        player.relics = [{ id:'swarm_beacon', rank:1 }];
        Game.invalidateStackCache();
        Game._moduleFight = {};
        Game.enemy.thorns = 10;
        const die = { id:0, type:'ANH_MINION', used:false };
        Game.dicePool = [die];
        const launches = [];
        const real = Game.triggerVFX.bind(Game);
        vi.spyOn(Game, 'triggerVFX').mockImplementation((type, source, ...args) => {
            if (!Game._settledCombatVfx && ['nature_dart','bomb_missile'].includes(type)) {
                launches.push([type,source.x,source.y,Game._visibleVitals(Game.enemy).currentHp]);
            }
            return real(type, source, ...args);
        });
        const action = Game.useDie(die, document.createElement('div'), null);
        const hp = Game.enemy.currentHp;
        expect(player.minions).toHaveLength(0);
        expect(hp).toBeLessThan(30);
        await renderFor(6000, 60);
        await action;
        expect(launches).toEqual([
            ['nature_dart',player.x - 280,player.y,40],
            ['bomb_missile',player.x - 280,player.y,hp + 10]
        ]);
        expect(Game.enemy.currentHp).toBe(hp);
        expect(Game.inputLocked).toBe(false);
    });

    it.each(['drone', 'direct attack'])('finishes a %s and the Bomb Bot counter before rolling the next hand', async source => {
        installCanvasContext();
        vi.spyOn(Math, 'random').mockReturnValue(0.75);
        const player = createCombatPlayer('annihilator');
        const bot = new Minion(320, 800, 1, true);
        bot.upgrade();
        expect(bot.charges).toBe(2);
        player.minions = [bot];
        const drone = new Minion(320, 580, 1, false);
        drone.dmg = 8;
        drone.currentHp = drone.maxHp = 40;
        Game.enemy.minions = source === 'drone' ? [drone] : [];
        Game.enemy.nextIntents = source === 'drone' ? [] : [{ type: 'attack', target: bot, val: 10 }];
        const launches = [];
        const realVfx = Game.triggerVFX.bind(Game);
        vi.spyOn(Game, 'triggerVFX').mockImplementation((type, ...args) => {
            launches.push([type, Game.enemy.currentHp]);
            return realVfx(type, ...args);
        });
        const turn = Game.endTurn();
        await renderFor(2000, 60);
        const strike = source === 'drone' ? 'micro_laser' : 'glitch_spike';
        // The bot fires once normally. Losing the remaining charge on
        // defence settles its lethal-hit bonus before the strike appears.
        expect(launches.slice(0, 2)).toEqual([['bomb_missile', 30], [strike, 15]]);
        expect(Game.rollDice).not.toHaveBeenCalled();
        expect(Game.inputLocked).toBe(true);
        await renderFor(3000, 60);
        await turn;
        expect(launches).toEqual([['bomb_missile', 30], [strike, 15], ['bomb_missile', 15]]);
        expect(Game.enemy.currentHp).toBe(15);
        expect(player.minions).toHaveLength(0);
        expect(Game._combatActionDepth).toBe(0);
        expect(Game.inputLocked).toBe(false);
        expect(Game.rollDice).toHaveBeenCalledOnce();
        expect(Game.turnCount).toBe(3);
    });

    it('settles a lethal counter immediately but waits for the laser and missile through a pause', async () => {
        installCanvasContext();
        const player = createCombatPlayer('annihilator');
        const bot = new Minion(320, 800, 1, true);
        const drone = new Minion(320, 580, 1, false);
        player.minions = [bot];
        Game.enemy.currentHp = 8;
        Game.enemy.minions = [drone];
        const action = Game._resolveEnemyMinionStrike(drone, bot);
        expect([bot.currentHp, Game.enemy.currentHp, drone.currentHp]).toEqual([0, 0, 0]);
        await renderFor(100, 60);
        expect(Game.effects.map(effect => effect.type)).toContain('micro_laser');
        expect(Game.effects.some(effect => effect.type === 'bomb_missile')).toBe(false);
        Game.paused = true;
        await renderFor(3000, 60);
        expect(Game.inputLocked).toBe(true);
        expect(Game.winCombat).not.toHaveBeenCalled();
        Game.paused = false;
        await renderFor(300, 60);
        expect(Game.effects.map(effect => effect.type)).toContain('bomb_missile');
        expect(Game.winCombat).not.toHaveBeenCalled();
        await renderFor(1400, 60);
        expect(await action).toBe(false);
        expect(Game.winCombat).toHaveBeenCalledOnce();
        expect(Game.rollDice).not.toHaveBeenCalled();
    });

    it('damages the enemy and its minions immediately, then presents a missile without a damage callback', async () => {
        const minion = new Minion(0, 0, 1, false, 1);
        minion.currentHp = minion.maxHp = 30;
        Game.enemy.minions = [minion];
        const enemyDamage = vi.spyOn(Game.enemy, 'takeDamage');
        const minionDamage = vi.spyOn(minion, 'takeDamage');
        const action = Game._detonateBombBot({ x: 20, y: 50 }, 25, 55);

        expect(Game.enemy.currentHp).toBe(30);
        expect(minion.currentHp).toBe(20);
        expect(enemyDamage).toHaveBeenCalledWith(10, null, false, false, { cause: 'bomb_bot' });
        expect(minionDamage).toHaveBeenCalledWith(10, null, false, false, { cause: 'bomb_bot' });
        expect(Game.inputLocked).toBe(true);
        await vi.advanceTimersByTimeAsync(0);
        const missile = Game.effects.find(effect => effect.type === 'bomb_missile');
        expect(missile).toMatchObject({ sx: 25, sy: 55, onHit: null });
        await renderMissile();
        await action;
        expect(enemyDamage).toHaveBeenCalledTimes(1);
        expect(minionDamage).toHaveBeenCalledTimes(1);
        expect(Game.inputLocked).toBe(false);
    });

    it('settles the entire blast before a lethal enemy hit opens the win flow', async () => {
        Game.enemy.currentHp = 5;
        const minion = new Minion(0, 0, 1, false, 1);
        minion.currentHp = 5;
        Game.enemy.minions = [minion];
        const action = Game._detonateBombBot({ x: 0, y: 0 });
        expect(Game.enemy.currentHp).toBe(0);
        expect(minion.currentHp).toBe(0);
        expect(Game.enemy.minions).toEqual([]);
        expect(Game.winCombat).not.toHaveBeenCalled();
        await renderMissile();
        await action;
        expect(Game.winCombat).toHaveBeenCalledTimes(1);
    });

    it.each([
        [1, 0, 10],
        [2, 3, 10],
        [2, 0, 15]
    ])('settles a level %i Bomb Bot blast with %i HP for %i damage', async (level, currentHp, damage) => {
        const minion = new Minion(0, 0, 1, false, 1);
        minion.currentHp = minion.maxHp = 30;
        Game.enemy.minions = [minion];
        const bomb = new Minion(0, 0, 1, true);
        if (level > 1) bomb.upgrade();
        bomb.currentHp = currentHp;

        const action = Game._detonateBombBot(bomb);

        expect(Game.enemy.currentHp).toBe(40 - damage);
        expect(minion.currentHp).toBe(30 - damage);
        await renderMissile();
        await action;
        expect(Game.enemy.currentHp).toBe(40 - damage);
        expect(minion.currentHp).toBe(30 - damage);
    });

    it('cannot damage a replacement enemy when the player quits during missile presentation', async () => {
        const oldEnemy = Game.enemy;
        const damage = vi.spyOn(oldEnemy, 'takeDamage');
        const action = Game._detonateBombBot({ x: 0, y: 0 });
        await vi.advanceTimersByTimeAsync(0);
        Game.quitRun();
        const replacement = makeEnemy();
        Game.enemy = replacement;
        await vi.advanceTimersByTimeAsync(2000);
        await action;
        expect(Game.currentState).toBe(STATE.MENU);
        expect(damage).toHaveBeenCalledTimes(1);
        expect(replacement.currentHp).toBe(40);
        expect(Game.winCombat).not.toHaveBeenCalled();
    });
});

describe('Voodoo expiry', () => {
    it('waits for a nonlethal curse before unlocking the next player hand', async () => {
        Game.enemy.effects = [{ id: 'voodoo', duration: 1, val: 12 }];
        const turn = Game.startTurn();
        await vi.advanceTimersByTimeAsync(0);
        expect(Game.enemy.currentHp).toBe(28);
        expect(Game.inputLocked).toBe(true);
        expect(Game.rollDice).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(299);
        expect(Game.rollDice).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await turn;
        expect(Game.rollDice).toHaveBeenCalledTimes(1);
        expect(Game.inputLocked).toBe(false);
        expect(Game._combatActionDepth).toBe(0);
    });

    it('never rolls a new hand when the start-turn curse is lethal', async () => {
        Game.enemy.currentHp = 8;
        Game.enemy.effects = [{ id: 'voodoo', duration: 1, val: 12 }];
        Game.winCombat.mockImplementation(() => { Game.currentState = STATE.COMBAT_WIN; });
        const turn = Game.startTurn();
        await vi.advanceTimersByTimeAsync(0);
        expect(Game.enemy.currentHp).toBe(0);
        expect(Game.rollDice).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(300);
        await turn;
        expect(Game.winCombat).toHaveBeenCalledTimes(1);
        expect(Game.rollDice).not.toHaveBeenCalled();
    });

    it('commits lethal curse damage immediately and settles victory after its presentation', async () => {
        Game.enemy.currentHp = 8;
        Game.enemy.effects = [{ id: 'voodoo', duration: 1, val: 12 }];
        const damage = vi.spyOn(Game.enemy, 'takeDamage');
        Game.enemy.updateEffects();
        expect(damage).toHaveBeenCalledWith(12);
        expect(Game.enemy.currentHp).toBe(0);
        expect(Game.enemy.hasEffect('voodoo')).toBeUndefined();
        expect(Game.winCombat).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(300);
        expect(damage).toHaveBeenCalledTimes(1);
        expect(Game.winCombat).toHaveBeenCalledTimes(1);
    });

    it('has no delayed damage left to fire after the player quits', async () => {
        const oldEnemy = Game.enemy;
        oldEnemy.effects = [{ id: 'voodoo', duration: 1, val: 12 }];
        const damage = vi.spyOn(oldEnemy, 'takeDamage');
        oldEnemy.updateEffects();
        expect(oldEnemy.currentHp).toBe(28);
        await vi.advanceTimersByTimeAsync(0);
        Game.quitRun();
        const replacement = makeEnemy();
        Game.enemy = replacement;
        await vi.advanceTimersByTimeAsync(2000);
        expect(damage).toHaveBeenCalledTimes(1);
        expect(replacement.currentHp).toBe(40);
        expect(Game.winCombat).not.toHaveBeenCalled();
    });

    it.each([[0.25, 500], [0.75, 150]])('preserves the random curse base for roll %s', async (roll, base) => {
        Game.enemy = makeEnemy(1000);
        Game.enemy.effects = [{ id: 'voodoo', duration: 1, val: 0 }];
        vi.spyOn(Math, 'random').mockReturnValue(roll);
        const calculate = vi.spyOn(Game, 'calculateCardDamage').mockImplementation(value => value + 7);
        const damage = vi.spyOn(Game.enemy, 'takeDamage');
        Game.enemy.updateEffects();
        expect(calculate).toHaveBeenCalledWith(base);
        expect(damage).toHaveBeenCalledWith(base + 7);
        expect(Game.enemy.currentHp).toBe(1000 - base - 7);
        await vi.advanceTimersByTimeAsync(300);
    });
});
