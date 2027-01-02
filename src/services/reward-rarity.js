import { CORRUPTED_RELICS, DICE_UPGRADES, DICE_TYPES, MODULE_FUSIONS, UPGRADES_POOL } from '../constants.js';

import { Progress } from './class-progress.js';
export const REWARD_TIERS = Object.freeze({
    common:    { label: 'Common', icon: '◆', className: 'rarity-common', border: '' },
    rare:      { label: 'Rare', icon: '★', className: 'rarity-gold', border: 'gold-border' },
    epic:      { label: 'Epic', icon: '✦', className: 'rarity-red', border: 'red-border' },
    legendary: { label: 'Legendary', icon: '✧', className: 'rarity-legendary', border: 'legendary-border' },
    corrupted: { label: 'Corrupted', icon: '☣', className: 'rarity-corrupted', border: 'red-border' },
    fusion:    { label: 'Fusion', icon: '⟁', className: 'rarity-fusion', border: 'fusion-border' },
    story:     { label: 'Story', icon: '◇', className: 'rarity-story', border: '' }
});

const regularModules = new Map(UPGRADES_POOL.map(item => [item.id, item]));
const corruptedIds = new Set(CORRUPTED_RELICS.map(item => item.id));
// These pay another Base Mana bonus on pickup or after each combat.
// Other Corrupted effects check only whether the module is installed.
const stackableCorrupted = new Set(['c_unstable_core', 'c_overclock', 'c_void_siphon']);
const fusionIds = new Set(MODULE_FUSIONS.map(item => item.id));
const stackCaps = new Map(Object.entries({
    minion_core: 2, titan_module: 3, relentless: 3, crit_lens: 5, gamblers_chip: 3, hologram: 1, firewall: 3,
    second_life: 1, manifestor: 1, voodoo_doll: 1, overcharge_chip: 1, reckless_drive: 1, iron_lung: 1,
    dawn_protocol: 1, dusk_protocol: 1, echo_chamber: 1, dice_cache: 1, volt_primer: 1, salvage_protocol: 1,
    echo_round: 1, last_stand: 1, ghost_cache: 1, spark_battery: 1, static_field: 1, pressure_valve: 1,
    recycle_bin: 1, iron_vault: 1, glass_lens: 1
}));
const noRerollModules = new Set(['reroll_chip', 'gamblers_chip']);
const shopAliases = { hp_up: 'hull_plating', mana_up: 'mana_battery' };

export function getRewardTier(item) {
    const key = typeof item === 'string' ? item : item?.id || item?.key;
    const id = Object.hasOwn(shopAliases, key) ? shopAliases[key] : key;
    if (fusionIds.has(id) || item?._isFusion) return 'fusion';
    if (corruptedIds.has(id)) return 'corrupted';
    const tier = (regularModules.get(id) || DICE_UPGRADES[id] || item)?.rarity;
    if (tier === 'gold') return 'rare';
    if (tier === 'red') return 'epic';
    return Object.hasOwn(REWARD_TIERS, tier) ? tier : 'common';
}

export function isRegularModuleEligible(item, classId, relics = [], manaCap = Infinity) {
    const module = regularModules.get(typeof item === 'string' ? item : item?.id);
    if (!module || !Progress.module(module.id) || module.rarity === 'story' || (module.classLocked && module.classLocked !== classId)
        || ((!classId || classId === 'annihilator') && noRerollModules.has(module.id))) return false;
    if (module.id === 'reflection_glass' && !relics.some(r => r?.id === 'hologram')) return false;
    if (module.id === 'voodoo_doll' && manaCap < DICE_TYPES.VOODOO.cost
        && !relics.some(r => ['echo_chamber', 'c_paradox'].includes(r?.id))
        && manaCap + relics.reduce((sum,r) => sum + (r?.id === 'hex_fragment' ? 1 + (r.rank || 0) : 0),0) < DICE_TYPES.VOODOO.cost) return false;
    const copies = relics.filter(relic => relic?.id === module.id);
    return !copies.some(relic => relic.fused) && copies.length < (stackCaps.get(module.id) ?? Infinity);
}

export function getRegularModuleCap(id) {
    return stackCaps.get(id);
}

// Special events can grant Corrupted modules even in an uncorrupted run.
// Ordinary combat rewards pass their run's corruption level explicitly.
export function eligibleCorruptedModules(relics, corruption = Infinity) {
    if (corruption <= 0) return [];
    return CORRUPTED_RELICS.filter(item => Progress.module(item.id) && corruption >= (item.minAscension || 0)
        && !relics.some(copy => copy.id === item.id && (copy.fused || !stackableCorrupted.has(item.id))));
}

export function rewardTierBadge(tier) {
    const { label, icon, className } = REWARD_TIERS[tier] || REWARD_TIERS.common;
    return '<span class="reward-rarity ' + className + '"><span aria-hidden="true">' + icon + '</span> ' + label + '</span>';
}

const tierWeights = {
    combat: { common: 65, rare: 25, epic: 9, legendary: 1 },
    elite:  { common: 42, rare: 36, epic: 19, legendary: 3 },
    boss:   { common: 20, rare: 42, epic: 31, legendary: 7 }
};

export function pickRankedRewards(pool, count, context, random) {
    const weights = tierWeights[context] || tierWeights.combat;
    const buckets = Object.fromEntries([...Object.keys(weights), 'corrupted'].map(tier => [tier, []]));
    for (const item of pool) buckets[getRewardTier(item)]?.push(item);

    const picks = [];
    while (picks.length < count) {
        const tiers = Object.keys(buckets).filter(tier => buckets[tier].length);
        const total = tiers.reduce((sum, tier) => sum + (weights[tier] ?? 16), 0);
        if (!total) break;
        let roll = random() * total;
        const tier = tiers.find(tier => (roll -= weights[tier] ?? 16) < 0);
        const items = buckets[tier];
        picks.push(items.splice(Math.floor(random() * items.length), 1)[0]);
    }
    return picks;
}
