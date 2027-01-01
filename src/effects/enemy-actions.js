// One effect per committed hit. Artwork follows the same presentation clock
// as reveal, including stalls, slides between slots, and pause/resume.
import { brush, ink, twin, cut, sat, mix, noi, PI, TAU, enemyDesign, bossWidth, bossHeight, bossOffset } from './enemy-art.js';

const { sin, cos, min, max, abs, hypot, atan2 } = Math;
const UNIT = 1080 / 390;
// At normal speed a 1200 ms attack makes contact at exactly 800 ms.
const CONTACT = 2 / 3,
    GRIP = 0.66,
    RETURN = 0.86;
const IDLE = Object.freeze({ u: -1, m: 1, mirrored: false, scale: 1, dx: 0, dy: 0 });
const progress = (e, now) => sat((now - e.startMs) / e.duration);

export function createEnemyAction(game, kind, source, target, options = {}) {
    const { hit = 0, count = 1, contact, returned, spawned = [], heal = false } = options;
    const design = enemyDesign(source, game.sector) || { b: 0, i: 7, boss: false };
    const deploy = spawned.length > 0;
    // Keep full attacks within their existing 1200 ms presentation windows.
    // Smaller attacks retain the old laser, tendril, and tutorial hit timings.
    let duration = 1200;
    if (kind === 'consume') duration = 800;
    else if (kind === 'void_crush') duration = 1030;
    else if (options.minion) duration = 270;
    else if (options.area && !design.boss) duration = 690;
    else if (options.support) duration = 1060;
    else if (game._stagedOnboarding) duration = 750;
    const first = deploy ? spawned[0] : target;
    const right = first && (first.x > source.x || (first.x === source.x && source.minions?.indexOf(first) > 0));
    return {
        type: 'enemy_action',
        kind,
        source,
        target,
        design,
        hit,
        count,
        spawned,
        owner: game.enemy,
        heal,
        secondary: !!options.secondary,
        m: deploy || kind === 'reality_overwrite' || kind === 'aoe_sweep' ? 0 : 1,
        mirrored: !!right,
        onContact: contact,
        onReturn: returned,
        startMs: options.startMs ?? performance.now(),
        duration: max(1, game._combatDelay(duration)),
        impact: kind === 'consume' ? GRIP : kind === 'void_crush' ? 0.68 : CONTACT,
    };
}

// The real spawned actor moves out from a socket in the parent. No
// display-only stand-ins, temporary combat positions, or save mutations.
function detach(e, actor, index, u) {
    const queen = actor.isVoidSpawn,
        hive = actor._isHiveDrone;
    const socket = queen ? 71 * bossWidth(e.source.minions.length) : (hive ? 33 : 25) * UNIT;
    const side = actor.x === e.source.x ? (index || e.mirrored ? 1 : -1) : Math.sign(actor.x - e.source.x);
    const local = sat((u - index * 0.057) / 0.74);
    const q = cut(local, 0.06, 0.94),
        swing = sin(q * PI);
    const dx = (e.source.x + socket * side - actor.x) * (1 - q) + side * 62 * swing;
    const dy = (e.source.y + (queen ? bossOffset - 10 * bossHeight : 88) - actor.y) * (1 - q) - swing * 55;
    return { dx, dy, scale: cut(local, 0.01, 0.45) * (0.65 + 0.35 * q) };
}
export function enemyMotion(effects, actor, reduced = false, now) {
    if (reduced || !actor || !effects?.length) return IDLE;
    for (let i = effects.length - 1; i >= 0; i--) {
        const e = effects[i];
        if (e.type !== 'enemy_action') continue;
        const u = progress(e, (now ??= performance.now()));
        if (u >= 1) continue;
        const index = e.spawned.indexOf(actor);
        if (index >= 0) return { ...IDLE, ...detach(e, actor, index, u) };
        if (e.kind === 'consume' && e.target === actor) return { ...IDLE, scale: 1 - cut(u, 0.53, GRIP) * 0.88 };
        if (e.source === actor && !e.secondary) return { ...IDLE, u, m: e.m, mirrored: e.mirrored };
    }
    return IDLE;
}

export function drawEnemyAction(ctx, e, still, now = performance.now()) {
    const u = progress(e, now);
    // A skipped contact frame must still reveal both settled beats in order.
    if (u >= e.impact && e.onContact) {
        const reveal = e.onContact;
        e.onContact = null;
        reveal();
    }
    if (u >= RETURN && e.onReturn) {
        const reveal = e.onReturn;
        e.onReturn = null;
        reveal();
    }
    if (u >= 1) return true;
    if (e.source && e.target) {
        ctx.save();
        try {
            ctx.translate(e.source.x, e.source.y);
            ctx.scale(UNIT, UNIT);
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            const x = (e.target.x - e.source.x) / UNIT,
                y = (e.target.y - e.source.y) / UNIT;
            if (still) {
                // Keep a stationary reticle at the affected actor only.
                const active = cut(u, 0.18, 0.53) * (1 - cut(u, 0.72, 0.98));
                const color = ink[e.design.b];
                ctx.globalAlpha *= active * 0.72;
                brush(ctx).el(x, y, 24, 24, null, color, u < e.impact ? 1 : 3);
            } else paint(ctx, e, u, x, y);
        } finally {
            ctx.restore();
        }
    }
    return false;
}

const attacks = [
    [
        'Latch',
        'Searchlight',
        'Siphon',
        'Stinger',
        'Piston slam',
        'Swarm',
        'Paper storm',
        'Pulse',
        'Rotor dive',
        'Shard burst',
        'Echo ray',
        'Twin shot',
        'Dive',
        'Shield rush',
        'Pulse',
        'Guard',
        'Curse',
        'Repair',
        'Searchlight',
        'Stinger',
        'Pulse',
        'Slash',
        'Beam',
        'Barrage',
        'Guard',
        'Twin shot',
        'Swarm',
        'Pulse',
        'Strike',
    ],
    [
        'Rotor dive',
        'Fork slam',
        'Pounce',
        'Shield rush',
        'Swarm',
        'Refraction',
        'Searchlight',
        'Paper storm',
        'Feedback',
        'Twin shot',
        'Bite',
        'Spike burst',
        'Charge',
        'Dive',
        'Wheel rush',
        'Baton slam',
        'Bite',
        'Feather storm',
    ],
    [
        'Ice blades',
        'Siphon',
        'Fireline',
        'Ice bloom',
        'Bite',
        'Echo ray',
        'Cargo drop',
        'Ice lance',
        'Ice blades',
        'Phase ray',
        'Twin slash',
        'Frost halo',
        'Echo ray',
        'Harpoon',
        'Twin slash',
        'Breach',
        'Anchor slam',
        'Ice lance',
    ],
    [
        'Hammer',
        'Pulse',
        'Beam',
        'Hammer',
        'Eruption',
        'Ice lance',
        'Arc weld',
        'Twin slash',
        'Swarm',
        'Slash',
        'Fireline',
        'Guard',
        'Bite',
        'Dive',
        'Hammer',
        'Eruption',
        'Fireline',
        'Solar lance',
    ],
    [
        'Bite',
        'Focus',
        'Twin slash',
        'Guard',
        'Spore cloud',
        'Stinger',
        'Pulse',
        'Spore cloud',
        'Swarm',
        'Repair',
        'Stinger',
        'Pounce',
        'Bite',
        'Refraction',
        'Echo ray',
        'Venom',
        'Silk snare',
        'Swarm',
    ],
    [
        'Shard burst',
        'Twin shot',
        'Beam',
        'Lance',
        'Bite',
        'Focus',
        'Pulse',
        'Echo ray',
        'Twin shot',
        'Barrage',
        'Cascade',
        'Repair',
        'Feather storm',
        'Siphon',
        'Bite',
        'Feather storm',
        'Pulse',
        'Judgement',
    ],
    [
        'Bite',
        'Quill',
        'Pulse',
        'Paper storm',
        'Guard',
        'Echo ray',
        'Focus',
        'Searchlight',
        'Dive',
        'Echo ray',
        'Bite',
        'Feather storm',
        'Barrage',
        'Lance',
        'Fireline',
        'Hammer',
        'Paper storm',
        'Judgement',
    ],
];
function eliteImpact(g, r, t, f, c, z, X, Y) {
    const { tr, grad, fade, spark, dot, el, mir, neon, l, aura, path, reg, arch } = brush(g);
    let q = cut(f, 0, 0.85),
        d = 1 - q,
        k = r.b;
    tr(X, Y, 0, () => {
        if (k === 1) {
            if (r.i === 15) {
                for (let j = 1; j <= 3; j++) el(0, 0, (5 + q * 30) * j, (3 + q * 12) * j, null, j % 2 ? c : z, 2);
            }
            if (r.i === 16) {
                for (let side of [-1, 1])
                    tr(
                        0,
                        side * (7 + 64 * d),
                        0,
                        () => {
                            for (let j = -2; j <= 2; j++)
                                path(
                                    [j * 21 - 11, 11, j * 21, -15, j * 21 + 11, 11],
                                    grad(0, 14, 0, -14, '#900624', '#fff5b8'),
                                    z,
                                );
                        },
                        1,
                        side,
                    );
            }
            if (r.i === 17)
                for (let j = 0; j < 7; j++)
                    tr(0, 0, j * 0.91, () => path([-3, 5 + 18 * q, 4, 60 * q, 0, 117 * q], c + '80', c));
        }
        if (k === 2) {
            for (let j = 0; j < 9; j++)
                tr(0, 0, (j * TAU) / 9 + (r.i - 15) * 0.2, () => {
                    let L = (45 + 80 * noi(j * 25 + 7)) * q;
                    path(
                        [-6, 10, 11, L * 0.6, 2, L, -6, L * 0.7],
                        grad(0, 10, 0, L + 3, '#255ba133', '#5ecaffcf', '#eaffff'),
                        '#acecff',
                        1.1,
                    );
                    l([2, 10, 2, L], '#fff', 1.3);
                });
        }
        if (k === 3) {
            aura(0, 0, 90, '#ff8724', 0.62);
            for (let j = 0; j < 8; j++)
                tr(0, 0, (TAU * j) / 8, () => {
                    let L = q * (61 + 40 * noi(j));
                    neon([7, 1, L * 0.4, -7, L * 0.65, 4, L, -6], '#ffab30', 2.6);
                    spark(L, -6, 6, '#fff393');
                });
        }
        if (k === 4) {
            for (let j = 0; j < 10; j++)
                tr(0, 0, (TAU * j) / 10 + q * 0.38, () => {
                    let L = q * 93;
                    l([0, 0, L, 0], c, 1.4);
                    if (r.i === 16)
                        for (let a = 1; a <= 3; a++)
                            l([(L * a) / 3, 0, ((L * a) / 3) * 0.809, ((L * a) / 3) * 0.588], '#fff', 1);
                    else tr(L, 0, t * 3, () => reg(0, 0, 9, 6, z + '6c', c, 1.4));
                });
        }
        if (k === 5) {
            for (let j = 0; j < 4; j++)
                reg(0, 0, 12 + q * (43 + 17 * j), j + 3, null, j % 2 ? z : c, 2, t * 0.81 + q * 0.49);
            for (let j = 0; j < 8; j++) {
                let x = (noi(j + 8) - 0.5) * 163,
                    y = (noi(j + 1) - 0.5) * 122;
                l([x - 26, y, x + 26, y], j % 2 ? z : c, 2.4);
            }
        }
        if (k === 6) {
            for (let j = 0; j < 11; j++)
                tr(0, 0, (j * TAU) / 11 + q * 0.8, () =>
                    tr(0, q * (55 + 47 * noi(j)), t + j, () => {
                        path([-5, -10, 7, -9, 5, 10, -8, 9], '#ffd28c', '#fff', 0.9);
                        for (let h = 0; h < 3; h++) l([-3, -4 + h * 3, 3, -4 + h * 3], '#491b29', 0.8);
                    }),
                );
        }
    });
}

function paint(g, e, u, X, Y) {
    const r = e.design,
        { b, i, boss } = r;
    const { tr, mir, fade, finish, path, l, el, dot, reg, grad, arch, aura, spark, neon } = brush(g);
    const t = u * 1.2,
        pale = '#faffff',
        cyan = '#47faff',
        purple = '#a24dff',
        pink = '#fe398d',
        leaf = '#86ffae',
        gold = '#ffca69',
        black = '#080817';
    const sw = (a, b, h, d) => cut(u, a, b) * (1 - cut(u, h, d));
    const z = twin[b];
    let c = ink[b];
    const glow = (x, y, r, k, a = 0.85, h = r) => {
        if (r > 0.02 && h > 0.02) aura(x, y, r, k, a, h / r);
    };
    function gleam(x, y, r, k) {
        if (r < 0.1) return;
        glow(x, y, 2.6 * r, k, 0.74);
        glow(x, y, 4.6 * r, k, 0.7, r * 0.16);
        glow(x, y, r * 0.24, pale, 0.85, r);
        dot(x, y, r * 0.175, pale);
    }
    function beam(pts, k, r) {
        l(pts, k + '17', r * 6);
        l(pts, k + '48', r * 3);
        l(pts, k, r);
        l(pts, pale, r * 0.34);
    }
    function arc(pts, f, col, w) {
        g.beginPath();
        g.moveTo(pts[0], pts[1]);
        for (let j = 2; j < pts.length; j += 6) g.bezierCurveTo(...pts.slice(j, j + 6));
        if (f) g.closePath();
        finish(f, col, w);
    }
    function hot(x, y, k, r) {
        let d = g.createRadialGradient(x - r * 0.27, y - r * 0.32, 0, x, y, r);
        d.addColorStop(0, pale);
        d.addColorStop(0.15, k);
        d.addColorStop(0.55, k + '67');
        d.addColorStop(1, '#070411');
        dot(x, y, r, d, k + 'af', 0.7);
        glow(x, y, r * 2.5, k, 0.4);
    }
    function shock(x, y, k, a, r = 1, n = 14) {
        if (a < 0 || a > 1) return;
        let progress = 1 - (1 - a) ** 3;
        fade(1 - a, () => {
            glow(x, y, r * 75, k, 0.94);
            gleam(x, y, r * (23 - 20 * a), k);
            el(x, y, (7 + progress * 73) * r, (4 + progress * 24) * r, null, k + '9a', (2.5 - 2 * a) * r, -0.12);
            for (let j = 0; j < n; j++) {
                let az = j * 2.39996,
                    L = (11 + 44 * noi(j)) * progress * r,
                    dx = cos(az),
                    dy = sin(az),
                    X = x + dx * L,
                    Y = y + dy * L + 11 * a * a * r;
                let size = (0.75 + 1.55 * noi(j + 6)) * r;
                l(
                    [X, Y, X + (6 + size * 3) * dx * (1 - a), Y + (6 + size * 3) * dy * (1 - a)],
                    j % 3 ? k : pale,
                    size,
                );
                if (j % 3 === 0) glow(X, Y, 7 * r, k, 0.83);
            }
        });
    }
    function trail(x, y, X, H, q, k, bend, r, dir = 1) {
        if (q <= 0 || q >= 1) return;
        let pts = [],
            b2 = bend * 0.18;
        for (let i = 0; i <= 22; i++) {
            let a = max(0, q - i * 0.023),
                A = sin(PI * a);
            pts.push(mix(x, X, a) + bend * A, mix(y, H, a) + b2 * sin(TAU * a));
        }
        let [x0, y0, x1, y1] = pts,
            dx = x0 - x1,
            dy = y0 - y1;
        for (let i = 0; i < 4; i++)
            l(pts.slice(0, 2 * (23 - i * 5)), [k + '15', k + '29', k + 'af', pale][i], r * [7, 3.2, 1, 0.38][i]);
        for (let j = 0; j < 9; j++) {
            let a = pts[(j + 2) * 4],
                b = pts[(j + 2) * 4 + 1],
                s = j * 0.9 + dir * 14 * q;
            dot(a + sin(s) * r * 1.7, b + cos(s) * r * 1.7, (0.6 * j) / 5, k);
        }
        gleam(x0, y0, r * 2, k);
        return [x0, y0, atan2(dy, dx)];
    }
    function mantle(points, s, wide, light, phase) {
        const N = points.length / 2;
        if (N < 4) return;
        const span = N - 1,
            normalX = [],
            normalY = [],
            radii = [];
        for (let i = 0; i <= span; i++) {
            const start = max(i - 1, 0) * 2,
                end = min(i + 1, span) * 2,
                dx = points[end] - points[start],
                dy = points[end + 1] - points[start + 1],
                d = hypot(dx, dy) || 0.1;
            let q = i / span;
            normalX.push(-dy / d);
            normalY.push(dx / d);
            radii.push(
                wide *
                    (1 - 0.66 * q + 0.15 * sin(q * PI)) *
                    (1 - 0.79 * cut(q, 0.84, 1)) *
                    (1 + 0.04 * sin(14 * PI * q - phase)),
            );
        }
        function contour(j, w, dir = 0) {
            let R = radii[j] * w;
            g[dir ? 'moveTo' : 'lineTo'](points[j * 2] + normalX[j] * R, points[j * 2 + 1] + normalY[j] * R);
        }
        function strip(L, R, col) {
            g.beginPath();
            for (let j = 0; j < N; j++) contour(j, L * s, !j);
            for (let j = span; j >= 0; j--) contour(j, R * s);
            g.closePath();
            finish(col);
        }
        strip(-1.08, 1.08, '#060314c9');
        strip(-1, 1, '#7f69b0');
        strip(-0.93, 0.93, '#151025');
        strip(-0.84, 0.73, '#372852');
        strip(-0.61, 0.42, '#211831');
        strip(-0.68, -0.47, '#514875');
        strip(-0.65, -0.58, '#b6b8db9c');
        strip(0.2, 0.3, '#907abb5c');
        strip(0.82, 0.91, light + '97');
        strip(-0.98, -0.91, '#d7d2ff');
        const jinc = max(2, Math.floor(span / 18));
        for (let j = 2; j < span - 2; j += jinc) {
            let a = normalX[j] * s,
                h = normalY[j] * s,
                r = radii[j],
                x = points[2 * j],
                y = points[2 * j + 1],
                turn = atan2(-a, h);
            tr(x, y, turn, () => {
                const q = j / span;
                arc(
                    [-r * 0.3, -0.86 * r, 0.12 * r, -0.52 * r, 0.36 * r, 0.1 * r, -0.25 * r, 0.72 * r],
                    null,
                    '#080412bb',
                    max(0.48, r * 0.1),
                );
                arc(
                    [-r * 0.45, -0.86 * r, -0.07 * r, -0.6 * r, 0.22 * r, -0.41 * r, 0.1 * r, -0.15 * r],
                    null,
                    '#cfcdff70',
                    0.5,
                );
                if (j % 3 === 2 && q < 0.77) {
                    path(
                        [-0.45 * r, -0.73 * r, -0.64 * r, -1.37 * r, 0.51 * r, -0.72 * r],
                        grad(0, -1.37 * r, 0, -0.73 * r, '#cfbfff', '#191536'),
                        '#c2d5ff81',
                        0.6,
                    );
                }
                let hue = sin(q * 11 + phase + s) > 0.35 ? light : '#b978f5';
                if (r > 2.4) {
                    el(0, 0.73 * r, 0.35 * r, 0.39 * r, '#11071f', hue, 0.73, 0.35);
                    el(0, 0.77 * r, 0.21 * r, 0.23 * r, '#402060', hue + '8c', 0.5, 0.35);
                    dot(-0.12 * r, 0.54 * r, 0.075 * r, pale);
                    if (j % 2 === 0) glow(0, 0.73 * r, r * 1.38, hue, 0.51);
                }
            });
        }
        gleam(points[2 * span], points[2 * span + 1], wide * 0.31, light);
    }
    function folio(x, y, j, k, angle) {
        tr(
            x,
            y,
            angle,
            () => {
                g.beginPath();
                g.moveTo(-12, -17);
                g.bezierCurveTo(-7, -14, 4, -20, 13, -16);
                g.bezierCurveTo(8, -11, 15, 12, 13, 17);
                g.lineTo(-12, 16);
                g.quadraticCurveTo(-8, 2, -12, -17);
                finish(grad(-12, 0, 12, 0, '#c38042', '#fff7b9', '#ffd981', '#6f382e'), '#ffdb65', 0.74);
                for (let i = 0; i < 7; i++)
                    l([-7, -12 + i * 3.5, 8 - noi(i * 5 + j) * 4, -13 + i * 3.5], '#502e27c7', 0.73);
                dot(4, 8, 5, '#6a1a34', '#a24044', 0.6);
                reg(4, 8, 3, 4, null, gold, 0.72);
                glow(-6, -8, 14, gold, 0.32);
            },
            k,
        );
    }

    if (e.kind === 'assimilate') {
        const q = cut(u, 0, CONTACT);
        trail(0, 0, X, Y, q, leaf, Math.sign(X) * 18, 2);
        shock(X, Y, leaf, (u - CONTACT) / 0.33, 0.52, 7);
        return;
    }
    if (e.kind === 'consume') {
        const x = 0,
            y = 0,
            OX = (e.owner.x - e.source.x) / UNIT,
            OY = (e.owner.y - e.source.y) / UNIT;
        gleam(x, y, sw(0.01, 0.16, 0.27, 0.48) * 14, purple);
        let R = cut(u, 0.09, 0.489) * (1 - cut(u, 0.706, 0.842)),
            K = cut(u, 0.566, 0.66),
            V = cut(u, 0.425, 0.564) * (1 - cut(u, 0.664, 0.764));
        const grip = sw(0.467, 0.584, 0.658, 0.76);
        if (R > 0) {
            for (let s of [1, -1]) {
                let arr = [],
                    len = 26,
                    r = (30 - 21 * K) * R,
                    phase = t * 4 + s;
                let ex = mix(x, X + s * r, R),
                    ey = mix(y + 5, Y + s * 6 * (1 - K), R);
                for (let j = 0; j <= len; j++) {
                    let h = j / len,
                        phi = PI * h,
                        dx = (24 + 15 * sin(phase * 0.43)) * (1 - grip * 0.6) * R;
                    arr.push(
                        mix(x + s * 9, ex, h) + s * dx * sin(phi) + 5 * R * sin(2 * phi + phase) * sin(phi),
                        mix(y + 5, ey, h) - R * 17 * sin(phi * 2 + s * 0.3) * sin(phi),
                    );
                }
                for (let j = 1; j < (V > 0.01 ? 19 : 1); j++) {
                    let h = j / 18,
                        a = h * V * (s > 0 ? 4.07 : 3.71);
                    arr.push(ex + s * r * (cos(a) - 1), ey + r * 0.78 * sin(a) - h * V * (6 + s * 9) * (1 - K));
                }
                mantle(arr, s, 10.3 * (1 + 0.22 * grip) * (0.6 + 0.4 * R), K > 0.83 ? cyan : '#d39dff', phase);
            }
            glow(X, Y, 37, purple, 0.44 * grip);
            if (grip > 0.001)
                fade(grip, () => {
                    for (let j = 0; j < 7; j++) {
                        let a = (j * TAU) / 7 + t * 2,
                            r = (32 + 8 * noi(j)) * (1 - K);
                        dot(X + r * cos(a), Y + r * sin(a), 1.3 * noi(j) + 0.43, cyan);
                    }
                });
            if (u < 0.666) gleam(X, Y, 12 * K, cyan);
        }
        shock(X, Y, cyan, (u - 0.66) / 0.16, 0.95, 24);
        if (!e.heal) return;
        let h = cut(u, 0.668, 0.86);
        if (h > 0 && h < 1) {
            let az = 3.2 * cos(PI * h),
                Z = sin(PI * h);
            trail(X, Y, OX, OY, h, leaf, 54, 3.5);
            for (let j = 0; j < 11; j++) {
                let kr = max(0, h - j * 0.016),
                    d = sin(kr * PI),
                    k = (TAU * j) / 11 + az;
                let x2 = mix(X, OX, kr) + 54 * d + cos(k) * 18 * Z,
                    H = mix(Y, OY, kr) + 10 * sin(kr * TAU) + sin(k) * 17 * Z;
                dot(x2, H, 1.6, cyan);
                glow(x2, H, 8, leaf, 0.68);
            }
        }
        shock(OX, OY, leaf, (u - 0.86) / 0.14, 0.84, 21);
        return;
    }
    if (e.kind === 'void_crush') {
        const OY = 0;
        let K = cut(u, 0.1, 0.68);
        for (let i = 0; i < 5; i++) {
            let a = (i * TAU) / 5 - PI / 2,
                J = sw(i * 0.023, 0.29, 0.62, 0.684),
                q = cut(u, i * 0.025, 0.68);
            if (!J) continue;
            let R = (1 - q) * 127 + 4,
                ax = X * q + cos(a + q * TAU) * R,
                H = mix(OY, Y, q) + sin(a + q * TAU) * R * 0.64;
            let arr = [];
            for (let j = 0; j < 27; j++) {
                let V = max(0, q - j / 37),
                    r = (1 - V) * 121 + 8;
                arr.unshift(X * V + cos(a + V * TAU) * r, mix(OY, Y, V) + sin(a + V * TAU) * r * 0.64);
            }
            fade(J, () => {
                mantle(arr, 1, 7, pink, t * 4);
                gleam(ax, H, 9, pink);
            });
        }
        if (K < 1 && K > 0) {
            let h = mix(OY, Y, K),
                R = (1 - K) * 82 + 9;
            glow(X * K, h, R + 10, purple, 0.68);
            dot(X * K, h, R * 0.68, '#040512d6', '#b084ff', 1);
            el(X * K, h, R * 1.27, R * 0.32, null, '#ff93d7', 2, t * 0.8);
        }
        shock(X, Y, pink, (u - 0.68) / 0.32, 1.48, 32);
        if (u > 0.68) {
            let K = cut(u, 0.69, 1);
            fade(1 - K, () => {
                for (let j = 0; j < 17; j++) {
                    let az = (TAU * j) / 17 + K * TAU,
                        D = 95 * (1 - K);
                    dot(X * (1 - K) + cos(az) * D, mix(Y, OY, K) + sin(az) * D, 1 + noi(j) * 1.7, cyan);
                }
            });
        }
        return;
    }
    if (e.spawned.length) {
        e.spawned.forEach((actor, index) => {
            const { dx, dy } = detach(e, actor, index, u);
            const px = (actor.x - e.source.x + dx) / UNIT,
                py = (actor.y - e.source.y + dy) / UNIT;
            const q = sat((u - index * 0.057) / 0.74),
                side = px >= 0 ? 1 : -1;
            const ox = (actor.isVoidSpawn ? 71 * bossWidth(e.source.minions.length) / UNIT : actor._isHiveDrone ? 33 : 25) * side,
                oy = actor.isVoidSpawn ? (bossOffset - 10 * bossHeight) / UNIT : 32;
            const k = actor.isVoidSpawn ? purple : actor._isHiveDrone ? leaf : c;
            if (q < 0.68)
                fade(cut(q, 0, 0.15) * (1 - cut(q, 0.29, 0.68)), () => {
                    for (let j = -1; j <= 1; j++)
                        arc(
                            [ox, oy, ox + side * (23 + j * 9), oy + 11, px - j * 17, py - 17, px, py],
                            null,
                            j ? k : cyan,
                            j ? 1 : 2,
                        );
                    gleam(ox, oy, 10, k);
                });
            shock(ox, oy, k, (q - 0.09) / 0.32, 0.48, 7);
            if (!actor._isHiveDrone) shock(px, py, k, (u - 0.69) / 0.28, 0.52, 7);
        });
        return;
    }
    if (e.kind === 'buff_voidlings') {
        for (const minion of e.source.minions) {
            if (!minion.isVoidSpawn || minion.currentHp <= 0) continue;
            const x = (minion.x - e.source.x) / UNIT,
                y = (minion.y - e.source.y) / UNIT;
            trail(0, 0, x, y, cut(u, 0.08, 0.68), purple, Math.sign(x) * 37, 2.4);
            shock(x, y, cyan, (u - 0.68) / 0.3, 0.74);
        }
        return;
    }
    if (e.kind === 'aoe_sweep' || e.kind === 'frost_aoe' || e.kind === 'immolate') {
        const winter = e.kind === 'frost_aoe';
        const color = winter ? '#7ceaff' : b === 3 || e.kind === 'immolate' ? '#ff740b' : c;
        const A = cut(u, 0.16, CONTACT),
            q = sw(0.04, 0.18, CONTACT, 0.84),
            D = Y * A;
        // Each affected combatant gets the impact at their own slot. Render
        // just one wave front for the whole battlefield, even with five allies.
        if (!e.secondary && q > 0)
            fade(q, () => {
                let reach = 31 + 171 * A,
                    stops = [];
                glow(X * A, D, reach, color, 0.8, 56);
                el(X * A, D, reach, 8 + 13 * A, null, color + 'bb', 2.1);
                for (let i = -13; i <= 13; i++) {
                    let f = i / 13,
                        x = X * A + f * reach,
                        H = D - 11 * f * f + sin(t * 8 + i) * 2;
                    stops.push(x, H);
                    if (winter) {
                        tr(x, H, -0.28 * f, () => {
                            let y = 19 + noi(i) * 49;
                            path(
                                [-7, 0, 0, -y, 7, -11, 0, 8],
                                grad(-5, 0, 8, 0, '#479ff52b', '#c2eeff', '#123652', '#5388d6'),
                                cyan + '82',
                                0.7,
                            );
                            l([0, -y, 2, -5, 0, 8], '#e0fcffcb', 0.85);
                            dot(3, -y - 4, 1.35, pale);
                        });
                    } else {
                        let h = 19 + noi(i + 2) * 22 + abs(27 * sin(t * 6 + i)),
                            w = 8 + A * 3;
                        let dx = 6 * sin(t * 9 + i);
                        arc(
                            [
                                x - w,
                                H,
                                x - w * 2,
                                H - 16,
                                x + dx * 3,
                                H - 23,
                                x + dx,
                                H - h,
                                x + dx * 2,
                                H - h * 0.6,
                                x + w * 2,
                                H - 14,
                                x + w,
                                H,
                            ],
                            grad(0, H, 0, H - h, '#fff5a2', '#ff9800e5', '#ff360169', '#8e160000'),
                        );
                        glow(x, H - 7, 24, color, 0.65, 26);
                        dot(x + dx, H - h * 0.87, 1.1, gold);
                        dot(x + 8, H - h - 5, 1.3, color);
                    }
                }
                beam(stops, color, 3);
            });
        shock(X, Y, color, (u - CONTACT) / 0.31, e.secondary ? 0.56 : 0.84, e.secondary ? 6 : 14);
        return;
    }
    if (e.kind === 'reality_overwrite') {
        let warm = sw(0.02, 0.2, 0.61, 0.74);
        if (warm)
            for (let j = 0; j < 4; j++) {
                let A = (TAU * j) / 4 + t * 0.6;
                tr(0, 0, A, () => {
                    reg(0, 0, 85 + 14 * j, 4, null, c + '62', 1);
                    gleam(0, 86 + 14 * j, warm * 11, c);
                });
            }
        let K = cut(u, 0.15, 0.71);
        if (!K) return;
        for (let j = 0; j < 12; j++) {
            let A = (j * TAU) / 12 + PI * K,
                k = j % 2 ? pink : leaf,
                R = 116 - 42 * K;
            tr(X * K + R * cos(A), mix(0, Y, K) + R * 0.69 * sin(A), 0, () => {
                let q = j % 2 ? K : 1 - K;
                reg(0, 0, 12, 4, black, k, 1);
                l([-5, 0, 5, 0], k, 2);
                l([0, -5 * q, 0, 5 * q], k, 2);
                glow(0, 0, 23, k, 0.45);
            });
        }
        shock(X, Y, c, (u - 0.71) / 0.29, 0.66, 13);
        return;
    }
    if (e.kind === 'analyse' || e.kind === 'archive') {
        const dieX = X,
            dieY = Y,
            move = e.kind === 'analyse' ? 'Analyse' : 'Archive die';
        const K = cut(u, 0.15, 0.64),
            x = mix(0, dieX, K) - sin(PI * K) * 77,
            y = mix(0, dieY, K);
        if (move === 'Analyse') {
            if (K > 0 && K < 1) {
                let r = 14 + 32 * sin(PI * K);
                path([0, 0, x - r, y, x + r, y], grad(0, 0, dieX, y, '#15ecff00', '#15ecff26', '#15ecff59'));
                beam([x - r, y, x + r, y], cyan, 1.4);
                el(x, y, r, 8, null, cyan + 'ab', 1.25);
            }
        } else if (K > 0 && K < 1) {
            trail(0, 0, dieX, dieY, K, gold, -77, 1.4);
            for (let j = 0; j < 3; j++) {
                let a = (j * TAU) / 3 + 7 * K;
                folio(
                    x + sin(a) * 24 * sin(PI * K),
                    y + cos(a) * 29 * sin(PI * K),
                    j,
                    j === 2 ? 1.04 : 0.7,
                    (1 - K) * TAU * (j % 2 ? 1 : -1),
                );
            }
        }
        let q = sw(0.52, 0.64, 0.75, 0.98);
        if (q)
            fade(q, () => {
                for (let j = 0; j < 4; j++)
                    tr(dieX, dieY, (j * PI) / 2, () => {
                        let R = 30 + 20 * (1 - q);
                        beam([R - 13, R, R, R, R, R - 13], c, 1.6);
                    });
            });
        shock(dieX, dieY, c, (u - 0.64) / 0.33, 0.65, 10);
        return;
    }
    if (['shield', 'buff', 'dispel', 'heal', 'repair', 'charge'].includes(e.kind)) {
        const move = b === 3 ? 'Fortify' : b === 0 ? 'Plating' : 'Barrier';
        // Match each armature's actual width when escorts flank a boss.
        const allies = e.source.minions?.length || 0;
        const scale = boss ? bossWidth(allies) / UNIT : 0.62;
        fade(1 - cut(u, 0.75, 1), () =>
            tr(
                0,
                boss ? bossOffset / UNIT : 0,
                0,
                () => {
                    let isPlate = move === 'Plating',
                        isMech = move === 'Fortify',
                        blue = isMech ? '#ff9041' : isPlate ? '#ff4f60' : cyan;
                    let k = cut(u, 0.06, 0.68);
                    if (!k) return;
                    if (e.kind === 'heal' || e.kind === 'repair') {
                        for (let j = 0; j < 9; j++)
                            tr(0, 0, (j * TAU) / 9 + 2 * k, () => spark(116 * (1 - k), 0, 6, '#82ffd1'));
                        shock(0, 0, leaf, (u - 0.68) / 0.31, 0.85);
                        return;
                    }
                    if (isPlate || isMech) {
                        tr(0, 0, 0, () =>
                            mir(() => {
                                tr((1 - k) * 145, 0, 0, () => {
                                    for (let i = 0; i < 4; i++) {
                                        let d = 52 + abs(i - 1.5) * 21,
                                            h = -75 + 50 * i;
                                        let f = grad(
                                            133,
                                            h - 18,
                                            124,
                                            h + 21,
                                            '#b88475',
                                            '#482a31',
                                            '#110f1d',
                                            '#41333c',
                                            '#0a0a14',
                                        );
                                        path(
                                            [
                                                d,
                                                h,
                                                128,
                                                h - 25,
                                                157,
                                                h - 8,
                                                162,
                                                h + 10,
                                                143,
                                                h + 28,
                                                d + 8,
                                                h + 15,
                                            ],
                                            f,
                                            '#cc996c',
                                            0.86,
                                        );
                                        l([d + 11, h + 4, 125, h - 15, 149, h - 4], blue, 1.6);
                                        glow(130, h - 8, 15, blue, 0.63);
                                        dot(d + 18, h + 8, 2.4, '#755354', '#dca273', 0.75);
                                    }
                                });
                            }),
                        );
                    } else {
                        for (let j = 0; j < 7; j++) {
                            let A = (j * TAU) / 7 + (1 - k) * 0.9,
                                dist = 102 + (1 - k) * 114;
                            tr(0, 0, A, () => {
                                let panel = grad(
                                    dist - 31,
                                    0,
                                    dist + 18,
                                    0,
                                    '#18aaff05',
                                    '#1886ff22',
                                    '#2af9ff65',
                                );
                                path(
                                    [
                                        dist - 20,
                                        -35,
                                        dist + 2,
                                        -47,
                                        dist + 13,
                                        -27,
                                        dist + 13,
                                        27,
                                        dist + 2,
                                        47,
                                        dist - 20,
                                        35,
                                    ],
                                    panel,
                                    cyan + 'b1',
                                    1,
                                );
                                for (let i = -2; i <= 2; i++) reg(dist, i * 13, 7, 6, null, cyan + '89', 0.8);
                            });
                        }
                    }
                    if (k > 0.9)
                        fade(cut(u, 0.57, 0.72), () => {
                            el(0, 0, 144, 106, blue + '0d', blue + '73', 2);
                            el(0, 0, 148, 107, null, pale + '66', 0.7);
                            let a = (u - 0.58) * PI * 2;
                            gleam(144 * cos(a), 106 * sin(a), 6, blue);
                        });
                    shock(0, 0, blue, (u - 0.68) / 0.31, 0.74, 13);
                },
                scale,
                boss ? bossHeight / UNIT : scale,
            ),
        );
        return;
    }

    if (e.kind === 'rewind') {
        shock(0, 0, pink, (u - 0.29) / 0.24, 0.83);
        let a = sw(0.24, 0.37, 0.76, 0.98),
            R = cut(u, 0.34, 0.72);
        if (a > 0)
            fade(a, () => {
                tr(0, 0, -R * TAU, () => {
                    for (let j = 0; j < 5; j++)
                        arch(0, 0, 91 + j * 2, PI * j * 0.31, PI * j * 0.31 + 4.8, gold + 'b1', 0.83);
                    for (let j = 0; j < 60; j++)
                        tr(0, 0, (TAU * j) / 60, () => {
                            let r = j % 5 ? 4 : 12;
                            l([93 - r, 0, 94, 0], gold, j % 5 ? 0.86 : 2.3);
                        });
                    beam([0, 0, 82, 0], gold, 1.6);
                });
                for (let j = 0; j < 12; j++) {
                    let A = (j * TAU) / 12 + R * TAU,
                        rad = 137 * (1 - R) + 10;
                    folio(rad * cos(A), rad * sin(A), j, 0.47, A);
                }
            });
        shock(0, 0, leaf, (u - 0.72) / 0.26, 0.82, 14);
        return;
    }

    const q = cut(u, 0.31, CONTACT),
        charged = sw(0.02, 0.3, 0.34, 0.51),
        s = e.hit % 2 ? -1 : 1;
    const offset = max(-1, min(1, e.hit - (e.count - 1) * 0.5));
    if (boss || e.kind === 'void_drain' || e.kind === 'stinger' || e.kind === 'wraith') {
        const power = e.kind === 'purge_attack',
            paper = e.kind === 'wraith' || (b === 6 && !e.kind.startsWith('heat')),
            stinger = e.kind === 'stinger' || b === 4,
            drain = e.kind === 'void_drain' || b === 2;
        const h = boss ? 8 : 0,
            x = boss ? offset * (b === 0 ? 85 : 36) : 0;
        const hue = power ? gold : drain ? purple : stinger ? leaf : paper ? gold : b === 6 ? '#ff652d' : c;
        if (charged) gleam(x, h, (power ? 28 : boss ? 16 : 8) * charged, hue);
        if (stinger || paper || e.kind === 'heat') {
            const p = trail(x, h, X, Y, q, hue, (stinger ? 37 : 73) * s, stinger ? 2 : 3.4, s);
            if (p) {
                const [px, py, a] = p;
                if (stinger)
                    tr(px, py, a, () => {
                        path(
                            [17, 0, -5, -5, -15, -10, -8, 0, -15, 10, -5, 5],
                            grad(0, -5, 0, 6, '#2a3710', leaf, '#0a2e15'),
                            '#cbf889',
                            1,
                        );
                        gleam(11, 0, 4, leaf);
                    });
                else if (paper) folio(px, py, e.hit, 0.64 + q * 0.24, q * TAU * 1.4);
                else {
                    hot(px, py, hue, 14);
                    gleam(px, py, 11, gold);
                }
            }
        } else if (q > 0 && u < CONTACT + 0.11) {
            fade(1 - cut(u, CONTACT, CONTACT + 0.11), () => {
                const dx = X - x,
                    dy = Y - h,
                    px = x + dx * q,
                    py = h + dy * q;
                if (power || drain || b === 5) {
                    for (let j = 0; j < 3; j++) {
                        const pts = [];
                        for (let n = 0; n <= 19; n++) {
                            const f = (n * q) / 19;
                            pts.push(
                                x + dx * f + sin(f * 21 + (TAU * j) / 3 - t * 8) * 21 * sin(PI * f),
                                h + dy * f,
                            );
                        }
                        beam(pts, hue, 0.98);
                    }
                }
                beam([x, h, px, py], hue, power ? 8 : b === 0 ? 4 : 2.75);
                if (power) {
                    glow(px, py, 88, hue, 0.88);
                    glow(x, h, 100, hue, 0.78);
                }
                gleam(px, py, power ? 18 : 10, hue);
            });
        }
        if (e.kind === 'void_drain') trail(X, Y, x, h, cut(u, CONTACT, 0.995), cyan, -23, 1.5);
        shock(X, Y, hue, (u - CONTACT) / 0.25, power ? 1.55 : boss ? 0.89 : 0.53, power ? 24 : 12);
        return;
    }
    const spell = attacks[b]?.[i] || 'Pulse',
        k = b,
        hotShot = ['Fireline', 'Solar lance', 'Eruption'].includes(spell);

    if (hotShot) c = '#ff9136';
    if (/Ice|Frost/.test(spell)) c = '#74eaff';
    const melee = /slam|rush|Bite|Slash|slash|Pounce|Hammer|Charge|Breach|Strike|Dive|dive/.test(spell);
    const rays = /ray|Beam|Focus|lance|Feedback|Searchlight|Lance|Arc/.test(spell);
    const blade = /Feather|Paper|Quill|Ice|Spike|Harpoon|Shard/.test(spell);
    const x = offset * 42,
        targetX = X;
    if (charged) {
        aura(x, 20, 42, c, charged * 0.6);
        spark(x, 20, 10 * charged, z);
    }
    if (q > 0 && q < 1) {
        const bend = melee ? 54 : rays ? 0 : 28 + (i % 6) * 8;
        function point(h) {
            return [mix(x, targetX, h) + sin(h * PI) * bend * s, mix(20, Y, h) - sin(h * TAU) * 6];
        }
        let points = [];
        for (let f = 0; f <= 12; f++) points.push(...point(q * (rays ? f / 12 : 0.46 + (0.54 * f) / 12)));
        let [X, Z] = point(q);
        if (melee) {
            let f = sin(q * PI),
                w = 24 + f * 47;
            for (let a of [-1, 1])
                tr(
                    X,
                    Z,
                    q * 0.45 * s,
                    () => {
                        g.beginPath();
                        g.moveTo(-w, 0);
                        g.quadraticCurveTo(0, 51, w, 0);
                        g.quadraticCurveTo(0, 73, -w, 0);
                        g.fillStyle = a < 0 ? c : '#ffffff';
                        g.fill();
                    },
                    a < 0 ? 1 : 0.77,
                    0.87,
                );
        } else if (blade) {
            tr(X, Z, Math.atan2(Z - points[21], X - points[20]), () => {
                neon([-31, 0, 12, 0], c, 2);
                path([14, 0, -6, -6, -19, 0, -6, 6], z, '#ffffff', 1);
                l([-17, 0, 8, 0], '#ffffff', 1);
            });
        } else if (spell === 'Swarm' || spell === 'Stinger') {
            tr(X, Z, Math.sin(PI * q) * s * 0.4, () => {
                let f = sin(t * 51) * 5;
                mir(() => {
                    path([0, -3, 17, -9 + f, 11, 1, 0, 5], grad(0, -5, 12, 5, c, '#190d23'), z, 0.8);
                    l([5, -1, 11, 1], c, 1);
                });
                path([0, -9, 6, -4, 4, 6, 0, 12, -4, 6, -6, -4], k === 3 ? '#45141b' : '#060926', z);
                spark(0, 0, 5, c);
            });
        } else if (spell === 'Cargo drop') {
            tr(X, Z, q * 0.42 - 0.31, () => {
                path(
                    [-23, -14, 20, -14, 22, 11, 16, 17, -22, 17],
                    grad(0, -12, 0, 18, '#78e9ff', '#0d3351', '#041122'),
                    z,
                    1.7,
                );
                for (let i = -17; i <= 15; i += 6) l([i, -9, i, 11], '#9aedff', 1.6);
                l([-21, 16, 19, 16], '#ffb659', 2.7);
            });
        } else if (spell === 'Cascade' || spell === 'Refraction') {
            for (let h = -2; h <= 2; h++) {
                let d = sin(PI * q),
                    az = t * 2 + (h * TAU) / 5;
                let x = X + cos(az) * 44 * d,
                    y = Z + sin(az) * 20 * d;
                l([X, Z, x, y], c + 'a0');
                reg(x, y, 5 + 4 * d, 4, h % 2 ? c : z, '#ffffff', 1, az);
            }
        } else if (hotShot) {
            for (let h = 0; h < 16; h++) {
                let w = noi(h * 23 + 8),
                    v = (t * 4 + w) % 1,
                    l = sin(h * 3 + t * 4) * 24 * v;
                dot(X + l, Z - 64 * v, 6 * (1 - v) + 0.5, h % 2 ? '#ff7230' : '#ffe65e');
            }
            aura(X, Z, 40, c, 0.85);
            spark(X, Z, 15, '#ffe781');
        } else {
            neon(points, c, rays ? 4 : 2);
            if (rays) neon([x, 20, X, Z], z, 1.15);
            else dot(X, Z, 10, c);
        }
        spark(X, Z, rays ? 13 : 7, c);
    }
    const f = (u - CONTACT) / 0.26;
    shock(X, Y, c, f, 0.79, 11);
    if (r.elite && f >= 0 && f <= 1) fade(1 - f, () => eliteImpact(g, r, t, f, c, z, X, Y));
}
