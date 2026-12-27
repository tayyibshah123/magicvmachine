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
        collecting = { kind, feedback: [] };
        this.beats.push(collecting);
    }

    claim(kind = 'hit') {
        const beat = this.beats.find(item => !item.claimed && item.kind === kind);
        if (!beat) return;
        beat.claimed = true;
        return () => {
            beat.arrived = true;
            this.drain();
        };
    }

    drain(finish = false) {
        // A slow frame can retire several projectiles in reverse draw order.
        while (this.beats.length && (finish || this.beats[0].arrived)) {
            const beat = this.beats.shift();
            this.view = this.beats.length ? beat.after : null;
            for (const fn of beat.feedback) fn();
        }
    }
}
