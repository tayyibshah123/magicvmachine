import { areaDamageToAlly, intentValue, isDirectAttack } from './intent-inspection.js';

const warnings = {
    analyse: ['dice', 'First die cancelled next turn'],
    self_destruct: ['blast', 'Blast at start of next turn'],
    frost_aoe: ['frost', 'Your attacks deal half damage'],
    debuff: ['frost', 'Your attacks deal half damage'],
    reality_overwrite: ['shift', 'Next turn · Attacks heal. Healing hurts.'],
    shield_strip_attack: ['shield', 'Breaks Shield first'],
    mirror_attack: ['info', 'Reflects your last hit'],
    chaotic_act: ['info', 'Gains a random buff'],
    buff_voidlings: ['void', 'Strengthens Voidlings'],
    buff_allies: ['info', 'Raises enemy damage'],
    dispel: ['info', 'Clears enemy effects'],
    charge: ['blast', 'Charging a heavy strike'],
    charging_immolate: ['blast', 'Charging a blast'],
    burrow_idle: ['info', 'Burrowed'],
    stunned: ['info', 'Stunned']
};

// Keep one badge per target. Only collapse to a total when the separate
// groups of hits would run into adjacent health bars on a narrow screen.
function damageLabel(groups) {
    if (groups.some(group => group.damage === '?')) return '?';
    const text = groups.map(({ damage, hits }) => hits > 1 ? `${damage} × ${hits}` : String(damage)).join(' + ');
    if (text.length <= 9) return text;
    return String(groups.reduce((total, { damage, hits }) => total + damage * hits, 0));
}

// Project the displayed turn without rolling targets, advancing the enemy
// queue or exposing already settled damage before the impact animation.
export function collectIntentPreview(game) {
    const { enemy, player } = game;
    const result = { targets: [], notes: [], support: [] };
    const view = actor => game._visibleVitals?.(actor) ?? actor;
    const alive = actor => actor && view(actor).currentHp > 0;
    if (!alive(enemy) || !alive(player) || enemy.showIntent === false) return result;

    const foe = view(enemy);
    const hero = view(player);
    const allies = (hero.minions || []).filter(alive);
    const hostiles = (foe.minions || []).filter(alive);
    const hidden = game._customHideIntentNumbers;
    const scripted = game._scriptedCombat?.();
    const groups = new Map();
    const warn = (kind, text) => {
        if (!result.notes.some(note => note.text === text)) result.notes.push({ kind, text });
    };
    const hit = (target, damage, hits = 1) => {
        if (!(damage > 0) && damage !== '?') return;
        if (!groups.has(target)) groups.set(target, []);
        const list = groups.get(target);
        const last = list.at(-1);
        if (last?.damage === damage) last.hits += hits;
        else list.push({ damage, hits });
    };
    const aid = (target, kind, amount, refill = false) => {
        if (kind === 'shield' && !refill && Number.isFinite(target?.shieldCap)) {
            amount = Math.min(amount, target.shieldCap - view(target).shield);
        }
        if (amount > 0 && alive(target)) {
            const text = hidden ? '?' : (refill ? 'to ' : '+') + amount;
            result.support.push({ target, kind, text });
        }
    };
    let plannedHostiles = hostiles.length;
    let empowerVoid = false;
    if (foe.thorns > 0) warn('info', hidden ? 'Thorns' : `Thorns ${foe.thorns}`);
    const moves = foe.nextIntents?.length ? foe.nextIntents : [foe.nextIntent];
    for (const move of moves) {
        if (!move) continue;
        const { type } = move;
        if (warnings[type]) warn(...warnings[type]);
        if (move.secondary?.type === 'debuff') {
            if (move.secondary.id === 'frail') warn('info', 'You take extra damage');
            if (move.secondary.id === 'weak') warn(...warnings.debuff);
        }
        if (isDirectAttack(type)) {
            if (move.random && allies.length) {
                warn('info', 'Hits a random target');
                continue;
            }
            if (enemy.dimensionActive && allies.length) warn('shift', 'Target may change');
            const target = allies.includes(move.target) ? move.target : player;
            hit(target, intentValue(move, hero, scripted, view(target)), type === 'multi_attack' ? move.hits || 1 : 1);
            continue;
        }
        const value = intentValue(move, hero, scripted);
        switch (type) {
            case 'aoe_sweep': case 'frost_aoe': case 'immolate': case 'cataclysm':
                hit(player, value);
                for (const ally of allies) hit(ally, areaDamageToAlly(type, value));
                break;
            case 'debuff': case 'self_destruct':
                hit(player, value);
                break;
            case 'observer_wait':
                if (!enemy._observePattern) warn('info', 'Preparing a strike');
                break;
            case 'shield':
                if (!value && move.worn) warn('shield', 'Barrier spent');
                else aid(enemy, 'shield', value, enemy.name === 'TESSERACT PRIME');
                break;
            case 'shield_ally':
                for (const minion of hostiles) aid(minion, 'shield', value);
                break;
            case 'heal': case 'heal_ally':
                aid(type === 'heal' ? enemy : move.target, 'heal', value);
                break;
            case 'buff':
                aid(enemy, 'shield', 20);
                warn('shield', hostiles.length ? 'Fortifies allies' : 'Raises enemy damage');
                break;
            case 'summon_void': {
                const count = Math.min(2 - plannedHostiles, Math.max(1, move.count || 1));
                if (count > 0) {
                    warn('void', hidden ? 'Summon Voidlings' : count === 1 ? 'Summon a Voidling' : 'Summon 2 Voidlings');
                    plannedHostiles += count;
                }
                break;
            }
            case 'summon_hive': case 'summon': {
                const surge = type === 'summon_hive';
                const count = surge ? Math.max(0, 5 - plannedHostiles) : Number(plannedHostiles < 2);
                if (count && (surge || enemy.name === 'HIVE PROTOCOL')) {
                    warn('void', hidden ? 'Summon drones' : count === 1 ? 'Summon a drone' : `Summon ${count} drones`);
                } else if (count) warn('void', 'Summon an ally');
                plannedHostiles += count;
                break;
            }
            case 'summon_glitch':
                warn('void', enemy.name === 'THE ARCHIVIST' ? 'Summon a Wraith' : 'Summon a Glitch');
                break;
            case 'buff_voidlings':
                empowerVoid = true;
                break;
            case 'consume':
                if (allies.length) warn('void', 'Consumes your first ally');
                else hit(player, intentValue({ type: 'attack', val: enemy.getEffectiveDamage(enemy.baseDmg) }, hero, scripted));
                break;
        }
    }

    // Hostile shots happen after the main queue. Only show a target when
    // the attack is committed to it. Summons have their own warning.
    let victims = 0;
    for (const minion of hostiles) {
        if (minion._pacifist) continue;
        if (minion.isVoidSpawn && victims < allies.length) {
            victims++;
            warn('void', 'Voidlings consume allies');
            continue;
        }
        if (minion.isVoidSpawn && empowerVoid) {
            // The target is known but the buff amount is rolled on the enemy turn.
            hit(player, '?');
            continue;
        }
        const mirror = enemy.kind === 'mirror';
        const damage = game._hostileShotPower(minion, mirror);
        if (!(damage > 0)) continue;
        if (mirror || minion.isVoidSpawn || minion === enemy._markedDrone || victims >= allies.length) {
            hit(player, damage);
        } else warn('info', 'Hits a random target');
    }
    for (const [target, hits] of groups) {
        result.targets.push({ target, text: hidden ? '?' : damageLabel(hits) });
    }
    return result;
}
