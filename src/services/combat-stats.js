// Combat-scoped + turn-scoped stat accumulator.
//
// Scoped, not run-scoped — Game.runStats keeps doing its job for the
// run-end victory screen. This module owns the smaller windows.
//
// Hooks (all wired from game.js / entity.js):
//   startCombat()  — reset per-combat counters
//   startTurn()    — reset per-turn counters
//   recordDamage(amount, sourceKind, targetKind)
//                  — sourceKind: 'player' | 'minion' | 'enemy' | 'env'
//                    targetKind: 'player' | 'minion' | 'enemy' | 'enemyMinion'
//   recordCombo(name)
//   recordBlock()              — enemy attack fully blocked
//   recordDieUsed()
//   recordLifesteal(amount)
//
// Snapshots:
//   snapshotTurn()   — { turn, dealt, taken, diceUsed }
//   snapshotCombat() — totals and three highlights for the defeat screen

const EMPTY_TURN = () => ({
    turn: 0,
    dealt: 0,
    taken: 0,
    diceUsed: 0
});

const EMPTY_COMBAT = () => ({
    dealt: 0,
    taken: 0,
    biggestHit: 0,
    bestPartyHit: null,
    biggestBlow: null,
    finalHit: null,
    combos: [],          // ordered list of combo names
    blocks: 0,
    lifesteal: 0,
    turns: 0
});

let combat = EMPTY_COMBAT();
let turn = EMPTY_TURN();

function isPlayerSide(kind) {
    return kind === 'player' || kind === 'minion';
}
function isEnemySide(kind) {
    return kind === 'enemy' || kind === 'enemyMinion';
}

export const CombatStats = {
    capturePracticeState() {
        const priorCombat = { ...combat, combos: [...combat.combos] };
        const priorTurn = { ...turn };
        return () => { combat = priorCombat; turn = priorTurn; };
    },
    startCombat() {
        combat = EMPTY_COMBAT();
        turn = EMPTY_TURN();
    },
    startTurn(turnNumber) {
        combat.turns = Math.max(combat.turns, turnNumber || 0);
        turn = EMPTY_TURN();
        turn.turn = turnNumber || 0;
    },
    // Keep only the defeat highlights. Record the direct hit before
    // reflections can change the source of a lethal blow.
    recordPlayerHit(amount, sourceName, cause, lethal) {
        if (amount > (combat.biggestBlow?.amount || 0)) combat.biggestBlow = { amount, sourceName };
        combat.finalHit = lethal ? { amount, sourceName, cause } : null;
    },
    clearFinalHit() { combat.finalHit = null; },
    recordPartyHit(amount, targetName) {
        if (amount > (combat.bestPartyHit?.amount || 0)) combat.bestPartyHit = { amount, targetName };
    },
    recordDamage(amount, sourceKind, targetKind) {
        if (!amount || amount <= 0) return;
        // Outgoing — player or player-side minion damaging an enemy /
        // enemy-side minion. Bucketed into both dealt and biggestHit so
        // the recap card can highlight the heaviest single landing.
        if (isPlayerSide(sourceKind) && isEnemySide(targetKind)) {
            combat.dealt += amount;
            turn.dealt += amount;
            if (amount > combat.biggestHit) combat.biggestHit = amount;
        }
        // Incoming — enemy-side hitting the player or a player-side minion.
        // Bucketed into taken so the player can read "I bled X this turn".
        else if (isEnemySide(sourceKind) && isPlayerSide(targetKind)) {
            combat.taken += amount;
            turn.taken += amount;
        }
        // Environmental damage to the player (heat tiles, frost ticks)
        // counts as taken even with no source attribution.
        else if (sourceKind === 'env' && isPlayerSide(targetKind)) {
            combat.taken += amount;
            turn.taken += amount;
        }
    },
    recordCombo(name) {
        if (!name) return;
        combat.combos.push(String(name));
    },
    recordBlock() { combat.blocks++; },
    recordDieUsed() { turn.diceUsed++; },
    recordLifesteal(amount) {
        if (!amount || amount <= 0) return;
        combat.lifesteal += amount;
    },

    snapshotTurn() {
        return { ...turn };
    },
    snapshotCombat() {
        return { ...combat, combos: combat.combos.slice() };
    }
};
