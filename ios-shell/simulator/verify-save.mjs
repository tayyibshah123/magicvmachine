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
    assert.equal(save.sector, 2);
    assert.equal(offer, null);
    assert.equal(JSON.parse(readFileSync(evidence)).wallet, wallet);
} else {
    assert.equal(offer.encounterType, 'boss');
    assert.equal(offer.status, 'offered');
    assert(offer.options.length);
    const state = { id, offer, wallet };
    if (phase === 'before') writeFileSync(evidence, JSON.stringify(state));
    else {
        assert.equal(phase, 'after');
        assert.deepEqual(state, JSON.parse(readFileSync(evidence)));
    }
}
console.log(phase, 'Synthetic boss save verified', { sector: save.sector, xp: profile.xp.tactician, choices: offer?.options.length || 0 });
