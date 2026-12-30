import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { Minion } from '../entities/minion.js';
import { Player } from '../entities/player.js';
import { CORRUPTED_RELICS, PLAYER_CLASSES, STATE, SYNERGIES, UPGRADES_POOL } from '../constants.js';
import { Achievements } from '../services/achievements.js';
import { setupCombatFixture, teardownCombatFixture, createCombatPlayer } from './helpers/combat-fixture.js';

const byId = id => [...UPGRADES_POOL, ...CORRUPTED_RELICS].find(item => item.id === id);
const earned = id => Achievements.isUnlocked(id);
function scan(types) {
    Game.dicePool = types.map((type, id) => ({ id, type, selected: false, used: false }));
    Game._detectAndApplyCombos();
}
beforeEach(() => {
    setupCombatFixture({
        enemyTemplate: { name: 'Combat Test', hp: 1500, dmg: 10 },
        profiles: ['cosmetics', 'ui', 'renderer'],
        game: { runStartedAt: 101, runStats: { synergies: [] }, synergiesTriggered: new Set(),
            firstSynergyAwardedRun: false, _sharedGauntletStarted: false, _firstLaunchSession: false,
            _stagedOnboarding: false, _practiceSession: false, _endlessActive: false,
            _runRules: null, _pendingWallet: [] }
    });
    vi.stubGlobal('Game', Game);
});
afterEach(() => {
    vi.unstubAllGlobals();
    teardownCombatFixture();
});

describe('combat build milestones', () => {
    it.each(['player', 'status', 'enemy minion', 'summon only'])('uses hostile HP damage from the entire fight: %s', source => {
        const { player, enemy } = Game;
        const ally = new Minion(0, 0, 1, true);
        player.minions.push(ally);
        enemy.shield = 1;
        enemy.takeDamage(1, player);
        if (source === 'player') enemy.takeDamage(1, player);
        if (source === 'status') enemy.takeDamage(1);
        if (source === 'enemy minion') {
            const unit = new Minion(0, 0, 1, false);
            enemy.minions.push(unit);
            unit.takeDamage(1, player);
        }
        enemy.currentHp = 5;
        enemy.takeDamage(5, ally);
        expect(earned('BUILD_PURE_MINION')).toBe(false);
        Game._awardCombatFeats(true);
        expect(earned('BUILD_PURE_MINION')).toBe(source === 'summon only');
    });

    it('excludes blocked Shield, minions, and carried Shield while accepting innate gains', () => {
        const { player } = Game;
        player.addShield(999);
        player.relics.push({ id: 'c_void_shell' });
        player.addShield(20);
        new Minion(0, 0, 1, true).addShield(20);
        expect(Game.runStats.shieldGained).toBe(999);
        Game._awardCombatFeats(true);
        expect(earned('BUILD_SHIELD_1K')).toBe(false);
        player.relics.length = 0;
        Game.runStats = Game._serializeCampaignState().runStats;
        player.addShield(1, { silent: true });
        expect(earned('BUILD_SHIELD_1K')).toBe(false);
        Game._awardCombatFeats(true);
        expect(earned('BUILD_SHIELD_1K')).toBe(true);
        const balance = Game.sparks;
        Game._awardCombatFeats(true);
        expect(Game.sparks).toBe(balance);
    });

    it('counts accepted ATTACK plays including Analyse, resets on sector entry and ignores unknown legacy history', () => {
        Game.enemy.isBoss = true;
        Game._awardCombatFeats(true);
        expect(earned('BUILD_NO_ATTACK')).toBe(false);
        Game.generateMap();
        const die = { id: 0, type: 'TAC_ATTACK' };
        const el = document.createElement('div');
        Game.useDie(die, el, Game.player);
        expect(Game.runStats.usedAttackDie).toBe(false);
        Game.player._panopticonNullifyFirst = true;
        Game.useDie(die, el, Game.enemy);
        expect(die.used).toBe(true);
        expect(Game.runStats.usedAttackDie).toBe(true);
        Game.runStats = Game._serializeCampaignState().runStats;
        Game._awardCombatFeats(true);
        expect(earned('BUILD_NO_ATTACK')).toBe(false);
        Game.sector++;
        Game.generateMap();
        Game._awardCombatFeats(true);
        expect(earned('BUILD_NO_ATTACK')).toBe(true);
    });

    it.each([49, 50, 100, 199, 200, 250])('checks a single %i damage hit after Shield, never a sum', value => {
        const { player, enemy } = Game;
        enemy.shield = 25;
        enemy.takeDamage(value + 25, player);
        enemy.takeDamage(value, player);
        expect(earned('BIG_HIT_50')).toBe(false);
        Game._awardCombatFeats(false);
        expect(earned('BIG_HIT_50')).toBe(value >= 50);
        expect(earned('BIG_HIT_100')).toBe(value >= 100);
        expect(earned('FEAT_COMBO_CATASTROPHE')).toBe(value >= 200);
        expect(earned('BIG_HIT_250')).toBe(value >= 250);
    });

    it('credits one won opening, skipping the initial defeat and all its milestones', () => {
        Game._opening = { won: false, pending: false };
        Game.enemy.takeDamage(250, Game.player);
        Game.player.addShield(1000);
        scan(Array(5).fill('TAC_ATTACK'));
        Game._awardCombatFeats(false);
        expect(Achievements.getUnlocked()).toEqual([]);
        Game._awardCombatFeats(true);
        expect(Achievements.getUnlocked()).toEqual(expect.arrayContaining([
            'BIG_HIT_250', 'FEAT_COMBO_CATASTROPHE', 'BUILD_SHIELD_1K', 'FEAT_FULL_HOUSE'
        ]));
    });

    it.each([
        { _firstLaunchSession: true }, { _stagedOnboarding: true }, { _practiceSession: true },
        { _sharedGauntletStarted: true }, { currentState: STATE.TUTORIAL_COMBAT }, { currentState: STATE.BREAKOUT }
    ])('excludes training and shared gauntlets from combat build progress %j', flags => {
        Object.assign(Game, flags);
        Game.enemy.takeDamage(270, Game.player);
        Game.player.addShield(1000);
        scan(Array(5).fill('TAC_ATTACK'));
        Game._awardCombatFeats(true);
        expect(Game.runStats.bestPartyHit).toBeUndefined();
        expect(Game.runStats.shieldGained).toBeUndefined();
        expect(Game.runStats.fullHouse).toBeUndefined();
        expect(Game.runStats.comboTypes).toBeUndefined();
        expect(Achievements.getUnlocked()).toEqual([]);
    });
});

describe('dice milestones', () => {
    it('never reuses spent or archived dice for matching pairs or Full House on reroll', () => {
        Game.player.relics.push({ id: 'tacticians_eye' });
        Game.dicePool = Array.from({ length: 5 }, (_, id) => ({
            id, type: 'TAC_ATTACK', used: id < 3, archived: id === 3
        }));
        Game._detectAndApplyCombos();
        expect(Game.comboDoubleStrike).toBe(false);
        expect(Game.comboFlurry).toBe(false);
        expect(Game.dicePool.every(die => !die._tacticiansEye)).toBe(true);
        expect(Game.runStats.fullHouse).toBeUndefined();
        Game.activePacts.add('silence');
        vi.spyOn(Math, 'random').mockReturnValue(0.9);
        vi.spyOn(Game, '_pickDiceType').mockReturnValue('TAC_ATTACK');
        Game.rollDice(6);
        expect(Game.activeCombos).toEqual([]);
        Game._awardCombatFeats(true);
        expect(earned('FEAT_FULL_HOUSE')).toBe(true);
    });

    it.each(PLAYER_CLASSES)('makes Combo Curator attainable as $name without other classes', cls => {
        createCombatPlayer(cls.id);
        const { attack: a, defend: d, mana: m, minion: n } = cls.classDice;
        scan([a, a, a, m, m]);
        scan([a, a, d, d, n]);
        scan([d, d, d, n, n]);
        scan([a, a, m, m, m]);
        scan([a, n, n, m, d]);
        expect(earned('BUILD_COMBO_ALL')).toBe(false);
        Game._awardCombatFeats(true);
        expect(earned('BUILD_COMBO_ALL')).toBe(false);
        Game.runStats = Game._serializeCampaignState().runStats;
        scan([a, d, m, n, 'METEOR']);
        scan([a, d, m, n, 'METEOR']);
        expect(Game.runStats.comboTypes).toHaveLength(8);
        Game._awardCombatFeats(true);
        expect(earned('BUILD_COMBO_ALL')).toBe(true);
    });
});

describe('durable build discoveries', () => {
    beforeEach(() => {
        Game.currentState = STATE.MAP;
        Game.map.currentIdx = 'start';
    });
    it('settles module milestones with the checkpoint even if the pick animation never finishes', () => {
        const later = [];
        const hold = effect => later.push(effect);
        Game.player.addRelic(byId('nano_shield'), hold);
        expect(Game.saveGame('stale campaign')).toBe(false);
        expect(earned('FIRST_RELIC')).toBe(false);
        expect(Game.saveGame()).toBe(true);
        expect(earned('FIRST_RELIC')).toBe(true);
        expect(Game.sparks).toBe(1);
        for (let i = 0; i < 6; i++) Game.player.addRelic(byId('nano_shield'), hold);
        for (const relic of CORRUPTED_RELICS.slice(0, 3)) Game.player.addRelic(relic, hold);
        expect(Game.saveGame()).toBe(true);
        expect(earned('RELIC_10')).toBe(true);
        expect(earned('CORRUPTED_3')).toBe(true);
        expect(Game.sparks).toBe(6);
        // A normal announcement and a later reload must not pay twice.
        later.forEach(effect => effect());
        Achievements.checkCampaignProgress(Game);
        expect(Game.saveGame()).toBe(true);
        expect(Game.sparks).toBe(6);
        expect(Game.sparksLifetime).toBe(6);
    });

    it('uses canonical module rarity only on the owning player and after a durable save', () => {
        const preview = new Player(PLAYER_CLASSES[0]);
        preview.addRelic(byId('second_life'), () => {});
        Game.player.addRelic({ id: 'nano_shield', rarity: 'legendary' }, () => {});
        expect(Game.saveGame()).toBe(true);
        expect(earned('RELIC_LEGENDARY')).toBe(false);
        Game.player.addRelic({ id: 'second_life' }, () => {});
        expect(Game.saveGame('stale campaign')).toBe(false);
        expect(earned('RELIC_LEGENDARY')).toBe(false);
        expect(Game.saveGame()).toBe(true);
        expect(earned('RELIC_LEGENDARY')).toBe(true);
        const balance = Game.sparks;
        expect(Game.saveGame()).toBe(true);
        expect(Game.sparks).toBe(balance);
    });

    it('counts repeated synergies in different runs, but requires every distinct recipe for the collection', () => {
        const recipes = [SYNERGIES[0], SYNERGIES[0], ...SYNERGIES.slice(1)];
        for (const [index, recipe] of recipes.entries()) {
            const parts = recipe.ids.map(byId);
            const cls = parts.find(item => item.classLocked)?.classLocked || 'tactician';
            createCombatPlayer(cls);
            Game.runStartedAt++;
            Game.runStats = { synergies: [] };
            Game.synergiesTriggered = new Set();
            for (const item of parts) Game.player.addRelic(item, () => {});
            Game.checkSynergies(parts.at(-1), () => {});
            expect(Game.runStats.synergies).toEqual([recipe.name]);
            expect(Game.saveGame()).toBe(true);
            expect(Game.saveGame()).toBe(true);
            expect(Achievements.getProgress('SYNERGY_5').current).toBe(Math.min(index + 1, 5));
            expect(Achievements.getProgress('SYNERGY_ALL').current).toBe(Math.max(1, index));
            expect(earned('SYNERGY_FIRST')).toBe(true);
            expect(earned('SYNERGY_5')).toBe(index >= 4);
            expect(earned('SYNERGY_ALL')).toBe(index === recipes.length - 1);
        }
    });
});
