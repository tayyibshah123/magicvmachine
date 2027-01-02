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

function appendHit(list, damage, hits = 1) {
    const last = list.at(-1);
    if (last?.damage === damage) last.hits += hits;
    else list.push({ damage, hits });
}

// Project the displayed turn without rolling targets, advancing the enemy
// queue or exposing already settled damage before the impact animation.
export function collectIntentPreview(game, { groupArea = false } = {}) {
    const { enemy, player } = game;
    const result = { targets: [], notes: [], support: [] };
    const view = actor => game._visibleVitals?.(actor) ?? actor;
    const alive = actor => actor && view(actor).currentHp > 0;
    if (!alive(enemy) || !alive(player) || enemy.showIntent === false) return result;

    const foe = view(enemy);
    const hero = view(player);
    // Spent bots and Hunger sacrifices leave before the enemy acts. Do not
    // promise an interception or a shared hit on a unit that will be gone.
    const bots = player.traits?.minionName === 'Bomb Bot';
    const allies = game.hasPact?.('hunger') ? [] : (hero.minions || []).filter(ally =>
        alive(ally) && (!bots || ally.isDecoy || view(ally).charges > 1));
    const hostiles = (foe.minions || []).filter(alive);
    const hidden = game._customHideIntentNumbers;
    const scripted = game._scriptedCombat?.();
    const groups = new Map();
    let frail = false;
    let bolster = enemy.name === 'THE COMPILER' && enemy._bolsterDamageMult;
    // Use the very same rounding steps as takeDamage. Leave Shield, armour,
    // blocks, dodges and penalties conditional on HP loss out of this number.
    const power = (target, amount, source) => amount === '?' || !(amount > 0) ? amount
        : target._incomingPower?.(amount, source, target === player && frail,
            view(target), allies.length > 0) ?? amount;
    let area;
    const warn = (kind, text) => {
        if (!result.notes.some(note => note.text === text)) result.notes.push({ kind, text });
    };
    const hit = (target, value, hits = 1, source = enemy) => {
        const damage = power(target, value, source);
        if (!(damage > 0) && damage !== '?') return;
        if (!groups.has(target)) groups.set(target, []);
        appendHit(groups.get(target), damage, hits);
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
            // A secondary status resolves before the attack, then remains
            // active for the rest of the queue. Never apply it to live state.
            if (move.secondary.id === 'frail' && !player.isImmuneToStatuses) {
                frail = true;
                warn('info', 'You take extra damage');
            }
            if (move.secondary.id === 'weak') warn(...warnings.debuff);
        }
        if (isDirectAttack(type)) {
            if (move.random && allies.length && !move.intercepted) {
                warn('info', 'Hits a random target');
                continue;
            }
            if (enemy.dimensionActive && allies.length && !move.intercepted) {
                warn('shift', 'Target may change');
                continue;
            }
            const target = allies.includes(move.target) ? move.target : player;
            hit(target, intentValue(move, hero, scripted, view(target)), type === 'multi_attack' ? move.hits || 1 : 1);
            continue;
        }
        let value = intentValue(move, hero, scripted);
        if (type === 'aoe_sweep' && bolster) {
            // Normal queues already include this in effectiveVal. Match the
            // resolver's fallback for a charge armed after intents were set.
            if (!move.bolsterMultiplier) value = intentValue({ type,
                val: Math.floor((move.effectiveVal ?? move.val) * bolster) }, hero, scripted);
            bolster = 0;
        }
        switch (type) {
            case 'aoe_sweep': case 'frost_aoe': case 'immolate': case 'cataclysm': {
                // Separate shared hits before direct damage is aggregated. A
                // second strike on one ally must keep its own target marker.
                const splash = areaDamageToAlly(type, value);
                if (groupArea && allies.length && splash > 0) {
                    area ??= { player: [], allies: new Map(allies.map(ally => [ally, []])) };
                    appendHit(area.player, power(player, value, enemy));
                    for (const ally of allies) appendHit(area.allies.get(ally), power(ally, splash, enemy));
                } else {
                    hit(player, value);
                    for (const ally of allies) hit(ally, splash);
                }
                break;
            }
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
                if (allies.length) {
                    allies.shift();
                    warn('void', 'Consumes your first ally');
                }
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
            hit(player, damage, 1, minion);
        } else warn('info', 'Hits a random target');
    }
    for (const [target, hits] of groups) {
        result.targets.push({ target, text: hidden ? '?' : damageLabel(hits) });
    }
    if (area) {
        const labels = hidden ? ['?'] : Array.from(area.allies.values(), damageLabel);
        result.area = { player: hidden ? '?' : damageLabel(area.player), ally: labels[0] };
        if (labels.some(label => label !== labels[0])) {
            const totals = Array.from(area.allies.values(), hits => hits.reduce((n, hit) => n + hit.damage * hit.hits, 0));
            result.area.ally = Math.min(...totals) + ' to ' + Math.max(...totals);
            result.area.distribution = labels;
        }
    }
    if (player.traits?.vulnerable && !hidden && (area || groups.has(player))) warn('info', 'Unblocked hits +1');
    return result;
}
