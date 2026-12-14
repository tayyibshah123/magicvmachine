import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Game } from '../game.js';
import { Minion } from '../entities/minion.js';
import { inspectEnemyMove, defeatDebrief } from '../services/intent-inspection.js';
import { TooltipMgr } from '../ui/tooltip.js';
import { installCanvasContext, setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';

beforeEach(() => setupCombatFixture({
    enemyTemplate: { name: 'Intent boss', hp: 100, dmg: 10, actionsPerTurn: 2 },
    profiles: ['cosmetics']
}));
afterEach(teardownCombatFixture);

describe('production boss intent selection', () => {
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

describe('combat explanation UI', () => {
    it('uses the queued moves and keeps explicit hidden numbers out of the panel and canvas tooltip', () => {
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
            const tooltip = Game.describeIntent(intent, enemy, 1, 1);
            expect(tooltip).not.toContain('13 damage');
            expect(tooltip).not.toContain('16 raw');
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
        expect(lesson.detail).toContain('no recorded final hit');
        expect(lesson.detail).not.toContain('ARCHIVIST');
        expect(lesson.response).toContain('Hold healing and attacks during Reality Shift.');
    });
});

describe('enemy intent positioning', () => {
    it('picks the right move at each painted badge in a three-intent grid', () => {
        const { enemy } = Game;
        enemy.nextIntents = [{ type: 'attack', val: 10 }, { type: 'shield', val: 20 }, { type: 'heal', val: 25 }];
        const context = installCanvasContext();
        context.fillRect = vi.fn();
        Game.drawEntity(enemy);
        const badges = context.fillRect.mock.calls.filter(([, , width, height]) => width === 50 && height === 50);
        expect(badges).toHaveLength(3);
        expect(badges[2][1]).toBeGreaterThan(badges[0][1]);
        expect(badges[2][0]).toBeGreaterThan(badges[0][0]);
        expect(badges[2][0]).toBeLessThan(badges[1][0]);

        const bounds = Game.getEnemyIntentBounds(enemy);
        const tooltip = vi.spyOn(TooltipMgr, 'show');
        for (const [index, [x, y, width, height]] of badges.entries()) {
            Game.mouseX = enemy.x + x + width / 2;
            Game.mouseY = enemy.y + y + height / 2;
            expect(Game.mouseX).toBeGreaterThan(bounds.left);
            expect(Game.mouseX).toBeLessThan(bounds.left + bounds.width);
            expect(Game.mouseY).toBeGreaterThan(bounds.top);
            expect(Game.mouseY).toBeLessThan(bounds.top + bounds.height);
            Game.handleCanvasHover(0, 0);
            expect(tooltip.mock.lastCall[0]).toContain('Action ' + (index + 1) + ' of 3');
        }
    });

    it('positions the legacy badge and leaves other entities inspectable', () => {
        const { enemy } = Game;
        enemy.nextIntent = { type: 'attack', val: 10 };
        const bounds = Game.getEnemyIntentBounds(enemy);
        const tooltip = vi.spyOn(TooltipMgr, 'show');
        Game.mouseX = enemy.x;
        Game.mouseY = bounds.top + bounds.height / 2;
        Game.handleCanvasHover(0, 0);
        expect(tooltip.mock.lastCall[0]).toContain('Strikes for <strong>10 damage');

        const minion = new Minion(enemy.x + 150, enemy.y + 100, 0, false);
        enemy.minions.push(minion);
        Game.mouseX = minion.x;
        Game.mouseY = minion.y;
        Game.handleCanvasHover(0, 0);
        expect(tooltip.mock.lastCall[0]).toContain('HP:');
        expect(tooltip.mock.lastCall[0]).toContain('Atk:');

        enemy.currentHp = 0;
        expect(Game.getEnemyIntentBounds(enemy)).toBeNull();
    });
});
