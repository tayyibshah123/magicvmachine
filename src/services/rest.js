import { DICE_TYPES, DICE_UPGRADES, FORGE_BONUS, UPGRADES_POOL } from '../constants.js';
import { gameplayRandom } from './gauntlet-preset.js';
import { canOffer, step, describeModule, rankName } from './module-ranks.js';
import { Progress } from './class-progress.js';
import { recovery } from '../ui/station.js';
import { isRegularModuleEligible, pickRankedRewards } from './reward-rarity.js';

export const REST_NAMES = Object.freeze({
    market: 'Night Market', split: 'Power Split', shrine: 'Moon Shrine', forge: 'Die Forge'
});

// Symmetric transition weights. The row sums give the desired long-run
// proportions (40/25/20/15) without rolling the same stop twice in a row.
const transitions = {
    start:  { market: 40, split: 25, shrine: 20, forge: 15 },
    market: { split: 20, shrine: 12, forge: 8 },
    split:  { market: 20, shrine: 3, forge: 2 },
    shrine: { market: 12, split: 3, forge: 5 },
    forge:  { market: 8, split: 2, shrine: 5 }
};

export function assignRestStops(map, previous, random = gameplayRandom) {
    if (!map?.nodes) return;
    for (const node of map.nodes) {
        if (node.type !== 'rest') continue;
        if (!Object.hasOwn(REST_NAMES, node.restKind)) {
            const weights = Object.hasOwn(REST_NAMES, previous) ? transitions[previous] : transitions.start;
            let roll = random() * Object.values(weights).reduce((a, b) => a + b, 0);
            node.restKind = Object.keys(weights).find(key => (roll -= weights[key]) < 0);
        }
        previous = node.restKind;
    }
}

const modules = new Map(UPGRADES_POOL.filter(item => !item.instant && item.rarity !== 'story')
    .map(item => [item.id, item]));

export function validRestSave(save) {
    const stock = save.checkpoint?.market;
    const known = key => typeof key === 'string' && Object.hasOwn(REST_NAMES, key);
    if ((save.repairKit != null && typeof save.repairKit !== 'boolean')
        || (save.forgeBoost != null && (typeof save.forgeBoost !== 'string' || !Object.hasOwn(FORGE_BONUS, save.forgeBoost)))
        || (save.lastRest != null && !known(save.lastRest))
        || save.map.nodes.some(node => node.restKind != null && !known(node.restKind))) return false;
    if (stock === undefined) return true;
    return save.checkpoint.type === 'rest' && !save.checkpoint.restOfferIds
        && save.map.nodes.some(n => n.id === save.currentIdx && n.type === 'rest' && n.restKind === 'market')
        && Array.isArray(stock) && stock.length <= 2 && new Set(stock).size === stock.length
        && stock.every(id => typeof id === 'string' && (modules.has(id) || Object.hasOwn(DICE_UPGRADES, id)));
}

function eligibleModules(game) {
    const { classId, relics } = game.player;
    const cap = game._manaCap();
    return [...modules.values()].filter(item => canOffer(game,item,true)
        && (step(game.player,item.id)>=0 || isRegularModuleEligible(item, classId, relics, cap)));
}

export function rollMarket(game, random = gameplayRandom) {
    const dice = game._availableDiceUpgrades().map(key => ({ key }));
    const pool = eligibleModules(game);
    const pick = list => pickRankedRewards(list, 1, 'combat', random)[0];
    // Normally one die and one module. Fill both places from the remaining
    // category when progression or ownership has exhausted the other one.
    const offers = dice.length && pool.length ? [pick(dice), pick(pool)]
        : pickRankedRewards([...dice, ...pool], 2, 'combat', random);
    return offers.map(item => item.key || item.id);
}

export function marketOffer(game, id) {
    if (Object.hasOwn(DICE_UPGRADES, id) && game._availableDiceUpgrades().includes(id)) {
        const up = DICE_UPGRADES[id];
        return { id, die: true, name: up.name, icon: up.icon || DICE_TYPES[id].icon,
            short: up.gain || up.desc, detail: DICE_TYPES[id].name + ' becomes ' + up.name + '. ' + up.desc };
    }
    const item = modules.get(id);
    if (!item || !eligibleModules(game).includes(item)) return null;
    const rank = step(game.player,id)+1;
    if (rank>0) {
        const detail = describeModule(item,rank-1) + ' → ' + describeModule(item,rank);
        return { id,item,name:item.name+' ↑ '+rankName(item,rank), short:describeModule(item,rank),detail,
            cost:game._ascEffects?.relicHpCost || 0, perk:id==='nano_shield' && rank===3, promotion:true };
    }
    const copies = game.player.relics.filter(r => r.id === id).length;
    const detail = game.getRelicDescription(item, copies + 1) || item.desc;
    const cost = (game._ascEffects?.relicHpCost || 0) + (game._customRelicPickDmg || 0);
    return { id, item, name: item.name, short: !game.player.moduleProgress && detail.length > 79 ? (item.desc || detail) : detail,
        detail, cost };
}

export function forgeOptions(game) {
    const cls = game.player.classId;
    return Object.keys(FORGE_BONUS).filter(slot => {
        if (slot === 'defend' && game.player.hasRelic('c_void_shell')) return false;
        return Object.values(DICE_TYPES).some(d => d.classId === cls && d.slot === slot && Progress.die(d));
    });
}

export function repairOffer(game, amount = Math.floor(game.player.maxHp / 2)) {
    const { before, after, text } = recovery(game.player, null, amount);
    const constrict = game.player.hasEffect?.('constrict');
    const excess = before + Math.floor(amount * (constrict ? constrict.val : 1)) - game.player.maxHp;
    return { amount, before, after, text, gain: after - before,
        risk: !!(game._ascEffects?.overhealBecomesDot && excess > 0 && after > before) };
}

export function splitChoices(game) {
    const repairs = [20, 10, 0].map(amount => repairOffer(game, amount));
    return repairs.map((heal, i) => ({
        ...heal, fragments: i * 20,
        // The next position pays more Fragments. Never spend a second
        // charge when the first one already fills the health bar.
        available: i === 2 || heal.gain > Math.max(0, repairs[i + 1].gain)
    }));
}

export function forgeRepair(game) {
    const { currentHp, maxHp } = game.player;
    const amount = currentHp <= maxHp * 0.3 ? Math.max(5, Math.floor(maxHp / 2)) : 5;
    const heal = repairOffer(game, amount);
    return heal.gain > 0 ? heal : repairOffer(game, 0);
}
