// Inspect only the synthetic profile on this disposable simulator.
// No raw profile or gameplay events are uploaded with the CI evidence.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { getRewardTier } from '../../src/services/reward-rarity.js';

const [path, phase, evidence] = process.argv.slice(2);
const record = JSON.parse(readFileSync(path, 'utf8'));
assert(record.revision > 0 && record.checksum);
const value = key => record.values['mvm-edition:progression:mvm_' + key];
const save = JSON.parse(value('save_v1__A'));
const profile = JSON.parse(value('class_progress_v1'));
const { pendingReward: offer, player } = save;
const { id, amount } = save.lastClassAward;
assert.equal(player.classId, 'tactician');
assert.equal(amount, 200);
assert.equal(profile.xp.tactician, 200);
assert.deepEqual(profile.wins, [id]);
const wallet = Number(value('sparks'));
const achievements = JSON.parse(value('achievements_v1'));
const receipts = JSON.parse(value('spark_receipts_v1'));
assert.equal(wallet, Number(value('sparks_lifetime')));
assert.equal(value('wallet_pending_v1'), undefined);
assert.equal(new Set(achievements).size, achievements.length);
assert.equal(receipts.filter(item => item.endsWith('/boss_kill_s1')).length, 1);
assert.equal(receipts.filter(item => item.endsWith('/flawless_boss_s1')).length, 1);
assert.equal(save.encrypted, 1);
assert(achievements.includes('FIRST_BOSS') && achievements.includes('FIRST_KILL'));
// Sector 2 gets a fresh per-sector pacifist counter. Run totals persist.
assert.equal(save.runStats.usedAttackDie, phase !== 'claimed');
assert.equal(save.runStats.pacifistSector, save.sector);
assert.equal(save.runStats.kills, 1);
assert.equal(save.runStats.damageTaken, 0);
assert(save.runStats.totalDamage > 0);
// One-turn, unhurt, fresh Tactician. The two boss grants pay 3 and 2.
// The nine applicable achievements pay 26. No prior wallet or upgrade.
const winWallet = 3 + 2 + 26;
if (phase === 'claimed') {
    const previous = JSON.parse(readFileSync(evidence));
    assert.equal(previous.id, id);
    assert.equal(save.sector, 2);
    assert.equal(offer, null);
    assert.equal(save.fragments, previous.fragments);
    assert.deepEqual(receipts, previous.receipts);
    assert(save.map.nodes.some(n => n.status === 'available'));
    // A legendary first pickup earns both achievements. A stat upgrade
    // grants neither. Check the complete list and exact wallet each time.
    const selected = previous.offer.options[0];
    const instant = { hull_plating: 10, reinforced_shell: 20, mana_battery: 0 };
    if (Object.hasOwn(instant, selected)) {
        assert.equal(player.maxHp, previous.player.maxHp + instant[selected]);
        assert.equal(player.mana, previous.player.mana + Number(selected === 'mana_battery'));
        assert.deepEqual(player.relics, []);
        assert.deepEqual(achievements, previous.achievements);
        assert.equal(wallet, previous.wallet);
    } else {
        assert.deepEqual(player.relics.map(item => item.id), [selected]);
        const legendary = getRewardTier(selected) === 'legendary';
        const earned = legendary ? ['RELIC_LEGENDARY', 'FIRST_RELIC'] : ['FIRST_RELIC'];
        assert.deepEqual(achievements, [...previous.achievements, ...earned]);
        assert.equal(wallet, previous.wallet + 1 + (legendary ? 3 : 0));
    }
} else {
    assert.equal(save.sector, 1);
    assert.equal(save.turnCount, 1);
    assert.equal(offer.encounterType, 'boss');
    assert.equal(offer.killName, 'THE PANOPTICON');
    assert.equal(offer.payoutState, 'settled');
    assert.equal(offer.loot.sparks, wallet);
    assert.equal(wallet, winWallet);
    assert.equal(achievements.length, 9);
    assert.equal(save.fragments, 140); // 95 boss, 20 full HP, 25 untouched
    assert.equal(offer.loot.frags, save.fragments);
    assert.equal(offer.loot.files, 1);
    assert(!achievements.includes('FIRST_RELIC'));
    assert.equal(offer.status, 'offered');
    assert(offer.options.length);
    assert.deepEqual(player.relics, []);
    const state = { id, offer, wallet, player, achievements, receipts, fragments: save.fragments };
    if (phase === 'before') writeFileSync(evidence, JSON.stringify(state));
    else {
        assert.equal(phase, 'after');
        assert.deepEqual(state, JSON.parse(readFileSync(evidence)));
    }
}
console.log(phase, 'Synthetic 1 HP boss, touch victory verified', { sector: save.sector, xp: profile.xp.tactician, choices: offer?.options.length || 0, wallet });
