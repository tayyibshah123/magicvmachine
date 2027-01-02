import { rankName, describeModule, canOffer, phalanxCount } from './module-ranks.js';
import { UPGRADES_POOL } from '../constants.js';
import { getRewardTier, isRegularModuleEligible } from './reward-rarity.js';

export const EXCHANGE_COUNT = 3;
export const EXCHANGE_RECIPES = Object.freeze({ common: 'epic', rare: 'legendary' });
const modules = new Map(UPGRADES_POOL.map(item => [item.id, item]));

export function getExchangeModule(id) { return modules.get(id); }

// Acquisition-only effects cannot be unwound just by changing the inventory.
function isPassiveModule(item) {
    return !!item && !item.instant && item.id !== 'gamblers_chip';
}

export function getExchangeSources(sourceTier, relics) {
    return relics.flatMap((relic, index) => {
        const item = modules.get(relic.id);
        const ranked = relic.rank != null;
        if (!isPassiveModule(item) || relic.fused || rankName(relic) !== sourceTier
            || (ranked && ['ghost_cache','emergency_kit'].includes(item.id))) return [];
        return [{item:ranked ? {...item, desc:describeModule(relic)} : item,index}];
    });
}

export function getExchangeDestinations(sourceTier, classId, relics, offerIds = null, manaCap, game) {
    if (!Object.hasOwn(EXCHANGE_RECIPES, sourceTier)) return [];
    const targetTier = EXCHANGE_RECIPES[sourceTier];
    const pool = offerIds ? offerIds.map(id => modules.get(id)) : UPGRADES_POOL;
    return pool.filter(item => isPassiveModule(item) && getRewardTier(item) === targetTier
        && isRegularModuleEligible(item, classId, relics, manaCap) && (!game || canOffer(game,item)))
        .map(item=>game?.player.moduleProgress ? {...item, rank:0, desc:describeModule(item)} : item);
}

export function selectExchangeOffer(sourceTier, classId, relics, random, manaCap, game) {
    const pool = getExchangeDestinations(sourceTier, classId, relics, null, manaCap, game);
    const choices = [];
    while (pool.length && choices.length < 2) {
        const index = Math.floor(random() * pool.length);
        choices.push(pool.splice(index, 1)[0].id);
    }
    return choices;
}

export function planModuleExchange(offer, sourceTier, selected, targetId, classId, relics, manaCap, game) {
    if (!Object.hasOwn(EXCHANGE_RECIPES, sourceTier) || !Array.isArray(offer?.[sourceTier])
        || offer.used || !Array.isArray(selected) || selected.length !== EXCHANGE_COUNT) return null;
    const sources = new Set(selected);
    const eligible = new Set(getExchangeSources(sourceTier, relics).map(entry => entry.index));
    if (sources.size !== EXCHANGE_COUNT || selected.some(index => !eligible.has(index))) return null;
    const module = getExchangeDestinations(sourceTier, classId, relics, offer[sourceTier], manaCap,game).find(item => item.id === targetId);
    if (!module) return null;
    const remaining = relics.filter((_, index) => !sources.has(index));
    const result = [...remaining, { ...module }];
    const has = id => result.some(item=>item.id===id);
    if (has('reflection_glass') && !has('hologram')) return null;
    if (game?.player.moduleProgress && has('phalanx_drive') &&
        !phalanxCount({moduleProgress:game.player.moduleProgress, relics:result})) return null;
    return { module, relics:result };
}

export function validShopExchange(value) {
    if (value === null) return true;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    if (Object.keys(value).some(key => key !== 'used' && !Object.hasOwn(EXCHANGE_RECIPES, key))) return false;
    // Keep an old checkpoint readable if an installed module changes tier later.
    // The current tier is checked again when the player opens or confirms it.
    const lists = Object.keys(EXCHANGE_RECIPES).filter(tier => Object.hasOwn(value, tier)).map(tier => value[tier]);
    if (!lists.length || lists.some(ids => !Array.isArray(ids) || !ids.length || ids.length > 2
        || new Set(ids).size !== ids.length || ids.some(id => !isPassiveModule(modules.get(id))))) return false;
    return value.used === null || lists.some(ids => ids.includes(value.used));
}
