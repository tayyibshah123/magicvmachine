import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { Minion } from '../entities/minion.js';
import { ParticleSys } from '../effects/particles.js';
import { ImpactTimeline, reactionPose } from '../effects/impact.js';
import { AudioMgr } from '../audio.js';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';
import { renderFor, renderFrames } from './helpers/combat-renderer.js';
import { paintOperator } from '../effects/facets.js';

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
    ['block', 8, 6, true, false, 'guard', 0, 2],
    ['exact block', 6, 6, true, false, 'break', 0, 0],
    ['guard pierced', 4, 7, false, false, 'break', 3, 0],
    ['shield bypass', 8, 7, false, true, 'hit', 7, 8],
    ['critical', 0, 7, true, false, 'critical', 7, 0],
    ['large ordinary', 0, 79, false, false, 'hit', 79, 0],
    ['lethal crit and break', 7, 250, true, false, 'finish', 100, 0]
])('presents one accurate contact for %s', (_case, shield, damage, critical, bypass, grade, loss, remaining) => {
    const { player, enemy } = battle();
    enemy.shield = shield;
    const burst = vi.spyOn(Game, 'deathBurst').mockImplementation(() => {});
    const timeline = new ImpactTimeline(player, enemy);
    const contacts = vi.spyOn(Game, '_beginImpact');
    timeline.settle(() => enemy.takeDamage(damage, player, false, bypass, { critical }));
    expect(contacts).not.toHaveBeenCalled();
    expect(timeline.view.get(enemy)).toMatchObject({ currentHp: 100, shield });
    expect(burst).not.toHaveBeenCalled();
    expect(AudioMgr.playHit).not.toHaveBeenCalled();
    const reveal = timeline.claim();
    reveal();
    expect(contacts).toHaveBeenCalledOnce();
    expect(enemy.shield).toBe(remaining);
    expect(Game._lastContact).toMatchObject({ grade, hpLoss: loss, absorbed: shield - remaining });
    expect(Game._lastContact.target).toBe(enemy);
    expect(AudioMgr.playSound.mock.calls.filter(([id]) => id === 'guard-break')).toHaveLength(shield && !remaining ? 1 : 0);
    expect(ParticleSys.createDamageText).toHaveBeenCalledTimes(loss ? 1 : 0);
    if (loss) expect(ParticleSys.createDamageText.mock.calls[0].slice(2)).toEqual([loss, false, 'player', critical]);
    expect(burst).toHaveBeenCalledTimes(loss === 100 ? 1 : 0);
    expect(AudioMgr.playSting).not.toHaveBeenCalledWith('low_hp_warning');
    expect(Game.shake).not.toHaveBeenCalled();
    expect(Game.hitStop).not.toHaveBeenCalled();
});

it('assigns the main reaction to the finishing hit, keeps positions fixed and honours reduced motion', () => {
    const { player, enemy } = battle();
    const ally = new Minion(330, 700, 1, true);
    player.minions = [ally];
    const timeline = new ImpactTimeline(player, enemy);
    const contacts = vi.spyOn(Game, '_beginImpact');
    enemy.x = 530;
    enemy.y = 400;
    timeline.settle(() => {
        player.takeDamage(3, enemy);
        ally.takeDamage(100, enemy);
    });
    timeline.claim()();
    expect(contacts.mock.calls.map(([hit]) => hit.secondary)).toEqual([true, false]);
    expect(Game._lastContact.target).toBe(ally);
    expect(Game.haptic).toHaveBeenCalledOnce();
    const game = Object.create(Game);
    game._sceneMs = Game._lastContact.at + 50;
    const pose = reactionPose(game, ally, false);
    expect(pose.x).toBeLessThan(0);
    expect(pose.y).toBeGreaterThan(0);
    expect(pose.compression).toBeGreaterThan(1.5);
    expect(reactionPose(game, ally, true).compression).toBe(0);
    game._sceneMs += 270;
    expect(Math.abs(reactionPose(game, ally, false).x)).toBe(0);
    expect(reactionPose(game, ally, false).alpha).toBeLessThan(.5);
    expect([ally.x, ally.y]).toEqual([330, 700]);
    game._combatGen++;
    expect(reactionPose(game, ally, false)).toBeUndefined();
});

it('keeps the final audible tail on the last real hit even if a volley has further flights', () => {
    const { player, enemy } = battle();
    const timeline = new ImpactTimeline(player, enemy);
    timeline.settle(() => {
        enemy.takeDamage(4, player);
        timeline.next();
        enemy.takeDamage(150, player);
        timeline.next();
    });
    const contacts = [timeline.claim(), timeline.claim(), timeline.claim()];
    contacts[2]();
    contacts[1]();
    expect(AudioMgr.playHit).not.toHaveBeenCalled();
    contacts[0]();
    expect(AudioMgr.playHit.mock.calls.map(([, info]) => [info.followup, info.final]))
        .toEqual([[false, false], [true, true]]);
});

// Keep the real canvas painter under test. Observe part geometry, including
// fill colours and transforms, without snapshotting individual coordinates.
function operatorTrace(classId, motion, signature = 0) {
    const operations = [];
    let depth = 0;
    const context = new Proxy(Game.ctx, {
        get(target, key) {
            if (typeof target[key] !== 'function') return target[key];
            return (...args) => {
                if (key === 'save') depth++;
                if (key === 'restore') depth--;
                if (key === 'fill') operations.push(target.fillStyle);
                operations.push(key, ...args);
                return target[key](...args);
            };
        }
    });
    context.globalAlpha = 1;
    paintOperator(context, classId, 0, 0, 120, signature, 0, Object.freeze(motion));
    expect(depth).toBe(0);
    expect(operations.filter(n => typeof n === 'number').every(Number.isFinite)).toBe(true);
    return operations;
}

it.each([
    ['tactician', { pips: 3 }, 'tact-dmg'],
    ['sentinel', { plates: 3 }, 'block'],
    ['arcanist', { mana: 10 }, 'ice'],
    ['bloodstalker', { pool: 10 }, 'tribute-grand'],
    ['annihilator', { heat: 100 }, 'vent'],
    ['summoner', { blooms: 4, apex: true }, 'apex']
])('%s animates its parts independently of the attack clock and holds a still reduced pose', (id, resources, action) => {
    battle(id);
    const draw = (extra, pose) => operatorTrace(id, { time: 1000, ...resources, ...extra }, pose);
    const idle = draw({});
    expect(draw({ time: 2100 })).not.toEqual(idle);
    expect(draw({ low: true, time: 2100 })).not.toEqual(draw({ low: true }));
    expect(draw({}, 425)).not.toEqual(idle);
    expect(draw({}, 1500)).toEqual(idle);
    expect(draw({ action, actionAt: 850 })).not.toEqual(idle);
    expect(draw({ action, actionAt: 100 })).toEqual(idle);
    expect(draw({ time: 0, action, actionAt: 850, now: 1000 })).toEqual(draw({ time: 0 }));
    expect(draw({ victory: .7 })).not.toEqual(draw({ defeat: .7 }));
    expect(operatorTrace(id, { time: 1000, pips: 0 })).not.toEqual(idle);
});

it('only draws Spirit paths when passed visible allies, with no drift in the still pose', () => {
    battle('summoner');
    const links = Object.freeze([{ x: -300, y: 20 }, { x: 250, y: 120 }]);
    const trace = operatorTrace('summoner', { time: 0, allyLinks: links });
    expect(trace.filter(k => k === 'quadraticCurveTo')).toHaveLength(2);
    expect(operatorTrace('summoner', { time: 0 })).not.toContain('quadraticCurveTo');
    expect(operatorTrace('tactician', { time: 0, allyLinks: links })).not.toContain('quadraticCurveTo');
});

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

it.each([30, 60, 120])('holds the ally and missing HP for the 400 ms tendril flight at %i FPS', async fps => {
    const { player, enemy } = battle();
    const ally = new Minion(260, 800, 1, true);
    player.minions = [ally];
    enemy.currentHp = 96;
    enemy.nextIntents = [{ type: 'consume' }];
    vi.spyOn(Game, '_resolveAlliedVolley').mockResolvedValue(true);
    vi.spyOn(Game, 'startTurn').mockResolvedValue();
    const turn = Game.endTurn();
    await vi.advanceTimersByTimeAsync(0);
    expect(enemy.currentHp).toBe(100);
    expect(player.minions).toHaveLength(0);
    await renderFor(399, fps);
    await renderFrames([0]);
    expect(Game._visibleVitals(enemy).currentHp).toBe(96);
    expect(Game._visibleVitals(player).minions).toContain(ally);
    await renderFrames([1]);
    expect(Game._visibleVitals(enemy).currentHp).toBe(100);
    expect(Game._visibleVitals(player).minions).toHaveLength(0);
    expect(Game.effects.some(e => e.type === 'void_tendril')).toBe(true);
    await renderFor(400, fps);
    expect(Game.effects.some(e => e.type === 'void_tendril')).toBe(false);
    await renderFor(2000, 60);
    await turn;
    expect(Game.startTurn).toHaveBeenCalledOnce();
});

it.each([
    [30, 1, 215], [60, 1, 215], [144, 1, 215],
    [30, 2, 108], [60, .6, 358]
])('reveals Hive contact at %i FPS and %sx pace after %i ms', async (fps, pace, contact) => {
    const { player, enemy } = battle();
    Game.combatPaceMult = pace;
    const attack = Game._runCombatAction(() => player.takeDamage(5, enemy),
        current => Game._presentCombatHits('hive_swarm_strike', enemy, player, 1, current));
    expect(player.currentHp).toBe(45);
    await renderFor(contact - 1, fps);
    await renderFrames([0]);
    expect(Game._visibleVitals(player).currentHp).toBe(50);
    expect(ParticleSys.createDamageText).not.toHaveBeenCalled();
    await renderFrames([1]);
    expect(Game._visibleVitals(player).currentHp).toBe(45);
    expect(ParticleSys.createDamageText).toHaveBeenCalledOnce();
    await renderFor(2200, fps);
    await attack;
    expect(ParticleSys.createDamageText).toHaveBeenCalledOnce();
    expect(Game.effects).toHaveLength(0);
});

it('honours hit-stop and only the slowed part of a frame for a shot and its recoil', async () => {
    const { player, enemy } = battle();
    Game.hitStop.mockRestore();
    const attack = Game._runCombatAction(() => enemy.takeDamage(5, player),
        current => Game._presentCombatHits('hive_swarm_strike', player, enemy, 1, current));
    await renderFrames([17, 83]);
    Game.hitStop(125);
    Game.triggerSlowMo(.5, .15);
    await renderFrames([72, 53, 100, 89]);
    // 414 ms elapsed, less the 125 ms pause and 75 ms lost to slow motion.
    expect(Game._visibleVitals(enemy).currentHp).toBe(100);
    await renderFrames([1]);
    expect(Game._visibleVitals(enemy).currentHp).toBe(95);
    const before = reactionPose(Game, enemy, false);
    Game.hitStop(90);
    await renderFrames([90]);
    expect(reactionPose(Game, enemy, false)).toEqual(before);
    await renderFrames([37]);
    expect(reactionPose(Game, enemy, false).compression).toBeGreaterThan(0);
    await renderFor(1500, 60);
    await attack;
    expect(ParticleSys.createDamageText).toHaveBeenCalledOnce();
});

it('reveals every crossed contact once in logical order on a stalled frame', async () => {
    const { enemy, player } = battle();
    const announced = [];
    vi.spyOn(Game, '_beginImpact').mockImplementation(hit => announced.push(hit.hpLoss));
    const attack = Game._runCombatAction(() => {
        for (const damage of [3, 5, 7]) {
            if (damage !== 3) Game._activeCombatPresentation.impacts.next();
            enemy.takeDamage(damage, player);
        }
    }, current => Game._presentCombatHits('hive_swarm_strike', player, enemy, 3, current));
    expect(enemy.currentHp).toBe(85);
    await renderFrames([201]);
    expect(Game._visibleVitals(enemy).currentHp).toBe(100);
    await renderFrames([535]);
    expect(Game._visibleVitals(enemy).currentHp).toBe(85);
    expect(announced).toEqual([3, 5, 7]);
    expect(Game.inputLocked).toBe(true);
    await renderFor(1500, 30);
    await attack;
    expect(ParticleSys.createDamageText).toHaveBeenCalledTimes(3);
    expect(Game.effects).toHaveLength(0);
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
