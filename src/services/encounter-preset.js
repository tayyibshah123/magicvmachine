export const SHARE_ENCOUNTER = Object.freeze({
    id: 'guard-line-v1', name: 'Hold the Line', sector: 1, maxTurns: 3,
    objective: 'Defeat the Gate Sentinel in three turns. Take no more than 6 HP damage.',
    hint: 'Use Field Barrier on yourself before ending the turn. The two Tactical Strike dice can combine.',
    seed: 0x4d564d32,
    enemy: Object.freeze({ name: 'Gate Sentinel', hp: 32, dmg: 7, shield: 7, shape: 'tank' }),
    hands: Object.freeze([
        ['TAC_DEFEND', 'TAC_ATTACK', 'TAC_ATTACK'],
        ['TAC_ATTACK', 'TAC_DEFEND', 'TAC_MANA'],
        ['TAC_DEFEND', 'TAC_ATTACK', 'TAC_ATTACK'],
    ]),
});

const DRILLS = {
    hive: Object.freeze({
        id: 'hive-v1', name: 'Hive Drill', sector: 4, maxTurns: 1, seed: 0x48495645,
        objective: 'Destroy the lead Hive Drone, then end your turn and watch the Hive replace it.',
        hint: 'Target the small drone beside the Hive with Tactical Strike. Check the summon intent before you end your turn.',
        hands: Object.freeze([['TAC_DEFEND', 'TAC_ATTACK', 'TAC_ATTACK']]),
    }),
    archivist: Object.freeze({
        id: 'archivist-v1', name: 'Reality Shift Drill', sector: 6, maxTurns: 2, seed: 0x41524348,
        objective: 'Wait for Reality Shift. Defend while it is active and end the next turn without attacking or healing.',
        hint: 'Reality Shift makes attacks heal the enemy and healing hurt your side. Field Barrier still works.',
        hands: Object.freeze([['TAC_DEFEND'], ['TAC_ATTACK', 'TAC_DEFEND']]),
    }),
};

export function readEncounterRoute(href) {
    if (!href) return null;
    const url = new URL(href);
    const shared = url.searchParams.getAll('encounter');
    const drills = url.searchParams.getAll('drill');
    if (shared.length === 0 && drills.length === 0) return null;
    if (shared.length === 1 && drills.length === 0 && shared[0] === SHARE_ENCOUNTER.id) {
        return { preset: SHARE_ENCOUNTER, shared: true };
    }
    if (drills.length === 1 && shared.length === 0) {
        const preset = Object.values(DRILLS).find(drill => drill.id === drills[0]);
        if (preset) return { preset, shared: false };
    }
    return { preset: null, shared: false };
}

export function encounterUrl(href, drillId) {
    const url = new URL('./', href);
    const drill = DRILLS[drillId];
    if (drill) url.searchParams.set('drill', drill.id);
    else url.searchParams.set('encounter', SHARE_ENCOUNTER.id);
    return url.href;
}

export function betterEncounterResult(previous, next) {
    return !previous || !Number.isInteger(previous.turns) || !Number.isFinite(previous.hp)
        || next.turns < previous.turns
        || next.turns === previous.turns && next.hp > previous.hp;
}
