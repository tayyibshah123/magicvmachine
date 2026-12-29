// Inspect only the synthetic profile on this disposable simulator.
// No raw profile or gameplay events are uploaded with the CI evidence.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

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
const wallet = Number(value('sparks') || 0);
if (phase === 'claimed') {
    const previous = JSON.parse(readFileSync(evidence));
    assert.equal(previous.id, id);
    assert.equal(save.sector, 2);
    assert.equal(offer, null);
    // The fresh fixture has no relics. The first permanent module earns
    // FIRST_RELIC once. An instant stat upgrade earns no achievement.
    const selected = previous.offer.options[0];
    const achievements = JSON.parse(value('achievements_v1') || '[]');
    const instant = { hull_plating: 10, reinforced_shell: 20, mana_battery: 0 };
    if (Object.hasOwn(instant, selected)) {
        assert.equal(player.maxHp, previous.player.maxHp + instant[selected]);
        assert.equal(player.mana, previous.player.mana + Number(selected === 'mana_battery'));
        assert.deepEqual(player.relics, []);
        assert(!achievements.includes('FIRST_RELIC'));
        assert.equal(wallet, previous.wallet);
    } else {
        assert.deepEqual(player.relics.map(item => item.id), [selected]);
        assert.equal(achievements.filter(item => item === 'FIRST_RELIC').length, 1);
        assert.equal(wallet, previous.wallet + 1);
    }
} else {
    assert.equal(offer.encounterType, 'boss');
    assert.equal(offer.status, 'offered');
    assert(offer.options.length);
    assert.deepEqual(player.relics, []);
    const state = { id, offer, wallet, player };
    if (phase === 'before') writeFileSync(evidence, JSON.stringify(state));
    else {
        assert.equal(phase, 'after');
        assert.deepEqual(state, JSON.parse(readFileSync(evidence)));
    }
}
console.log(phase, 'Synthetic boss save verified', { sector: save.sector, xp: profile.xp.tactician, choices: offer?.options.length || 0 });
