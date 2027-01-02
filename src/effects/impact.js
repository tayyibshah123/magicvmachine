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

// Rules can cause several losses at the same instant (splash,
// shield counters). Keep those together, separate from later volley hits.
export function recordImpact(hit, present) {
    if (!hit.hpLoss && !hit.absorbed) return;
    hit.rank = hit.lethal ? 4 : hit.broken ? 3 : hit.critical && hit.hpLoss ? 2 : hit.hpLoss ? 1 : 0;
    if (!collecting) return present(hit);
    if (collecting.target === hit.target) {
        hit.ricochet = true;
        collecting.absorbed += hit.absorbed;
        collecting.hpLoss += hit.hpLoss;
    }
    collecting.contacts.push({ hit, present });
}

// Resolve now, but keep the returning hit and its sounds on a separate
// contact. Several traits on the same strike share one return flight.
export function settleRicochet(origin, target, amount, resolve) {
    const parent = collecting;
    if (!parent || parent.target || target.currentHp <= 0) return resolve(false);
    const returns = parent.returns ??= [];
    let shot = returns.find(item => item.origin === origin && item.target === target);
    if (!shot) {
        shot = { origin, target, sx: origin.x, sy: origin.y, tx: target.x, ty: target.y,
            before: snapshot([target]).get(target), amount: 0,
            absorbed: 0, hpLoss: 0, feedback: [], contacts: [] };
        returns.push(shot);
    }
    collecting = shot;
    try {
        shot.amount += amount;
        return resolve(true);
    } finally { collecting = parent; }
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
                mana: actor.mana, thorns: actor.thorns, phase: actor.phase,
                incomingDamageMult: actor.incomingDamageMult, charges: actor.charges,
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
    constructor(player, enemy, launch) {
        this.sides = [player, enemy];
        this.launch = launch;
        this.inFlight = [];
        this.view = snapshot(this.sides);
        this.beats = [];
    }

    // A Swarm Beacon ally joins after the action snapshot. Show it in its
    // launch slot until the shot or the return flight reveals its fate.
    addArrival(ally) {
        const owner = this.view.get(this.sides[0]);
        if (!owner || owner.minions.includes(ally)) return;
        owner.minions.push(ally);
        this.view.set(ally, snapshot([ally]).get(ally));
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

    // Only mask the receiver. Outbound volley hits must still reveal their
    // own damage on time, even when two return flights overlap.
    refreshView() {
        this.view = this.settled;
        if (!this.inFlight.length) return;
        this.view = this.settled ? new Map(this.settled) : snapshot(this.sides);
        const player = this.sides[0];
        for (const { target, before } of [...this.inFlight].reverse()) {
            const roster = this.view.get(player);
            this.view.set(target, { ...before, minions: this.view.get(target)?.minions });
            if (target !== player && target.isPlayerSide && !roster.minions.includes(target)) {
                this.view.set(player, { ...roster, minions: [...roster.minions, target] });
            }
        }
    }

    land(shot) {
        shot.arrived = true;
        while (this.inFlight[0]?.arrived) {
            const next = this.inFlight.shift();
            this.refreshView();
            playBeat(next, this.inFlight);
            for (const fn of next.feedback) fn();
        }
    }

    drain(finish = false) {
        // A slow frame can retire several projectiles in reverse draw order.
        while (this.beats.length && (finish || this.beats[0].arrived)) {
            const beat = this.beats.shift();
            this.settled = this.beats.length ? beat.after : null;
            const shots = beat.returns || [];
            this.inFlight.push(...shots);
            this.refreshView();
            playBeat(beat, this.beats);
            for (const fn of beat.feedback) fn();
            for (const shot of shots) {
                if (this.launch && !finish) this.launch(shot, () => this.land(shot));
                else this.land(shot);
            }
        }
        if (finish) while (this.inFlight.length) this.land(this.inFlight[0]);
    }
}

function badge(ctx, text, x, y, color, size = 44) {
    ctx.save();
    ctx.font = `bold ${size}px Rajdhani, sans-serif`;
    const w = (ctx.measureText(text)?.width || text.length * size * .5) + 42;
    const h = size + 25;
    x = Math.max(w / 2 + 16, Math.min(1064 - w / 2, x));
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, 17);
    ctx.fillStyle = '#080d20f5';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 3);
    ctx.restore();
}

export function drawRicochet(ctx, shot, t, still) {
    const { sx, sy, tx, ty, amount } = shot;
    const dir = sx + tx > 1080 ? -1 : 1;
    const bend = Math.min(274, dir > 0 ? 1020 - Math.max(sx, tx) : Math.min(sx, tx) - 60) * dir;
    const mid = (sx + tx) / 2;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.shadowColor = '#ffbb52';
    ctx.shadowBlur = 18;
    ctx.globalAlpha = 1 - t * t;
    const r = still ? 140 : 95 + 100 * ease(t * 2);
    for (let i = 0; i < 3; i++) {
        const y = sy + 82 - i * 15;
        ctx.beginPath();
        ctx.moveTo(sx - r, y - 55);
        ctx.quadraticCurveTo(sx, y + 45, sx + r, y - 55);
        ctx.strokeStyle = i ? '#ffbf4f' : '#fffcdd';
        ctx.lineWidth = 8 - i;
        ctx.stroke();
    }
    if (!still) {
        ctx.shadowColor = '#ff4466';
        ctx.globalAlpha = .95;
        for (const [tail, width, color] of [[1, 3, '#ff668c'], [.26, 19, '#ff477d'], [.15, 8, '#fff9dd']]) {
            ctx.beginPath();
            for (let i = 0; i <= 24; i++) {
                const u = t - Math.min(t, tail) * (1 - i / 24);
                ctx.lineTo(sx + (tx - sx) * u + bend * Math.sin(Math.PI * u), sy + 62 + (ty - sy - 62) * u);
            }
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.stroke();
        }
    }
    ctx.restore();
    badge(ctx, `REFLECT  ${amount}`, mid - dir * 135, (sy + ty) / 2 - 70, '#ffdc95');
}

export function drawReturnResult(ctx, result, age) {
    const { amount, absorbed, hpLoss, tx, ty } = result;
    const x = Math.max(300, Math.min(780, tx));
    const y = Math.min(ty - 286, 938);
    ctx.save();
    ctx.globalAlpha = Math.min(1, (900 - age) / 220);
    badge(ctx, `REFLECT  ${amount}`, x, y - 80, '#ffcd85', 40);
    if (hpLoss && absorbed) {
        badge(ctx, `-${absorbed} Shield`, x - 110, y, '#77eeff');
        badge(ctx, `-${hpLoss} HP`, x + 140, y, '#ff9eb3');
    } else badge(ctx, hpLoss ? `-${hpLoss} HP` : 'BLOCKED', x, y, hpLoss ? '#ff9eb3' : '#77eeff');
    ctx.restore();
    return { x, y: y - 40, halfWidth: absorbed && hpLoss ? 260 : 166, halfHeight: 80 };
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
        grade, cinematic, precise, broken, absorbed, lethal, critical, hpLoss, target,
        dx: x / length, dy: y / length, at: game._sceneMs || 0,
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
    const age = ((game._sceneMs || 0) - hit.at) * hit.pace;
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
    if (cinematic) {
        // Open centre for the damage number. A finishing strike breaks the
        // circle into rays, a critical hit has four longer gold tips.
        const length = Math.min(215, radius) * (.85 + reach * .46);
        const count = hit.lethal ? 8 : 4;
        ctx.fillStyle = hit.critical ? '#ffe186' : hit.lethal ? '#fff5dc' : color;
        ctx.beginPath();
        for (let i = 0; i < count; i++) {
            const tip = length * (i % 2 ? 1.13 : .9);
            ctx.moveTo(length * .55, -5);
            ctx.lineTo(tip, 0);
            ctx.lineTo(length * .55, 5);
            ctx.closePath();
            ctx.rotate(Math.PI * 2 / count);
        }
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
        if (broken) {
            // Separate splinters travel with the existing broken edge.
            ctx.save();
            ctx.rotate((a + b) / 2);
            ctx.fillStyle = '#ecffff';
            ctx.beginPath();
            ctx.moveTo(r + 9, -6);
            ctx.lineTo(r + 26 + spread * 14, 5);
            ctx.lineTo(r + 9, 6);
            ctx.fill();
            ctx.restore();
            ctx.beginPath();
            ctx.arc(0, 0, r, a, b);
        }
        ctx.save();
        ctx.strokeStyle = '#f1ffff';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.restore();
    }
}
