import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { STATE } from '../constants.js';
import { CombatStats } from '../services/combat-stats.js';
import { Achievements } from '../services/achievements.js';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';

beforeEach(() => {
    setupCombatFixture({ profiles: ['cosmetics', 'ui'], game: {
        turnCount: 1, sector: 1, challengeMode: false, archiveMode: false, _endlessActive: false,
        _sharedGauntletStarted: false, _practiceSession: null, _firstLaunchSession: null,
        runStats: { damageTaken: 0, rerollsUsed: 0, synergies: [] }
    } });
    vi.spyOn(Achievements, 'unlock').mockReturnValue(true);
    CombatStats.startCombat();
    Game.enemy.maxHp = 68;
    Game._encounterCheckpoint = { gen: Game._combatGen, player: Game.player, data: { runStats: { ...Game.runStats } } };
});
afterEach(teardownCombatFixture);
const awards = () => Achievements.unlock.mock.calls.map(([id]) => id);

it('keeps offensive crits out of the parry recap and counts each resolved prompt once', () => {
    const resolve = (type, quality) => {
        Game.qte = { type, active: true, targetX: 500, targetY: 500, callback: vi.fn() };
        Game.resolveQTE(quality);
        Game.resolveQTE(quality);
    };
    for (let i = 0; i < 10; i++) resolve('ATTACK', 'perfect');
    expect(CombatStats.snapshotCombat().parries).toBe(0);
    for (let i = 0; i < 5; i++) resolve('DEFEND', 'perfect');
    resolve('DEFEND', 'good');
    expect(Game.runStats).toMatchObject({ perfectBlocks: 5, criticalHits: 10, perfectQTEs: 15, totalQTEs: 16 });
    expect(CombatStats.snapshotCombat().parries).toBe(5);
    expect(awards()).toEqual([]);
    Game._awardCombatFeats(false);
    expect(awards().sort()).toEqual(['CRIT_10', 'PERFECT_BLOCK_5']);
});

it('settles one-turn and flawless awards on a genuine win, including after a rematch', () => {
    Game._opening = { won: false, losses: 2 };
    Game._awardCombatFeats(false);
    expect(awards()).toEqual([]);
    Game._awardCombatFeats(true);
    expect(awards().sort()).toEqual(['NO_HIT_COMBAT', 'ONE_TURN_KILL']);
});

it('does not award an easy kill, recovered damage or an opening loss', () => {
    Game.enemy.maxHp = 49;
    Game.runStats.damageTaken = 3;
    Game._awardCombatFeats(true);
    Game.turnCount = 30;
    Game._opening = { won: false, losses: 0 };
    Game._awardCombatFeats(false);
    expect(awards()).toEqual([]);
    Game._opening = null;
    Game._awardCombatFeats(true);
    expect(awards()).toEqual(['TURN_30_PLUS']);
});

it.each([STATE.BREAKOUT, STATE.TUTORIAL_COMBAT, STATE.MAP])('never pays combat awards from state %i', state => {
    Game.currentState = state;
    Game._awardCombatFeats(true);
    expect(awards()).toEqual([]);
});

it.each([1, 2, 3, 4])('uses the encounter baseline for sector %i and the whole run for damage', sector => {
    Game.sector = sector;
    Game.enemy.isBoss = true;
    Game.player.currentHp = 1;
    Game.runStats.rerollsUsed = Game._encounterCheckpoint.data.runStats.rerollsUsed = 3;
    Game.runStats.instantRewardSector = sector;
    Game._awardCombatFeats(true);
    expect(awards()).toEqual(expect.arrayContaining(['NO_REROLL_BOSS', 'FEAT_1HP_BOSS',
        'CLEAR_SECTOR_' + sector, 'FEAT_SKIP_ALL_REWARDS']));
    expect(awards().includes('FEAT_NO_DAMAGE_S1')).toBe(sector === 1);
    Achievements.unlock.mockClear();
    Game.runStats.moduleRewardSector = sector;
    Game.runStats.rerollsUsed++;
    Game._awardCombatFeats(true);
    expect(awards()).not.toContain('FEAT_SKIP_ALL_REWARDS');
    expect(awards()).not.toContain('NO_REROLL_BOSS');
});

it.each([899999, 900000])('only pays the full-run feats for a qualifying campaign at %i ms', elapsed => {
    vi.setSystemTime(1760000000000);
    Game.sector = 5;
    Game.enemy.isBoss = true;
    Game.enemy.name = 'TESSERACT PRIME';
    Game.runStartedAt = Date.now() - elapsed;
    Game._awardCombatFeats(true);
    expect(awards()).toContain('BUILD_NO_REROLL_RUN');
    expect(awards().includes('FEAT_SPEEDRUN')).toBe(elapsed < 900000);
    Achievements.unlock.mockClear();
    Game._sharedGauntletStarted = true;
    Game._awardCombatFeats(true);
    expect(awards()).toEqual([]);
});
