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
    ['summoner', 2, 4, false], ['arcanist', 6, 0, true], ['sentinel', 10, 0, false],
    ['bloodstalker', 0, 7, true], ['annihilator', 1, 5, false], ['tactician', 0, 6, false]
])('shows the reflected cost only on return for %s', async (id, shield, loss, still) => {
    const { player, enemy } = battle(id);
    player.shield = shield;
    enemy.affixes = ['Reflector'];
    vi.spyOn(Game, '_isReducedMotion').mockReturnValue(still);
    let reveal;
    let release;
    const run = Game._runCombatAction(() => enemy.takeDamage(12, player), async () => {
        reveal = Game._impactContact();
        await new Promise(resolve => { release = resolve; });
    });
    await renderFrames([10]);
    expect([enemy.currentHp, player.currentHp]).toEqual([88, 50 - loss]);
    expect(Game._visibleVitals(enemy).currentHp).toBe(100);
    expect(Game._visibleVitals(player)).toMatchObject({ currentHp: 50, shield });
    reveal();
    release();
    expect(Game._visibleVitals(enemy).currentHp).toBe(88);
    expect(Game.effects.filter(e => e.type === 'ricochet')).toHaveLength(1);
    await renderFrames([400]);
    expect(Game._visibleVitals(player)).toMatchObject({ currentHp: 50, shield });
    expect(Game.inputLocked).toBe(true);
    await renderFrames([10]);
    expect(Game._visibleVitals(player)).toMatchObject({ currentHp: 50 - loss, shield: Math.max(0, shield - 6) });
    expect(Game._returnResult).toMatchObject({ amount: 6, absorbed: Math.min(6, shield), hpLoss: loss });
    await renderFor(500);
    expect(await run).toBe(true);
});

it('keeps volleys, their return flights and pause on the same clock', async () => {
    const { player, enemy } = battle();
    enemy.kind = 'mirror';
    const run = Game._runCombatAction(() => {
        for (let n = 0; n < 3; n++) {
            if (n) Game._activeCombatPresentation.impacts.next();
            enemy.takeDamage(10, player);
        }
    }, current => Game._presentCombatHits('nature_dart', player, enemy, 3, current));
    expect([enemy.currentHp, player.currentHp]).toEqual([70, 38]);
    const seen = [];
    const draw = async () => {
        await renderFrames([20]);
        const hp = [Game._visibleVitals(enemy).currentHp, Game._visibleVitals(player).currentHp];
        if (String(hp) !== String(seen.at(-1))) seen.push(hp);
    };
    for (let i = 0; i < 80 && !Game.effects.some(e => e.type === 'ricochet'); i++) await draw();
    expect(seen.at(-1)).toEqual([90, 50]);
    Game.paused = true;
    await renderFrames([1000]);
    Game.paused = false;
    await draw();
    expect(seen.at(-1)).toEqual([90, 50]);
    for (let i = 0; i < 120; i++) await draw();
    expect(seen.map(pair => pair[1])).toEqual(expect.arrayContaining([50, 46, 42, 38]));
    expect(seen.map(pair => pair[0])).toEqual(expect.arrayContaining([100, 90, 80, 70]));
    expect(Game._returnResult).toMatchObject({ amount: 12, hpLoss: 12 });
    expect(await run).toBe(true);
});

it('only returns Thorns on a penetrating strike and combines stacked traits on one flight', async () => {
    const { player, enemy } = battle();
    enemy.thorns = 8;
    enemy.glitchMod = { id: 'thorns' };
    enemy.shield = 10;
    enemy.takeDamage(10, player);
    enemy.takeDamage(5);
    expect(player.currentHp).toBe(50);
    const run = Game._runCombatAction(() => enemy.takeDamage(3, player));
    await renderFrames([20]);
    expect(player.currentHp).toBe(40);
    expect(Game._visibleVitals(player).currentHp).toBe(50);
    expect(Game.effects.filter(e => e.type === 'ricochet')).toHaveLength(1);
    await renderFor(600);
    expect(await run).toBe(true);
    expect(Game._returnResult).toMatchObject({ amount: 10, hpLoss: 10 });
});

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
    // The strike must still take 800 ms at 144 Hz.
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

it('shows the lost ally on crush contact and the recovered HP on return contact', async () => {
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
    // The tendril now uses the pause-aware clock. Even on a stalled
    // frame we wait for contact to be rendered (528 and 688 ms).
    await renderFor(527, 60);
    expect(Game._visibleVitals(enemy).currentHp).toBe(96);
    expect(Game._visibleVitals(player).minions).toContain(ally);
    await vi.advanceTimersByTimeAsync(1);
    expect(Game._visibleVitals(player).minions).toContain(ally);
    await renderFrames([0]);
    expect(Game._visibleVitals(player).minions).toHaveLength(0);
    await renderFrames([159]);
    expect(Game._visibleVitals(enemy).currentHp).toBe(96);
    await vi.advanceTimersByTimeAsync(1);
    expect(Game._visibleVitals(enemy).currentHp).toBe(96);
    await renderFrames([0]);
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
