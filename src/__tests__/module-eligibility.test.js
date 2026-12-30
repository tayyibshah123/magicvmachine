import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { createCombatPlayer, setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';
import { UPGRADES_POOL, CORRUPTED_RELICS, MODULE_FUSIONS, PLAYER_CLASSES, SYNERGIES, EVENTS_DB,
    DICE_TYPES, DICE_UPGRADES } from '../constants.js';
import { eligibleCorruptedModules, isRegularModuleEligible, getRegularModuleCap } from '../services/reward-rarity.js';
import { getExchangeSources, getExchangeDestinations, planModuleExchange } from '../services/module-exchange.js';

const catalog = [...UPGRADES_POOL, ...CORRUPTED_RELICS, ...MODULE_FUSIONS];
const byId = id => catalog.find(item => item.id === id);
// Include every possible pair, even when a third module is a prerequisite.
const prerequisites = item => item.id === 'reflection_glass' ? [byId('hologram')] : [];
const passives = id => UPGRADES_POOL.filter(item => !item.instant && isRegularModuleEligible(item, id, prerequisites(item)));
const own = relics => {
    Game.player.relics = relics;
    Game.invalidateStackCache();
};

beforeEach(() => {
    setupCombatFixture({ profiles: ['cosmetics', 'ui'], game: {
        sector: 2, map: { currentIdx: 'fight', nodes: [{ id: 'fight', type: 'combat', status: 'available' }] }
    } });
});
afterEach(teardownCombatFixture);

it('checks eligibility, stacks, previews and upgrade pools for all class-legal passive pairs', () => {
    let probes = 0;
    const distinct = new Set();
    const recipes = new Set();
    for (const { id, classDice } of PLAYER_CLASSES) {
        createCombatPlayer(id);
        const modules = passives(id);
        for (const [i, first] of modules.entries()) {
            const cap = getRegularModuleCap(first.id);
            if (cap) expect(isRegularModuleEligible(first, id, Array(cap).fill(first))).toBe(false);
            expect(isRegularModuleEligible(first, id, [{ ...first, fused: true }])).toBe(false);
            if (isRegularModuleEligible(first, id, [first, ...prerequisites(first)])) {
                own([first, first]);
                expect(Game.stackCount(first.id)).toBe(2);
                if (Game._fuseableRelicIds.has(first.id)) recipes.add(first.id);
            }
            for (const second of modules.slice(i + 1)) {
                const pair = first.id + '+' + second.id;
                own([first, second]);
                const power = Game.calculateCardDamage(10, classDice.attack, Game.enemy, { peek: true });
                if (!isRegularModuleEligible(second, id, [first, ...prerequisites(second)]) || !isRegularModuleEligible(first, id, [second, ...prerequisites(first)])
                    || Game.stackCount(first.id) !== 1 || Game.stackCount(second.id) !== 1
                    || !Number.isFinite(power) || power < 0
                    || !Game.getRelicDescription(first, 1) || !Game.getRelicDescription(second, 1)
                    || Game._availableDiceUpgrades().length !== Game._getAvailableDiceTypes().length) {
                    throw Error('Invalid passive pair for ' + id + ' with ' + pair);
                }
                probes++;
                distinct.add(pair);
            }
        }
    }
    expect([probes, distinct.size]).toEqual([9465, 2415]);
    // Void Siphon is the only Corrupted same-copy recipe.
    expect(new Set([...recipes, 'c_void_siphon'])).toEqual(Game._fuseableRelicIds);
});

it('offers upgrades only for unlocked dice in each of the 48 class and unlock combinations', () => {
    const unlocks = ['voodoo_doll', 'overcharge_chip', 'reckless_drive'].map(byId);
    for (const { id } of PLAYER_CLASSES) {
        const player = createCombatPlayer(id);
        for (let mask = 0; mask < 8; mask++) {
            own(unlocks.filter((_, index) => mask & (1 << index)));
            const available = Game._getAvailableDiceTypes().sort();
            expect(Game._availableDiceUpgrades().sort()).toEqual(available);
            player.diceUpgrades = available;
            expect(Game._availableDiceUpgrades()).toEqual([]);
            player.diceUpgrades = [];
        }
    }
});

it('previews every legal passive and die upgrade together without spending a charge or changing the hand', () => {
    const covered = new Set();
    for (const { id } of PLAYER_CLASSES) {
        const player = createCombatPlayer(id);
        const base = [...passives(id), ...CORRUPTED_RELICS];
        const available = new Set(base.map(item => item.id));
        const fusions = MODULE_FUSIONS.filter(item => item.ids.every(key => available.has(key)));
        for (const module of [...base, ...fusions]) {
            own([{ ...module }]);
            const before = JSON.stringify([player.relics, player.currentHp, player.mana, Game.enemy.currentHp]);
            const upgrades = Game._availableDiceUpgrades();
            for (const type of upgrades) {
                player.diceUpgrades = [type];
                const preview = () => Game._dieCombatDescription({ type }, DICE_TYPES[type], DICE_UPGRADES[type], Game.enemy);
                const text = preview();
                if (!text || /NaN|undefined|Infinity/.test(text) || text !== preview()
                    || Game._availableDiceUpgrades().includes(type)) {
                    throw Error('Unstable upgrade preview for ' + id + ' / ' + module.id + ' / ' + type + ': ' + text);
                }
                covered.add(type);
                player.diceUpgrades = [];
            }
            expect(JSON.stringify([player.relics, player.currentHp, player.mana, Game.enemy.currentHp])).toBe(before);
        }
    }
    expect(covered).toEqual(new Set(Object.keys(DICE_UPGRADES)));
});

it('makes every named fusion and synergy reachable and pays each synergy once', () => {
    const granted = new Set();
    let synergyCount = 0;
    let fusionCount = 0;
    for (const { id } of PLAYER_CLASSES) {
        createCombatPlayer(id);
        const possible = new Set([...passives(id), ...CORRUPTED_RELICS].map(item => item.id));
        const available = item => item.ids.every(key => possible.has(key));
        for (const synergy of SYNERGIES.filter(available)) {
            const items = synergy.ids.map(byId);
            own(items);
            Game.synergiesTriggered = new Set();
            Game.firstSynergyAwardedRun = false;
            Game.runStats = { synergies: [] };
            Game.techFragments = 0;
            Game.checkSynergies(items.at(-1), () => {});
            Game.checkSynergies(items.at(-1), () => {});
            expect(Game.techFragments).toBe(30);
            expect(Game.runStats.synergies).toEqual([synergy.name]);
            granted.add(synergy.id);
            synergyCount++;
        }
        for (const fusion of MODULE_FUSIONS.filter(available)) {
            own(fusion.ids.map(byId));
            Game.pendingReward = null;
            Game.firedFusions = new Set();
            expect(Game.generateRewards({ prepareOnly: true }).at(-1).id).toBe(fusion.id);
            granted.add(fusion.id);
            fusionCount++;
        }
    }
    expect(granted).toEqual(new Set([...SYNERGIES, ...MODULE_FUSIONS].map(item => item.id)));
    expect([synergyCount, fusionCount]).toEqual([50, 67]);
});

it('resolves all legal three-module trades including repeated inputs and class-specific outputs', () => {
    const totals = { common: 0, rare: 0 };
    for (const { id } of PLAYER_CLASSES) {
        for (const tier of Object.keys(totals)) {
            // The catalogue is not a single inventory. Hologram can be
            // traded when the player has not installed Reflection Glass.
            const sources = passives(id).filter(item => getExchangeSources(tier, [item]).length);
            const targets = getExchangeDestinations(tier, id, []);
            // Nondecreasing indices visit each unordered triple, including duplicates, once.
            for (let i = 0; i < sources.length; i++) {
                for (let j = i; j < sources.length; j++) {
                    for (let k = j; k < sources.length; k++) {
                        const items = [sources[i], sources[j], sources[k]];
                        if (!items.every((item, n) => isRegularModuleEligible(item, id, [...items.slice(0, n), ...prerequisites(item)]))) continue;
                        for (const target of targets) {
                            const offer = { [tier]: [target.id], used: null };
                            const plan = planModuleExchange(offer, tier, [0, 1, 2], target.id, id, items);
                            if (plan?.relics?.length !== 1 || plan.relics[0].id !== target.id || plan.module.id !== target.id) {
                                throw Error('Failed ' + id + ' trade ' + items.map(x => x.id).join('+') + ' for ' + target.id);
                            }
                            totals[tier]++;
                        }
                    }
                }
            }
        }
    }
    expect(totals).toEqual({ common: 33800, rare: 43475 });
});

it('preserves installed modules and purchased die upgrades when trading their last prerequisite', () => {
    const offer = { rare: ['second_life'], used: null };
    for (const [key, dependent, upgrade] of [['hologram', 'reflection_glass'], ['reckless_drive', null, 'RECKLESS_CHARGE']]) {
        const items = [key, 'crit_lens', 'stim_pack'].map(byId);
        const plan = (selected, upgrades) => planModuleExchange(offer, 'rare', selected, 'second_life', 'tactician', items, 8, upgrades);
        expect(plan([0, 1, 2], [])?.module.id).toBe('second_life');
        if (dependent) items.push(byId(dependent));
        const upgrades = upgrade ? [upgrade] : [];
        expect(getExchangeSources('rare', items, upgrades).map(row => row.index)).toEqual([1, 2]);
        expect(plan([0, 1, 2], upgrades)).toBeNull();
        items.push(byId(key));
        const spare = items.length - 1;
        expect(getExchangeSources('rare', items, upgrades).map(row => row.index)).toEqual([1, 2, spare]);
        expect(plan([1, 2, spare], upgrades)?.relics.filter(item => item.id === key)).toHaveLength(1);
    }
});

it('checks skill capacity and discounts before offering a Voodoo die', () => {
    for (const id of ['tactician', 'sentinel', 'summoner', 'annihilator', 'bloodstalker']) {
        expect(isRegularModuleEligible('voodoo_doll', id, [], 8)).toBe(false);
        expect(isRegularModuleEligible('voodoo_doll', id, [], 9)).toBe(true);
        for (const key of ['hex_fragment', 'echo_chamber', 'c_paradox'])
            expect(isRegularModuleEligible('voodoo_doll', id, [byId(key)], 8)).toBe(true);
    }
});

it('handles every Corrupt Gift event result for each class at zero corruption', () => {
    const gift = EVENTS_DB.find(event => event.title === 'CORRUPT GIFT');
    const random = vi.spyOn(Math, 'random');
    for (const { id } of PLAYER_CLASSES) {
        const player = createCombatPlayer(id);
        for (const [index, item] of CORRUPTED_RELICS.entries()) {
            own([]);
            random.mockReturnValue((index + 0.5) / CORRUPTED_RELICS.length);
            gift.options[0].effect(Game);
            expect(player.relics[0].id).toBe(item.id);
        }
    }
});

it('excludes other classes and reroll-only offers from incompatible players and unassigned starters', () => {
    for (const { id } of PLAYER_CLASSES) {
        for (const item of UPGRADES_POOL) {
            if (item.id === 'reflection_glass') {
                expect(isRegularModuleEligible(item, id)).toBe(false);
                expect(isRegularModuleEligible(item)).toBe(false);
                expect(isRegularModuleEligible(item, id, [byId('hologram')])).toBe(true);
                continue;
            }
            const restricted = item.rarity === 'story' || (!!item.classLocked && item.classLocked !== id);
            const reroll = ['reroll_chip', 'gamblers_chip'].includes(item.id);
            expect(isRegularModuleEligible(item, id)).toBe(!restricted && !(id === 'annihilator' && reroll));
            expect(isRegularModuleEligible(item)).toBe(item.rarity !== 'story' && !item.classLocked && !reroll);
        }
    }
});

it('limits duplicate Corrupted rewards to effects with a real additional benefit, respecting fused copies and level', () => {
    expect(eligibleCorruptedModules([], 0)).toEqual([]);
    const installed = CORRUPTED_RELICS.map(item => ({ ...item }));
    const ids = level => eligibleCorruptedModules(installed, level).map(item => item.id).sort();
    expect(ids(1)).toEqual(['c_unstable_core', 'c_void_siphon']);
    expect(ids(3)).toEqual(['c_overclock', 'c_unstable_core', 'c_void_siphon']);
    installed.find(item => item.id === 'c_void_siphon').fused = true;
    expect(ids(5)).toEqual(['c_overclock', 'c_unstable_core']);
    own(installed);
    vi.spyOn(Game, '_getRunCorruption').mockReturnValue(5);
    vi.spyOn(Math, 'random').mockReturnValue(0.9999);
    Game.generateRewards({ prepareOnly: true });
    const options = Game.pendingReward.options;
    expect(options.filter(id => id.startsWith('c_')).sort()).toEqual(['c_overclock', 'c_unstable_core']);
});

it.each([
    ['CORRUPT GIFT', 0, 40],
    ['BLOOD ARCHIVE', 1, 0],
    ['HEX-BREACHED SHRINE', 0, 0]
])('%s respects installed and fused Corrupted modules, charging no HP for an empty pool', (name, choice, fallback) => {
    const effect = EVENTS_DB.find(event => event.title === name).options[choice].effect;
    const player = createCombatPlayer('bloodstalker');
    const catalog = CORRUPTED_RELICS.map(item => ({ ...item, fused: true }));
    own(catalog.filter(item => item.id !== 'c_oracle'));
    effect(Game);
    expect(player.relics.filter(item => item.id === 'c_oracle')).toHaveLength(1);
    own(catalog);
    const hp = player.currentHp;
    const fragments = Game.techFragments;
    effect(Game);
    expect([player.currentHp, Game.techFragments - fragments, player.relics.length]).toEqual([hp, fallback, 16]);
});
