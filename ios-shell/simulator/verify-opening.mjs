// Compare the actual file across two independent simulator test launches.
// The synthetic profile stays in the temporary runner directory.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const [path, name, reference, phase] = process.argv.slice(2);
const classId = name.toLowerCase();
const { values, revision, checksum } = JSON.parse(readFileSync(path, 'utf8'));
assert(revision > 0 && checksum);
const get = key => JSON.parse(values['mvm-edition:progression:mvm_' + key]);
const { pendingReward, player, lastClassAward, fragments, sector, currentIdx } = get('save_v1__A');
const { wins, xp } = get('class_progress_v1');
assert.equal(player.classId, classId);
assert.equal(lastClassAward.classId, classId);
assert.equal(lastClassAward.amount, 100);
assert.equal(xp[classId], 100);
assert.deepEqual(wins, [lastClassAward.id]);
assert.equal(sector, 1);
assert.equal(pendingReward.nodeId, currentIdx);
assert.equal(pendingReward.killName, 'Sentry Drone');
assert.equal(pendingReward.status, 'offered');
assert.equal(pendingReward.payoutState, 'settled');
assert.equal(pendingReward.options.length, 3);
const wallet = get('sparks');
const state = { pendingReward, lastClassAward, xp, wins, wallet, fragments, currentIdx };
if (phase === 'before') writeFileSync(reference, JSON.stringify(state));
else {
    assert.equal(phase, 'after');
    assert.deepEqual(state, JSON.parse(readFileSync(reference, 'utf8')));
}
console.log(name, phase, 'cold launch', { xp: xp[classId], choices: pendingReward.options.length, wallet, fragments });
