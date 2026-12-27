import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { Enemy } from '../entities/enemy.js';
import { Minion } from '../entities/minion.js';
import { Player } from '../entities/player.js';
import { BOSS_DATA, DICE_TYPES, DICE_UPGRADES, PLAYER_CLASSES, STATE } from '../constants.js';
import { BossMinionRoster } from '../services/boss-minion-roster.js';
import { ClassBriefing } from '../services/class-briefing.js';
import { Breakout } from '../services/breakout.js';
import { CombatLog } from '../services/combat-log.js';
import { makeRunRules } from '../services/run-rules.js';
import { AudioMgr } from '../audio.js';
import { createCombatPlayer, setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';
import { renderFor } from './helpers/combat-renderer.js';

beforeEach(() => {
    setupCombatFixture({ maxHp: 100, profiles: ['cosmetics', 'ui', 'class-events', 'renderer'] });
    vi.spyOn(Game, 'drawQTE').mockImplementation(() => {});
    vi.spyOn(Game, '_qteWindupAudio').mockImplementation(() => {});
});
afterEach(teardownCombatFixture);

describe('meaningful integer minion boosts', () => {
    it.each([
        [1, 1, 1], [1, 1.1, 2], [1, 1.3, 2],
        [2, 1, 2], [2, 1.1, 3], [2, 1.3, 3],
        [3, 1, 3], [3, 1.1, 4], [3, 1.3, 4], [90, 1.1, 99]
    ])('base %i and timing %s settle %i before the full dart', async (base, multiplier, expected) => {
        const spirit = new Minion(260, 1080, 1, true);
        spirit.dmg = base;
        Game.player.minions = [spirit];
        vi.spyOn(Game, 'startQTE').mockResolvedValue(multiplier);
        const damage = vi.spyOn(Game.enemy, 'takeDamage');
        const strike = Game._resolvePlayerMinionStrike(spirit, Game.enemy);
        await vi.advanceTimersByTimeAsync(0);
        expect(Game.enemy.currentHp).toBe(100 - expected);
        expect(Game.inputLocked).toBe(true);
        expect(Game.effects.find(effect => effect.type === 'nature_dart')).toMatchObject({ onHit: null });
        await renderFor(2300);
        await strike;
        expect(damage).toHaveBeenCalledTimes(1);
        expect(Game.effects.some(effect => effect.type === 'nature_dart')).toBe(false);
        expect(Game.inputLocked).toBe(false);
    });

    it('does not ask a disabled zero-damage ally for an empty boost', async () => {
        const spirit = new Minion(260, 1080, 1, true);
        spirit.dmg = 0;
        Game.player.minions = [spirit];
        const prompt = vi.spyOn(Game, 'startQTE');
        const visual = vi.spyOn(Game, 'triggerVFX');
        await Game._resolvePlayerMinionStrike(spirit, Game.enemy);
        expect(prompt).not.toHaveBeenCalled();
        expect(visual).not.toHaveBeenCalled();
        expect(Game.enemy.currentHp).toBe(100);
    });

    it('starts the first and subsequent real Summoner combats with visibly stronger spirits', async () => {
        Game.player = new Player(PLAYER_CLASSES.find(config => config.id === 'summoner'));
        Game.player.classId = 'summoner';
        expect(Game.player.minions.map(minion => [minion.maxHp, minion.dmg])).toEqual([[3, 2], [3, 2]]);
        vi.spyOn(ClassBriefing, 'show').mockResolvedValue();
        vi.spyOn(Game, 'rollDice').mockImplementation(() => {});
        vi.spyOn(Game, 'saveGame').mockImplementation(() => {});
        vi.spyOn(Game, 'sleep').mockResolvedValue();
        for (const name of ['startSectorAmbient', 'setSectorMusic']) vi.spyOn(AudioMgr, name).mockImplementation(() => {});
        for (const sector of [1, 2]) {
            Game.sector = sector;
            await Game.startCombat('combat');
            await vi.advanceTimersByTimeAsync(0);
            expect(Game.player.minions.map(minion => [minion.maxHp, minion.currentHp, minion.dmg]))
                .toEqual([[3, 3, 2], [3, 3, 2]]);
        }
    });
});

describe('passive enemy minion resolution', () => {
    it.each(['pacifist', 'zero damage'])('does not prompt or shoot for %s', async kind => {
        const minion = new Minion(260, 550, 1, false);
        minion._pacifist = kind === 'pacifist';
        minion.dmg = kind === 'pacifist' ? 8 : 0;
        const prompt = vi.spyOn(Game, 'startQTE');
        const visual = vi.spyOn(Game, 'triggerVFX');
        await Game._resolveEnemyMinionStrike(minion, Game.player);
        expect(prompt).not.toHaveBeenCalled();
        expect(visual).not.toHaveBeenCalled();
        expect(Game.player.currentHp).toBe(100);
    });

    it('keeps Tesseract passive effects but omits all four fake attacks from real endTurn', async () => {
        const boss = await startTesseract();
        expect(Game.player.hasEffect('weak')).toBeTruthy();
        boss.currentHp -= 100;
        boss.minions.forEach(minion => { minion.currentHp -= 10; });
        const heart = boss.minions.find(minion => minion._tessRole === 'heart');
        expect(boss.minions).toHaveLength(4);
        expect(Game.describeIntent({ type: 'attack', val: 100 }, boss)).toContain('Destroy the fragments to expose the boss and break its Shield.');
        expect({ max: boss.maxHp, hp: boss.currentHp, owner: !!Game._turnStartOwner, depth: Game._combatActionDepth,
            qte: Game.qte.active }).toEqual({ max: 1000, hp: 900, owner: false, depth: 0, qte: false });
        await Game.startTurn();
        expect(boss.minionRoster.living().map(minion => [minion._tessRole, minion.currentHp, minion.maxHp]))
            .toEqual([['heart', 56, 60], ['aegis', 30, 40], ['hex', 25, 35], ['mender', 40, 50]]);
        expect(boss.currentHp).toBe(boss.maxHp - 90);
        expect(boss.shield).toBeGreaterThanOrEqual(20);
        boss.nextIntents = [];
        Game._combatStartedAt = 0;
        const prompt = vi.spyOn(Game, 'startQTE');
        const visual = vi.spyOn(Game, 'triggerVFX');
        const attack = vi.spyOn(heart, 'playAnim');
        await Game.endTurn();
        await vi.advanceTimersByTimeAsync(0);
        expect(prompt).not.toHaveBeenCalled();
        expect(visual.mock.calls.some(([type]) => type === 'micro_laser')).toBe(false);
        expect(attack).not.toHaveBeenCalled();
        expect(Game.player.currentHp).toBe(100);
        boss.minions.length = 0;
        expect(Game.describeIntent({ type: 'attack', val: 100 }, boss)).not.toContain('Destroy the fragments');
    });
});

async function startBoss(sector) {
    vi.spyOn(ClassBriefing, 'show').mockResolvedValue();
    vi.spyOn(Game, 'rollDice').mockImplementation(() => {});
    vi.spyOn(Game, 'saveGame').mockImplementation(() => {});
    vi.spyOn(Game, 'sleep').mockResolvedValue();
    for (const name of ['startSectorAmbient', 'setSectorMusic', 'fadeMusicOut']) {
        vi.spyOn(AudioMgr, name).mockImplementation(() => {});
    }
    Game.sector = sector;
    await Game.startCombat('boss');
    await vi.advanceTimersByTimeAsync(0);
    Game._combatStartedAt = 0;
    return Game.enemy;
}

const startTesseract = () => startBoss(5);

function addBossStatus() {
    const status = document.createElement('div');
    status.id = 'boss-combat-status';
    document.body.append(status);
    return status;
}

describe('attack previews and lethal attribution', () => {
    it.each([
        [false, 0, 3, 7],
        [false, 1, 3, 6],
        [true, 1, 3, 10],
        [true, 1, 7, 16]
    ])('uses remaining Mana for Arcanist previews (upgrade %s, prior dice %i, Mana %i)', async (upgraded, prior, mana, power) => {
        const player = createCombatPlayer('arcanist');
        player.relics = [{ id: 'c_paradox' }];
        player.diceUpgrades = upgraded ? ['ARC_ATTACK'] : [];
        player.traits = { ...player.traits, critChance: 0 };
        player.mana = mana;
        Game._momentumApexArmed = false;
        Game.diceUsedThisTurn = prior;
        const die = { type: 'ARC_ATTACK', id: 0, used: false };
        Game.dicePool = [die];
        const desc = Game._dieCombatDescription(die, DICE_TYPES.ARC_ATTACK, upgraded ? DICE_UPGRADES.ARC_ATTACK : null, Game.enemy);
        expect(desc).toContain(upgraded ? '6 base DMG + 2 per Mana' : '4 base DMG + 1 per Mana');
        expect(desc).toContain(`POWER BEFORE TIMING: ${power}`);
        expect(desc.includes('per Mana left after cost')).toBe(prior > 0);
        expect(player.mana).toBe(mana);
        let finish;
        vi.spyOn(Game, 'startQTE').mockImplementation((kind, x, y, callback) => { finish = callback; });
        Game.useDie(die, document.createElement('div'), Game.enemy);
        const action = finish(1);
        await vi.advanceTimersByTimeAsync(0);
        expect(player.mana).toBe(mana - prior);
        expect(Game.enemy.currentHp).toBe(100 - power);
        await renderFor(4000);
        await action;
    });

    it.each([
        ['sentinel', 'SEN_ATTACK', '3 base DMG + 30% of current Shield', 6],
        ['summoner', 'SUM_ATTACK', '4 base DMG + 2 per alive minion', 8]
    ])('keeps %s base and scaled power separate', (classId, type, formula, power) => {
        const player = createCombatPlayer(classId);
        player.shield = 10;
        Game._momentumApexArmed = false;
        const desc = Game._dieCombatDescription({ type }, DICE_TYPES[type], null, Game.enemy);
        expect(desc).toContain(formula);
        expect(desc).toContain(`POWER BEFORE TIMING: ${power}`);
    });

    it.each([
        [false, false, 0],
        [true, false, 4],
        [false, true, 9],
        [true, true, 24]
    ])('previews a shielded Attack without a false one-hit total (Double Strike %s, Relentless %s)', async (double, triple, damage) => {
        Game.player.relics = triple ? [{ id: 'relentless' }] : [];
        Game.invalidateStackCache();
        Game.player.traits = { ...Game.player.traits, critChance: 0 };
        Game._momentumApexArmed = false;
        Game.attacksThisTurn = 2;
        Game.comboDoubleStrike = double;
        Game.enemy.shield = 6;
        const die = { type: 'TAC_ATTACK', id: 0, used: false };
        Game.dicePool = [die];
        const desc = Game._dieCombatDescription(die, DICE_TYPES.TAC_ATTACK, null, Game.enemy);
        expect(desc).toContain('POWER BEFORE TIMING: 5');
        expect(desc.includes('5 per hit · up to 2 hits')).toBe(double);
        expect(desc.includes('Your next Attack deals triple damage.')).toBe(triple);
        expect(desc.includes('HP damage after')).toBe(!double && !triple);
        expect(Game.comboDoubleStrike).toBe(double);
        let finish;
        vi.spyOn(Game, 'startQTE').mockImplementation((kind, x, y, callback) => { finish = callback; });
        Game.useDie(die, document.createElement('div'), Game.enemy);
        const action = finish(1);
        await vi.advanceTimersByTimeAsync(0);
        expect(Game.enemy.currentHp).toBe(100 - damage);
        await renderFor(4000);
        await action;
    });

    it.each(['glitch', 'sector', 'custom'])('avoids exact HP for %s variance on Attack dice only', mode => {
        const original = Game._customCritVariance;
        try {
            if (mode === 'glitch') Game.player.relics = [{ id: 'c_glitch_blade' }];
            if (mode === 'sector') Game._activeSectorMech = { damageNoiseRange: 0.2 };
            if (mode === 'custom') Game._customCritVariance = 'double_or_none';
            Game.enemy.shield = 6;
            const describeDie = type => Game._dieCombatDescription({ type }, DICE_TYPES[type], null, Game.enemy);
            const attack = describeDie('TAC_ATTACK');
            expect(attack).toContain('Target has 6 Shield.');
            expect(attack).not.toContain('HP damage after');
            if (mode === 'glitch') expect(attack).toContain('Glitch Blade rolls a random');
            expect(describeDie('METEOR')).toContain('44 HP damage after 6 shield');
        } finally {
            Game._customCritVariance = original;
        }
    });

    it.each([
        [[], [false, false, false]],
        [[{ id: 'relentless' }], [false, false, true]],
        [[{ id: 'relentless' }, { id: 'relentless' }], [false, true, false]],
        [[{ id: 'relentless' }, { id: 'relentless' }, { id: 'relentless' }], [true, false, false]],
        [[{ id: 'relentless', fused: true }], [true, false, false]],
        [[{ id: 'fusion_tyrant_engine' }], [false, false, true]],
        [[{ id: 'fusion_tyrant_engine' }, { id: 'fusion_tyrant_engine' }], [false, true, false]],
        [[{ id: 'relentless', fused: true }, { id: 'fusion_tyrant_engine' }], [true, false, true]],
        [[{ id: 'relentless' }, { id: 'fusion_tyrant_engine' }], [false, false, true]]
    ])('updates Relentless cues across a hand with relics %j', async (relics, tripleRounds) => {
        Game.renderDiceUI.mockRestore();
        Game._momentumApexArmed = false;
        Game.player.traits = { ...Game.player.traits, critChance: 0 };
        Game.player.relics = relics;
        Game.invalidateStackCache();
        Game.enemy.currentHp = Game.enemy.maxHp = 500;
        const attacks = [0, 1, 2].map(id => ({ type: 'TAC_ATTACK', id, used: false }));
        Game.dicePool = [...attacks, { type: 'TAC_ATTACK', id: 3, sealed: true }, { type: 'TAC_DEFEND', id: 4 }];
        Game.renderDiceUI();
        let finish;
        vi.spyOn(Game, 'startQTE').mockImplementation((kind, x, y, callback) => {
            finish = callback;
            return Promise.resolve();
        });
        for (const [index, die] of attacks.entries()) {
            const element = document.querySelector(`[data-die-id="${die.id}"]`);
            expect(element.classList.contains('die-relentless')).toBe(tripleRounds[index]);
            const tooltip = Game._dieCombatDescription(die, DICE_TYPES[die.type], null, Game.enemy);
            expect(tooltip.includes('Your next Attack deals triple damage.')).toBe(tripleRounds[index]);
            expect(document.querySelector('.die-relentless.die-sealed, .die-relentless.used, .die-relentless[data-slot="defend"]')).toBeNull();
            const hp = Game.enemy.currentHp;
            Game.useDie(die, element, Game.enemy);
            const action = finish(1);
            await vi.advanceTimersByTimeAsync(0);
            const power = Number(tooltip.match(/POWER BEFORE TIMING: (\d+)/)[1]);
            expect(hp - Game.enemy.currentHp).toBe(power * (tripleRounds[index] ? 3 : 1));
            await renderFor(1500);
            await action;
        }
        expect(document.querySelector('.die-relentless')).toBeNull();
    });

    it.each([
        ['METEOR', false, 50, 50], ['EARTHQUAKE', true, 12, 12], ['METEOR', true, 30, 90]
    ])('matches the settled power of %s (upgrade %s)', async (type, upgraded, power, total) => {
        Game.enemy.currentHp = Game.enemy.maxHp = 150;
        Game.player.mana = 10;
        Game.player.diceUpgrades = upgraded ? [type] : [];
        const die = { type, id: 0, used: false };
        Game.dicePool = [die];
        const desc = Game._dieCombatDescription(die, DICE_TYPES[type], upgraded ? DICE_UPGRADES[type] : null, Game.enemy);
        expect(desc).toContain(`POWER BEFORE TIMING: ${power}`);
        if (total > power) expect(desc).toContain('30 per hit · up to 3 hits');
        let finish;
        vi.spyOn(Game, 'startQTE').mockImplementation((kind, x, y, callback, opts) => {
            finish = () => {
                for (let wave = 0; wave < (opts.waves || 0); wave++) opts.onWave('base', wave, 1);
                return callback(1);
            };
            return Promise.resolve();
        });
        Game.useDie(die, document.createElement('div'), Game.enemy);
        const action = finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(Game.enemy.currentHp).toBe(150 - total);
        await renderFor(4000);
        await action;
    });

    it.each([
        ['EARTHQUAKE', 0, ['c_blood_pact'], 36],
        ['TAC_ATTACK', 2, ['c_pyre', 'c_quantum_core', 'c_blood_pact'], 46],
        ['TAC_ATTACK', 0, ['dawn_protocol', 'c_pyre'], 41]
    ])('previews a charged %s with %i prior attacks without spending its bonuses', async (type, prior, ids, expected) => {
        Game.player.relics = ids.map(id => ({ id }));
        Game.invalidateStackCache();
        Game.player.diceUpgrades = [type];
        Game.player.traits = { ...Game.player.traits, critChance: 0 };
        Game.player.nextAttackMult = 2;
        Game.player.mana = 10;
        Game._momentumApexArmed = false;
        Game.attacksThisTurn = prior;
        Game.enemy.maxHp = Game.enemy.currentHp = 500;
        const die = { type, id: 0, used: false };
        Game.dicePool = [die];
        const preview = () => Game._dieCombatDescription(die, DICE_TYPES[type], DICE_UPGRADES[type], Game.enemy);
        expect(preview()).toContain(`POWER BEFORE TIMING: ${expected}`);
        expect(preview()).toContain(`POWER BEFORE TIMING: ${expected}`);
        expect([Game.attacksThisTurn, Game.player.nextAttackMult, Game.firstAttackDealt]).toEqual([prior, 2, false]);
        let finish;
        vi.spyOn(Game, 'startQTE').mockImplementation((kind, x, y, callback) => { finish = callback; });
        Game.useDie(die, document.createElement('div'), Game.enemy);
        const action = finish(1);
        await vi.advanceTimersByTimeAsync(0);
        expect(Game.enemy.currentHp).toBe(500 - expected);
        expect(Game.player.nextAttackMult).toBe(1);
        await renderFor(4000);
        await action;
    });

    it('shows contact reflection on the aimed enemy and reports it as the actual lethal hit', () => {
        CombatLog.clear();
        const screen = document.createElement('div');
        screen.id = 'screen-gameover';
        screen.innerHTML = `<div id="go-desc"></div>
            <section class="death-coach"><p id="defeat-debrief-detail"></p><p id="defeat-debrief-response"></p></section>`;
        document.body.append(screen);
        const enemy = Game.enemy;
        const other = new Minion(260, 500, 1, false);
        enemy.minions = [other];
        enemy.affixes = ['Reflector'];
        const die = { type: 'METEOR' };
        const preview = target => Game._dieCombatDescription(die, DICE_TYPES.METEOR, null, target);
        expect(preview(enemy)).toContain('50% of damage past Shield comes back immediately');
        expect(preview(other)).not.toContain('Reflector');
        enemy.kind = 'mirror';
        expect(preview(other)).toContain('40% of damage past Shield comes back immediately');
        enemy.kind = 'basic';
        Game.player.currentHp = 35;
        Game.player.takeDamage(30, enemy);
        enemy.takeDamage(10, Game.player);
        expect(Game.player.currentHp).toBe(0);
        Game.renderDeathCards();
        expect(screen.querySelector('.go-cause-dmg').textContent).toBe('5 DMG');
        expect(screen.querySelector('.death-coach').textContent).toContain('dealt the final 5 damage');
        expect(screen.querySelector('.death-coach').textContent).toContain('sent damage back immediately');
        expect(screen.querySelectorAll('.death-card')[2].textContent).toContain('30 from Combat Test');
    });
});

describe('Tesseract shield and exposure cadence', () => {
    it('shows Reality Shift and pauses ripostes, Thorns, Deflect and Pressure Valve', async () => {
        const status = addBossStatus();
        const boss = await startTesseract();
        expect(status.textContent).toContain('Core protected');
        for (const fragment of boss.minionRoster.living()) fragment.takeDamage(999, Game.player);
        expect(status.textContent).toContain('Core exposed');
        boss.currentHp = 600;
        Game.player.tempThorns = 12;
        Game.player.ricochetStacks = 1;
        Game.player.ricochetReflectAmt = 12;
        boss.nextIntents = [{ type: 'reality_overwrite', val: 0 },
            { type: 'attack', val: 20, target: Game.player }];
        const resolveTurn = Game.endTurn();
        await vi.advanceTimersByTimeAsync(0);
        expect(status.textContent).toContain('Reality Shift');
        expect(Game.qte.active).toBe(true);
        await Game.resolveQTE('perfect');
        await renderFor(2300);
        await resolveTurn;
        await vi.advanceTimersByTimeAsync(0);
        expect(boss.currentHp).toBe(600);
        expect(Game.player.ricochetStacks).toBe(0);
        expect(status.textContent).toContain('Reality Shift');
        boss.takeDamage(20, Game.player);
        expect(boss.currentHp).toBe(620);
        Game.player.addRelic({ id: 'pressure_valve', name: 'Pressure Valve' });
        Game.player.mana = 10;
        boss.nextIntents = [];
        await Game.endTurn();
        await vi.advanceTimersByTimeAsync(0);
        expect(boss.currentHp).toBe(620);
        expect(status.textContent).toContain('Core exposed');
        expect(document.body.classList.contains('reality-shift-active')).toBe(false);
        Game.player.mana = 10;
        boss.nextIntents = [];
        await Game.endTurn();
        await vi.advanceTimersByTimeAsync(0);
        expect(boss.currentHp).toBe(580);
    });

    it('caps opening and renewed Shield and limits fragment healing to 30 HP per encounter', async () => {
        const boss = await startTesseract();
        expect(boss.shield).toBe(20);
        expect(boss._tesseractRepairRemaining).toBe(30);
        boss.currentHp -= 100;
        for (let i = 0; i < 5; i++) await Game.startTurn();
        expect(boss.shield).toBe(60);
        expect(boss.currentHp).toBe(930);
        expect(boss._tesseractRepairRemaining).toBe(0);

        // Kill the current fragments with actual damage and wait for the one rebuild.
        for (const fragment of boss.minionRoster.living()) fragment.takeDamage(999, Game.player);
        for (let i = 0; i < 5; i++) await Game.startTurn();
        expect(boss.minionRoster.count()).toBe(4);
        expect(boss.shield).toBe(20);
        expect(boss.currentHp).toBe(930);
    });

    it('allows four full turns after the first break, then stays exposed after the second', async () => {
        const boss = await startTesseract();
        const clearFragments = () => {
            for (const fragment of boss.minionRoster.living()) fragment.takeDamage(999, Game.player);
        };
        const preview = () => Game.describeIntent({ type: 'attack', val: 100 }, boss);
        boss.takeDamage(70, Game.player);
        expect(boss.currentHp).toBe(1000);
        expect(boss.shield).toBe(20);
        const killingTurn = Game.turnCount;
        clearFragments();
        expect(boss.minionRoster.shouldGateBossDamage()).toBe(false);
        expect(boss.shield).toBe(0);
        expect(preview()).toContain('4 full turns after this one');

        for (let i = 1; i <= 4; i++) {
            await Game.startTurn();
            expect(Game.turnCount).toBe(killingTurn + i);
            expect(boss.minionRoster.shouldGateBossDamage()).toBe(false);
        }
        expect(preview()).toContain('Fragments return at the start of your next turn.');
        await Game.startTurn();
        expect(boss.minionRoster.count()).toBe(4);
        expect(boss.shield).toBe(20);

        clearFragments();
        expect(boss.shield).toBe(0);
        expect(preview()).toContain('The boss stays exposed.');
        for (let i = 0; i < 6; i++) await Game.startTurn();
        expect(boss.minionRoster.count()).toBe(0);
        const hp = boss.currentHp;
        boss.takeDamage(70, Game.player);
        expect(boss.currentHp).toBeLessThan(hp);
    });

    it('queues at most one Barrier, fills to 60 and cannot refill in the next enemy phase', async () => {
        const boss = await startTesseract();
        // Pick Barrier whenever allowed while still using real intent generation.
        vi.spyOn(boss, '_pickBossMove').mockImplementation(moves => moves.includes('shield') ? 'shield' : 'attack');
        boss.decideTurn();
        expect(boss.nextIntents.filter(intent => intent.type === 'shield')).toMatchObject([{ type: 'shield', val: 60 }]);
        expect(boss.nextIntents).toHaveLength(3);
        const barrier = boss.nextIntents.find(intent => intent.type === 'shield');
        expect(Game.describeIntent(barrier, boss)).toContain('Refills to <strong>60 Shield</strong>');

        boss.shield = 53;
        boss.nextIntents = [barrier];
        await Game.endTurn();
        await vi.advanceTimersByTimeAsync(0);
        expect(boss.shield).toBe(60);
        expect(boss.nextIntents.some(intent => intent.type === 'shield')).toBe(false);
        await Game.startTurn();
        expect(boss.nextIntents.filter(intent => intent.type === 'shield')).toHaveLength(1);
    });

    it('directs an ally to the Mender and holds allied fire during an exposed Reality Shift', async () => {
        const boss = await startTesseract();
        const ally = new Minion(200, 1080, 1, true);
        Game.player.minions = [ally];
        const mender = boss.minionRoster.byRole('mender')[0];
        // Capture the target at the presentation boundary. The actual damage
        // and inversion paths are checked by the combat action suite.
        const strike = vi.spyOn(Game, '_resolvePlayerMinionStrike').mockResolvedValue(true);
        boss.nextIntents = [];
        await Game.endTurn();
        await vi.advanceTimersByTimeAsync(0);
        expect(strike).toHaveBeenCalledTimes(1);
        expect(strike).toHaveBeenCalledWith(ally, mender);

        for (const fragment of boss.minionRoster.living()) fragment.takeDamage(999, Game.player);
        Game.player.addEffect('reality_shift', 1, 1, '', 'Reality Shift');
        boss.nextIntents = [];
        strike.mockClear();
        await Game.endTurn();
        await vi.advanceTimersByTimeAsync(0);
        expect(strike).not.toHaveBeenCalled();
        expect(ally.currentHp).toBeGreaterThan(0);
        expect(Game.player.hasEffect('reality_shift')).toBeFalsy();
    });
});

describe('matched Compiler support cycles', () => {
    it.each([['initiate', 60], ['operator', 90], ['ascendant', 140]])(
        'runs the same two-Mech and Barrier cycle on %s', async (difficulty, expectedShield) => {
            const status = addBossStatus();
            Game._runRules = makeRunRules({ difficulty });
            const boss = await startBoss(3);
            expect(boss.minionRoster.living().map(mech => mech.currentHp)).toEqual([300, 300]);
            expect(boss.shield).toBe(20);
            expect(status.firstChild.textContent).toBe('Bolster in 2 · Recompile in 2');
            expect(status.lastElementChild.textContent).toBe('Target the Mechs');
            vi.spyOn(Game, 'startQTE').mockResolvedValue(1);
            vi.spyOn(boss, '_pickBossMove').mockReturnValue('shield');
            boss.decideTurn();
            const enemyTurn = Game.endTurn();
            await renderFor(3600);
            await enemyTurn;
            await vi.advanceTimersByTimeAsync(0);
            expect(boss.shield).toBe(expectedShield);
            expect(status.firstChild.textContent).toBe('Bolster in 1 · Recompile in 1');

            boss.addEffect('weak', 5, 0.5, '', 'Weak');
            const baseDamage = boss.baseDmg;
            await Game.startTurn();
            expect(boss.hasEffect('weak')).toBeFalsy();
            expect(boss.baseDmg).toBe(baseDamage + 2);
            expect(status.firstChild.textContent).toBe('Next Sweep ×2 · Recompile in 3');
            boss.phase = 3;
            boss.nextIntents = [{ type: 'aoe_sweep', val: 15 }, { type: 'aoe_sweep', val: 15 }];
            boss.updateIntentValues();
            expect(boss.nextIntents.map(intent => intent.effectiveVal)).toEqual([30, 15]);
            expect(Game.describeIntent(boss.nextIntents[0], boss)).toContain('Bolster');
            for (const mech of boss.minionRoster.living()) mech.takeDamage(999, Game.player);
            expect(status.textContent).toBe('Bolster offline · Recompile in 3');
            expect(boss.nextIntents.map(intent => intent.effectiveVal)).toEqual([15, 15]);
        }
    );
});

describe('boss action counts across encounters', () => {
    it.each([[3, 2, 1, 2], [5, 3, 3, 4]])(
        'starts a second Sector %i boss at its original action count after phase %i', (sector, phase, openingActions, phaseActions) => {
            const first = Game.enemy = new Enemy(BOSS_DATA[sector], 0);
            first.phase = phase;
            Game._applyBossPhaseMechanic(first, phase);
            first.decideTurn();
            expect(first.nextIntents).toHaveLength(phaseActions);

            const restarted = Game.enemy = new Enemy(BOSS_DATA[sector], 0);
            restarted.decideTurn();
            expect(restarted.nextIntents).toHaveLength(openingActions);
            expect(first.bossData.actionsPerTurn).toBe(phaseActions);
        });
});

describe('Hive round cadence', () => {
    function hive() {
        Game.enemy = new Enemy({ ...BOSS_DATA[4] }, 0);
        Game.enemy.minions = Array.from({ length: 4 }, () => ({ currentHp: 60, _isHiveDrone: true }));
        Game.enemy.minionRoster = new BossMinionRoster(Game.enemy, {
            isMember: minion => minion._isHiveDrone,
            resummonRule: { counterKey: '_hiveTurnCounter', cap: 5,
                cadenceFn: boss => boss._hiveResummonEvery || 4 }
        });
        return Game.enemy;
    }

    it('counts four rounds, not three action slots or repeated previews', () => {
        const boss = hive();
        for (let round = 1; round <= 4; round++) {
            Game.turnCount = round;
            boss.decideTurn();
            expect(boss.nextIntents.filter(intent => intent.type === 'summon_hive')).toHaveLength(round === 4 ? 1 : 0);
            const counter = boss._hiveTurnCounter;
            boss.decideTurn();
            expect(boss._hiveTurnCounter).toBe(counter);
        }
    });

    it('uses the actual faster phase-three rule even below twenty percent HP', () => {
        const boss = hive();
        boss.currentHp = 100;
        Game._applyBossPhaseMechanic(boss, 3);
        boss.phase = 3;
        for (let round = 1; round <= 3; round++) {
            Game.turnCount = round;
            boss.decideTurn();
            expect(boss.nextIntents.filter(intent => intent.type === 'summon_hive')).toHaveLength(round === 3 ? 1 : 0);
        }
    });

    it('starts a new missing-drone wait after the swarm has refilled', () => {
        const boss = hive();
        Game.turnCount = 1;
        boss.decideTurn();
        boss.minions.push({ currentHp: 60, _isHiveDrone: true });
        Game.turnCount = 2;
        boss.decideTurn();
        expect(boss._hiveTurnCounter).toBe(0);
        boss.minions.pop();
        for (let round = 3; round <= 6; round++) {
            Game.turnCount = round;
            boss.decideTurn();
            expect(boss.nextIntents.filter(intent => intent.type === 'summon_hive')).toHaveLength(round === 6 ? 1 : 0);
        }
    });
});

describe('resolved tutorial defence outcomes', () => {
    it.each([['fail', 'miss', 8], ['good', 'good', 4], ['perfect', 'perfect', 4], ['auto', 'good', 4]])(
        'reports %s only after the enemy action settles', async (quality, outcome, damageTaken) => {
            Game.currentState = STATE.BREAKOUT;
            Game.runStats = { damageTaken: 0 };
            Game._breakoutScript = null;
            Game.enemy.nextIntents = [{ type: 'attack', val: 8, effectiveVal: 8, target: Game.player }];
            Game.autoQTE = quality === 'auto';
            vi.spyOn(Breakout, 'isActive').mockReturnValue(true);
            const notify = vi.spyOn(Breakout, 'notify').mockImplementation(() => {});
            vi.spyOn(Game, 'rollDice').mockImplementation(() => {});
            vi.spyOn(Game, 'sleep').mockResolvedValue();
            const turn = Game.endTurn();
            await vi.advanceTimersByTimeAsync(0);
            if (quality !== 'auto') {
                expect(Game.qte.active).toBe(true);
                Game.resolveQTE(quality);
                await vi.advanceTimersByTimeAsync(0);
            }
            expect(notify).not.toHaveBeenCalled();
            await renderFor(2300);
            await turn;
            await vi.advanceTimersByTimeAsync(0);
            expect(notify).toHaveBeenCalledWith('enemy_turn', expect.objectContaining({
                defenceOutcome: outcome, damageTaken,
                defences: [{ quality: quality === 'auto' ? 'good' : quality, shortTiming: false }]
            }));
            expect(notify).toHaveBeenCalledTimes(1);
        }
    );
});
