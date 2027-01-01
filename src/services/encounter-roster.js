import { ENEMIES } from '../constants.js';
import { gameplayRandom } from './gauntlet-preset.js';

// Only draw unnamed encounters. Scripted nodes and saved opponents (including
// legacy elite rolls from the patrol list) have priority in startCombat.
export function drawEncounter(sector, isElite, spire) {
    const named = isElite ? spire?.elite : spire?.regular;
    const local = id => ENEMIES.filter(e => e.sector === id && !!e.elite === !!isElite);
    // Spire has its own cross-sector rosters. Preserve the original template
    // order and consume exactly one gameplay roll, including fallback draws.
    let pool = named ? ENEMIES.filter(e => named.includes(e.name)) : local(sector);
    if (!pool.length) pool = local(3);
    if (!pool.length) pool = local(1);
    return pool[Math.floor(gameplayRandom() * pool.length)];
}
