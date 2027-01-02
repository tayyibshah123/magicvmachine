import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { STATE } from '../constants.js';
import { CombatStats } from '../services/combat-stats.js';
import { Achievements } from '../services/achievements.js';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';

beforeEach(() => {
    setupCombatFixture({ profiles: ['ui'], game: {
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

it('awards critical hits and full blocks independently at their own thresholds', () => {
    Game.runStats.criticalHits = 9;
    Game.runStats.perfectBlocks = 4;
    Game._awardCombatFeats(false);
    expect(awards()).toEqual([]);
    Game.runStats.criticalHits++;
    Game._awardCombatFeats(false);
    expect(awards()).toEqual(['CRIT_10']);
    expect(CombatStats.snapshotCombat().blocks).toBe(0);
    Achievements.unlock.mockClear();
    Game.runStats.perfectBlocks++;
    CombatStats.recordBlock();
    expect(CombatStats.snapshotCombat().blocks).toBe(1);
    Game._awardCombatFeats(false);
    expect(awards().sort()).toEqual(['CRIT_10', 'PERFECT_BLOCK_5']);
});

it('requires a campaign victory with five full blocks for file 36 and cascades to file 38 once', () => {
    Game._newIntelCount = 0;
    const reader = vi.spyOn(Game, '_readIntelFile');
    Game.unlockedLore = Array.from({ length: 33 }, (_, i) => i);
    Game.unlockedHiddenLore = [34, 35, 37, 39, 40];
    Game.runStats.perfectBlocks = 4;
    Game._checkHiddenLoreTriggers('run_win');
    expect(Game.unlockedHiddenLore).not.toContain(36);
    Game.runStats.perfectBlocks = 5;
    Game.challengeMode = true;
    Game._checkHiddenLoreTriggers('run_win');
    expect(Game.unlockedHiddenLore).not.toContain(36);
    Game.challengeMode = false;
    Game._checkHiddenLoreTriggers('run_win');
    Game._checkHiddenLoreTriggers('run_win');
    expect(Game.unlockedHiddenLore).toContain(36);
    expect(Game.unlockedHiddenLore).toContain(38);
    expect(JSON.parse(localStorage.getItem('mvm_hidden_lore'))).toEqual([34, 35, 37, 39, 40, 36, 38]);
    expect(reader).not.toHaveBeenCalled();
    expect(Game._unreadSecrets()).toEqual(expect.arrayContaining([36,38]));
    expect(Game._newIntelCount).toBe(2);
});

it.each([
    ['D', 39, 45, 2700, 400, 0, 0], ['C', 40, 45, 1800, 400, 10, 20],
    ['C', 59, 30, 3000, 350, 0, 0], ['B', 60, 30, 3000, 400, 10, 20],
    ['B', 74, 30, 4500, 350, 18, 0], ['A', 75, 30, 4500, 200, 0, 20],
    ['A', 89, 30, 4500, 200, 25, 50], ['S', 91, 30, 4500, 100, 18, 20],
    ['S', 100, 30, 4500, 100, 25, 100]
])('renders grade %s at %i points without needing timing data', (grade, score, turns, totalDamage, damageTaken, relics, sparks) => {
    document.body.innerHTML = '<section><div id="victory-grade-ring"><span id="victory-grade"></span></div><div id="victory-stats"></div></section>';
    Game.player.relics = Array(relics).fill('test');
    Game.runStats = { turns, totalDamage, damageTaken, criticalHits: 4, perfectBlocks: 2 };
    // The lifetime milestone was already shared before this run.
    localStorage.setItem('mvm_share_seen_spark_500', '1');
    Game.sparks = 999;
    Game._sparksAtStart = 1000;
    Game.sparksLifetime = 1000 + sparks;
    Game._campaignFinale = null;
    Game._resultShareSummary = null;
    Game._renderVictoryCard();
    expect(document.getElementById('victory-grade').textContent).toBe(grade);
    expect(document.querySelector('.victory-stat:last-child').textContent).toContain(String(sparks));
    expect(document.querySelector('.vg-score').textContent).toContain(score + '/100');
    expect(document.getElementById('victory-stats').textContent).toContain('FULL BLOCKS');
    expect(document.body.textContent).not.toMatch(/qte|perfect|reflex/i);
    expect(Game._resultShareSummary.achievement).toBe('Rank ' + grade + ' clear');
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
