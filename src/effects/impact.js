// Only the synchronous rules pass records feedback. Never leave a collector
// installed across an await, a render, or a different action.
let collecting = null;

export function deferImpact(fn) {
    if (!collecting) return false;
    collecting.feedback.push(fn);
    return true;
}

export function atImpact(fn) {
    if (!deferImpact(fn)) fn();
}

// Rules can cause several losses at the same instant (splash, reflection,
// shield counters). Keep those together, separate from later volley hits.
export function recordImpact(hit, present) {
    if (!hit.hpLoss && !hit.absorbed) return;
    hit.rank = hit.lethal ? 4 : hit.broken ? 3 : hit.critical && hit.hpLoss ? 2 : hit.hpLoss ? 1 : 0;
    if (!collecting) return present(hit);
    collecting.contacts.push({ hit, present });
}

function playBeat(beat, later) {
    let lead;
    for (const { hit } of beat.contacts) {
        if (!lead || hit.rank > lead.rank || (hit.rank === lead.rank && hit.hpLoss > lead.hpLoss)) lead = hit;
    }
    const final = !later.some(b => b.contacts.length);
    for (const { hit, present } of beat.contacts) {
        hit.secondary = hit !== lead;
        hit.followup = beat.followup;
        hit.final = final;
        present(hit);
    }
}

function snapshot(sides) {
    const view = new Map();
    for (const side of sides) {
        const minions = [...(side.minions || [])];
        for (const actor of [side, ...minions]) {
            if (!actor) continue;
            view.set(actor, {
                currentHp: actor.currentHp, maxHp: actor.maxHp, shield: actor.shield,
                mana: actor.mana,
                effects: actor.effects?.map(effect => ({ ...effect })),
                minions: actor === side ? minions : undefined,
                nextIntents: actor.nextIntents?.map(intent => intent && { ...intent }),
                nextIntent: actor.nextIntent && { ...actor.nextIntent },
                intentRefreshedAt: actor.intentRefreshedAt
            });
        }
    }
    return view;
}

// One snapshot per *logical* hit, including any reflection, shield or healing.
// A lethal first hit can still be followed by any number of cosmetic strikes.
export class ImpactTimeline {
    constructor(player, enemy) {
        this.sides = [player, enemy];
        this.view = snapshot(this.sides);
        this.beats = [];
    }

    settle(fn) {
        const previous = collecting;
        try {
            this.next();
            return fn();
        } finally {
            collecting = previous;
            // The final contact returns directly to the live, settled state.
        }
    }

    next(kind = 'hit') {
        if (this.beats.length) this.beats.at(-1).after = snapshot(this.sides);
        collecting = { kind, feedback: [], contacts: [],
            followup: kind === 'hit' && this.beats.some(b => b.kind === 'hit' && b.contacts.length) };
        this.beats.push(collecting);
    }

    claim(kind = 'hit') {
        const beat = this.beats.find(item => !item.claimed && item.kind === kind);
        if (!beat) return;
        beat.claimed = true;
        return feedback => {
            if (feedback) beat.feedback.push(() => feedback(beat.contacts));
            beat.arrived = true;
            this.drain();
        };
    }

    drain(finish = false) {
        // A slow frame can retire several projectiles in reverse draw order.
        while (this.beats.length && (finish || this.beats[0].arrived)) {
            const beat = this.beats.shift();
            this.view = this.beats.length ? beat.after : null;
            playBeat(beat, this.beats);
            for (const fn of beat.feedback) fn();
        }
    }
}

// Only the actor artwork moves. Keeping this outside the actors also keeps
// transient contact data out of run saves, collision tests and HUD anchors.
const reactions = new WeakMap();
const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);

export function beginReaction(game, hit) {
    const { target, source, hpLoss, absorbed, broken, lethal, critical, secondary, followup } = hit;
    const grade = lethal ? 'finish' : broken ? 'break' : critical && hpLoss ? 'critical' : hpLoss ? 'hit' : 'guard';
    const cinematic = !secondary && (lethal || broken || (critical && hpLoss > 0));
    const precise = !cinematic && (!hpLoss || secondary || followup);
    const origin = source && source !== target ? source : hit.friendly ? game.enemy : game.player;
    const x = target.x - origin?.x || 0;
    const y = target.y - origin?.y || (x ? 0 : hit.friendly ? 1 : -1);
    const length = Math.hypot(x, y);
    const reaction = {
        grade, cinematic, precise, broken, absorbed, lethal, hpLoss, target,
        dx: x / length, dy: y / length, at: game._combatVisualMs ?? game._sceneMs ?? 0,
        radius: Math.max(42, target.radius || 90) * (hit.friendly ? 1 : 1.6),
        color: broken || !hpLoss ? '#56edff' : critical ? '#ffd76a' : hit.color,
        gen: game._combatGen, pace: game.combatPaceMult || 1
    };
    reactions.set(target, reaction);
    if (!secondary) game._lastContact = reaction;
    return reaction;
}

export function reactionPose(game, target, still) {
    const hit = reactions.get(target);
    if (!hit || hit.gen !== game._combatGen) return;
    const age = ((game._combatVisualMs ?? game._sceneMs ?? 0) - hit.at) * hit.pace;
    if (age < 0 || (age >= 270 && !hit.lethal)) return;
    const force = still || !hit.hpLoss ? 0 : 1.5 * (hit.cinematic ? 1.52 : hit.precise ? .47 : 1);
    const compression = ease(age / 50) * (1 - ease((age - 50) / 85)) * force;
    const kick = ease(age / 119) * (1 - ease((age - 119) / 151)) * force * Math.min(15, hit.radius * .105);
    const fade = hit.lethal && !target.isBoss && target.currentHp <= 0 ? ease((age - 92) / 216) : 0;
    return { x: hit.dx * kick, y: hit.dy * kick, angle: Math.atan2(hit.dy, hit.dx),
        compression, alpha: 1 - fade * .75 };
}

export function drawContact(ctx, hit, age, still) {
    const { dx, dy, radius, target, cinematic, precise, color } = hit;
    const t = Math.min(1, Math.max(0, age / 270));
    const reach = still ? .75 : ease(t * 1.8);
    ctx.save();
    ctx.translate(target.x, target.y);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.globalAlpha *= (1 - t) * (still ? .72 : 1);
    ctx.strokeStyle = color;
    ctx.lineWidth = precise ? 3 : 5;
    ctx.beginPath();
    ctx.arc(0, 0, radius * (.32 + reach * (precise ? .21 : .56)), 0, Math.PI * 2);
    ctx.stroke();
    if (cinematic && !still) {
        const length = radius * (1 + reach * .82);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(-10, 0);
        ctx.lineTo(-length * .17, length);
        ctx.lineTo(10, 0);
        ctx.lineTo(length * .17, -length);
        ctx.closePath();
        ctx.fill();
    }
    ctx.restore();
}

// Draw the lit shield edge facing the source, including horizontal ally hits.
export function drawGuard(ctx, effect, t, still) {
    const { x, y, radius, broken, dx, dy } = effect;
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(-dy, -dx));
    ctx.globalAlpha *= 1 - t;
    ctx.strokeStyle = '#55edff';
    ctx.lineWidth = 12;
    const pieces = broken ? 4 : 1;
    const spread = still ? 0 : ease(t);
    for (let i = 0; i < pieces; i++) {
        const a = -1.08 + i * 2.16 / pieces;
        const b = a + 2.16 / pieces - (broken ? .1 + spread * .13 : 0);
        const r = radius * (broken ? 1 + spread * (i % 2 ? .42 : .27) : 1 - spread * .08);
        ctx.beginPath();
        ctx.arc(0, 0, r, a, b);
        ctx.stroke();
        ctx.save();
        ctx.strokeStyle = '#f1ffff';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.restore();
    }
}
