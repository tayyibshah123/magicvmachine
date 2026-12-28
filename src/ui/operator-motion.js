import { paintOperator } from '../effects/facets.js';

// Every portrait uses the game loop. Updating the class reuses the canvas, and
// removing the canvas retires its entry without a timer or observer per card.
const portraits = new Map();
const colours = ['#53fff6', '#ffe4ae', '#c79aff', '#ff486e', '#ff983b', '#73ffb3'];
const tint = new Map(['tactician', 'sentinel', 'arcanist', 'bloodstalker', 'annihilator', 'summoner']
    .map((id, i) => [id, colours[i]]));

function render(entry, low) {
    const { ctx, canvas, id, radius, outcome, elapsed } = entry;
    const w = canvas.width, h = canvas.height;
    const enter = Math.min(1, elapsed / 430);
    const lost = outcome === 'defeat' ? Math.min(1, elapsed / 760) : 0;
    const won = outcome === 'victory' ? Math.min(1, elapsed / 650) : 0;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    try {
        ctx.translate(w / 2, h / 2);
        if (!outcome) {
            const rise = (1 - enter) ** 3;
            ctx.translate(0, radius * .13 * rise);
            ctx.globalAlpha = 1 - rise * .42;
        }
        if (!low && radius > 60) {
            if (!entry.glow) {
                const colour = tint.get(id) || colours[0];
                entry.glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1.44 * radius);
                entry.glow.addColorStop(0, colour + '35');
                entry.glow.addColorStop(1, colour + '00');
            }
            ctx.fillStyle = entry.glow;
            ctx.fillRect(-w / 2, -h / 2, w, h);
        }
        paintOperator(ctx, id, 0, 0, radius, 0, 0, {
            time: elapsed + 1, low, victory: won, defeat: lost
        });
    } finally {
        ctx.restore();
    }
}

export function bindPortrait(canvas, id, radius, outcome = '') {
    const ctx = canvas?.getContext('2d');
    if (!ctx?.clearRect) return;
    const entry = { canvas, ctx, id, radius, outcome, elapsed: 0, interval: 0 };
    portraits.set(canvas, entry);
    render(entry, true);
}

export function tickPortraits(deltaMs, low, detailOpen) {
    if (document.hidden) return;
    for (const [canvas, entry] of portraits) {
        if (!canvas.isConnected) {
            portraits.delete(canvas);
            continue;
        }
        entry.interval += deltaMs;
        const fps = low ? 16 : canvas.width < 200 ? 20 : 30;
        if (entry.interval + 0.5 < 1000 / fps) continue;
        const step = Math.floor((entry.interval + .5) * fps / 1000) * 1000 / fps;
        entry.interval -= step;
        if ((detailOpen && canvas.id === 'select-portrait') || canvas.closest('.hidden, [hidden]')) continue;
        if (canvas.checkVisibility ? !canvas.checkVisibility({ visibilityProperty: true }) : !canvas.offsetWidth) continue;
        entry.elapsed += step;
        render(entry, low);
        if (entry.outcome === 'defeat' && entry.elapsed >= 760) {
            canvas.remove();
            portraits.delete(canvas);
        }
    }
}

export function outcomePortrait(host, id, outcome) {
    if (!host || !id) return;
    host.querySelector('.operator-outcome')?.remove();
    const canvas = document.createElement('canvas');
    canvas.className = 'operator-outcome ' + outcome;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.width = canvas.height = 232;
    host.append(canvas);
    bindPortrait(canvas, id, 78, outcome);
}
