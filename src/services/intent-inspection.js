const areaAttacks = new Set(['aoe_sweep', 'frost_aoe', 'immolate', 'cataclysm']);
const attacks = new Set([
    'attack', 'multi_attack', 'purge_attack', 'mirror_attack', 'burrow_resurge',
    'observer_strike', 'chaotic_act', 'shield_strip_attack'
]);

export function inspectEnemyMove(intent, enemy, {
    player, turn = 0, hideValues = false, name = '',
} = {}) {
    const type = intent.type;
    const value = intent.effectiveVal ?? intent.val ?? 0;
    const amount = (number, unit) => hideValues ? unit : `${number} ${unit}`;
    const nextPhase = 'After you end this turn.';
    const aim = intent.target;
    const playerTarget = aim && aim !== player && aim.currentHp > 0
        ? `${aim.name}. If it falls first, the attack targets you.` : 'You.';
    const guard = 'Use a defensive die before ending the turn. Watch for the timing prompt.';
    const move = { name, target: 'Depends on the move.', timing: nextPhase,
        detail: '', response: 'Review your dice and any active effects.', rules: 'dice' };

    if (attacks.has(type)) {
        const hits = intent.hits || 1;
        const dynamicTarget = enemy.dimensionActive && player?.minions?.some(minion => minion.currentHp > 0);
        const target = intent.random ? 'You or one of your allies. The target is chosen when the move resolves.'
            : `${playerTarget}${dynamicTarget ? ' The boss can redirect the attack to another unit.' : ''}`;
        return { ...move, target, detail: hits > 1
            ? `${hits} hits for ${amount(value, 'damage')} each.` : `Deals ${amount(value, 'damage')}.`,
        response: type === 'shield_strip_attack' ? 'This hit clears your Shield first. Use the timing prompt to reduce damage.'
            : aim && aim !== player && aim.currentHp > 0 ? 'Protect the targeted ally if your dice can shield it.'
                : guard, rules: 'qte' };
    }
    if (areaAttacks.has(type)) {
        return { ...move, target: 'You and your living allies.', detail: `Deals ${amount(value, 'damage')} to each target.`,
            response: 'Use defensive dice before ending the turn. Protect your allies if you can.' };
    }
    switch (type) {
        case 'self_destruct': {
            const remaining = Math.max(1, (enemy._detonateOnPlayerTurn || turn + 1) - turn);
            return { ...move, target: 'You.', timing: remaining === 1 ? 'At the start of your next turn.'
                : `At the start of your turn in ${remaining} rounds.`,
            detail: `Deals ${amount(value, 'damage')}, then the enemy drops to 1 HP.`,
            response: 'Defeat it now to stop the blast, or build Shield to absorb the damage.' };
        }
        case 'shield': {
            const refill = enemy.name === 'TESSERACT PRIME';
            return { ...move, target: `${enemy.name}.`, detail: refill
                ? (hideValues ? 'Refills its Shield.' : `Refills to ${value} Shield.`)
                : `Gains ${amount(value, 'Shield')}.`, response: enemy.minionRoster?.shouldGateBossDamage?.()
                ? 'Destroy the fragments, starting with the Mender, to expose the core.'
                : 'Use your damage dice before the barrier goes up.' };
        }
        case 'heal':
        case 'heal_ally': {
            const healsAlly = type === 'heal_ally';
            const restore = hideValues ? 'Restores HP.' : `Restores up to ${value} HP.`;
            return { ...move, target: healsAlly ? (aim?.currentHp > 0 ? `${aim.name}.` : 'The chosen ally must survive.') : `${enemy.name}.`,
                detail: restore, response: healsAlly
                    ? 'Defeat the healer or its target before the repair.' : 'Finish the enemy before it repairs, or use a die that reduces healing.' };
        }
        case 'summon_hive': {
            const living = enemy.minionRoster?.count?.() ?? enemy.minions?.filter(unit => unit._isHiveDrone && unit.currentHp > 0).length ?? 0;
            return { ...move, target: 'Missing Hive Drone slots.', detail: hideValues
                ? 'Replaces missing drones.' : `Replaces missing drones up to five. ${living} alive now.`,
            response: 'A defeated drone heals the Hive. If you can survive the swarm, save burst damage for the boss.' };
        }
        case 'reality_overwrite':
            return { ...move, target: 'You and your allies.', detail: 'For one turn, your attacks heal enemies and your healing damages you and your allies.',
                response: 'Use Mana or a defensive die that does not heal. Save attacks and healing until the effect clears.', rules: 'status' };
        case 'debuff':
            return { ...move, target: 'You.', detail: `${value > 0 ? `Deals ${amount(value, 'damage')}. ` : ''}Applies Weak for two turns. Weak halves your damage.`,
                response: value > 0 ? guard : 'Protect yourself and save your biggest attacks until Weak wears off.', rules: 'status' };
        case 'analyse':
            return { ...move, target: 'The first die you play next turn.', detail: 'That die has no effect.',
                response: 'Lead with a die you can spare.' };
        case 'consume':
            return { ...move, target: player?.minions?.some(minion => minion.currentHp > 0)
                ? 'The first living ally in your line.' : 'You, if you have no allies.', detail: 'Consumes an ally to recover HP, or attacks if there is no ally.',
            response: 'Wait to summon if you can defend against the follow-up attack.' };
        case 'summon':
        case 'summon_void':
        case 'summon_glitch':
            return { ...move, target: 'Empty slots on the enemy side.', detail: 'Calls reinforcements.',
                response: 'Ready a defensive die or remove a reinforcement before it can act again.' };
        case 'shield_ally':
        case 'buff_allies':
        case 'buff_voidlings':
        case 'buff':
            return { ...move, target: type === 'buff' || type === 'buff_allies' ? 'The enemy and its allies.' : 'The enemy’s allies.',
                detail: 'Strengthens the targets.', response: 'Target a support unit or finish an enemy before the effect lands.' };
        case 'dispel':
            return { ...move, target: `${enemy.name}.`, detail: 'Removes its status effects.',
                response: 'Use direct damage now or wait to apply effects until after the cleanse.', rules: 'status' };
        case 'charge':
        case 'charging_immolate':
        case 'observer_wait':
        case 'burrow_idle':
            return { ...move, target: `${enemy.name}.`, detail: 'Prepares a follow-up attack.',
                response: 'Check the next intent before committing your damage dice.' };
        case 'stunned':
        case 'idle':
            return { ...move, target: 'No target.', detail: 'The enemy skips this action.',
                response: 'Use the opening to attack, recover or build Mana.' };
        default:
            return move;
    }
}

export function defeatDebrief({ killer, finalHit, playerMaxHp, enemyName }) {
    const cause = finalHit?.cause;
    const attributed = finalHit?.sourceName || (cause ? killer : null);
    const detail = Number.isFinite(finalHit?.amount)
        ? `${attributed ? `${attributed} dealt` : 'You took'} the final ${finalHit.amount} damage.`
        : 'Your HP reached zero. The combat log has no recorded final hit.';
    const drill = enemyName === 'HIVE PROTOCOL' ? 'hive' : enemyName === 'THE ARCHIVIST' ? 'archivist' : null;
    const next = {
        reflection: ['Your attack sent damage back immediately. Check for reflection and build Shield before a heavy attack.', 'status'],
        compiler_overheat: ['The Compiler’s heat bypasses Shield. Heal or finish the fight before ending the turn.', 'sectors'],
        reality_shatter: ['Reality Shatter bypasses Shield at the end of your turn. Recover HP or finish the fight first.', 'sectors'],
        sector_heat: ['Foundry heat hits at the end of your turn and bypasses Shield. Heal or finish the fight first.', 'sectors'],
        self_destruct: ['A primed enemy explodes before your next hand. Defeat it or build Shield with your current hand.', 'status'],
        reality_shift: ['Reality Shift turns healing into damage. Gain Mana or use a defence that does not heal until it wears off.', 'status'],
    }[cause];
    const [response, rules] = next || (drill === 'hive'
        ? ['Inspect Hive Surge before deciding whether to target a drone or the Hive itself.', 'sectors']
        : drill === 'archivist' ? ['Check which mechanic the Archivist has queued. Hold healing and attacks during Reality Shift.', 'status']
            : finalHit?.amount >= playerMaxHp * .6
                ? ['Use a defensive die before a heavy enemy move. If a timing prompt appears, time the block as well.', 'qte']
                : ['Inspect the next enemy move before ending your turn. Choose a defence for the target it shows.', 'dice']);
    return { detail, response, rules, drill };
}
