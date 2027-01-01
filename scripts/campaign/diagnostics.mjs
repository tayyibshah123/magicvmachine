// A retry can inherit XP and upgrades without triggering adaptive boss HP.
// Report the three facts independently, including for checkpoint-only runs.
export function attemptResults(attempts, outcome) {
    return attempts.map(({ attempt, status, xpStart, xpEnd, meta, sectors }) => ({
        attempt, status: status ?? outcome, firstClassAttempt: attempt === 1, xpStart, xpEnd, meta,
        clearedSectorOne: sectors.some(row => row.sector === 2),
        bosses: sectors.filter(row => row.boss).map(row => ({
            sector: row.sector, boss: row.boss, hp: row.bossMaxHp,
            entryHp: row.bossEntryHp, xp: row.bossEntryXp, assisted: row.bossAssisted
        }))
    }));
}

function resources(s) {
    return {
        state: s.state, turn: s.turn, phase: s.phase, hp: s.hp, max: s.max, shield: s.shield,
        enemyHp: s.enemy?.hp, enemyShield: s.enemyShield, mana: s.mana, manaCap: s.manaCap, heat: s.heat,
        ricochet: s.ricochet, overclock: s.overclock, allies: s.allies,
        rerolls: s.rerolls, tokens: s.rerollTokens, freeReroll: s.freeReroll, rerollCost: s.rerollCost,
        rerollReady: s.rerollReady, rerollEarned: s.rerollEarned, rerollsUsed: s.stat?.rerolls,
        damageTaken: s.stat?.damageTaken, damageDealt: s.stat?.damage, criticalHits: s.stat?.criticalHits
    };
}

// Audit separately from the policy. A lethal preview may miss or reflect and
// the enemy can change phase during the ally volley, after the last input.
export function auditDecision({ kind, before, after, sector, boss, enemy, classId }) {
    const flags = {};
    if (['reroll', 'end'].includes(kind) && before.enemyHp > 0 && !before.enemyFloor &&
        !before.nullify && !before.realityShift && !(sector === 5 && boss && before.hostiles?.length)) {
        const candidates = before.dice.filter(d => d.playable && !d.used && !d.archived &&
            d.power >= before.enemyHp + (d.pierce ? 0 : before.enemyShield || 0));
        if (candidates.length) flags.declinedFinish = candidates.map(({ id, type, power, reflect }) =>
            ({ id, type, power, reflect }));
    }
    if (kind === 'end' && classId === 'annihilator' && before.heat >= 100) flags.autoVentPending = true;
    if (before.phase === 1 && after?.phase === 2 && enemy === 'THE PANOPTICON') {
        flags.eyeLockStarted = {
            atEndTurn: kind === 'end',
            bossHpLost: before.enemyHp - after.enemyHp,
            forecastBefore: before.estimatedHpLoss,
            // A new turn has different intents, so its forecast is not comparable.
            forecastAfter: after.turn === before.turn && after.state === 'COMBAT' ? after.estimatedHpLoss : undefined
        };
    }
    return flags;
}

// No extra browser reads and no simulation of hidden rolls. Pair the choice
// with the next unlocked observation. Changes can include end-of-turn effects.
export function decisionRecorder(write) {
    let pending;
    const totals = { decisions: 0, declinedFinish: 0, autoVentPending: 0, eyeLockStarted: 0 };
    function observe(s) {
        if (!pending || (s?.state === 'COMBAT' && s.damageLocked && !s.rematch)) return;
        pending.after = s ? resources(s) : null;
        if (s?.state === 'COMBAT' && s.turn === pending.turn) {
            pending.after.estimatedHpLoss = s.risk;
            pending.after.riskUncertain = s.riskUncertain;
        }
        if (s && pending.kind === 'reroll') pending.after.dice = s.dice;
        const flags = auditDecision(pending);
        if (Object.keys(flags).length) pending.flags = flags;
        totals.decisions++;
        for (const key of Object.keys(flags)) totals[key]++;
        write(pending);
        pending = null;
    }
    function record(s, action, attempt, usedRerolls) {
        const { kind, die, target, reason, lethal, ability } = action;
        pending = {
            time: new Date().toISOString(), attempt, classId: s.classId, xp: s.xp ?? 0,
            sector: s.sector, node: s.node, turn: s.turn, openingLosses: s.opening?.losses,
            enemy: s.enemy.name, boss: s.enemy.boss, assisted: s.enemy.assistActive, thorns: s.enemy.thorns,
            kind, reason, lethal: lethal ?? [], ability, die: die?.type, dieId: die?.id,
            target: target && (target.name ?? (target === s.player ? 'player' : target === s.summon ? 'summon' : die?.target)),
            before: {
                ...resources(s), usedRerolls, dice: s.dice, incoming: s.incoming,
                estimatedHpLoss: s.risk ?? s.blood?.risk, remainingShield: s.remainingShield,
                // Intents describe the current phase. Counters, team attacks
                // and Pressure Valve can trigger Eye Lock before the volley.
                riskUncertain: s.riskUncertain || !!s.intents?.some(i => i.type === 'summon') ||
                    (kind === 'end' && s.phase === 1 &&
                    s.enemy.name === 'THE PANOPTICON') || (kind === 'end' && s.heat >= 100),
                intents: s.intents, playerWeak: s.playerWeak,
                eyeLock: s.eyeLock, blindRate: s.blindRate, nullify: s.enemy.nullify, enemyFloor: s.enemy.floor,
                frail: s.frail, weak: s.weak, constrict: s.constrict, realityShift: s.realityShift,
                overflow: s.overflow, ventReady: s.ventReady, ventPower: s.ventPower, ventBonus: s.ventBonus,
                ventCost: s.ventCost, companions: s.companions, survivingAllies: s.survivingAllies,
                hostiles: s.hostiles
            }
        };
    }
    return { record, observe, totals };
}
