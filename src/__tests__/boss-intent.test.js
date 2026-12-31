import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Game } from '../game.js';
import { Minion } from '../entities/minion.js';
import { inspectEnemyMove, defeatDebrief } from '../services/intent-inspection.js';
import { TooltipMgr } from '../ui/tooltip.js';
import { Perf } from '../services/perf.js';
import { installCanvasContext, setupCombatFixture, stubCombatUI, teardownCombatFixture } from './helpers/combat-fixture.js';
import { renderFor } from './helpers/combat-renderer.js';

beforeEach(() => setupCombatFixture({
    enemyTemplate: { name: 'Intent boss', hp: 100, dmg: 10, actionsPerTurn: 2 },
    profiles: ['cosmetics']
}));
afterEach(teardownCombatFixture);

describe('production boss intent selection', () => {
    it('keeps the first three Furnace Knight shields intact and winds down prolonged refills', () => {
        const enemy = Game.enemy;
        Object.assign(enemy, { kind: 'armored', name: 'Furnace Knight', isBoss: false, maxHp: 473, baseDmg: 14 });
        const turns = Array.from({length: 20}, () => enemy.generateSingleIntent());
        const attacks = turns.filter((_, index) => index % 2 === 0);
        expect(attacks.every(move => move.type === 'attack' && move.val === 16)).toBe(true);
        const shields = turns.filter((_, index) => index % 2 === 1);
        expect(shields.map(move => move.val)).toEqual([47,47,47,23,11,5,2,1,0,0]);
        expect(inspectEnemyMove(shields[3], enemy).detail).toContain('23 Shield');
        expect(inspectEnemyMove(shields[9], enemy).detail).toContain('no longer restores');
    });
    it('tapers passive Shielded on an armoured elite without changing other carriers', () => {
        const enemy = Game.enemy;
        Object.assign(enemy, { kind: 'armored', isBoss: false, affixes: ['Shielded'], maxHp: 473, shield: 0 });
        const values = [];
        for (let turn = 1; turn <= 20; turn++) {
            values.push(enemy.shieldedRefill(3));
            enemy.decideTurn();
        }
        expect(values).toEqual([94,94,94,94,94,94,94,94,47,47,23,23,11,11,5,5,2,2,1,1]);
        expect(enemy.shieldedRefill(3)).toBe(0);
        enemy.kind = 'drone';
        expect(enemy.shieldedRefill(3)).toBe(94);
        expect(enemy.shieldedRefill(1)).toBe(47);
        enemy.shield = 1;
        expect(enemy.shieldedRefill(3)).toBe(0);
        enemy.shield = 0;
        enemy.affixes = [];
        expect(enemy.shieldedRefill(3)).toBe(0);
    });
    it('explains every Quick Rules entry and the risk of healing during Reality Shift', () => {
        const sections = Game._glossaryContent();
        for (const item of Object.values(sections).flat()) {
            expect(item.body, item.name).toBeTruthy();
            expect(item.body, item.name).not.toMatch(/No additional info|undefined|NaN/);
        }
        const shift = sections.status.find(item => item.name === 'REALITY SHIFT');
        expect(shift.body).toContain('attacks heal enemies');
        expect(shift.body).toContain('Healing hurts');
    });
    it('watches the first die only and strengthens a single strike on exactly the second repeat', () => {
        const { enemy, player } = Game;
        Object.assign(enemy, { kind: 'observer', isBoss: false, baseDmg: 35 });
        Object.assign(Game, { sector: 5, _endlessActive: false });
        enemy.decideTurn();
        expect(enemy.nextIntents[0].type).toBe('observer_wait');
        enemy.observePlay('ATTACK');
        enemy.observePlay('MANA');
        enemy.decideTurn();
        const strike = enemy.nextIntents[0];
        expect(strike).toMatchObject({ type: 'observer_strike', watched: 'ATTACK', normal: 38, repeated: 56, effectiveVal: 38 });
        enemy.observePlay('MANA');
        enemy.observePlay('ATTACK');
        expect(strike.effectiveVal).toBe(38);
        enemy.effects.push({ id: 'weak', duration: 1, val: 0.5 });
        const amount = enemy.getEffectiveDamage(strike.repeated);
        const shown = Math.floor(amount * 0.6);
        expect(inspectEnemyMove(strike, enemy, { player }).detail).toContain(String(shown));
        expect(inspectEnemyMove(strike, enemy, { player, hideValues: true }).detail).not.toContain(String(shown));
        enemy.observePlay('ATTACK');
        enemy.observePlay('ATTACK');
        expect(strike.effectiveVal).toBe(amount);
        expect(enemy.nextIntents).toHaveLength(1);
        enemy.decideTurn();
        expect(enemy.nextIntents[0].watched).toBe('MANA');
        enemy.decideTurn();
        expect(enemy.nextIntents[0].watched).toBeNull();
    });

    it('marks one existing drone, scales once, shows the cost and resolves one timed shot', async () => {
        const { enemy, player } = Game;
        Object.assign(Game, { sector: 4, turnCount: 1, _activeSectorMech: { minionDmgMult: 1.2 }, _endlessActive: false });
        const drone = () => Object.assign(new Minion(100, 100, 1, false), { _isHiveDrone: true, dmg: 10, tier: 2 });
        Object.assign(enemy, { name: 'HIVE PROTOCOL', maxHp: 100, currentHp: 52, minions: Array.from({ length: 5 }, drone),
            minionRoster: { count: () => 5 } });
        Game._markHiveDrone(enemy);
        expect(enemy.minions.map(m => m.getEffectiveDamage())).toEqual([15, 12, 12, 12, 12]);
        const status = document.createElement('div');
        status.id = 'boss-combat-status';
        document.body.append(status);
        Game._updateBossCombatStatus();
        expect(status.textContent).toContain('9 damage');
        expect(status.textContent).toContain('heals 5 HP');
        const effects = vi.spyOn(Game, '_presentCombatHits').mockImplementation(async () => {
            expect(player.currentHp).toBe(91);
        });
        await Game._resolveEnemyMinionStrike(enemy._markedDrone, player);
        expect(effects).toHaveBeenCalledOnce();
        expect(effects.mock.calls[0][3]).toBe(1);
        expect(enemy.currentHp).toBe(52);
        enemy._markedDrone.currentHp = 0;
        enemy.minions[0] = drone();
        expect(enemy.minions[0].getEffectiveDamage()).toBe(12);
        expect(enemy._hiveRepairLeft).toBe(25);
        enemy._hiveRepairLeft = 3;
        expect(Game._hiveRepair(enemy)).toBe(3);
        enemy._hiveRepairLeft = 0;
        expect(Game._hiveRepair(enemy)).toBe(0);
        Game._markHiveDrone(enemy);
        Game._updateBossCombatStatus();
        expect(status.textContent).toContain('Repairs exhausted');
        const surge = { type: 'summon_hive', val: 0 };
        expect(inspectEnemyMove(surge, enemy, { player }).response).toContain('Repairs exhausted');
        expect(Game.describeIntent(surge, enemy, 1, 1)).toContain('Repairs exhausted');
    });

    it.each([
        { types: ['summon'] },
        { types: ['summon', 'summon_hive'] },
        { types: ['summon_hive', 'summon'] }
    ])('limits the Hive roster and skips leech when resolving $types', async ({ types }) => {
        installCanvasContext();
        stubCombatUI();
        vi.spyOn(Game, 'sleep').mockResolvedValue();
        const { enemy, player } = Game;
        Object.assign(Game, { sector: 4, turnCount: 1, _activeSectorMech: { minionDmgMult: 1.2 }, _endlessActive: false });
        Object.assign(enemy, { name: 'HIVE PROTOCOL', maxHp: 100, currentHp: 70, minions: [],
            _hiveRepairLeft: 0, nextIntents: types.map(type => ({ type, val: 0 })) });
        const shots = vi.spyOn(player, 'takeDamage');
        const turn = Game.endTurn();
        await renderFor(12000);
        await turn;
        const count = types.includes('summon_hive') ? 5 : 1;
        expect(enemy.minions.map(drone => drone.name)).toEqual(Array(count).fill('Hive Drone'));
        expect(shots.mock.calls.map(call => call[0])).toEqual(Array(count).fill(4));
        expect([enemy.currentHp, player.currentHp]).toEqual([70, 100 - 4 * count]);
    });

    it.each([['frost_aoe', 7, 4], ['immolate', 12, 9]])('shows the same %s damage to allies as the actual hit', async (type, direct, amount) => {
        installCanvasContext();
        stubCombatUI();
        const { enemy, player } = Game;
        const ally = new Minion(200, 500, 1, true);
        ally.maxHp = ally.currentHp = 30;
        player.minions = [ally];
        const intent = { type, val: 25, effectiveVal: 12 };
        vi.spyOn(Game, 'sleep').mockResolvedValue();
        vi.spyOn(Game, 'winCombat').mockImplementation(() => {});
        const expected = direct + ' damage to you and ' + amount + ' to each living ally';
        expect(inspectEnemyMove(intent, enemy, { player }).detail).toContain(expected);
        expect(inspectEnemyMove(intent, enemy, { player, hideValues: true }).detail).not.toMatch(/\d/);
        expect(Game.describeIntent(intent, enemy, 1, 1)).toContain(expected);
        const strike = Game._resolveEnemyAreaStrike(intent);
        await renderFor(3500);
        await strike;
        expect([player.currentHp, ally.currentHp]).toEqual([100 - direct, 30 - amount]);
    });

    it.each([{ name: 'null', moves: null }, { name: 'empty', moves: [] }])('returns null for $name move pool', ({ moves }) => {
        expect(Game.enemy._pickBossMove(moves)).toBeNull();
    });

    it('allows the only move without filtering it away', () => {
        Game.enemy._lastBossMove = 'attack';
        expect(Game.enemy._pickBossMove(['attack'])).toBe('attack');
    });

    it.each([
        { moves: ['attack', 'shield'] },
        { moves: ['attack', 'shield', 'buff'] },
        { moves: ['attack', 'shield', 'buff', 'debuff'] }
    ])('excludes the last move from $moves and records the actual pick', ({ moves }) => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        Game.enemy._lastBossMove = 'attack';
        const first = Game.enemy._pickBossMove(moves);
        expect(first).toBe('shield');
        expect(Game.enemy._lastBossMove).toBe(first);
        const next = Game.enemy._pickBossMove(moves);
        expect(next).toBe('attack');
        expect(Game.enemy._lastBossMove).toBe(next);
    });

    it.each([2, 3])('uses the aggressive branch in phase %i', phase => {
        Game.enemy.phase = phase;
        const random = vi.spyOn(Math, 'random').mockReturnValue(0);
        const picked = Game.enemy._pickBossMove(['shield', 'attack', 'buff', 'multi_attack']);
        expect(picked).toBe('attack');
        expect(random).toHaveBeenCalledTimes(2);
        expect(Game.enemy._lastBossMove).toBe(picked);
    });

    it('uses the ordinary pool when the aggression coin misses', () => {
        Game.enemy.phase = 2;
        vi.spyOn(Math, 'random').mockReturnValueOnce(0.6).mockReturnValue(0);
        expect(Game.enemy._pickBossMove(['shield', 'attack', 'buff'])).toBe('shield');
        expect(Game.enemy._lastBossMove).toBe('shield');
    });

    it('does not bias phase one and falls back when no aggressive move exists', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        expect(Game.enemy._pickBossMove(['shield', 'attack'])).toBe('shield');
        Game.enemy.phase = 2;
        Game.enemy._lastBossMove = 'shield';
        expect(Game.enemy._pickBossMove(['shield', 'buff', 'debuff'])).toBe('buff');
        expect(Game.enemy._lastBossMove).toBe('buff');
    });
});

describe('combat rules and accessible status', () => {
    it('uses queued moves and conceals hidden damage in detailed move descriptions', () => {
        const { enemy, player } = Game;
        enemy.name = 'TESSERACT PRIME';
        enemy.dimensionActive = true;
        const minion = new Minion(player.x, player.y, 1, true);
        player.minions.push(minion);
        const intent = { type: 'multi_attack', hits: 3, val: 16, effectiveVal: 13, target: minion };
        const explanation = inspectEnemyMove(intent, enemy, { player });
        expect(explanation.detail).toBe('3 hits for 13 damage each.');
        expect(explanation.target).toContain(minion.name);
        expect(explanation.target).toContain('redirect');
        Game._customHideIntentNumbers = true;
        try {
            const description = Game.describeIntent(intent, enemy, 1, 1);
            expect(description).not.toContain('13 damage');
            expect(description).not.toContain('16 raw');
        } finally {
            Game._customHideIntentNumbers = false;
        }
    });

    it('shows the pending player-turn blast and clears it after damage settles', () => {
        const { enemy, player } = Game;
        enemy.kind = 'detonator';
        enemy.currentHp = 25;
        const status = document.createElement('div');
        status.id = 'boss-combat-status';
        document.body.append(status);
        expect(enemy.tryArmSelfDestruct()).toBe(true);
        expect(status.textContent).toContain('At the start of your next turn');
        const move = inspectEnemyMove(enemy.nextIntents[0], enemy, { player, turn: Game.turnCount });
        expect(move.timing).toBe('At the start of your next turn.');
        const damage = vi.spyOn(player, 'takeDamage');
        expect(Game._resolvePendingSelfDestruct()).toBe(true);
        expect(damage).toHaveBeenCalledOnce();
        expect(status.textContent).toBe('');
        expect(enemy.currentHp).toBe(1);
    });

    it('differentiates support, Hive Surge and Reality Shift', () => {
        const { enemy, player } = Game;
        const inspect = (type, options = {}) => inspectEnemyMove({ type, ...options }, enemy, { player });
        expect(inspect('heal', { val: 12 }).detail).toBe('Restores up to 12 HP.');
        expect(inspect('shield', { val: 20 }).detail).toBe('Gains 20 Shield.');
        expect(inspect('summon_hive').response).toContain('defeated drone heals');
        expect(inspect('reality_overwrite').response).toContain('support die that does not heal');
        expect(inspect('reality_overwrite').rules).toBe('status');
    });

    it.each(['TESSERACT PRIME', 'THE ARCHIVIST'])('shows class-aware Reality Shift advice against %s', boss => {
        Game.enemy.name = boss;
        Game.player.effects.push({ id: 'reality_shift', duration: 1, val: 1 });
        const status = document.createElement('div');
        status.id = 'boss-combat-status';
        document.body.append(status);

        Game.player.classId = 'summoner';
        Game._updateBossCombatStatus();
        expect(status.firstChild.textContent).toBe('Reality Shift');
        expect(status.querySelector('small').textContent).toContain('MANA harms your side');

        Game.player.classId = 'bloodstalker';
        Game._updateBossCombatStatus();
        expect(status.querySelector('small').textContent).toContain('DEFEND hurts');
        expect(status.querySelector('small').textContent).toContain('MANA can cost HP');
    });

    it('recommends holding attacks and healing after a Reality Shift defeat', () => {
        const lesson = defeatDebrief({ finalHit: { cause: 'reality_shift', amount: 1 } });
        expect(lesson.response).toContain('Save attacks and healing');
        expect(lesson.rules).toBe('status');
    });

    it('leaves an unrecorded final hit unassigned and offers the relevant boss advice', () => {
        const lesson = defeatDebrief({ killer: 'THE ARCHIVIST', enemyName: 'THE ARCHIVIST' });
        expect(lesson.detail).toBe('Your HP reached zero.');
        expect(lesson.detail).not.toContain('ARCHIVIST');
        expect(lesson.response).toContain('Hold healing and attacks during Reality Shift.');
    });
});

describe('enemy intent presentation', () => {
    it('keeps the Sector 1 elite halo without a second orbiting target marker', () => {
        const ctx = installCanvasContext();
        ctx.arc = vi.fn();
        ctx.fillRect = vi.fn();
        const tier = Perf.tier;
        try {
            for (const quality of ['mid', 'high']) {
                Perf.tier = quality;
                const enemy = Game.enemy;
                enemy.isElite = false;
                Game.drawSectorEnemyAccents(ctx, enemy, 0);
                expect(ctx.fillRect).toHaveBeenCalled();
                expect(ctx.arc).not.toHaveBeenCalled();
                enemy.isElite = true;
                Game.drawSectorEnemyAccents(ctx, enemy, 1.5);
                expect(ctx.arc).toHaveBeenCalledTimes(1);
                expect(ctx.arc.mock.calls[0].slice(0, 3)).toEqual([0, 0, enemy.radius * 1.15]);
                ctx.arc.mockClear();
                ctx.fillRect.mockClear();
            }
        } finally {
            Perf.tier = tier;
        }
    });

    const mount = () => {
        const preview = document.createElement('div');
        preview.id = 'intent-preview';
        document.getElementById('game-container').append(preview);
        Game._syncIntentPreview();
        return preview;
    };

    it('shows simultaneous damage, Shield and healing once each, without the old canvas badges', () => {
        const { enemy, player } = Game;
        enemy.currentHp = 55;
        enemy.nextIntents = [{ type: 'attack', val: 10, target: player },
            { type: 'shield', val: 20 }, { type: 'heal', val: 25 }];
        const context = installCanvasContext();
        context.fillRect = vi.fn();
        Game.drawEntity(enemy);
        const badges = context.fillRect.mock.calls.filter(([, , width, height]) => width === 50 && height === 50);
        expect(badges).toHaveLength(0);
        const preview = mount();
        Game._syncIntentPreview();
        expect(preview.querySelectorAll('.intent-hit')).toHaveLength(1);
        expect(preview.querySelector('.intent-hit[data-target="player"]').textContent).toBe('6');
        expect([...preview.querySelectorAll('.intent-support')].map(node => node.textContent).sort())
            .toEqual(['+20', '+25']);
        expect(preview.querySelector('button,[tabindex="0"]')).toBeNull();
    });

    it('uses the legacy move, removes hidden values from accessible text and preserves minion details', () => {
        const { enemy } = Game;
        enemy.nextIntent = { type: 'attack', val: 10 };
        const preview = mount();
        expect(preview.querySelector('.intent-hit[data-target="player"]').textContent).toBe('6');
        expect(preview.getAttribute('aria-label')).toContain('6');
        Game._customHideIntentNumbers = true;
        Game._syncIntentPreview();
        expect(preview.querySelector('.intent-hit').textContent).toBe('?');
        expect(preview.getAttribute('aria-label')).not.toMatch(/\b(6|10)\b/);

        const tooltip = vi.spyOn(TooltipMgr, 'show');
        const minion = new Minion(enemy.x + 150, enemy.y + 100, 0, false);
        enemy.minions.push(minion);
        Game.mouseX = minion.x;
        Game.mouseY = minion.y;
        Game.handleCanvasHover(0, 0);
        expect(tooltip.mock.lastCall[0]).toContain('HP:');
        expect(tooltip.mock.lastCall[0]).toContain('Atk:');

        enemy.currentHp = 0;
        Game._syncIntentPreview();
        expect(preview.querySelector('.intent-hit')).toBeNull();
    });
});
