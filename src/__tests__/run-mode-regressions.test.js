import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { BOSS_DATA, ENEMIES, getSpireSector, PLAYER_CLASSES, SPIRE_MODIFIERS, STATE } from '../constants.js';
import { Player } from '../entities/player.js';
import { Enemy } from '../entities/enemy.js';
import { AudioMgr } from '../audio.js';
import { ParticleSys } from '../effects/particles.js';
import { ClassAbility } from '../ui/class-ability.js';
import { ClassBriefing } from '../services/class-briefing.js';
import { Ascension } from '../services/ascension.js';
import { Challenge } from '../services/dailies.js';
import { Achievements } from '../services/achievements.js';
import { Diag } from '../services/diag.js';

beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    document.body.innerHTML = '<div id="btn-load-save"></div><div id="sector-display"></div>';
    document.body.className = '';
    Object.assign(Game, {
        currentState: STATE.COMBAT, _combatGen: 7, _winCombatRunning: false,
        player: null, enemy: null, sector: 1, challengeMode: false, archiveMode: false, _endlessActive: false,
        _campaignCheckpoint: null, _encounterCheckpoint: null, _campaignFinale: null, pendingReward: null,
        _loadedCampaign: undefined, _saveProblem: null, _protectedSaveError: null, _opening: null,
        _completedNode: null, _restoredMap: false, runStartedAt: null, sparks: 0, sparksLifetime: 0,
        customRunModifiers: new Set(), activePacts: new Set(), map: { nodes: [], currentIdx: 'start' },
        techFragments: 0, corruptionLevel: 0, godMode: false, _pendingWallet: [],
        _challengeTwist: null, _archivistFacedThisRun: false, _activeSectorMech: null, _ascEffects: {},
        metaUpgrades: [], runStats: { turns: 5 },
        momentum: 0, _carriedUnusedDice: 0, _disabledMetaThisRun: new Set()
    });
    vi.spyOn(Game, 'hasMetaUpgrade').mockReturnValue(false);
    vi.spyOn(Game, 'renderRelics').mockImplementation(() => {});
    vi.spyOn(Game, 'updateHUD').mockImplementation(() => {});
    vi.spyOn(Game, 'shake').mockImplementation(() => {});
    vi.spyOn(Game, 'triggerSignatureVFX').mockImplementation(() => {});
    vi.spyOn(Game, 'changeState').mockImplementation(state => { Game.currentState = state; });
    vi.spyOn(ClassAbility, 'consumePreDamageBonus').mockReturnValue(0);
    vi.spyOn(ClassAbility, 'endCombat').mockImplementation(() => {});
    for (const name of ['playSound', 'startMusic', 'stopSectorAmbient', 'clearSectorMusic']) {
        vi.spyOn(AudioMgr, name).mockImplementation(() => {});
    }
    for (const name of ['createFloatingText', 'createShockwave', 'createExplosion', 'createSparks']) {
        vi.spyOn(ParticleSys, name).mockImplementation(() => {});
    }
    Game._loadIntelProfile();
    Game._applyCustomRunModifiers();
});

afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

function makePlayer(classId = 'tactician') {
    const player = new Player(PLAYER_CLASSES.find(c => c.id === classId));
    player.classId = classId;
    Game.player = player;
    Game.invalidateStackCache();
    return player;
}

describe('run modifier lifecycle', () => {
    it('removes all restrictions and bonuses when the next run has no modifiers', () => {
        const player = makePlayer();
        Game.customRunModifiers = new Set(['no_rest', 'no_reroll', 'glass_cannon', 'extra_reroll', 'daily_dupes']);
        Game._applyCustomRunModifiers();
        document.body.classList.add('custom-hide-intents');
        Game.customRunModifiers.clear();
        Game._applyCustomRunModifiers();
        expect(Game._customRunActive).toEqual([]);
        expect(Game._customDisableRest).toBe(false);
        expect(Game._customDisableReroll).toBe(false);
        expect(Game._customRelicPickDupe).toBe(false);
        expect(Game._customPayoutMult).toBe(1);
        expect(Game._customDmgOutMult).toBe(1);
        expect(Game._customDmgInMult).toBe(1);
        expect(player._customExtraRerolls).toBe(0);
        expect(document.body.classList.contains('custom-hide-intents')).toBe(false);
    });

    it('keeps Glassy fixed across five fights and preserves custom damage scaling', () => {
        makePlayer();
        Game.customRunModifiers = new Set(['glass_cannon']);
        Game._applyCustomRunModifiers();
        const glassy = Challenge.twists.find(t => t.id === 'glassy');
        for (let fight = 0; fight < 5; fight++) {
            Game._applyChallengeDamageMultipliers(glassy);
            expect(Game._customDmgOutMult).toBeCloseTo(1.5 * 1.15);
            expect(Game._customDmgInMult).toBeCloseTo(1.5 * 1.15);
        }
        Game._applyChallengeDamageMultipliers(null);
        expect(Game._customDmgOutMult).toBe(1.5);
        Game.customRunModifiers.clear();
        Game._applyCustomRunModifiers();
        Game._applyChallengeDamageMultipliers(null);
        expect(Game._customDmgInMult).toBe(1);
    });

    it('resumes custom rules without repeating starting health or relic grants', () => {
        const player = makePlayer();
        player.maxHp = 50;
        player.currentHp = 17;
        player.relics = [{ id: 'nano_shield' }];
        Game.customRunModifiers = new Set(['no_rest', 'extra_reroll', 'starter_kit', 'hard_heart']);
        Game.map = { currentIdx: 'start', nodes: [
            { id: 'start', type: 'start', status: 'completed', connections: [] }
        ] };
        Game.saveGame();
        const addRelic = vi.spyOn(Player.prototype, 'addRelic');
        vi.spyOn(Game, 'renderMap').mockImplementation(() => {});
        Game.loadGame();
        expect(Game.currentState).toBe(STATE.MAP);
        expect(Game._customDisableRest).toBe(true);
        expect(Game.player._customExtraRerolls).toBe(1);
        expect(Game._customPayoutMult).toBeCloseTo(0.8);
        expect(Game.player.currentHp).toBe(17);
        expect(Game.player.relics).toHaveLength(1);
        expect(addRelic).not.toHaveBeenCalled();
    });
});

describe('Annihilator signature piercing', () => {
    it('deals the same HP damage through different shield amounts without consuming shield', () => {
        const player = makePlayer('annihilator');
        const losses = [];
        for (const shield of [0, 100]) {
            const enemy = new Enemy({ name: 'PIERCE TEST', hp: 500, dmg: 5, sector: 1 }, 0);
            enemy.shield = shield;
            Game.enemy = enemy;
            Game._resolveSignature({ signatureTier: 1 }, enemy, player, 1.5, 1.3);
            losses.push(enemy.maxHp - enemy.currentHp);
            expect(enemy.shield).toBe(shield);
        }
        expect(losses[0]).toBeGreaterThan(0);
        expect(losses[1]).toBe(losses[0]);
    });
});

describe('final run routing', () => {
    it.each([
        { challenge: true, keyOwned: false, state: STATE.VICTORY, sector: 5, archive: false },
        { challenge: true, keyOwned: true, state: STATE.VICTORY, sector: 5, archive: false },
        { challenge: false, keyOwned: false, state: STATE.ENDING, sector: 5, archive: false },
        { challenge: false, keyOwned: true, state: STATE.MAP, sector: 6, archive: true },
        { challenge: false, keyOwned: false, ascension: 19, state: STATE.ENDING, sector: 5, archive: false },
        { challenge: false, keyOwned: false, ascension: 20, state: STATE.MAP, sector: 6, archive: true },
        { challenge: true, keyOwned: false, ascension: 20, state: STATE.VICTORY, sector: 5, archive: false }
    ])('routes challenge=$challenge, key=$keyOwned and ascension=$ascension to $state', async expected => {
        makePlayer();
        Game.enemy = new Enemy({ name: 'TESSERACT PRIME', hp: 500, dmg: 5, actionsPerTurn: 2 }, 0);
        Game.enemy.currentHp = 0;
        Game.sector = 5;
        Game.challengeMode = expected.challenge;
        Game.techFragments = 100;
        Game._challengeTwist = Challenge.twists[0];
        Game.hasMetaUpgrade.mockImplementation(id => id === 's_archivist_key' && expected.keyOwned);
        Challenge.markActive(expected.challenge);
        const complete = vi.spyOn(Challenge, 'markComplete');
        for (const name of ['_runBossDeathDissolve', 'sleep', 'triggerSystemCrash']) {
            vi.spyOn(Game, name).mockResolvedValue();
        }
        for (const name of ['triggerSlowMo', 'triggerScreenFlash', '_logRunHistory', 'grantSparks',
            '_checkHiddenLoreTriggers', '_checkTrophyChallenges', '_renderPactPills', 'playSectorIntro', 'saveGame', '_clearSave']) {
            vi.spyOn(Game, name).mockImplementation(() => {});
        }
        vi.spyOn(Ascension, 'getSelected').mockReturnValue(expected.ascension || 0);
        Game._ascEffects = Ascension.activeEffects(expected.ascension || 0);
        vi.spyOn(Ascension, 'onRunVictory').mockReturnValue(false);
        vi.spyOn(Achievements, 'unlock').mockImplementation(() => {});
        vi.spyOn(Achievements, 'isUnlocked').mockReturnValue(false);
        vi.spyOn(Diag, 'dump').mockImplementation(() => {});
        await Game.winCombat();
        expect(Game._saveProblem).toBeNull();
        expect(localStorage.getItem('mvm_encrypted')).toBe('3');
        expect(complete).toHaveBeenCalledTimes(expected.challenge ? 1 : 0);
        expect(Game.currentState).toBe(expected.state);
        expect(Game.archiveMode).toBe(expected.archive);
        expect(Game.sector).toBe(expected.sector);
        if (expected.archive) {
            expect(Game._archivistFacedThisRun).toBe(true);
            expect(Game.map.nodes.find(node => node.id === 'boss-x')).toMatchObject({ type: 'boss', nodeSector: 6 });
            expect(Game.techFragments).toBe(100);
        }
    });
});

describe('Endless Spire', () => {
    function stageFight(sector, type) {
        makePlayer();
        Game.sector = sector;
        Game._endlessActive = true;
        Game.currentState = STATE.MAP;
        Game.map = { currentIdx: 'fight', nodes: [{ id: 'fight', type, connections: [], status: 'available' }] };
        vi.spyOn(ClassBriefing, 'show').mockResolvedValue();
        vi.spyOn(Game, 'sleep').mockResolvedValue();
        vi.spyOn(Game, '_showBossIntro').mockImplementation(() => {});
        vi.spyOn(Game, '_showCombatBriefing').mockImplementation(() => {});
        vi.spyOn(Game, 'startTurn').mockResolvedValue();
        vi.spyOn(Game, 'renderMap').mockImplementation(() => {});
    }

    it.each([6, 7, 8, 9, 10, 11])('uses an authored roster and preserves the exact fight in Sector %i', async sector => {
        const type = sector % 2 ? 'elite' : 'combat';
        stageFight(sector, type);
        await Game.startCombat(type);
        const spire = getSpireSector(sector);
        const names = spire[type === 'elite' ? 'elite' : 'regular'];
        expect(names.every(name => ENEMIES.some(enemy => enemy.name === name))).toBe(true);
        expect(names).toContain(Game.enemy.name);
        expect(Game._activeSectorMech).toEqual(SPIRE_MODIFIERS[spire.modifier]);
        const checkpoint = JSON.parse(Game._readSaveRaw()).checkpoint;
        expect(checkpoint).toMatchObject({ enemyName: Game.enemy.name, spireModifier: spire.modifier });
        const start = vi.spyOn(Game, 'startCombat');
        expect(Game.loadGame()).toBe(true);
        await start.mock.results.at(-1).value;
        expect(Game.enemy.name).toBe(checkpoint.enemyName);
        expect(Game._campaignCheckpoint).toEqual(checkpoint);
        expect(Game._activeSectorMech).toEqual(SPIRE_MODIFIERS[checkpoint.spireModifier]);
    });

    it.each([6, 7, 8, 9, 10])('uses the intended Spire boss at Sector %i', async sector => {
        stageFight(sector, 'boss');
        await Game.startCombat('boss');
        const spire = getSpireSector(sector);
        expect(Game.enemy.name).toBe(BOSS_DATA[spire.boss].name);
        expect(Game.enemy.bossData.spireBossVisualSector).toBe(spire.boss);
        expect(Game._activeSectorMech).toBeNull();
    });

    it('keeps the Archive boss in Sector X and continues into the first Spire sector', async () => {
        stageFight(6, 'boss');
        Game.archiveMode = true;
        Game._endlessActive = false;
        await Game.startCombat('boss');
        expect(Game.enemy.name).toBe('THE ARCHIVIST');
        Game.archiveMode = false;
        vi.spyOn(Game, 'playSectorIntro').mockImplementation(() => {});
        expect(Game._enterEndlessSector()).toBe(true);
        expect(Game.sector).toBe(6);
        expect(Game.map.nodes.some(node => node.id === 'boss-x')).toBe(false);
        expect(localStorage.getItem('mvm_endless_best')).toBe('6');
    });

    it('saves a Spire boss receipt and advances only once after the game is reopened', async () => {
        stageFight(10, 'boss');
        await Game.startCombat('boss');
        Game._rewardContext = { encounterType: 'boss', killName: Game.enemy.name };
        Game.generateRewards({ prepareOnly: true });
        const receipt = structuredClone(Game.pendingReward);
        expect(receipt).toMatchObject({ encounterType: 'boss', payoutState: 'settled', status: 'offered' });
        expect(Game.saveGame()).toBe(true);
        expect(Game.loadGame()).toBe(true);
        expect(Game.pendingReward).toEqual(receipt);
        expect(Game.currentState).toBe(STATE.REWARD);
        vi.spyOn(Game, 'playSectorIntro').mockImplementation(() => {});
        Game.pendingReward.status = 'committed';
        expect(Game._finishPendingReward()).toBe(true);
        expect(Game.sector).toBe(11);
        expect(localStorage.getItem('mvm_endless_best')).toBe('11');
        expect(Game.loadGame()).toBe(true);
        expect(Game.sector).toBe(11);
        expect(Game.pendingReward).toBeNull();
        expect(Game._finishPendingReward()).toBe(false);
    });

    it('applies the guard cadence and the announced reinforcement', () => {
        const player = makePlayer();
        Game._activeSectorMech = SPIRE_MODIFIERS.guard;
        const enemy = Game.enemy = new Enemy({ name: 'Guard test', hp: 100, dmg: 7 }, 1);
        Game._applySpireTurnModifier(enemy, 1);
        expect(enemy.shield).toBe(8);
        Game._applySpireTurnModifier(enemy, 4);
        expect(enemy.shield).toBe(8);
        enemy.shield = 0;
        Game._applySpireTurnModifier(enemy, 5);
        expect(enemy.shield).toBe(0);
        Game._applySpireTurnModifier(enemy, 7);
        expect(enemy.shield).toBe(8);
        Game._activeSectorMech = SPIRE_MODIFIERS.reinforcement;
        Game._applySpireTurnModifier(enemy, 2);
        expect(enemy.minions).toHaveLength(0);
        Game._applySpireTurnModifier(enemy, 3);
        Game._applySpireTurnModifier(enemy, 4);
        expect(enemy.minions).toHaveLength(1);
        expect(enemy.minions[0]).toMatchObject({ currentHp: 18, dmg: 6 });
        expect(player.currentHp).toBe(player.maxHp);
    });
});
