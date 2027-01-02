import { DICE_TYPES, UPGRADES_POOL, CORRUPTED_RELICS, MODULE_FUSIONS, SYNERGIES } from '../constants.js';
import { getRewardTier, isRegularModuleEligible, eligibleCorruptedModules, pickRankedRewards } from './reward-rarity.js';
import { Progress } from './class-progress.js';

// A rank is relative to the first obtainable tier. Text is shared by all acquisition routes.
export const RANKS = Object.freeze({
    nano_shield: ["Start each fight with 5 Shield.","Start each fight with 8 Shield.","Start each fight with 12 Shield.","Start with 12 Shield. Choose 5 Shield or 8 damage to the attacker on the first break each fight."],
    mana_syphon: ["Gain 1 Mana each turn.","Gain 1 Mana each turn and 2 more on turn 1."],
    repair: ["Heal 40% of max HP, rounded down. Heal at least 12 HP, up to your missing HP."],
    titan_module: ["Dice deal 25% more damage.","Dice deal 35% more damage. The first damaging die each fight ignores all Shield."],
    hull_plating: ["Gain 10 HP and 10 max HP now."],
    minion_core: ["Start with 1 extra ally with 5 Shield. Share if full. Later die summons gain 5 Shield.","Start with 2 extra allies with 5 Shield each. Share if full. Later die summons gain 5 Shield."],
    spike_armor: ["Return 30% of HP lost to the attacker, at least 1 damage.","Return 40% of HP lost to the attacker, at least 1 damage.","Return 50% of HP lost to the attacker, at least 1 damage. Half also hits another foe."],
    crit_lens: ["Each Attack die has a 15% chance to deal double damage.","Each Attack die has a 22% chance to deal double damage.","Attack dice have a 30% chance to deal double damage. After 4 failed rolls, the next succeeds."],
    loot_bot: ["Win 20% more Fragments from combat.","Win 30% more Fragments from combat.","Win 40% more Fragments from combat.","Win 50% more combat Fragments. Save 10 on the first shop promotion each sector."],
    stim_pack: ["Heal 5 HP after each win.","Heal 7 HP after each win.","Heal 8 HP after each win. Up to 5 excess HP become Shield next fight."],
    reroll_chip: ["Gain 1 extra reroll each turn.","Gain 1 extra reroll each turn. Carry 1 unused reroll into the next turn."],
    mana_battery: ["Gain 1 Base Mana now."],
    shield_gen: ["Gain 5 Shield each turn.","Gain 7 Shield each turn and 3 more on turn 1."],
    wisp_hp: ["Summon allies with 5 extra HP.","Summon allies with 7 extra HP.","Summon allies with 9 extra HP.","Summon allies with 10 extra HP and 3 Shield."],
    second_life: ["Revive once per run at half max HP."],
    voodoo_doll: ["Voodoo Hex costs 9 Mana. Deal 150 base damage after 3 turns. Recast to trigger it now.","Voodoo Hex costs 9 Mana. Deal 150 base damage after 2 turns. Recast to trigger it now."],
    overcharge_chip: ["Unlock Overcharge for 1 Mana. Target takes 50% more damage for 3 turns. Recast to refresh."],
    manifestor: ["Choose from 4 rewards after combat.","Choose from 4 rewards after combat. Replace 1 new card free each sector."],
    brutalize: ["Kill an enemy minion to deal 20 damage to all other foes. Explosions cannot chain.","Enemy minion kills grant 4 Shield and deal 25 to all other foes. No chain explosions."],
    relentless: ["Your third Attack die each turn deals triple damage."],
    reckless_drive: ["Spend 2 Mana to double your next damaging die. Take triple damage until next turn.","Spend 2 Mana to double your next damaging die. Take double damage until next turn.","Spend 2 Mana to double your next damaging die. Take 50% more damage until next turn."],
    static_field: ["Deal 15 damage to the foe with the least HP each turn."],
    emergency_kit: ["Below 30% HP, use 1 charge to heal 30% of max HP. Can save you from a lethal hit."],
    gamblers_chip: ["Lose 5 max HP once. Gain 2 extra rerolls each turn."],
    hologram: ["15% chance to dodge enemy hits before Shield blocks damage.","20% chance to dodge enemy hits before Shield blocks damage.","Dodge the first enemy hit each fight. Then each hit has a 20% chance to miss."],
    solar_battery: ["Gain 1 Mana on even turns.","Gain 2 Mana on even turns.","Gain 1 Mana on turn 1 and 2 Mana on even turns.","Gain 2 Mana on even turns and 1 on odd turns."],
    neural_link: ["Allies gain 3 HP and 3 damage.","Allies gain 5 HP and 4 damage. The first new ally each fight gains 5 Shield."],
    recycle_bin: ["Heal 1 HP each time you gain Mana, up to 5 HP per turn.","Heal 2 HP each time you gain Mana, up to 6 HP per turn."],
    firewall: ["Once per fight, if 20+ damage gets past Shield, block 12 and gain 12 Shield.","Twice per fight, if 20+ damage gets past Shield, block 16 and gain 16 Shield."],
    thorn_mail: ["Gain 2 Shield per Attack die.","Gain 3 Shield per Attack die and 3 more on the third each turn."],
    data_miner: ["Win at full HP for 15 extra Fragments.","Win at full HP for 20 extra Fragments.","Win at full HP for 25 extra Fragments.","Win at full HP for 25 extra Fragments, or at 80% HP or more for 10."],
    med_dispenser: ["Heal 3 HP on each of your first 3 kills per fight.","Heal 4 HP on each of your first 3 kills per fight.","Heal 5 HP on each of your first 3 kills per fight. The first clears Bleed or Poison."],
    coolant_loop: ["Heal 2 HP after the first Shield break each turn.","Heal 3 HP after the first Shield break each turn.","Heal 4 HP after the first Shield break each turn.","Heal 5 HP and regain 2 Shield after the first Shield break each turn."],
    aegis_cycler: ["Your first Attack each turn spends 5 Shield for 3 damage if available.","Your first Attack each turn spends 5 Shield for 5 damage if available.","Your first Attack each turn spends 5 Shield for 7 damage if available.","Your first Attack each turn trades 5 Shield for 8 damage. Get the Shield back on a kill."],
    static_capacitor: ["Start a turn with 4+ Mana to deal 10 damage to a random foe.","Start a turn with 4+ Mana to deal 14 damage to a random foe.","Start a turn with 4+ Mana to deal 16 damage to a random foe. Gain 2 Shield on hit."],
    shard_reactor: ["Gain 1 Mana next turn per lost ally, up to 2 Mana.","Gain 1 Mana next turn per lost ally, up to 3 Mana.","Gain 1 Mana and 3 Shield next turn per lost ally, up to 3 allies."],
    swarm_beacon: ["Each allied shot deals 1 extra damage per living ally, up to 4.","Allied shots gain 1 damage per ally, up to 4. Once per turn, summon into an empty team for an instant shot."],
    leyline_cache: ["Win 50% more Fragments from combat.","Win 60% more combat Fragments and 15 extra per elite win."],
    bait_drone: ["A decoy with 10 HP plus 5 per sector intercepts 1 attack per fight.","A decoy with 10 HP plus 5 per sector and 6 Shield intercepts 1 attack per fight.","A decoy with 10 HP plus 5 per sector and 6 Shield intercepts up to 2 attacks per fight."],
    retaliator: ["Counter for 10 when a hit takes 20+ HP or at least half your max HP.","Counter for 15 when a hit takes 20+ HP or at least half your max HP.","Counter for 20 and gain 5 Shield when a hit takes 20+ HP or at least half your max HP."],
    dice_cache: ["Your first reroll each turn is free.","Your first reroll each turn is free. The first one each fight grants 1 Mana."],
    hex_fragment: ["Skills cost 1 less Mana.","Skills cost 1 less Mana. The first skill each turn that still costs Mana gets 1 more off."],
    iron_lung: ["Your first Defend each turn grants 5 extra Shield.","Your first Defend each turn grants 8 extra Shield.","First Defend each turn adds 10 Shield. Defend an ally to gain 3 Shield yourself."],
    dusk_protocol: ["From turn 4, add 10% Attack damage each turn, up to 80%.","From turn 3, add 10% Attack damage each turn, up to 100%.","From turn 3, add 10% Attack damage per turn, up to 120%. First boosted Attack each turn grants 1 Mana."],
    dawn_protocol: ["Your first Attack to hit each fight deals double damage.","Each fight, your first Attack to hit deals double damage and the next deals 50% more."],
    reflection_glass: ["Dodge a hit to deal 8 damage to the attacker.","Dodge a hit to deal 12 damage to the attacker.","Dodge a hit to deal 16 damage to the attacker.","Dodge a hit to gain 4 Shield and deal 16 damage to the attacker."],
    venom_edge: ["Attack hits deal 2 Poison per turn for 3 turns. Refresh for 1 extra tick per turn.","Attack hits inflict 3 Poison for 3 turns. Refresh for 1 extra tick per turn. On death, spread to 1 foe."],
    kinetic_battery: ["Gain 1 reroll per 5 Shield gained, up to 2 rerolls per turn."],
    salvage_arm: ["Gain 15 extra Fragments per elite win.","Gain 22 extra Fragments per elite win.","Gain 30 extra Fragments per elite win.","Gain 35 extra Fragments per elite win. The next elite win unlocks 1 free shop refresh."],
    ghost_cache: ["Once per run, revive a fallen ally at 1 HP when space opens.","Once per run, revive a fallen ally at half max HP when space opens.","Once per run, revive a fallen ally at full HP when space opens.","Once per sector, revive a fallen ally at full HP with 5 Shield when space opens."],
    warden_protocol: ["Each ally gains 3 Shield per turn.","Each ally gains 5 Shield per turn.","Each ally gains 6 Shield per turn. Later summons also gain 3 Shield on arrival."],
    tempo_loop: ["Gain 3 Shield next turn per unused die, up to 3 dice. Archived dice count.","Gain 4 Shield next turn per unused die, up to 3 dice. Archived dice count.","Gain 5 Shield next turn per unused die, up to 3 including archived dice. Leave 2+ for 1 Mana."],
    echo_chamber: ["Each fight, your first skill that costs Mana is free.","Each fight, the first 2 skills that cost Mana are free, up to 1 per turn."],
    nano_forge: ["Start with 1 extra ally at 150% HP and damage. If full, boost the weakest ally.","Start with 1 extra ally at double HP and damage with 5 Shield. If full, boost the weakest ally."],
    celestial_sync: ["Heal 3 HP when you play your first damaging die each turn.","Heal 4 HP on your first damaging die each turn. Excess healing becomes Shield."],
    dervish_mode: ["Gain 2 Mana on your third Attack die each turn.","Gain 3 Mana on your third Attack die each turn.","Gain 3 Mana on your third Attack die each turn. Each excess Mana gives 2 Shield."],
    iron_vault: ["Keep up to 50 Shield between turns in the same fight."],
    reinforced_shell: ["Gain 20 HP and 20 max HP now."],
    volt_primer: ["Your first Attack or damaging signature each turn deals 5 extra damage.","Your first Attack or damaging signature each turn deals 8 extra damage and ignores 5 Shield."],
    salvage_protocol: ["Win 3 Fragments per foe defeated, up to 5 foes per fight.","Win 4 Fragments per foe defeated, up to 5 foes per fight.","Win 5 Fragments per foe defeated, up to 5 foes per fight.","Win 6 Fragments per foe defeated, up to 5 foes per fight. The first pays double."],
    kindling: ["Your Bleed and Poison deal 1 extra damage per tick.","Your Bleed and Poison deal 2 extra damage per tick.","Your Bleed and Poison deal 2 extra damage per tick, or 3 when both affect a foe."],
    last_stand: ["Start a turn at a third of max HP or less to deal 30% more Attack damage that turn.","Start a turn at a third of max HP or less to deal 40% more Attack damage that turn.","Start a turn at a third HP or less for 40% more Attack damage and 5 Shield on your first Attack."],
    spark_battery: ["Gain 1 Mana on your first reroll each fight, even if free.","Gain 2 Mana on your first reroll each fight, even if free.","Gain 2 Mana and 3 Shield on your first reroll each fight, even if free.","Gain 2 Mana and 5 Shield on your first reroll each fight. Each excess Mana gives 2 Shield."],
    siphon_blade: ["Each fight’s first 3 kills heal 4 HP each and grant 1 Mana unless the fight ends.","First 3 kills per fight give 5 HP and 1 Mana each. Final kill grants no Mana and always heals 2 extra HP."],
    glass_lens: ["First Attack each turn deals 50% more damage. The next unblocked enemy hit costs 1 more HP.","First Attack each turn deals 65% more damage. Unless it kills, the next unblocked enemy hit costs 1 more HP."],
    pressure_valve: ["At turn end, hit a random foe for 4 per unspent Mana, up to 20 base damage. Keep the Mana."],
    overcharge_vent: ["Gain 2 damage per 5 Mana spent, up to 10 extra damage this fight.","Gain 3 damage per 5 Mana spent, up to 15 extra damage this fight.","Gain 3 damage per 5 Mana spent, up to 15 per fight. First 5 grant 1 reroll or 5 Shield if blocked."],
    phalanx_drive: ["Allies gain 1 damage per distinct ally module, up to 4. Fused parts count.","Allies gain 1 damage and 2 HP per distinct ally module, up to 4 modules. Fused parts count."],
    echo_round: ["Every third Attack die each turn deals 50% damage to a second foe, or grants 2 Shield if none.","Every third Attack die each turn deals 70% damage to a second foe, or grants 3 Shield if none.","Every third Attack die each turn deals full damage to a second foe, or grants 5 Shield if none."],
    tidal_recycler: ["Start a turn with Shield above half your max HP to gain 1 Mana.","Start a turn with Shield at 40% of max HP or more to gain 1 Mana.","Start a turn with Shield at 40% of max HP or more to gain 2 Mana.","Start a turn with Shield at 30% of max HP or more to gain 2 Mana and 3 Shield."],
    munitions_belt: ["Meteor, Earthquake, red Vent and damaging signatures deal 25% more damage.","Meteor, Earthquake, red Vent and damaging signatures deal 35% more damage.","Meteor, Earthquake, red Vent and signatures deal 40% more. Their first hit each turn ignores 5 Shield."],
    tacticians_eye: ["Match a slot for 2 damage or Shield, 1 Mana or 2 ally HP.","Slot matches give 3 damage or Shield, 1 Mana or 4 ally HP. First match per fight adds 1 reroll."],
    crimson_tithe: ["Heal 2 extra HP per hit that drains enemy HP, up to 6 extra HP per die.","Heal 3 extra HP per hit that drains enemy HP, up to 9 extra HP per die."],
    vermilion_hunger: ["Gain 1 extra Blood Tier per kill until combat ends.","Start each fight 1 Blood Tier higher and gain 1 extra Blood Tier per kill."],
    predators_mark: ["Kill a bleeding foe for 5 HP and 1 reroll. A finishing kill swaps the reroll for 2 HP.","Kill a bleeding foe for 7 HP and 1 reroll. A finishing kill swaps the reroll for 2 HP.","Kill a bleeding foe for 7 HP and 1 reroll. Spread 2 Bleed for 2 turns. A finishing kill gives 9 HP instead."],
    flux_overload: ["Regenerate 1 extra Mana per turn and raise your Mana cap by 1.","Regenerate 1 extra Mana per turn. Raise your cap by 2 and gain 2 more Mana on turn 1."],
    cellkey_shard: ["Gain 3 max HP and 1 extra reroll on turn 1 of each fight, if available."],
    c_blood_pact: ["Your hits and Pressure Valve deal 50% more damage. Take 2 blockable damage each turn."],
    c_unstable_core: ["Gain 2 Base Mana. Every fourth skill fails but costs no Mana. Signatures are exempt."],
    c_void_shell: ["Start each fight with 40 Shield. You gain no more Shield that fight. Allies still can."],
    c_glitch_blade: ["Each Attack die deals a random 0.75× to 2.25× damage before caps. All hits share one roll."],
    c_entropy: ["The main enemy starts with 20% less HP. Enemy hits deal 50% more damage to you."],
    c_quantum_core: ["Lose 10 max HP once. Every third Attack die each turn deals 50% more damage."],
    c_overclock: ["Gain 2 Base Mana. Take 3 blockable damage each turn."],
    c_paradox: ["Your first die each turn is free. Each later die that turn costs 1 extra Mana."],
    c_fracture: ["After free rerolls and tokens, pay 2 HP per extra reroll. You must keep at least 1 HP."],
    c_void_siphon: ["Lose 5 max HP now. Gain 1 Base Mana after each of your next 3 wins."],
    c_mirror_shard: ["Enemy hits deal half the HP you lose to a random foe. You gain 20% less Shield."],
    c_pyre: ["Attack dice deal 30% more damage. Take 1 blockable damage before each Attack die."],
    c_amputation: ["Draw 1 fewer die each turn, down to 3. Attack dice deal 50% more damage."],
    c_oracle: ["Pay HP equal to the sector to halve the main foe’s damage for 2 turns. Skip if immune or lethal."],
    c_thanatos: ["First 2 kills per fight give 20 Fragments and 2 Mana each. A minion kill costs 1 die next turn, minimum 3."],
    c_inferno: ["Pay 4 HP each turn for 5 extra Attack damage that turn. Skip if payment would kill you."],
    fusion_voltaic_bulwark: ["First Defend each turn adds 8 Shield and 1 reroll. Every 5 Shield gained adds 1 reroll, up to 2 more per turn."],
    fusion_toxic_coil: ["Each turn, hit a random foe for 18 and apply 4 Poison for 3 turns. Attacks deal 5 to another foe."],
    fusion_phoenix_protocol: ["Revive once at full HP, clear all effects and regain 1 Emergency Kit. No Kit until revival."],
    fusion_tesla_lens: ["Start a turn at 3+ Mana to hit a random foe for 25. Attack dice have a 25% chance to deal double damage."],
    fusion_reflective_plating: ["Gain 8 Shield per turn. Return 30% of HP lost to the attacker. Another foe takes 30% of the return."],
    fusion_flux_cycler: ["Gain 2 Mana each turn. Heal 2 HP per Mana gained, up to 8 HP per turn."],
    fusion_aegis_field: ["Start each fight with 18 Shield. Allies gain 6 Shield each turn."],
    fusion_pulse_hammer: ["First Attack or signature each turn adds 12 damage, then doubles it. Later attacks lose the Lens bonus."],
    fusion_tyrant_engine: ["Dice deal 50% more damage. Triple the third Attack die each turn as well."],
    fusion_bramble_cycle: ["Gain 4 Shield per Attack die. Heal 5 HP after your first Shield break each turn."],
    fusion_wisp_engine: ["Start with 2 extra allies, each with 10 bonus HP and 5 Shield. Share boosts if full. Later summons gain 5 HP and 5 Shield."],
    fusion_wounded_beast: ["Counter hits of 20+ HP for 10. Start a turn at a third HP or less for 30% more Attack damage, 1 reroll and a 30 counter on 10+ HP hits."],
});

const tiers = ['common', 'rare', 'epic', 'legendary'];
const costs = [0, 40, 75, 120];
const catalogue = new Map([...UPGRADES_POOL, ...CORRUPTED_RELICS, ...MODULE_FUSIONS].map(m => [m.id, m]));
const fusionById = new Map(MODULE_FUSIONS.map(m => [m.id, m.ids]));
const allyParts = ['neural_link','wisp_hp','warden_protocol','nano_forge','minion_core','ghost_cache'];
const level = item => item?.rank ?? 0;
const owned = (player, id) => player?.relics?.find(m => m.id === id);
export function step(player, id) {
    if (!player?.moduleProgress) return -1;
    const item = owned(player, id);
    return item ? level(item) : -1;
}
export function partIds(player, discovery = false) {
    return new Set((player?.relics || []).flatMap(m => [m.id,
        ...(player.moduleProgress && (!discovery || m.assembled) ? fusionById.get(m.id) || [] : [])]));
}
export function phalanxCount(player) {
    const ids = partIds(player);
    return Math.min(4, allyParts.filter(id => ids.has(id)).length);
}
export function rankName(item, rank = level(item)) {
    if (!item) return '';
    const base = getRewardTier(item), i = tiers.indexOf(base);
    return i < 0 ? base : tiers[Math.min(3, i + rank)];
}
export function fieldRepair(player) {
    return Math.max(0, Math.min(player.maxHp - player.currentHp, Math.max(12, Math.floor(player.maxHp * .4))));
}
export function describeModule(item, rank = level(item)) {
    if (item.id === 'nano_shield' && rank === 3 && item.perk) {
        return '12 opening Shield. First break each fight ' + (item.perk === 'rebound' ? 'restores 5 Shield after the hit.' : 'deals 8 back.');
    }
    return RANKS[item.id]?.[rank] ?? item.desc ?? '';
}
export function canPromote(player, id) {
    const rank = step(player, id);
    return rank >= 0 && rank + 1 < RANKS[id]?.length && !(id === 'ghost_cache' && player.moduleProgress.ghostUsed);
}
export function rankCost(player, id, sector) {
    if (!canPromote(player, id)) return null;
    const next = rankName(owned(player,id), step(player,id) + 1);
    return costs[tiers.indexOf(next)] - (step(player,'loot_bot') === 3 && player.moduleProgress.discountSector !== sector ? 10 : 0);
}
export function rankUp(player, id, { cost = 0, perk, sector } = {}) {
    if (!canPromote(player, id)) return false;
    const item = owned(player,id), rank = level(item) + 1;
    if (cost && cost !== rankCost(player,id,sector)) return false;
    const split = id === 'nano_shield' && rank === 3;
    if (split && !['rebound','backlash'].includes(perk)) return false;
    if (cost && step(player,'loot_bot') === 3) player.moduleProgress.discountSector = sector;
    const promoted = { ...item, rank, paid: [...(item.paid || Array(rank - 1).fill(0)), cost] };
    if (split) promoted.perk = perk;
    player.relics[player.relics.indexOf(item)] = promoted;
    player.moduleProgress.promoted = true;
    if (player.moduleProgress.favourite === id) delete player.moduleProgress.favourite;
    return promoted;
}
export function refundFor(item) {
    return (item.paid || []).reduce((sum,n,i) =>
        sum + Math.min(Math.floor(n / 2), [0,20,35,60][tiers.indexOf(rankName(item, i+1))] || 0), 0);
}
export function validRankSave(player) {
    if (!player?.moduleProgress) return true; // Existing runs finish on their original stack rules.
    const p = player.moduleProgress;
    if (p.v !== 1 || !Array.isArray(player.relics) || !Number.isSafeInteger(p.drafts) || p.drafts < 0
        || !Array.isArray(p.rotation) || !p.rotation.every(id => catalogue.has(id))
        || (p.favourite != null && !catalogue.has(p.favourite))
        || (p.voidWins != null && (!Number.isInteger(p.voidWins) || p.voidWins < 0 || p.voidWins > 3))
        || (p.stimShield != null && (!Number.isInteger(p.stimShield) || p.stimShield < 0 || p.stimShield > 5))) return false;
    const ids = new Set();
    return player.relics.every(m => {
        if (!m || typeof m.id !== 'string' || ids.has(m.id) || m.fused) return false;
        ids.add(m.id);
        const rank = level(m);
        return Number.isInteger(rank) && rank >= 0 && rank < (RANKS[m.id]?.length ?? 1)
            && (m.id === 'nano_shield' && rank === 3 ? ['rebound','backlash'].includes(m.perk) : !m.perk)
            && (m.paid == null || (Array.isArray(m.paid) && m.paid.length === rank && m.paid.every((cost,i) => {
                const max = costs[tiers.indexOf(rankName(m, i+1))];
                return Number.isInteger(cost) && (cost === 0 || cost === max || cost === max-10);
            })));
    });
}
export function hasModuleFuture(game, type) {
    if ((game.sector || 1) < 5 || game._endlessActive || !game.map?.nodes?.length) return true;
    const nodes = new Map(game.map.nodes.map(n => [n.id,n]));
    const reachable = new Set(nodes.get(game.map.currentIdx)?.connections || []);
    for (const id of reachable) {
        const node = nodes.get(id);
        if (!node) continue;
        if (type === node.type || (!type && ['combat','elite'].includes(node.type))) return true;
        for (const next of node.connections || []) reachable.add(next);
    }
    return false;
}
export function canOffer(game, item, allowPromotion = false) {
    const p = game.player, { id } = item;
    if (!p?.moduleProgress) return true;
    const has = k => !!owned(p,k);
    if (has(id) && (!allowPromotion || !canPromote(p,id))) return false;
    if (!Progress.module(id) || (item.classLocked && item.classLocked !== p.classId)) return false;
    if (id === 'c_amputation' && (p.diceCount || 5) + (game._ascEffects?.diceCountPenalty || 0) <= 3) return false;
    if (id === 'hex_fragment' && has(id) && game._getAvailableDiceTypes
        && !game._getAvailableDiceTypes().some(key=>DICE_TYPES[key]?.isSkill
            && DICE_TYPES[key].cost + Number(has('c_paradox')) > 1)) return false;
    if (id === 'repair' && p.hasEffect?.('reality_shift')) return false;
    if (id === 'phalanx_drive' && !phalanxCount(p)) return false;
    if (id === 'reflection_glass' && !has('hologram')) return false;
    if (id === 'second_life' && (p.moduleProgress.secondLifeSpent || p.moduleProgress.phoenixSpent || has('fusion_phoenix_protocol'))) return false;
    if (id === 'ghost_cache' && p.moduleProgress.ghostUsed === 'run') return false;
    if (id === 'emergency_kit' && has('fusion_phoenix_protocol')) return false;
    if (id === 'c_quantum_core' && p.maxHp <= 10) return false;
    if (['gamblers_chip','c_void_siphon'].includes(id) && p.maxHp <= 5) return false;
    if (['reroll_chip','gamblers_chip','kinetic_battery','dice_cache','spark_battery','c_fracture','fusion_voltaic_bulwark'].includes(id)
        && (!Progress.shared('reroll') || game._customDisableReroll || p.traits?.noRerolls || p.classId === 'annihilator' || game.hasPact?.('silence'))) return false;
    if (id === 'gamblers_chip' && has('c_fracture')) return false;
    if (id === 'tacticians_eye' && game.hasPact?.('silence')) return false;
    if (id === 'fusion_aegis_field' && p.classId !== 'sentinel') return false;
    if (has('c_void_shell') && ['nano_shield','shield_gen','tempo_loop','thorn_mail','coolant_loop',
        'aegis_cycler','iron_vault','tidal_recycler','kinetic_battery','fusion_bramble_cycle'].includes(id)) return false;
    if (id === 'salvage_arm' && !hasModuleFuture(game,'elite')) return false;
    if (['loot_bot','leyline_cache','salvage_protocol','data_miner','salvage_arm'].includes(id) && !hasModuleFuture(game,'shop')) return false;
    if (['manifestor','stim_pack','c_void_siphon'].includes(id) && !hasModuleFuture(game)) return false;
    return true;
}
export function promoteCandidates(game) {
    return game.player.relics.filter(m => canPromote(game.player,m.id) && canOffer(game,m,true));
}
export function freshChoices(game) {
    const p = game.player;
    return UPGRADES_POOL.filter(m => (m.id !== 'repair' || fieldRepair(p))
        && isRegularModuleEligible(m, p.classId, p.relics, game._manaCap()) && canOffer(game,m))
        .concat(eligibleCorruptedModules(p.relics, game._getRunCorruption()).filter(m => canOffer(game,m)));
}
export function rankedDraft(game, starter, encounter, random) {
    const p = game.player, progress = p.moduleProgress;
    const pool = freshChoices(game);
    const count = owned(p,'manifestor') ? 4 : 3;
    const intro = starter ? pool.filter(m => Object.hasOwn(starter,m.id)) : [];
    const candidates = promoteCandidates(game);
    const fresh = pickRankedRewards(pool.filter(m => !intro.includes(m)),count,encounter,random);
    let options = [...intro, ...fresh].slice(0,count);
    progress.drafts++;
    let promote;
    if (!starter && candidates.length && (progress.drafts % 2 === 0 || options.length < 2)) {
        const favourite = candidates.find(m => m.id === progress.favourite);
        const selected = favourite || candidates.find(m => !progress.rotation.includes(m.id)) || candidates[0];
        if (!favourite && progress.rotation.includes(selected.id)) progress.rotation = [];
        promote = selected.id;
        progress.rotation = [...new Set([...progress.rotation,promote])];
        if (favourite) delete progress.favourite;
        options = [catalogue.get(promote), ...options.slice(0,count-1)];
    }
    if (!starter) for (const recipe of MODULE_FUSIONS) {
        if (recipe.ids.every(id => owned(p,id)) && !game.firedFusions?.has(recipe.id)
            && canOffer(game,recipe)) options.push({ ...recipe, _isFusion:true });
    }
    return {options,promote};
}
export function moduleIncome(p, frags, elite, kills, greed) {
    const mult = 1 + ([.20,.30,.40,.50][step(p,'loot_bot')] || 0) + ([.50,.60][step(p,'leyline_cache')] || 0);
    const miner = step(p,'data_miner'), salv = step(p,'salvage_protocol');
    const full = p.currentHp >= p.maxHp;
    const mined = full ? [15,20,25,25][miner] || 0 : miner === 3 && p.currentHp >= p.maxHp*.8 ? 10 : 0;
    const bounty = ([3,4,5,6][salv] || 0) * (Math.min(kills+1,5) + (salv === 3 ? 1 : 0));
    const arm = step(p,'salvage_arm');
    if (elite && arm === 3 && !p.moduleProgress.refreshUsed) p.moduleProgress.freeRefresh = true;
    const bonus = elite ? ([15,22,30,35][arm] || 0) + (step(p,'leyline_cache') === 1 ? 15 : 0) : 0;
    return Math.floor(frags * mult * (greed ? 1.2 : 1) + 1e-8) + mined + bounty + bonus;
}
export function moduleHelp(game, m) {
    const p = game.player, f = game._moduleFight || {};
    const labels = {
        crit_lens: () => level(m) === 2 && `${f.critMisses || 0}/4 misses before a guaranteed double`,
        hologram: () => level(m) === 2 && (f.hologramUsed ? 'Opening dodge used' : 'Opening dodge ready'),
        phalanx_drive: () => `${phalanxCount(p)} qualifying modules`,
        pressure_valve: () => `${game._pressureDamage?.() ?? Math.min(p.mana,5)*4} base damage at End Turn`,
        iron_vault: () => `${Math.min(50,p.shield || 0)} Shield to carry`,
        c_unstable_core: () => `${3-(f.unstableSkills || 0)%4} skills before a fizzle`,
        kinetic_battery: () => `${Math.max(0,2-(f.kineticUses || 0))} rerolls still available this turn`,
        ghost_cache: () => (p.moduleProgress.ghostUsed === 'run' || p.moduleProgress.ghostUsed === game.sector)
            ? 'Charge spent' : '1 charge ready',
        c_void_siphon: () => `${p.moduleProgress.voidWins || 0}/3 victories`,
        echo_chamber: () => `${Math.max(0,1+level(m)-(f.echoUses || 0))} free skills left`,
        last_stand: () => `Active at ${Math.ceil(p.maxHp/3)} HP or less`,
        fusion_wounded_beast: () => `Active at ${Math.ceil(p.maxHp/3)} HP or less`,
        c_void_shell: () => owned(p,'iron_vault') ? 'Iron Vault carries up to 50 Shield.' : 'Unused Shield expires next turn.',
        emergency_kit: () => `1 charge · heals ${Math.max(1,Math.floor(p.maxHp*.3))} HP`,
        second_life: () => `1 charge · revives at ${Math.max(1,Math.floor(p.maxHp*.5))} HP`
    };
    return labels[m.id]?.() || '';
}
export function discoverySets(player) {
    return !player.moduleProgress ? SYNERGIES : SYNERGIES.map(s =>
        s.id === 'dot_stalker' ? {...s,ids:s.ids.filter(id=>id!=='last_stand')} : s);
}

