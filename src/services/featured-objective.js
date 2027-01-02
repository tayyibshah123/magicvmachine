import { Achievements, ACHIEVEMENTS } from './achievements.js';
import { standardRun } from './return-flow.js';
import { Progress } from './class-progress.js';

const labels = {
    PERFECT_BLOCK_5: 'Fully block 5 hits', NO_HIT_COMBAT: 'Win a fight unhurt',
    BIG_HIT_50: 'Deal 50 in one hit', BUILD_PURE_MINION: 'Win with only ally damage',
    NO_REROLL_BOSS: 'Beat a boss without rerolling'
};

// Run stats are already in every checkpoint. Choose once without advancing combat RNG.
// null keeps first-run instructions. An empty pool shows the next mastery milestone.
export function chooseObjective(game, opening) {
    if (opening || !standardRun(game)) return null;
    const options = Object.keys(labels).filter(id => {
        if (Achievements.isUnlocked(id)) return false;
        if (id === 'BUILD_PURE_MINION') return Progress.shared('ally');
        if (id === 'NO_REROLL_BOSS') return Progress.shared('reroll') && !game._customDisableReroll && !game.player.traits?.noRerolls;
        return true;
    });
    return options.length ? options[game.runStartedAt % options.length] : 'milestone';
}

export function objectiveStatus(stats) {
    const id = stats?.featuredObjective;
    if (!Object.hasOwn(labels, id)) return null;
    const award = ACHIEVEMENTS.find(a => a.id === id);
    const progress = id === 'PERFECT_BLOCK_5' ? ' ' + Math.min(stats.perfectBlocks || 0, 5) + '/5' : '';
    return { id, name: award.name, complete: Achievements.isUnlocked(id),
        text: labels[id] + progress + ' · ' + award.sparks + (award.sparks === 1 ? ' Spark' : ' Sparks') };
}

// Only the existing achievements service pays. The receipt survives interrupted rewards.
export function celebrateObjective(stats, receipt) {
    const goal = objectiveStatus(stats);
    if (!goal?.complete || stats.featuredCompleted) return;
    stats.featuredCompleted = true;
    receipt.featured = goal.id;
}
export function goalName(id) {
    return Object.hasOwn(labels, id) ? ACHIEVEMENTS.find(a => a.id === id).name : '';
}
