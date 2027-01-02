import { BOSS_DATA, CONFIG, ELITE_AFFIXES } from '../constants.js';
// Coordinates in the boss arenas use a 390 by 694 stage. Each rig is drawn in local space.

const glows = new Map();

const ink = ['#ff3455', '#22e8ff', '#a683ff', '#ff6927', '#42ffa6', '#fa80ec', '#ffc25d'];
const twin = ['#ffb866', '#ff497a', '#47fff2', '#ffe25c', '#c26aff', '#71eaff', '#ff5286'];
const PI = Math.PI,
    TAU = PI * 2,
    { sin, cos, abs, pow, min, max, sqrt } = Math;
const sat = (x) => min(1, max(0, x)),
    sm = (x) => ((x = sat(x)), x * x * (3 - 2 * x)),
    mix = (x, y, z) => x + (y - x) * z,
    cut = (x, a, b) => sm((x - a) / (b - a));
const noi = (i) => {
    let v = sin(831.35 * i + 3.67) * 7328.44;
    return v - Math.floor(v);
};
function brush(g) {
    const box = (x, y, w, h, f) => {
        g.fillStyle = f;
        g.fillRect(x, y, w, h);
    };
    function tr(x, y, r, fn, s = 1, h = s) {
        g.save();
        g.translate(x, y);
        g.rotate(r);
        g.scale(s, h);
        fn();
        g.restore();
    }
    function mir(fn) {
        for (let s of [-1, 1]) tr(0, 0, 0, () => fn(s), s, 1);
    }
    function fade(a, f) {
        g.save();
        g.globalAlpha *= sat(a);
        f();
        g.restore();
    }
    function finish(f, c, w = 1) {
        if (f) {
            g.fillStyle = f;
            g.fill();
        }
        if (c && w > 0) {
            g.strokeStyle = c;
            g.lineWidth = w;
            g.stroke();
        }
    }
    function path(v, f, c, w = 1) {
        g.beginPath();
        g.moveTo(v[0], v[1]);
        for (let i = 2; i < v.length; i += 2) g.lineTo(v[i], v[i + 1]);
        if (f) g.closePath();
        finish(f, c, w);
    }
    const l = (p, c, w = 1) => path(p, null, c, w);
    function el(x, y, a, b, f, c, w = 1, r = 0) {
        g.beginPath();
        g.ellipse(x, y, abs(a), abs(b), r, 0, TAU);
        finish(f, c, w);
    }
    const dot = (x, y, a, f, c, w) => el(x, y, a, a, f, c, w);
    const reg = (x, y, r, n, f, c, w = 1, a = 0) => {
        let p = [];
        for (let j = 0; j < n; j++) p.push(x + cos((j * TAU) / n + a) * r, y + sin((j * TAU) / n + a) * r);
        path(p, f, c, w);
    };
    function grad(x, y, x1, y1, ...cols) {
        let q = g.createLinearGradient(x, y, x1, y1);
        cols.forEach((c, i) => q.addColorStop(i / (cols.length - 1), c));
        return q;
    }
    function aura(x, y, r, c, a = 1, h = 1) {
        if (r < 0.1 || a <= 0) return;
        let disc = glows.get(c);
        if (!disc) {
            disc = document.createElement('canvas');
            disc.width = disc.height = 192;
            const ctx = disc.getContext('2d');
            const q = ctx.createRadialGradient(96, 96, 0, 96, 96, 96);
            q.addColorStop(0, c);
            q.addColorStop(0.47, c + '51');
            q.addColorStop(1, c + '00');
            ctx.fillStyle = q;
            ctx.fillRect(0, 0, 192, 192);
            if (glows.size < 96) glows.set(c, disc);
        }
        const prev = g.globalAlpha;
        g.globalAlpha *= sat(a);
        // The disc is a smooth radial falloff. Bilinear sampling avoids building
        // a mip chain for each tiny glow. Keep the scene filter for detailed art.
        const quality = g.imageSmoothingQuality;
        g.imageSmoothingQuality = 'low';
        g.drawImage(disc, x - r, y - r * h, 2 * r, 2 * r * h);
        if (quality !== undefined) g.imageSmoothingQuality = quality;
        g.globalAlpha = prev;
    }
    function neon(v, c, w = 1) {
        l(v, c + '27', w * 6);
        l(v, c + '66', w * 2.4);
        l(v, c, w);
        if (w > 1.8) l(v, '#fcffff', w * 0.32);
    }
    function spark(x, y, r, c) {
        aura(x, y, r * 2, c, 0.68);
        aura(x, y, r * 4, c, 0.75, 0.09);
        path([x, y - r, x + r * 0.19, y, x, y + r, x - r * 0.19, y], '#fffdea');
        dot(x, y, r * 0.18, 'white');
    }
    function text(str, x, y, px, c = '#f5fdff', a = 'center') {
        g.textAlign = a;
        g.textBaseline = 'middle';
        g.font = 'bold ' + px + 'px system-ui,sans-serif';
        g.fillStyle = c;
        g.fillText(str, x, y);
    }
    function arch(x, y, r, a, b, c, w) {
        g.beginPath();
        g.arc(x, y, r, a, b);
        finish(null, c, w);
    }
    g.lineJoin = 'round';
    g.lineCap = 'round';
    return { tr, mir, fade, finish, box, path, l, el, dot, reg, grad, aura, neon, spark, text, arch };
}
function world(g, b, v, p, t) {
    const { tr, mir, fade, box, path, l, el, dot, reg, grad, aura, neon, spark, text, arch } = brush(g);
    let c = ink[b],
        z = twin[b],
        mid = ['#601334', '#763761', '#153f67', '#6a2435', '#123a44', '#432e78', '#513141'][b];
    box(0, 0, 390, 694, grad(0, 0, 0, 540, '#070919', mid, '#090c22', '#060719'));
    aura(195, 218, 226, z, 0.22 + 0.05 * p);
    tr(195, 204, 0, () => {
        if (b === 1) {
            let x = [80, -72, 0][v];
            dot(x, -40, 87, grad(0, -121, 0, 44, '#ed5675', '#fb9575', '#ffc071'));
            for (let i = 0; i < 19; i++) box(x - 87, i * 6 - 60, 174, 1 + i * 0.08, '#50265789');
            for (let j = 0; j < 3; j++)
                for (let i = 0; i < 20; i++) {
                    let n = 46 * j + i + v * 7,
                        w = 10 + noi(n) * 27,
                        Y = -135 + noi(n + 4) * 96 + 76 * j + (9 - abs(i - 9)) * 9,
                        X = i * 23 - 228;
                    let f = ['#482544', '#271c40', '#0e122d'][j];
                    box(X, Y, w, 260 - Y, f);
                    box(X + w * 0.3, Y - 4, w * 0.6, 9, f);
                    box(X + w * 0.52, Y - 23, 1, 23, f);
                    dot(X + w * 0.52, Y - 23, 1, z);
                    for (let k = 0; k < 11; k++)
                        if (noi(n + k * 40) > 0.53) box(X + 2, Y + 5 + k * 8, w * 0.53, 1, (k % 2 ? c : z) + '72');
                }
            mir(() => {
                l([197, 17, 117, 99, 117, 158], c + '79', 1);
                path([195, 25, 128, 100, 128, 159, 195, 159], '#090d20');
            });
        } else if (b === 2) {
            for (let i = 0; i < 14; i++) {
                let x = -230 + noi(i + v * 22) * 487;
                path([x, -204, x + 45, -204, x + sin(i) * 59, 77], grad(x, -204, x, 77, '#59edff36', '#6caff400'));
            }
            for (let j = 0; j < 2; j++)
                for (let i = 0; i < 15; i++) {
                    let x = -215 + i * 33 - 20 * j,
                        y = 100 + j * 30 - noi(i * 7 + v + 13 * j) * 130 - abs(x) * 0.4;
                    path(
                        [x - 20, 154, x, y + 24, x + 11, y, x + 18, y + 33, x + 58, 154],
                        j ? '#0d1533' : '#1c4260',
                        '#62d8ff68',
                    );
                    path([x - 20, 154, x, y + 24, x + 11, y, x - 3, y + 66], j ? '#27507b' : '#2b6995');
                }
            mir(() => {
                l([195, -113, 159, -123, 130, -91, 129, -21], '#090f28', 4);
                for (let j = 0; j < 6; j++) el(130, j * 12 - 62, j % 2 ? 2 : 5, 8, null, '#080d20', 3);
            });
            for (let i = 0; i < 23; i++) box(390 * noi(i) - 195, 119 + i * 1.8, 10 + noi(i + 3) * 57, 1, '#6adbf84a');
        } else if (b === 3) {
            aura(0, 131, 231, '#ff570c', 0.88, 0.65);
            mir(() => {
                for (let i = 0; i < 5; i++) {
                    let x = 186 - i * 32,
                        y = -170 + noi(i + v * 4) * 157;
                    box(x, y, 25, 400, '#180f21');
                    for (let k = 0; k < 12; k++) box(x, y + 8 + k * 14, 25, 3, '#392036');
                    box(x - 8, y - 12, 45, 10, '#1b1020');
                    box(x - 4, y, 3, 318, '#ff4f12b9');
                    box(x - 3, y, 1, 299, '#ffcb6b');
                    aura(x, y, 45, c, 0.5);
                }
                for (let k = 0; k < 2; k++)
                    tr(178 - k * 66, 0, 0.19, () => {
                        for (let j = -12; j < 11; j++) el(0, j * 18, 6 - 4 * (j % 2 === 0), 13, null, '#130e20', 4);
                    });
            });
            for (let i = 0; i < 17; i++) box(390 * noi(i) - 195, 119 + i * 3, 10 + noi(i + 3) * 57, 1, '#ff94478a');
        } else if (b === 4) {
            for (let j = -6; j < 6; j++)
                for (let i = -7; i < 8; i++) {
                    let x = i * 36,
                        y = j * 41 + (i % 2 ? 21 : 0),
                        q = noi(j * 9 + i + v * 43);
                    reg(x, y, 22, 6, q > 0.68 ? '#184340' : '#0c202c', c + '44', 1.8);
                    if (q > 0.75) el(x, y, 6, 13, c + '38');
                }
            mir(() => {
                for (let j = 0; j < 6; j++) {
                    let x = 195 - j * 26;
                    path(
                        [x + 70, 161, x - 19, 161, x - 33, 82 + j * 9, x + 31, 18 + 22 * j, x + 11, 93],
                        j % 2 ? '#0b1021' : '#101f29',
                        '#32ef9470',
                    );
                    el(x + 12, 90 + 12 * j, 3, 13, c + '84', null, 0, 0.5);
                }
            });
        } else if (b === 5) {
            for (let i = 0; i < 12; i++)
                reg(0, 0, 34 + i * 20, 4, null, i % 2 ? z + '58' : c + '58', 1, v * 0.29 + t * 0.04 + i * 0.125);
            mir(() => {
                for (let i = 0; i < 12; i++) {
                    let x = 225 - noi(i * 3 + 9) * 110,
                        y = 191 * noi(i * 7 + v + 2) - 132;
                    path(
                        [x - 31, y, x, y - 37, x + 16, y + 12, x + 1, y + 69],
                        grad(x, y - 37, x, y + 69, '#8f73eb', '#100b2c', '#100c29'),
                        '#baacfc99',
                    );
                    l([x - 31, y, x + 1, y + 69, x, y - 37], z + '88');
                }
            });
        } else if (b === 6) {
            for (let j = 0; j < 4; j++)
                mir(() => {
                    let x = 55 + j * 43;
                    arch(0, 22, x, PI, TAU, '#100d20', 17);
                    arch(0, 22, x, PI, TAU, '#aa7c55', 1);
                    box(x - 10, 22, 20, 151, '#171023');
                    box(x - 10, 22, 2, 164, '#a6754a');
                });
            mir(() => {
                for (let k = 0; k < 3; k++) {
                    let x = 190 - k * 26;
                    box(x - 12, -211, 26, 421, '#190f21');
                    for (let j = -5; j < 6; j++) {
                        box(x - 11, j * 32, 24, 2, '#81543b');
                        for (let n = 0; n < 6; n++)
                            box(
                                x - 11 + n * 4,
                                j * 32 - 2,
                                3,
                                -10 - 17 * noi(n + j * 11 + k),
                                ['#472633', '#63373b', '#342335', '#9d603a'][abs(n + j * 2) % 4],
                            );
                    }
                }
            });
            aura(0, 60, 131, c, 0.47, 1.6);
        } else {
            mir(() => {
                for (let j = 0; j < 6; j++)
                    l(
                        [
                            28 + j * 34,
                            -200,
                            28 + j * 34,
                            -110,
                            57 + j * 34,
                            -80,
                            57 + j * 34,
                            80,
                            28 + j * 34,
                            110,
                            28 + j * 34,
                            178,
                        ],
                        '#180e22',
                        23,
                    );
                for (let j = 0; j < 3; j++)
                    neon(
                        [
                            54 + j * 62,
                            -196,
                            54 + j * 62,
                            -110,
                            83 + j * 62,
                            -81,
                            83 + j * 62,
                            81,
                            54 + j * 62,
                            109,
                            54 + j * 62,
                            158,
                        ],
                        c + '',
                        0.9,
                    );
            });
        }
    });
    tr(195, 200, 0, () => {
        if (b === 2 && v === 1) {
            mir(() => {
                path([209, -105, 124, -135, 119, -111, 167, -100, 128, -30, 190, -63], '#101835', '#478ab4');
                l([119, -112, 119, -74, 122, -68, 126, -74], '#84c3ee', 1.4);
                slab(164, -36, 38, 9);
                slab(182, -62, 40, 6);
            });
        }
        if (b === 2 && v === 2) {
            for (let i = 0; i < 5; i++) el(0, -40, 130 + i * 19, 120 + i * 8, null, z + '49', 1.5, i * 0.1);
            aura(0, -116, 192, z, 0.48, 0.14);
        }
        if (b === 1 && v === 1) {
            mir(() => {
                for (let j = 0; j < 2; j++) {
                    let X = 185 - 34 * j;
                    box(X - 9, -114 + j * 42, 21, 263, '#100d25');
                    slab(X, -108 + j * 42, 31, 19);
                    slab(X, -78 + j * 42, 26, 6);
                    path([X, -114 + j * 42, -42, 97, 33, 155], grad(X, -111, 30, 111, '#ff73994e', '#c8689903'));
                }
            });
        }
        if (b === 1 && v === 2) {
            for (let j = 0; j < 2; j++) {
                let Y = -86 + 182 * j;
                box(-195, Y, 390, 10, '#140f28');
                for (let i = -210; i < 210; i += 32) l([i, Y, i + 16, Y - 19, i + 32, Y], '#140f28', 4);
                l([-195, Y + 6, 195, Y + 6], z, 1);
            }
        }
        if (b === 3 && v === 1) {
            mir(() => {
                for (let j = 0; j < 4; j++) {
                    l([193, -149 + j * 52, 129, -149 + j * 52, 92, -118 + j * 52], '#341322', 18);
                    l([193, -146 + j * 52, 129, -146 + j * 52, 92, -115 + j * 52], c + '91', 4);
                }
            });
        }
        if (b === 3 && v === 2) {
            mir(() => {
                for (let k = 0; k < 2; k++)
                    tr(174, 100 - 204 * k, 0, () => {
                        for (let j = 0; j < 12; j++) tr(0, 0, (TAU * j) / 12, () => box(57, -8, 24, 16, '#120e21'));
                        dot(0, 0, 61, null, '#110d20', 17);
                        dot(0, 0, 53, null, c + '86', 1);
                    });
            });
        }
        if (b === 4 && v === 1) {
            mir(() => {
                for (let j = 0; j < 5; j++) {
                    let x = 105 + j * 21;
                    let y = -115 + 28 * sin(j * 9);
                    l([x, -200, x, y], c + '88');
                    el(x, y, 11, 25, '#103930', c + '99');
                    aura(x, y, 15, c, 0.77, 1.6);
                }
            });
        }
        if (b === 4 && v === 2) {
            mir(() => {
                for (let j = 0; j < 3; j++) {
                    let x = 159 + j * 14;
                    l([x, -200, x, -70, x - 51, -41, x - 51, 118], '#060b1b', 11);
                    l([x, -200, x, -70, x - 51, -41, x - 51, 118], z + '78', 2);
                }
            });
        }
        if (b === 5 && v === 1) {
            for (let j = 0; j < 7; j++) el(0, -42, 212 - j * 8, 34 + j * 11, null, z + '74', 1, -0.39);
        }
        if (b === 5 && v === 2) {
            for (let j = 0; j < 9; j++) reg(0, 0, 220 - j * 21, 3, null, c + '66', 2, j * 0.1);
        }
        if ((b === 6 || b === 0) && v === 1) {
            mir(() => {
                for (let j = 0; j < 3; j++) {
                    let X = 181 - 23 * j;
                    path(
                        [X, -204, X + 14, -204, X + 14, -41 - 12 * j, X + 7, -17 - 12 * j, X, -45 - 12 * j],
                        '#44112f',
                        z + '88',
                        1,
                    );
                    reg(X + 7, -65 - 12 * j, 5, 4, c);
                }
            });
        }
        if ((b === 6 || b === 0) && v === 2)
            mir(() => {
                for (let k = 0; k < 2; k++)
                    tr(173, 106 - k * 195, 0, () => {
                        dot(0, 0, 45, '#1a0e25', c + 'a2');
                        for (let j = 0; j < 12; j++) tr(0, 0, (j * PI) / 6, () => box(32, 0, 9, 2, c + '8a'));
                        l([-18, -5, 0, 0, 9, 30], c + 'a2', 2);
                    });
            });
        function slab(x, y, w, h) {
            box(x - w / 2, y, w, h, '#110e29');
            box(x - w / 2 + 2, y + 2, w - 4, 1, z);
        }
    });
    box(0, 347, 390, 353, grad(0, 347, 0, 625, '#0a0d21bc', '#07081b', '#050613'));
    for (let i = 0; i < 13; i++) {
        let y = 346 + i * i * 1.92;
        l([0, y, 390, y], c + '28', 0.65);
    }
    for (let j = -11; j <= 11; j++) l([195 + j * 21, 346, 195 + j * 126, 660], c + '22', 0.6);
    aura(195, 347, 260, c, 0.29, 0.069);
    aura(195, 78, 226, '#040518', 0.79, 0.53);
    box(0, 0, 390, 133, grad(0, 0, 0, 133, '#030518', '#06061200'));
    box(0, 497, 390, 197, grad(0, 497, 0, 654, '#07061400', '#050412'));
}
function motes(g, b, t, stage = 0) {
    let { box, l, dot } = brush(g);
    for (let i = 0; i < 38 + stage * 11; i++) {
        let x = 390 * noi(i) + sin(i + 1.7 * t) * 7,
            y =
                ((((9000 + 457 * noi(i * 17 + 3) + (b === 2 ? 1 : -1) * t * (15 + 26 * noi(i + 2))) % 458) + 458) % 458) -
                12;
        let c = (i % 2 ? ink[b] : twin[b]) + (i % 5 ? '88' : 'cb');
        if (b === 2 || b === 1) l([x, y, x - 2, y + 6], c, 0.65);
        else if (b === 6 || b === 5) box(x, y, 2 + 5 * noi(i + 6), 2, c);
        else dot(x, y, 0.5 + noi(i + 2), c);
    }
}
function arena(g, b, v, p, t) {
    let sig = [b, v, p].join();
    if (arena.sig !== sig) {
        let layer = document.createElement('canvas');
        layer.width = 780;
        layer.height = 1388;
        let a = layer.getContext('2d');
        a.scale(2, 2);
        world(a, b, v, p, 0);
        arena.img = layer;
        arena.sig = sig;
    }
    g.drawImage(arena.img, 0, 0, 390, 694);
    const { tr, mir, fade, el, dot, l, path, grad, reg, aura, box, arch } = brush(g);
    let k = ink[b],
        z = twin[b];
    tr(195, 204, 0, () => {
        if (b === 1 || b === 0)
            mir((s) => {
                let X = 120 * cos(t * 0.31 + v * 0.7),
                    Y = 88 + 25 * sin(t * 0.4);
                path([186, -105, X + 28, Y, X - 28, Y], grad(186, -105, X, Y, k + '48', k + '00'));
                for (let j = 0; j < 3; j++) {
                    let x = ((t * (17 + j * 6) + j * 138) % 470) - 224;
                    box(x, -91 + j * 59, 14 + j * 8, 1.5, j === 1 ? k + '77' : z + '9e');
                }
            });
        if (b === 2) {
            for (let j = 0; j < 7; j++) {
                let x = -218 + j * 65 + 13 * sin(t * 0.52 + j * 0.78);
                path(
                    [x, -159, x + 17, -159, x - 111, 138, x - 182, 138],
                    grad(x, -159, x - 140, 132, '#6cfaff24', '#73f0ff00'),
                );
                el(-181 + noi(j) * 360, 123 + 22 * noi(32 + j), 25 + 13 * sin(t * 0.8 + j * 8), 1, '#5aaaff70');
            }
        }
        if (b === 3)
            mir(() => {
                for (let i = 0; i < 4; i++) {
                    let X = 181 - 32 * i;
                    let y = 143 - ((t * (24 + i * 4) + 57 * i) % 270);
                    box(X, y, 3, 18, k + '7a');
                    aura(X, y, 26, z, 0.35, 2);
                }
                aura(150, 139, 85, k, 0.35 + 0.14 * sin(2 * t), 1.1);
            });
        if (b === 4)
            for (let i = 0; i < 14; i++) {
                let x = 36 * (Math.floor(noi(i) * 11) - 5),
                    y = ((i % 7) - 3) * 41 + ((x / 36) % 2 ? 21 : 0);
                fade(0.16 + 0.15 * sin(t * 1.38 + i), () => {
                    reg(x, y, 18, 6, k + '4a', k, 1.4);
                });
            }
        if (b === 5)
            for (let i = 0; i < 7; i++) {
                let f = (t * 0.17 + i / 7) % 1;
                fade(0.6 * sin(f * PI), () => reg(0, 0, 190 * f + 44, 4, null, i % 2 ? k : z, 1.5, t * 0.08 + i * 0.28));
            }
        if (b === 6)
            mir((s) => {
                for (let i = 0; i < 7; i++) {
                    tr(127 + 52 * sin(t * 0.44 + i * 2), -154 + ((t * 21 + 60 * i) % 300), i + 1.7 * t, () => {
                        box(-4, -6, 8, 12, '#edb56381');
                        box(-2, -2, 4, 1, '#5b2937');
                    });
                }
            });
        if (p === (b === 6 ? 3 : 2)) {
            let x = sin(0.75 * t) * 18;
            mir(() => {
                l([68, -140, 78, -113, 61, -104, 114, -65, 106, -50, 165 + x, -20, 154, -4, 199, 20], z + '62', 1.35);
                aura(156, 118, 111, z, 0.18 + 0.09 * sin(t * 1.82));
            });
        }
    });
    motes(g, b, t, p);
}

function beast(g, b, v, p, t, move, u, mirrored = false) {
    const { tr, mir, fade, finish, box, path, l, el, dot, reg, grad, aura, neon, spark, text, arch } = brush(g);
    const c = ink[b],
        z = twin[b],
        d = '#05091c',
        shade = '#151932',
        metal = ['#91506a', '#408bab', '#6f5cb0', '#be6b36', '#539389', '#775dd1', '#af7450'][b],
        w = '#fff9ec',
        silver = '#ccedff';
    const f = sin(t * 1.7),
        pulse = (1 + sin(3 * t)) * 0.5,
        charge = cut(u, 0, 0.31) * (1 - cut(u, 0.34, 0.66)),
        recoil = cut(u, 0.32, 0.49) - cut(u, 0.49, 0.83);
    const tau = TAU,
        xx = cos(t * 1.37),
        sw = sin(2 * t),
        dy = sin(t * 2.4 + v);
    function arc(q, F, C, W = 1) {
        g.beginPath();
        g.moveTo(q[0], q[1]);
        for (let i = 2; i < q.length; i += 6) g.bezierCurveTo(...q.slice(i, i + 6));
        if (F) g.closePath();
        finish(F, C, W);
    }
    function plate(P, col = c) {
        const ys = P.filter((_, i) => i % 2),
            xs = P.filter((_, i) => !(i % 2)),
            M = max(...ys),
            m = min(...ys);
        path(
            P,
            grad(min(...xs) * 0.26, m, max(...xs) * 0.26, M, metal, shade, '#050922', '#141e35', metal),
            col + '9c',
            1.3,
        );
        l(P.slice(0, 4), silver + 'b7', 1.5);
        if (P.length > 8) {
            const cx = xs.reduce((s, x) => s + x, 0) / xs.length,
                cy = ys.reduce((s, x) => s + x, 0) / ys.length;
            path(
                P.map((a, i) => a * 0.84 + (i % 2 ? cy : cx) * 0.16),
                '#09113328',
                silver + '40',
                0.77,
            );
        }
    }
    function prism(P, x, y, C = c, D = metal) {
        let n = P.length;
        for (let j = 0; j < n; j += 2) {
            let k = (j + 2) % n;
            path([x, y, P[j], P[j + 1], P[k], P[k + 1]], j === 0 ? C + 'a4' : j === 4 ? D : j % 6 ? shade : d);
        }
        path(P, '#04071a17', C + 'b2', 0.85);
        l(P.slice(0, 4), silver + 'b9', 1.1);
    }
    function fin(x, y, len, wid, a, k = c) {
        tr(x, y, a, () => {
            const F = grad(0, -wid, 0, wid, w, metal, d, shade, k);
            arc(
                [
                    0,
                    -wid * 0.37,
                    len * 0.4,
                    -wid * 0.31,
                    len * 0.69,
                    -wid * 1.48,
                    len,
                    -wid * 0.78,
                    len * 0.6,
                    wid * 0.7,
                    len * 0.37,
                    wid * 0.5,
                    0,
                    wid * 0.3,
                ],
                F,
                k + 'ca',
                1,
            );
            arc([4, 0, len * 0.23, wid * 0.18, len * 0.7, -wid * 0.26, len * 0.93, -wid * 0.68], null, silver + 'a4', 0.8);
            arc([8, wid * 0.17, len * 0.38, wid * 0.36, len * 0.5, wid * 0.25, len * 0.82, -wid * 0.21], null, k, 1.65);
        });
    }
    function lens(x, y, R, k = c, h = 1) {
        tr(
            x,
            y,
            0,
            () => {
                dot(0, 0, R, grad(-R, -R, R, R, metal, silver, shade, d, metal), d, 1.35);
                dot(0, 0, R * 0.86, d, k, 0.8);
                let r = R * 0.7;
                if (R > 14)
                    for (let j = 0; j < 7; j++) {
                        let a = (j * TAU) / 7 + t * 0.74;
                        arch(0, 0, R * 0.76, a, a + 0.6, j === 1 ? w : k, R * 0.064);
                    }
                let q = g.createRadialGradient(-r * 0.18, -r * 0.22, 0.3, 0, 0, r);
                [w, k, k + '68', '#060d24'].forEach((f, i) => q.addColorStop([0, 0.28, 0.68, 1][i], f));
                dot(0, 0, r, q, k + '80', 0.7);
                aura(0, 0, R * 1.3, k, 0.23 + charge * 0.45);
                dot(-R * 0.14, -R * 0.24, R * 0.12, w);
                arch(0, 0, r * 0.86, 3.41, 4.55, '#ffffffaa', R * 0.065);
            },
            1,
            h,
        );
    }
    function cog(x, y, R, n, k = c, speed = 0.26) {
        tr(x, y, t * speed, () => {
            dot(0, 0, R * 0.92, d, k + '88', 1.3);
            for (let i = 0; i < n; i++)
                tr(0, 0, (i * TAU) / n, () => {
                    path(
                        [R * 0.7, -R * 0.14, R + 3, -R * 0.085, R + 3, R * 0.085, R * 0.7, R * 0.14, R * 0.65, 0],
                        i % 2 ? metal : shade,
                        k + 'b2',
                        0.8,
                    );
                    box(R * 0.8, -1, R * 0.17, 2, i % 4 ? k : w);
                });
            dot(0, 0, R * 0.68, d, metal, 2);
            dot(0, 0, R * 0.61, null, k, 1);
        });
    }
    function ring(x, y, R, k, n = 16, vel = 0.2) {
        tr(x, y, t * vel, () => {
            dot(0, 0, R, null, k + '67');
            dot(0, 0, R + 6, null, k + '38');
            // Non-overlapping clock marks share a stroke. Paper Reaper has
            // sixty marks on the outer dial alone.
            const step = TAU / n;
            for (const accent of [false, true]) {
                g.beginPath();
                for (let j = 0; j < n; j++) {
                    if ((j % 4 === 0) !== accent) continue;
                    const x = cos(j * step), y = sin(j * step);
                    g.moveTo((R - 3) * x, (R - 3) * y);
                    g.lineTo((R + 6) * x, (R + 6) * y);
                }
                finish(null, accent ? k + '80' : k, 1.4);
            }
            g.beginPath();
            for (let j = 0; j < n; j++) {
                const a = j * step + 0.028;
                g.moveTo((R + 3) * cos(a), (R + 3) * sin(a));
                g.arc(0, 0, R + 3, a, (j + 0.78) * step);
            }
            finish(null, k + 'ab', 2.45);
        });
    }
    function slits(x, y, n, w, h, a, k = c) {
        tr(x, y, a, () => {
            for (let j = 0; j < n; j++) {
                box(0, j * h, w, 3.6, d);
                box(1, j * h + 0.4, w - 2, 1.9, k + '46');
                box(1, j * h + 0.3, 2 + (w - 4) * min(1, 0.59 + 0.35 * sin(t * 3 + j * 0.72) + charge * 0.5), 1.9, k);
            }
        });
    }
    function iris(x, y, R, k, violet) {
        tr(x, y, 0, () => {
            let blink = 1 - (1 - charge) * 0.9 * pow(max(0, cos(t * 1.33 + 0.29)), 66),
                X = R * 0.16 * (sin(1.14 * t) + sin(2.1 * t) * 0.31) * (1 - charge),
                Y = R * 0.09 * cos(2.1 * t);
            lens(0, 0, R, k);
            g.save();
            g.beginPath();
            g.arc(0, 0, R * 0.72, 0, TAU);
            g.clip();
            dot(0, 0, R * 0.74, d);
            tr(X, Y, 0, () => {
                let q = g.createRadialGradient(0, 0, 0.1, 0, 0, R * 0.74);
                [w, k, k + '88', d].forEach((K, i) => q.addColorStop([0, 0.43, 0.66, 1][i], K));
                dot(0, 0, R * 0.74, q);
                for (let j = 0; j < 20; j++) {
                    let a = (j * TAU) / 20 + t * 0.23;
                    l(
                        [
                            R * 0.31 * cos(a),
                            R * 0.31 * sin(a),
                            R * (0.56 + 0.13 * noi(j)) * cos(a),
                            R * (0.56 + 0.13 * noi(j)) * sin(a),
                        ],
                        j % 3 ? '#ffffff72' : '#131340b0',
                        0.92,
                    );
                }
                el(0, 0, R * (violet ? 0.11 : 0.31) + charge * 2, R * (violet ? 0.57 : 0.31), d, k, 0.77);
                dot(-R * 0.24, -R * 0.29, R * 0.09, w);
                dot(-R * 0.15, -R * 0.42, R * 0.037, w);
            });
            for (let s of [-1, 1])
                tr(
                    0,
                    0,
                    0,
                    () => {
                        const h = R * blink * (violet ? 0.95 : 0.62);
                        arc(
                            [-R, 0, -R * 0.47, h, R * 0.43, h, R, 0, R, R, -R, R, -R, 0],
                            grad(0, 0, 0, R, d, metal, shade),
                            k,
                            1.5,
                        );
                    },
                    1,
                    s,
                );
            g.restore();
            aura(0, 0, R * 1.6, k, 0.21 + charge * 0.29);
        });
    }
    const scales = [
        [0.97, 0.94, 0.93],
        [0.92, 0.93, 0.94],
        [1, 0.985, 0.948],
        [0.97, 0.99, 0.968],
        [0.975, 0.965, 0.943],
        [0.96, 0.94, 0.99],
        [0.99, 0.975, 0.99],
    ];
    const sc = scales[b][v];
    g.save();
    g.scale(sc, sc);
    aura(0, 0, 177, c, 0.26, 0.62);
    aura(0, 16, 145, z, 0.22, 0.78);
    if (b === 1) {
        const open = 0.23 * p + charge * 0.47;
        if (v !== 1)
            mir((s) => {
                let tip = v === 2 ? 106 : 111;
                for (let k = 0; k < 3; k++) {
                    let a = sin(2 * t + k),
                        x = 29 + 14 * k,
                        y = -(tip - 18 * k + 5 * a);
                    tr(x, y, 0.19 * a, () => {
                        prism([-12, 37, 0, -2, 13, 26, 3, 52], 2, 21, z);
                        lens(0, 11, 6, p === 2 ? z : c);
                    });
                }
            });
        if (p === 1) {
            mir(() => {
                for (let j = 0; j < 3; j++)
                    tr(26, -6, -1 + j * 0.21 + 0.11 * sin(t * 2 + j), () => {
                        let X = 117 - j * 5;
                        fin(12, 0, X, 11, 0.04, c);
                        lens(X, 0, 11, c);
                    });
            });
            aura(0, -11, 137, c, 0.42, 0.26);
        }
        if (!v) {
            ring(0, 1, 94 + p * 3, c, 24);
            ring(0, 1, 92, z, 6, -0.25);
            mir((s) => {
                for (let i = 0; i < 5; i++)
                    tr(43, -23 + i * 12, -0.34 + i * 0.17 + sin(t * 2.44 + i * 0.76) * 0.116 - open * 0.11, () => {
                        let X = 133 - abs(2 - i) * 9 + 7 * cos(t * 1.92 + i * 0.72) - (p > 1 && i === 3 ? 59 : 0);
                        plate([0, -17, X - 23, -25, X, -44, X - 16, -3, X - 39, 8, 6, 17]);
                        if (i !== 3 || p < 2) l([18, -11, 41, -17, X - 26, -18], i === 2 ? z : c + '81', 1.1);
                        slits(X - 58, -16, 4, 26, 4, -0.2);
                        neon([X - 11, -26, X - 21, -5, X - 43, 4, 17, 9], i === 2 ? z : c, 1.5);
                    });
                for (let j = 0; j < 3; j++) fin(32, 26 + j * 12, 79 - 9 * j, 18, 0.47 + j * 0.24 + 0.155 * f, z);
            });
        } else if (v === 1) {
            for (let i = 0; i < 9; i++)
                tr(0, 0, (TAU * i) / 9 + t * 0.3, () => {
                    let X = 80 + 4 * p + 7 * sin(i + t * 2.19) - 4 * charge;
                    if (p === 2 && i % 3 === 0) {
                        neon([45, 0, 60, 6, 63, -9, 79, 4], z);
                        spark(81, 5, 6, z);
                        return;
                    }
                    plate([45, -16, X + 9, -23, X + 27, -8, X + 16, 18, 54, 19]);
                    iris(X, 0, 16, i % 2 ? z : c, false);
                    neon([X + 16, -13, X + 22, -8, X + 16, 8], c);
                });
            ring(0, 0, 109, c, 10, -0.49);
            mir(() => {
                for (let i = 0; i < 3; i++) fin(95, -43 + 44 * i, 82 - 9 * abs(i - 1), 17, (i - 1) * 0.53 + f * 0.18);
            });
        } else {
            mir((s) => {
                for (let j of [-1, 1])
                    tr(39, j * 12, j * (0.28 + 0.092 * sin(t * 2 + j + s * 0.28) + 0.035 * p), () => {
                        plate([-14, -18, 61, -29, 98, -20, 125, 15, 90, 37, 49, 23, -3, 19]);
                        slits(55, -14, 4, 39, 6, 0, z);
                        cog(94, 2, 23, 10, c, s * 0.27);
                        lens(94, 2, 12, z);
                        tr(85, 4, j * (0.99 + 0.225 * sin(2.19 * t + s * 0.31 + j) - charge * 0.32), () => {
                            arc(
                                [0, -14, 14, -2, 44, -9, 66, -27, 60, 2, 37, 18, 6, 17],
                                grad(0, -20, 0, 16, metal, d, shade),
                                c,
                                1.25,
                            );
                            neon([12, 6, 43, -5, 61, -23], c, 1.5);
                            lens(31, 4, 7, z);
                        });
                    });
                fin(42, -20, 95, 22, -0.95 + 0.14 * f, z);
                slits(78, -12, 5, 28, 6, 0);
                for (let i = 0; i < 3; i++) {
                    let a = (i - 1) * 0.4;
                    fin(4 + 15 * i, -48, 51 - 9 * i, 12, -1.16 + a + 0.09 * f, c);
                    lens(11 + 13 * i, -61, 6, z);
                }
            });
        }
        mir(() => {
            if (v !== 1)
                tr(0, -p * 7 - 4 * f - 8 * charge, -0.04 * f, () => {
                    plate([0, -53, 29, -66, 87, -25, 75, -3, 46, -21, 0, -27]);
                    neon([4, -46, 32, -53, 80, -21], c, 1.4);
                });
            if (v !== 1)
                tr(0, 4 * f + 13 * charge, 0.07 * f, () =>
                    plate([0, 51 + p * 8, 23, 74 + p * 8, 72, 22, 65, 4, 23, 33, 0, 31]),
                );
        });
        cog(0, 0, 52, 16, c, 0.37);
        iris(0, 0, 40 + p * 1.93, p === 2 ? z : c, false);
        if (p === 2)
            mir((s) => {
                if (v !== 1)
                    for (let k = 0; k < 3; k++)
                        tr(69 + 14 * k, 16 + 10 * k, 0.62 + 0.13 * k + 0.11 * sw, () => {
                            let X = 51 - 10 * k;
                            prism([0, 0, X, 0, X + 22, -16, X - 7, 23], X - 9, -3, z);
                            neon([14, 3, X + 3, 0, X + 16, -12], z, 1.9);
                        });
                tr(0, 0, 0.08 * sin(3 * t), () => {
                    arc(
                        [0, -38, 22, -37, 43, -26, 40, -3, 12, -4, 18, -18, 0, -13],
                        grad(0, -39, 0, 0, metal, shade, d),
                        z,
                        1.3,
                    );
                    neon([0, 13, 18, 14, 36, 8], z, 1.7);
                    for (let i = 0; i < 3; i++) spark(10 + 10 * i, 13 + i * 2, 1 + 2 * abs(sin(t * 3 + i)), z);
                });
            });
    } else if (b === 2) {
        const ice = '#8efff6',
            rose = '#fd81f4',
            blush = '#b45bfb',
            deep = '#060925';
        function tendril(P, size, side, j, hue) {
            let [x, y, cx, cy, dx, dy, ex, ey] = P,
                points = [],
                N = 26,
                theta = t * (1.78 + 0.4 * j) + side * 0.53 + j * 2.17;
            for (let i = 0; i <= N; i++) {
                let a = i / N,
                    h = 1 - a,
                    S = h * h * h,
                    T = 3 * a * h * h,
                    U = 3 * a * a * h,
                    V = a * a * a,
                    wave = theta - a * 5.3;
                let X =
                    x * S +
                    cx * T +
                    dx * U +
                    ex * V +
                    a * (8 * sin(wave) + 5 * sin(wave + 1.3)) +
                    a * sin(PI * a) * 9 * cos(2 * t - j);
                let Y = y * S + cy * T + dy * U + ey * V + a * 14 * cos(wave) - 8 * charge * a + 8 * recoil * a;
                points.push({ x: X, y: Y, r: size * (1 - 0.89 * a) * (0.9 + 0.1 * cos(a * 12 - theta)) });
            }
            for (let i = 0; i <= N; i++) {
                let a = points[max(0, i - 1)],
                    h = points[min(N, i + 1)],
                    q = points[i],
                    dx = h.x - a.x,
                    dy = h.y - a.y;
                let L = Math.hypot(dx, dy) || 1;
                q.a = (-dy / L) * q.r;
                q.b = (dx / L) * q.r;
            }
            function band(L, R, k) {
                g.beginPath();
                for (let i = 0; i <= N; i++) {
                    let a = points[i];
                    g[i ? 'lineTo' : 'moveTo'](a.x + a.a * L, a.y + a.b * L);
                }
                for (let i = N; i >= 0; i--) {
                    let a = points[i];
                    g.lineTo(a.x + a.a * R, a.y + a.b * R);
                }
                g.closePath();
                finish(k);
            }
            band(-1.18, 1.18, d);
            band(-1, 1, '#62549e');
            band(-0.92, 0.74, deep);
            band(-0.72, 0.23, '#2d205a');
            band(-0.68, -0.53, '#8e83c5');
            band(-0.94, -0.87, '#dbd7ff');
            band(0.87, 1.02, hue);
            band(0.28, 0.59, '#161134');
            for (let i = 2; i < N - 1; i += 2) {
                let { x, y, a, b, r } = points[i],
                    light = cos((9 * i) / N - theta) * 0.36 + 0.62;
                tr(x, y, Math.atan2(-a, b), () => {
                    arc(
                        [-r * 0.2, -r * 0.94, r * 0.26, -r * 0.51, r * 0.26, r * 0.51, -r * 0.2, r * 0.94],
                        null,
                        '#050a27c9',
                        0.9,
                    );
                    if (i % 4 === 2 && i < 18)
                        path([-0.36 * r, -r * 0.84, 0.4 * r, -1.4 * r, 0.18 * r, -r * 0.61], metal, hue + '9c', 0.6);
                    fade(light, () => {
                        dot(0, r * 0.64, r * 0.23, deep, hue, 0.9);
                        dot(0, r * 0.64, r * 0.082, w);
                    });
                });
            }
            let tip = points[N];
            spark(tip.x, tip.y, 2.1 + 1.8 * charge, hue);
        }
        const EY = [
                [-43, -46, -47],
                [-46, -39, -33],
                [9, 7, 9],
            ][v][p],
            eyeY = EY + f * 2.4;
        mir((s) => {
            let sway = sin(t * 1.52 + s * 0.29);
            if (!v) {
                tendril([12, -11, 73, -85, 171, -115 + 15 * f, 169, -21 + 7 * xx], 12, s, 3, ice);
                tendril([20, -3, 138, -26, 154, 90, 159, 47 + 9 * sway], 14, s, 2, c);
                tendril([4, 6, 42, 106, 102, 30 + 32 * sway, 132, 86], 17, s, 1, rose);
                tendril([17, -4, 142, 39, -12, 91, 63, 94], 14, s, 0, z);
            } else if (v === 1) {
                tendril([13, -4, 135, 17, 121, 89, 155, 56], 11, s, 2, ice);
                tendril([5, 0, 161, 60, 14, 64 + 29 * xx, 36, 94], 9, s, 1, rose);
                tr(12, -26, 0.145 * sway - 0.11 * charge, () => {
                    arc(
                        [0, 0, 84, -39, 96, -27, 166, -54, 135, -10, 172, 42, 121, 75, 88, 46, 44, 43, 3, 65],
                        grad(64, -45, 83, 64, '#a999ff', '#1b204a', '#161740', '#342874', '#c05cd2'),
                        ice,
                        1.1,
                    );
                    for (let j = 0; j < 6; j++) {
                        let X = 41 + j * 19,
                            H = 56 + sin(t * 3 + j * 0.72) * 8 - (j === 5 ? 22 : 0);
                        tr(X, -11 - j * 5, 0.11 * sin(t * 3 + j * 0.46), () => {
                            arc(
                                [-24, 3, -9, -6, 8, -13, 19, -17, 9, 16, 9, 57, -5, H + 21, -16, 43, -7, 28, -24, 3],
                                grad(0, -12, 0, H, shade, metal, deep),
                                j % 2 ? c : ice,
                                1.05,
                            );
                            arc([-12, 4, 12, 8, -12, 37, -3, H + 11], null, rose, 1.6);
                        });
                    }
                    fin(3, 1, 160, 23, -0.18, c);
                    lens(105, -23, 12, ice, 0.53);
                });
            } else {
                tendril([12, 18, 81, -5, 134, 68 + sway * 13, 152, 7], 15, s, 0, z);
                tendril([9, 26, 102, 30, 101, 107, 137, 66], 14, s, 1, rose);
                tendril([19, 32, 122, 76, 9, 66, 57, 91], 11, s, 2, ice);
            }
        });
        if (v === 2) {
            for (let j = 0; j < 23; j++) {
                let q = j / 22,
                    r = 110 - 86 * q + sin(t * 2 - j * 0.3) * 5;
                tr(0, 1, j * 0.42 + t * 0.28, () => {
                    arc(
                        [
                            0.47 * r,
                            -8,
                            r * 0.61,
                            -0.3 * r,
                            r * 0.79,
                            -0.42 * r,
                            r,
                            -0.37 * r,
                            r * 1.08,
                            -0.22 * r,
                            r * 1.09,
                            0.08 * r,
                            r * 0.95,
                            0.18 * r,
                            r * 0.74,
                            0.11 * r,
                            r * 0.61,
                            0.06 * r,
                            0.47 * r,
                            -8,
                        ],
                        grad(0.47 * r, 0, r, 0, deep, shade, metal, deep),
                        j % 3 ? c : z,
                        1.1,
                    );
                    if (j < 16) fin(0.84 * r, -0.14 * r, 23 + p * 5, 8, 0.49 + 0.09 * swayValue(j), c);
                    if (j < 12) {
                        let c0 = j % 3 ? ice : rose;
                        arc([r * 0.56, -r * 0.11, r * 0.72, -r * 0.16, r * 0.84, -r * 0.12, r, 0], null, c0 + '88', 1.5);
                        lens(0.84 * r, -r * 0.1, 6 + 2 * sin(j + t * 3), c0, 0.76);
                    }
                });
            }
        } else
            mir((s) => {
                const shift = sin(t * 1.98 + s * 0.12);
                tr(2 + p * 4, eyeY + 10, -0.03 * shift, () => {
                    arc(
                        [0, -65, 11, -28, 60, -46, 69, 13, 61, 50, 24, 64, 12, 82, 9, 56, 14, 37, 0, 33],
                        grad(0, -61, 51, 61, '#b8adff', metal, '#19142e', shade, deep),
                        c,
                        1.2,
                    );
                    for (let j = 0; j < 4; j++) {
                        let X = 12 + j * 9;
                        tr(X, -26 + j * 10, -0.72 + 0.246 * j + shift * 0.079 - 0.016 * p - 0.045 * charge, () => {
                            let A = (!v ? 54 : 47) + j * 9 + (j === 2 && p === 2 ? -31 : 0);
                            arc(
                                [0, -13, A * 0.31, 3, A * 0.75, -5, A, -23, A * 0.8, 24, 22, 25, -5, 19],
                                grad(0, -17, 14, 20, '#cabdff', metal, '#191336', deep),
                                j % 2 ? c : ice,
                                1.2,
                            );
                            arc([3, 9, 21, 13, A * 0.73, 8, A - 6, -12], null, j % 2 ? rose : ice, 1.7);
                        });
                    }
                });
            });
        function swayValue(j) {
            return cos(t * 1.6 + j);
        }

        if (p === 1)
            mir((side) => {
                let A = sin(t * 2 + side);
                tr(v === 1 ? 80 : 63, v === 1 ? -3 : -28, -0.22 + 0.1 * A, () => {
                    let k = v === 1 ? z : rose;
                    arc([-6, -3, 4, -18, 28, -13, 45, -39, 54, -26, 45, -8, 1, 9], grad(0, -22, 0, 7, k, metal, d), k, 1.3);
                    lens(45, -35, 12, k);
                    spark(46, -35, 5, k);
                    if (v === 2) arc([-17, 22, -8, 8, -12, 3, 2, -2], null, k, 3);
                });
                arc([20, 33, 23, 44, 39 + A * 4, 33, 55, 73], null, ice, 2.1);
                lens(55, 73, 8, rose);
            });
        if (p === 2)
            mir((side) => {
                for (let j = 0; j < 3; j++) {
                    let q = cos(2.2 * t + j + side * 0.33),
                        X = 68 + j * 25,
                        Y = -79 + j * 15 + 8 * q;
                    tr(X - 10, Y + 5, -0.39 + 0.12 * q, () => {
                        let len = 32 + 5 * sin(t * 3 + j);
                        arc(
                            [-16, -5, 4, -6, len - 10, -11, len, -14, len - 8, 17, 6, 24, -18, 17],
                            grad(0, -16, 0, 20, rose, metal, d),
                            rose,
                            1.5,
                        );
                        neon([-5, 5, len * 0.6, 1, len - 6, -8], ice, 1.2);
                        lens(-2, 9, 6, z);
                    });
                    if (j > 0) neon([X - 36, Y - 8, X - 24, Y - 3, X - 21, Y - 9, X - 11, Y], z, 1.4);
                }
                let D = sin(1.71 * t + side * 0.28) * 9;
                tr(6, 15, 0.08 * xx, () => {
                    arc(
                        [-3, -10, 3, 10, 47, 17, 31 + D, 82, 15 + D, 44, 6 + D, 44, -5, 15],
                        grad(0, 0, 0, 82, deep, metal, rose),
                        rose,
                        1.4,
                    );
                    arc([2, 6, 7, 21, 34, 26, 26 + D, 66], null, ice, 1.8);
                });
            });
        mir((s) => {
            for (let i = 0; i < 3; i++)
                fin(
                    5 + 9 * i,
                    eyeY + 14,
                    60 - 6 * i,
                    13,
                    1.32 - i * 0.29 + 0.12 * cos(t * 2 + i) + charge * 0.19,
                    i % 2 === 0 ? c : z,
                );
            let [x, y] = [
                [71, -10],
                [87, -71],
                [34, 15],
            ][v];
            x /= sc;
            y /= sc;
            if (v === 2) {
                let Q = 1 - cut(u, 0.01, 0.21);
                x += 19 * Q;
                y += 8 * Q;
                arc([28, 0, 42, -5, x + 10, -18, x + 1, y], null, rose, 2.1);
            }
            if (v === 1) arc([52, -23, 67, -19, 87, -29, 87, -72], null, rose, 2.3);
            let go =
                (move === 0 || move === 'Detach & crush') && (s === (mirrored ? 1 : -1) || p === 1)
                    ? cut(u, 0.013, 0.21) * (1 - cut(u, 0.89, 1))
                    : 0;
            let phase = sin(2.96 * t + s),
                R = 14 + phase * 1.9 + p * 1.4;
            tr(x, y + phase * 2, 0.19 * sw, () => {
                arc(
                    [
                        -R,
                        -R * 0.65,
                        -R * 1.8,
                        R * 0.1,
                        -R,
                        R * 1.46,
                        R * 0.68,
                        R * 1.33,
                        R * 0.06,
                        R * 0.78,
                        R * 0.35,
                        R * 1.07,
                        R * 1.34,
                        -R * 0.7,
                    ],
                    grad(-R, -R, R, R, metal, shade, d),
                    ice,
                    1.2,
                );
                el(0, 0, R, R * 1.06, deep, rose, 1.2);
                fade(1 - go, () => {
                    lens(0, 0, R, rose, 1.12);
                    for (let j = 0; j < 3; j++) tr(0, 0, (j * tau) / 3 + t, () => el(0.5 * R, 0, 2, 4, ice));
                    aura(0, 0, 29, rose, 0.39 + phase * 0.17 + charge * 0.34);
                });
            });
        });
        tr(
            0,
            eyeY,
            0,
            () => {
                for (let j = 0; j < 12; j++)
                    tr(0, 0, t * 0.32 + (j * TAU) / 12, () => {
                        let R = 32 + sin(t * 3 + j) * 2;
                        prism([R - 4, -9, R + 11, -14, R + 10, -1, R - 3, 12], R + 5, 0, j % 3 ? c : z);
                    });
                iris(0, 0, 34, p === 2 ? rose : z, true);
            },
            1,
            1.17,
        );
    } else if (b === 3) {
        if (!v) {
            mir((s) => {
                tr(42, 6 + sw * 5, -0.08 - 0.035 * p + 0.09 * cos(t * 2 + s * 0.35), () => {
                    plate([7, -77, 24, -103, 46, -91, 50, 39, 9, 27]);
                    slits(18, -83, 8, 23, 9, 0, z);
                    plate([-9, -38, 30, -62, 88, -58, 115, -34, 142, -3, 123, 45, 33, 18]);
                    slits(50, -43, 4, 49, 7, 0.2, z);
                    cog(97, 0, 35, 12, c, s * 0.5);
                    lens(97, 0, 14, z);
                    tr(
                        72,
                        37 + 12 * sin(t * 2 + s * 1.58) - 27 * charge + 9 * recoil,
                        0.12 + 0.23 * sin(t * 2 + s) - 0.24 * charge,
                        () => {
                            plate([-40, -37, 29, -39, 57, -16, 54, 41, 31, 58, -29, 54, -53, 24]);
                            slits(-26, -26, 3, 49, 8, 0);
                            for (let i = 0; i < 4; i++) {
                                tr(-41 + i * 22, 4, 0, () => {
                                    let H = 34 + 8 * sin(t * 2 + i * 1.3) - 10 * charge;
                                    plate([0, 0, 17, -2, 22, H, 3, H]);
                                    box(4, H - 13, 12, 4, z);
                                });
                            }
                        },
                    );
                });
            });
        } else if (v === 1) {
            mir((s) => {
                for (let j = 0; j < 3; j++) {
                    let X = 48 + 43 * j,
                        Y = -64 - 18 * (j % 2) + 8 * sin(3 * t + j * 1.9);
                    plate([X - 12, Y, X + 8, Y, X + 22, 15, X - 12, 31]);
                    slits(X - 7, Y + 8, 4, 16, 6, 0, z);
                    aura(X, Y, 23, c, 0.9, 2);
                    for (let e = 0; e < 3; e++) {
                        let Q = (1 + sin(t * 4 + j + e * 2)) / 2;
                        fade(1 - Q, () => aura(X + sin(j + e + t) * 7, Y - Q * 31, 14, z, 0.77, 0.58));
                    }
                }
                plate([0, -47, 116, -31, 162, -8, 161, 67, 0, 79]);
                cog(123, 36, 55, 16, z, s * 1.7);
                cog(123, 36, 31, 8, c, -s * 0.46);
                lens(123, 36, 13, z);
                for (let i = 0; i < 3; i++) fin(14, 46 + i * 13, 79, 15, 0.14 + 0.14 * sin(t * 2 + i), z);
                let alpha = s * t * 1.7;
                let pinX = 123 + 36 * cos(alpha),
                    pinY = 36 + 36 * sin(alpha);
                l([48, 45, pinX, pinY], d, 13);
                l([48, 45, pinX, pinY], metal, 7);
                l([48, 45, pinX, pinY], w, 1);
                lens(pinX, pinY, 9, z);
            });
        } else {
            mir((s) => {
                for (let j of [-1, 1])
                    tr(32, j * 7, j * (0.29 + 0.13 * sin(2.4 * t + s + j)), () => {
                        plate([0, -24, 80, -25, 106, 5, 82, 20, 7, 23]);
                        slits(35, -12, 4, 26, 6, 0.14, c);
                        cog(91, 0, 25, 10, c, s * 0.52);
                        tr(79, 0, j * (0.81 + 0.28 * cos(2.4 * t + s + j) + charge * 0.37), () => {
                            plate([0, -20, 62, -25, 68, 3, 28, 12, 3, 14]);
                            slits(22, -19, 4, 42, 5, 0, z);
                            fin(57, -10, 36, 14, -j * 1.1, z);
                            lens(57, -7, 8, c);
                        });
                    });
                fin(30, -15, 102, 28, -1.14 + 0.13 * f, z);
                fin(31, -9, 117, 15, -0.8 + 0.14 * sw, c);
            });
        }
        mir(() => {
            tr(p * 7 + 3 * sw + 8 * charge, 0, 0.05 * f, () => {
                plate([0, -56, 25, -62, 65, -29, 49, 32, 18, 70, 0, 53]);
                neon([6, -40, 42, -28, 29, 5], z, 3);
                slits(16, 11, 5, 23, 6, 0.3, c);
            });
        });

        if (v === 2)
            mir((s) => {
                tr(0, -10, 0.04 * f, () => {
                    plate([1, -36, 26, -32, 47, -42, 29, -13, 8, -17]);
                    neon([8, -27, 28, -21, 42, -37], z, 2);
                    lens(23, -21, 8, z, 0.62);
                });
                tr(0, 33 + 10 * sin(2.78 * t) + 14 * charge, 0.04 * sw, () => {
                    plate([0, 5, 22, -19, 38, -28, 23, 28, 0, 32]);
                    for (let j = 0; j < 3; j++)
                        path([4 + j * 8, 6 - j * 3, 8 + j * 8, -4 - j * 4, 12 + j * 8, 3 - j * 3], iColour(j));
                });
                function iColour(j) {
                    return j === 2 ? z : '#d79967';
                }
            });
        cog(0, 5, 32 + p * 5, 12, c);
        lens(0, 5, 22 + p * 5, z);
        aura(0, 6, 63 + p * 12, c, 0.45 + 0.27 * pulse);
        if (p === 1)
            mir(() => {
                tr(37, -23, -0.83 + 0.065 * f, () => {
                    plate([-8, -13, 77, -21, 103, 0, 69, 17, -8, 8]);
                    for (let j = 1; j <= 5; j++) neon([12 * j, -11, 11 * j + 6, 0, 12 * j, 8], c, 2.6);
                    aura(93, 0, 30, z, 0.75);
                    spark(94, 0, 9, z);
                });
                neon([61, 19, 77, 31, 73, 44, 91, 54, 91, 78], z, 1.55);
            });
        if (p === 2) {
            mir(() => {
                for (let j = 0; j < 5; j++) {
                    let X = 46 + j * 13,
                        Y = -64 + 12 * sin(j + t * 5);
                    path(
                        [X - 12, Y + 44, X, Y - 32 - j * 3, X + 6, Y - 3, X + 11, Y - 19, X + 17, Y + 35],
                        grad(0, Y - 22, 0, Y + 34, '#ff380000', '#ff6b16bd', '#ffc74a10'),
                    );
                    spark(X, Y, 4, z);
                }
            });
            spark(0, 5, 21, z);
        } else slits(-19, -6, 4, 38, 7, 0, z);
        if (p === 2)
            mir((s) => {
                tr(31, 17, 0.04 * sin(t * 3 + s), () => {
                    let D = 10 * cos(t * 3 + s);
                    plate([-18, 9, 0, 13, 32, 44, 46 + D, 51, 17 + D, 70, 8, 66]);
                    neon([-6, 23, 14, 39, 16 + D, 63], z, 1.6);
                });
                fin(43, -9, 68 + 6 * dy, 11, -0.55 + 0.09 * sw, z);
            });
        for (let i = 0; i < 5; i++) {
            let R = 43 + 6 * p;
            arch(0, 5, R, t * 0.8 + i * 1.257, t * 0.8 + i * 1.257 + 0.46, z, 2);
        }
        if (v === 2) {
            let open = 9 + 7 * f + 12 * charge + 4 * p;
            mir((s) => {
                tr(28, -35, -0.14 + 0.13 * sin(t * 2 + s * 0.38), () => {
                    plate([-16, 2, 3, -11, 31, -63, 48, -23, 20, 7, -4, 12]);
                    prism([5, -8, 27, -48, 31, -11, 15, 2], 22, -15, z);
                    neon([2, 2, 16, -11, 28, -45], c, 2);
                });
                tr(3, 1, 0.053 * sw, () => {
                    arc(
                        [0, -59, 30, -65, 67, -37, 77, -52, 82, 11, 53, 16, 53, 37, 26, 38, 8, 22, 0, 17],
                        grad(0, -53, 18, 40, metal, shade, d),
                        c,
                        1.4,
                    );
                    plate([0, -56, 20, -52, 31, -41, 4, -23]);
                    slits(4, -49, 3, 11, 5, 0.29, z);
                    neon([23, -48, 42, -42, 60, -44], c, 2);
                    plate([56, -28, 74, -38, 64, -11, 52, -5]);
                    lens(62, -23, 7, c);

                    for (let i = 0; i < 3; i++) fin(36, -10 + i * 11, 32 - i * 4, 10, 0.52 + i * 0.11 + sw * 0.081, z);
                    path([7, -15, 30, -28, 58, -33, 28, -1], d, c, 0.91);
                    neon([12, -14, 31, -22, 46, -28], z, 3.8);
                    spark(23, -18, 5, z);
                });
                tr(0, 22 + open, 0.03 * sw, () => {
                    plate([0, 8, 19, 0, 47, -17, 34, 25, 20, 35, 0, 31]);
                    for (let i = 0; i < 3; i++) {
                        let X = 7 + i * 8,
                            Y = 7 - i * 4;
                        path([X, Y, X + 3, Y - 14, X + 7, Y - 4], i % 2 ? z : w);
                    }
                    neon([3, 20, 17, 22, 31, 10], c, 2);
                });
                arc([0, -19, 10, -17, 21, -3, 36, 22, 33, 36, 12, 31, 0, 36], grad(0, -10, 0, 32, metal, shade, d), z, 1);
                path([19, 28, 33, 25, 27, 48 + 3 * sw], grad(0, 27, 0, 51, z, w), c);
                slits(11, 7, 3, 13, 4, 0.4, c);
            });
            plate([-20, 10, 0, 5, 20, 10, 12, 22, 0, 26, -12, 22]);
            lens(0, 12, 7, z, 0.8);
            if (p === 2)
                mir(() => {
                    neon([3, -48, 21, -34, 16, -18, 33, 1], z, 1.75);
                    let k = 9 * sw;
                    arc(
                        [31, 30, 92, 61, 51, 80, 69 + k, 92, 39, 76, 60, 61, 31, 30],
                        grad(0, 30, 0, 90, w, z, '#ff550000'),
                    );
                    neon([31, 34, 50, 55, 57, 74], z, 1.5);
                });
        } else if (v === 1) {
            mir(() => {
                tr(0, 50 + 4 * dy, 0, () => {
                    plate([1, 8, 62, -9, 87, 28, 0, 45]);
                    for (let j = 0; j < 5; j++) {
                        let X = 9 + j * 13;
                        l([X, 11 - j * 1.6, X + 4, 37 - 2 * j], z, 3);
                    }
                    neon([3, 5, 62, -9, 86, 25], c, 2.1);
                });
                lens(57, -17, 11, z);
                spark(56, -17, 6, z);
            });
        } else {
            tr(0, -68 + 6 * f, 0, () => {
                plate([-31, 1, -24, -21, 0, -28, 24, -21, 31, 1, 0, 23]);
                mir(() => {
                    neon([5, 3, 18, -4, 27, -4], z, 2.5);
                    slits(4, 11, 2, 9, 4, 0, c);
                });
            });
        }
    } else if (b === 4) {
        const cell = (x, y, R, a = 0) =>
            tr(x, y, a, () => {
                reg(0, 0, R, 6, d, c);
                reg(0, 0, R * 0.8, 6, grad(0, -R, 0, R, metal, shade, z), z);
                el(0, 0, R * 0.4, R * 0.63, z, c, 1.1);
                aura(0, 0, R, c, 0.49);
                spark(0, -R * 0.15, R * 0.28, c);
            });
        mir((s) => {
            if (!v) {
                for (let j = 0; j < 2; j++)
                    tr(
                        12,
                        0,
                        (j === 0 ? -0.371 : 0.38) + sin(t * 3.7 + j * 1.27) * 0.16 - 0.032 * p - 0.045 * charge,
                        () => {
                            let L = (j ? 128 : 165) - (p === 2 ? 18 : 0);
                            arc(
                                [
                                    2,
                                    -6,
                                    31,
                                    -33,
                                    L - 31,
                                    -64,
                                    L,
                                    -32,
                                    L + 14,
                                    18,
                                    L - 18,
                                    42,
                                    L - 48,
                                    40,
                                    L - 111,
                                    32,
                                    33,
                                    32,
                                    2,
                                    12,
                                ],
                                grad(0, -45, 0, 43, '#1b695f', '#241543', '#8c52b1'),
                                c,
                                1.65,
                            );
                            for (let k = 0; k < 5; k++) {
                                let X = L - 29 + k * 6,
                                    Y = -35 + k * 9;
                                l([14, 1, X, Y], c + 'b9', 0.8);
                                l([13, 6, X - 14, -Y * 0.85], z + '95', 0.9);
                            }
                            for (let k = 0; k < 3; k++)
                                cell(L - 36 - 36 * k, k * 5 - 8, 21 - 5 * k + sin(t * 3 + j + k) * 3, t * 0.4);
                            neon([23, -19, 67, -35, L - 31, -42, L, -31], c, 1.5);
                            if (p === 2) prism([L - 36, -8, L - 6, -29, L + 11, -24, L - 12, 2], L - 7, -7, z);
                            for (let q = 0; q < 8; q++) {
                                let a = q * 0.31 - 0.63;
                                dot(
                                    L - 19 + 15 * cos(a),
                                    -8 + 24 * sin(a),
                                    1 + 1.1 * abs(sin(4 * t + q * 0.58)),
                                    q % 2 ? z : c,
                                );
                            }
                            for (let j = 0; j < 3; j++) fin(50 + 31 * j, 27, 49 - j * 9, 9, 0.58 + 0.4 * j, z);
                        },
                        1,
                        1 - abs(sin(3.7 * t + j)) * 0.39,
                    );
            } else if (v === 1) {
                for (let i = 0; i < 3; i++)
                    tr(27, -26 + i * 12, -0.77 + i * 0.36 + 0.25 * sin(t * 5 + i), () => {
                        let L = 108 + 11 * i;
                        arc(
                            [0, -8, 32, -21, L - 27, -42, L, -3, L - 34, 38, 36, 27, 5, 4],
                            grad(0, -19, 0, 24, '#5084ab', '#27317778', '#50998091'),
                            z,
                            1.35,
                        );
                        lens(L - 21, 1, 7, c, 0.72);
                        for (let k = 0; k < 4; k++) l([7, 0, L - k * 8, -2 + k * 9], k % 2 ? z : c, 0.91);
                        for (let j = 0; j < 4; j++) l([45 + j * 18, -12, 67 + j * 16, 19], c + '87');
                    });
                for (let j = 0; j < 3; j++) {
                    let X = 137 - j * 20 + 15 * cos(t * 2 + j),
                        Y = 28 + j * 26 + 7 * sin(t * 2 + j);
                    let P = [
                        25,
                        -9 + j * 9,
                        93 + j * 12,
                        -14 + j * 10,
                        X + 9,
                        Y - 4,
                        X - 23,
                        Y - 2,
                        X - 40,
                        Y + 23 + f * 7,
                    ];
                    l(P, d, 13);
                    l(P, metal, 8);
                    l(P, c, 2.4);
                    lens(X, Y - 3, 10, z);
                    lens(P[2], P[3], 10, c);
                    tr(X - 22, Y + 1, 2.22 + 0.23 * sin(t * 2 + j), () => {
                        fin(0, 0, 26, 9, 0, z);
                        lens(0, 0, 5, c);
                    });
                }
            } else {
                for (let j = 0; j < 3; j++)
                    tr(44, -51 + j * 48, (j - 1) * 0.137 + sin(t * 2 + j * 0.67) * 0.09, () => {
                        let X = 77 - 11 * j + 7 * cos(t * 2.2 + j * 0.67);
                        plate([-9, -10, X - 20, -21, X + 9, -2, X - 13, 23, 0, 13]);
                        cell(X - 34, 0, 17 + sw * 2, t * 0.26);
                        cell(X - 6, 0, 15 - sw * 2, t * 0.39);
                        tr(X - 10, 0, -0.12 + 0.12 * xx, () => {
                            arc(
                                [0, -13, 53, -18, 55, -12, 61, -21, 66, 13, 44, 34, 7, 24],
                                grad(0, -21, 19, 21, metal, shade, d),
                                c,
                                1.12,
                            );
                            slits(21, -7, 4, 28, 7, 0.04, c);
                            if (p === 2) {
                                let R = 7 + 2 * sin(t * 4 + j);
                                lens(35, 2, R, z);
                                spark(34, 3, 5, z);
                            }
                            fin(42, 21, 22 + 3 * f, 9, 1.42, z);
                        });
                    });
                fin(24, -51, 60 + 7 * sw, 18, -1.12, z);
            }
            for (let j = 0; j < 3; j++) fin(21 + j * 2, -8 + j * 12, 63 - 4 * j, 12, 0.52 + 0.27 * j + 0.06 * f, z);
            l([8, -30, 34, -73, 53, -87 + f * 8], c, 2.4);
            spark(53, -87 + f * 8, 5, z);
        });
        if (v !== 1)
            for (let j = 5; j >= 0; j--) {
                let y = j * 17 - 13 + sin(3 * t + j * 0.54) * 4,
                    x = 2 * j * sin(2.1 * t - j * 0.38);
                tr(x, y, 0.03 * j * cos(2.1 * t - j * 0.38), () => {
                    if (j === 5) fin(0, 1, 36 + charge * 8, 10, PI / 2, z);
                    reg(0, 0, 33 - j * 3, 6, grad(0, -24, 0, 34, metal, shade, d), j % 2 ? z : c, 1.4, PI / 2);
                    el(0, 0, 12 - j, 7 + pulse * 2, p > 1 ? z : c);
                });
            }
        if (v !== 1)
            mir(() => {
                tr(p * 6 + 2 * sin(t * 2) + 5 * charge, 0, 0.095 * p - 0.05 * f, () => {
                    prism([0, -86, 42, -35, 18, 4, 0, 21], 22, -24);
                    tr(
                        18,
                        -29,
                        -0.63,
                        () => {
                            iris(0, 0, 13, z, false);
                        },
                        1.22,
                        0.71,
                    );
                });
            });
        if (p > 0)
            mir(() => {
                for (let j = 0; j < 3; j++) {
                    let X = 31 + 16 * j;
                    fin(X, 0, 76 + 9 * sin(t + j), 18, 0.99 + 0.09 * j - 0.1 * p, p === 1 ? c : z);
                    if (p === 1) cell(X + 27, 48 + j * 4, 13, t * 0.39);
                }
            });
        if (p > 0)
            mir(() => {
                for (let j = 0; j < p * 2; j++) {
                    let a = t * 1.9 + j * 1.5;
                    tr(114 + 39 * sin(a), -45 + 56 * cos(a), 0.3 * sin(a), () => {
                        el(0, 0, 4, 9, c, d);
                        mir(() => el(6, -2, 8, 3, z, w, 0.6, -0.8 + 0.4 * sin(t * 14)));
                    });
                }
            });

        if (p === 2)
            mir((s) => {
                for (let j = 0; j < 3; j++)
                    tr(91 - 11 * j, -1 + 15 * j, 0.49 + j * 0.23 + 0.12 * sin(2.81 * t + j), () => {
                        let X = 68 - 9 * j;
                        arc(
                            [-4, -6, 9, -17, X, -19, X + 11, -14, X - 4, -3, 17, 12, 0, 12],
                            grad(0, -16, 0, 12, metal, '#172342', d),
                            z,
                            1.2,
                        );
                        neon([4, -1, X * 0.62, -5, X + 4, -12], c, 1.75);
                    });
                arc(
                    [13, -15, 32, -9, 57, 24, 42, 39 + 5 * sw, 42, 18, 27, 8, 11, 7],
                    grad(13, -12, 44, 33, metal, d, z),
                    c,
                    1.3,
                );
            });
        if (v === 2) {
            mir((side) => {
                plate([0, -99, 29, -81, 57, -37, 49, 29, 21, 90, 0, 107]);
                for (let j = 0; j < 5; j++) {
                    let angle = t * 1.5 + j * 1.2,
                        X = 18 + sin(angle) * 9,
                        Y = -61 + j * 34,
                        R = 17 + 3 * cos(angle);
                    if (j > 3 - p && p) {
                        reg(X, Y, R, 6, d, c, 1.1);
                        reg(X, Y, R * 0.68, 6, d, z, 1.1);
                        spark(X, Y, 5, z);
                    } else cell(X, Y, R, t * 0.16);
                }
                fin(12, -56, 62, 13, -0.95 + 0.17 * f, c);
            });
            iris(0, -20, 25, z, true);
            cell(0, 28 + 5 * sw, 17 + 3 * p, t * 0.48);
        } else if (v === 1) {
            const venom = '#ffc14d',
                amber = '#f58a32',
                horn = '#bb542c',
                hive = p === 2 ? z : venom;
            // The tip follows the abdomen with a short travelling delay.
            for (let j = 4; j >= 0; j--) {
                let a = t * 2.72 - j * 0.39,
                    X = (j + 1) * 4.6 * sin(a) * (1 - charge),
                    Y = 11 + j * 12 + 4 * cos(a) + 3 * recoil;
                tr(X, Y, -0.35 * sin(a) * j * 0.25, () => {
                    if (j === 4) {
                        let L = 43 + 4 * sw + 8 * recoil;
                        path(
                            [-9, 0, -9, 19, -13, 16, -6, 26, 0, L, 6, 26, 13, 16, 9, 19, 9, 0],
                            grad(-13, 13, 13, 13, horn, venom, w, hive, horn),
                            d,
                            2.3,
                        );
                        l([0, 12, 0, L - 3], w, 2.2);
                        spark(0, L - 3, 5 + 2 * pulse, hive);
                    }
                    let W = 37 - j * 5.55;
                    arc(
                        [-W, -12, -W + 3, -19, W - 3, -19, W, -12, W, 9, W - 12, 16, 0, 19, -W + 12, 16, -W, 9, -W, -12],
                        grad(-W, 0, W, 0, metal, d, shade, d, metal),
                        d,
                        2,
                    );
                    arc(
                        [
                            -W + 1,
                            -2,
                            -W + 4,
                            6,
                            -W * 0.45,
                            9,
                            0,
                            10,
                            W * 0.45,
                            9,
                            W - 4,
                            6,
                            W - 1,
                            -2,
                            W - 3,
                            12,
                            W * 0.62,
                            15,
                            0,
                            17,
                            -W * 0.62,
                            15,
                            -W + 3,
                            12,
                            -W + 1,
                            -2,
                        ],
                        grad(-W, 0, W, 0, horn, hive, w, hive, horn),
                    );
                    dot(0, 6, 2, c);
                });
            }
            tr(0, -35 + 3 * sw + 4 * charge, 0.065 * dy, () => {
                mir((s) => {
                    let k = 0.16 * sin(t * 2.76 + s);
                    tr(17, -26, -0.75 + k, () => {
                        let Q = [0, 0, 31, -4, 41, -20];
                        l(Q, d, 8);
                        l(Q, hive, 4);
                        lens(30, -4, 5, c);
                        spark(41, -20, 4.5, hive);
                    });
                    arc(
                        [0, -36, 24, -49, 59, -36, 55, -5, 52, 19, 20, 34, 0, 31],
                        grad(0, -39, 0, 32, hive, horn, d, metal),
                        d,
                        1.7,
                    );
                    tr(32, -5, 0.68 + k * 0.4, () => {
                        el(0, 0, 16, 27, d, c, 1.6);
                        el(0, 0, 13.7, 24, grad(0, -24, 0, 23, w, c, '#208477', '#151932'));
                        for (let j = -2; j <= 2; j++)
                            for (let k = -1; k <= 1; k++) {
                                const q = 7 * k + 2 * (j % 2);
                                reg(q, j * 7, 4, 6, d + '5e', d + 'a6', 0.8);
                            }
                        el(-4, -11, 3.5, 7, w);
                        el(-8, 0, 2, 3, w);
                    });
                    tr(25, 19, 0.12 + 0.35 * sin(3 * t) - charge * 0.3, () => {
                        arc(
                            [-6, -8, 13, -8, 10, 19, -24, 29, -9, 16, -14, 3, -6, -8],
                            grad(-4, -6, -9, 28, '#feebbc', horn, d, venom),
                            hive,
                            1.5,
                        );
                        l([1, 1, -3, 13, -14, 22], w, 1.4);
                    });
                });
                prism([0, -31, 17, -24, 10, 8, 0, 23, -10, 8, -17, -24], 0, 3, hive, amber);
                lens(0, -22, 8, z);
                neon([-8, -8, 0, 3, 8, -8], hive, 2);
            });
        } else cell(0, 13, 19 + 3 * p + 2 * sw, t * 0.48);
    } else if (b === 5) {
        if (!v) {
            fade(0.61, () => ring(0, 0, 113, c, 16, -0.11));
            dot(0, 0, 108, '#0c0c2cbf');
            let vertices = [];
            for (let i = 0; i < 16; i++) {
                let [x, y, h, k] = [1, 2, 4, 8].map((n) => (i & n ? 1 : -1));
                let rot = (a, b, t) => [a * cos(t) - b * sin(t), b * cos(t) + a * sin(t)];
                [x, k] = rot(x, k, t * 0.65 + 0.6);
                [h, y] = rot(h, y, t * 0.35);
                [x, h] = rot(x, h, 0.35 + t * 0.23);
                [y, k] = rot(y, k, 0.46);
                let f = (48 + p * 2) / (1 - k * 0.22) / (1 - h * 0.15);
                vertices.push([x * f, y * f, k + h]);
            }
            // The far frame recedes. Keep the facets translucent and the nearest rails opaque.
            const faces = [],
                edges = [];
            for (let i = 0; i < 16; i++) {
                if (!(i & 3)) faces.push([i, i + 1, i + 3, i + 2].map((j) => vertices[j]));
                for (let j of [1, 2, 4, 8]) {
                    if (i & j || (p === 2 && (i + j) % 5 === 0)) continue;
                    let A = vertices[i],
                        D = vertices[i + j];
                    edges.push({ A, D, i, j, depth: (A[2] + D[2]) * 0.5 });
                }
            }
            for (const face of faces) {
                const coords = face.flatMap((a) => [a[0], a[1]]);
                path(coords, grad(...coords.slice(0, 4), '#370f6a40', '#2c367f42', '#f68bff31'));
            }
            for (let { A, D, i, j, depth } of edges.sort((a, b) => a.depth - b.depth)) {
                let Q = [A[0], A[1], D[0], D[1]],
                    light = cut(depth, -0.95, 1.35);
                const core = j === 8 || j === 4 ? z : c;
                fade(0.24 + light * 0.76, () => {
                    l(Q, d, 1.8 + light * 3.8);
                    l(Q, core, 0.94 + light * 2.15);
                    if (light > 0.35) fade((light - 0.35) / 0.65, () => l(Q, w, 0.92));
                    if (j === 2 || (j === 8 && p > 0)) {
                        let r = 0.5 + 0.5 * cos(3 * t + i);
                        spark(mix(A[0], D[0], r), mix(A[1], D[1], r), 3.8 * light, core);
                    }
                });
            }
            for (const [x, y, h] of vertices) {
                let q = cut(h, -1, 1.3);
                fade(0.33 + 0.67 * q, () => {
                    reg(x, y, 2.6 + 3.2 * q, 4, d, w, 0.8 + q * 0.7);
                    dot(x, y, 1 + q, z);
                });
            }
        } else if (v === 1) {
            ring(0, 0, 95, c, 12, -0.18);
            mir(() => {
                for (let i = 0; i < 7; i++) {
                    let a = -0.81 + i * 0.27 + 0.135 * sin(t * 2.3 + i * 0.57) + 0.055 * charge;
                    tr(29, 0, a, () => {
                        let L =
                            137 -
                            18 * abs(i - 3) +
                            (i % 2) * 5 +
                            12 * cos(t * 2.3 + i * 0.57) -
                            (p === 2 && i % 2 === 0 ? 33 : 0);
                        prism([7, -13, L - 24, -21, L + 11, -16, L * 0.67, 13, 14, 5], L * 0.73, -5, i % 2 ? z : c);
                        neon([19, 2, L * 0.67, 13, L + 11, -16], i % 2 ? c : z, 1.7);
                        reg(L * 0.67, -4, 6, 4, d, w);
                    });
                }
                fin(15, -20, 92, 12, -1.31 + 0.21 * sw, z);
                fin(16, 24, 91, 14, 1.31 + 0.21 * sw, c);
            });
        } else {
            for (let i = 0; i < 3; i++)
                tr(0, 0, t * (i % 2 ? -0.28 : 0.28) + i * 0.65, () => {
                    let R = 111 - i * 24 + 6 * sin(2 * t + i);
                    for (let j = 0; j < 3; j++)
                        tr(0, 0, (j * TAU) / 3, () => {
                            path(
                                [0, -R, R * 0.866, 0.5 * R, R * 0.866 - 24, 0.5 * R - 7, 0, -R + 37, -12, -R + 19],
                                grad(0, -R, 0, 0.5 * R, j === 1 ? z : c, '#24184b', metal),
                                j % 2 ? z : c,
                                1.2,
                            );
                            neon([0, -R + 4, R * 0.866 - 5, 0.5 * R - 4], j % 2 ? z : c, 1.3);
                        });
                });
        }
        if (v === 1)
            for (let j = 0; j < 4; j++)
                tr(0, 0, t * 0.36 + (j * PI) / 2, () => {
                    let X = 24 + p * 7 + 7 * sin(t * 2 + j * 3.14);
                    prism([X, 0, X + 23, -18, X + 42, 0, X + 23, 18], X + 23, 0, j % 2 ? z : c);
                });

        if (!v)
            mir((s) => {
                for (let j = 0; j < 2; j++)
                    tr(49, 0, (j ? 1 : -1) * (0.37 + 0.27 * sin(t * 1.86 + j)), () => {
                        let D = 72 + 16 * sin(t * 2.37 + j + 0.19 * s);
                        arc(
                            [6, -2, 26, -17, D + 34, -21, D + 39, 2, D + 14, -4, 44, 19, 6, 2],
                            grad(0, -12, 0, 12, metal, d, c),
                            z,
                            0.95,
                        );
                        prism([39, -9, D + 14, -16, D + 42, 0, D + 9, 18, 31, 7], D + 14, 0, j ? z : c);
                        tr(D + 11, 0, t * 1.77 + s, () => reg(0, 0, 10, 4, d, w));
                        lens(D + 11, 0, 6, j ? c : z);
                    });
            });
        if (p) {
            let col = p === 1 ? '#ff3456' : '#b863ff';
            for (let j = 0; j < p * 4; j++)
                tr(0, 0, t * 0.24 + (TAU * j) / (p * 4), () => {
                    let R = v ? 92 + 9 * sin(t + j) : 109 + 2 * sin(t + j);
                    reg(R, 0, v ? 16 : 10, v === 2 ? 3 : 4, d, col, 2);
                    reg(R, 0, v ? 9 : 5, v === 2 ? 3 : 4, col, w, 0.75);
                    aura(R, 0, 24, col, 0.6);
                });
        }
        if (v === 2)
            mir((s) => {
                for (let j = 0; j < 2; j++) {
                    let X = 120 + 18 * sin(1.4 * t + j * 2),
                        Y = (j ? 1 : -1) * (54 + 18 * cos(t * 1.4));
                    tr(X, Y, -s * t * 0.63, () => {
                        for (let n = 0; n < 2; n++) {
                            const R = 34 - 16 * n;
                            reg(0, 0, R, 3, d, n ? c : z, 2.4, t * n * 1.1);
                            reg(0, 0, R * 0.83, 3, null, n ? c : z, 0.74, t * n * 1.1);
                        }
                        spark(0, 0, 9, c);
                    });
                    neon([85, Y * 0.43, 96, Y * 0.63, X - 17, Y], j ? c : z, 1.3);
                }
            });
        if (v === 1)
            for (let i = 0; i < 3; i++) {
                let a = t * 1.44 + i * 2.094;
                tr(0, 0, a, () => {
                    el(0, 0, 61, 13 + 6 * cos(t * 2), null, i % 2 ? z : c, 1.2);
                    spark(61 * cos(a), 15 * sin(a), 3, w);
                });
            }
        if (v === 1) {
            mir(() => {
                prism([0, -71, 36, -29, 29, 6, 0, 67], 20, -19, z);
                fin(12, -24, 61, 16, -1 + 0.14 * sw, c);
                fin(12, 21, 74, 11, 1.11 - 0.1 * sw, z);
            });
            reg(0, 0, 31, 4, d, c, 1.65);
            iris(0, 0, 21, p === 2 ? z : c, true);
            tr(0, -77, 0.16 * sw, () => {
                el(0, 0, 42, 9, null, c, 2);
                spark(42 * cos(2 * t), 9 * sin(2 * t), 4, w);
            });
        } else if (v === 2) {
            for (let j = 0; j < 3; j++) {
                reg(0, 0, 42 - 12 * j, 3, j ? d : '#271233', j % 2 ? z : c, 2, t * 0.61 + j * 0.24);
                for (let k = 0; k < 3; k++)
                    tr(0, 0, t * 0.61 + (k * tau) / 3 + j * 0.24, () => lens(42 - j * 12, 0, 4, j % 2 ? z : c));
            }
            for (let j = 0; j < 3; j++)
                tr(0, 0, t * 0.28 + (j * tau) / 3, () => {
                    let R = 94 + 6 * sin(2 * t);
                    prism([0, -R - 11, 11, -R, 3, -R + 15, -14, -R], 0, -R, z);
                    lens(0, -R, 6, z);
                });
            spark(0, 0, 16, w);
        } else {
            tr(0, 0, t * 0.47, () => {
                reg(0, 0, 39, 4, d, d, 5);
                reg(0, 0, 39, 4, grad(-28, -23, 26, 21, '#a4edff', '#260947', '#431752', '#bb69cc'), w, 1.4);
                reg(0, 0, 32, 4, d, z, 1.2);
                for (let i = 0; i < 4; i++) tr(0, 0, (i * PI) / 2, () => l([0, -36, 13, -23], i % 2 ? z : c, 2.5));
            });
            reg(0, 0, 18 + 3 * pulse, 4, '#edd3ff', c, 1, t * -0.58);
            aura(0, 0, 40, c, 0.62);
            spark(0, 0, 20, w);
        }
    } else if (b === 6) {
        ring(0, -4, 105, c, 60, 0.04);
        ring(0, -4, 98, z, 12, -0.16);
        for (let i = 0; i < 2; i++)
            tr(0, -4, (i ? 1.45 : 0.26) + t * (i ? 0.92 : 0.23), () => {
                fin(0, 0, i ? 91 : 75, i ? 7 : 12, 0, i ? z : c);
                lens(i ? 91 : 75, 0, 5, i ? z : c);
            });
        function leaf(x, y, H, W, a, k) {
            tr(x, y, a, () => {
                path([0, 0, W, -H * 0.16, W - 3, H * 0.85, 0, H], grad(0, 0, W, 0, '#a3624f', '#ffe2ac', k), c, 1);
                g.beginPath();
                for (let i = 0; i < 8; i++) {
                    g.moveTo(5, 7 + (i * H) / 9);
                    g.lineTo(W - 6 - noi(i) * W * 0.23, 6 + (i * H) / 9 - H * 0.12);
                }
                finish(null, '#462448', 0.85);
                path(
                    [W * 0.74, -H * 0.1, W * 0.88, -H * 0.12, W * 0.89, H * 0.42, W * 0.81, H * 0.33, W * 0.74, H * 0.44],
                    '#a72347',
                );
            });
        }
        mir((s) => {
            if (!v) {
                for (let j = 0; j < 5; j++) leaf(15, 8, 65, 69, -1.69 + j * 0.28 + 0.17 * sin(t * 2 + j * 0.39), '#cd8e4e');
                for (let j = 0; j < 5; j++) {
                    let H = 98 - 7 * j;
                    tr(0, 0, -0.19 + j * 0.053 + 0.067 * sin(t * 2 + j * 0.38), () => {
                        plate([0, -14, 142, -39, 156, H - 33, 124, H - 19, 0, H + 12]);
                        leaf(4, -10, H + 4, 131, 0, '#e1b677');
                    });
                }
                let q = (sin(t * 2 + s * 1.57) + 1) * 0.5;
                tr(0, 0, -q * 0.22, () => leaf(2, -10, 75, 103, 0, '#fee5a0'), 0.06 + q * 0.94, 1);
            } else if (v === 1) {
                for (let j = 0; j < 9; j++) {
                    let k = j / 8;
                    leaf(
                        12 + j * 10,
                        20 + f * 5,
                        115 - 28 * k,
                        27,
                        -2.7 + k * 1.8 + 0.13 * sin(t * 2 + j * 0.39),
                        j % 2 ? '#af7849' : '#a14141',
                    );
                }
                plate([0, -99, 32, -79, 57, -6, 100, 89, 74, 69, 55, 108, 7, 74]);
                prism([0, -93, 40, -54, 48, -5, 0, 31], 19, -24, z);
                for (let i = 0; i < 3; i++) fin(22, -47, 104 - i * 12, 11, 0.88 + i * 0.14, c);
                tr(82, 39, -0.25 + sin(t * 2.21) * 0.17, () => {
                    l([0, -132, 0, 70], d, 9);
                    neon([0, -132, 0, 70], c, 1.7);
                    fin(0, -102, 80, 19, 0.46, z);
                });
            } else {
                for (let j = 0; j < 4; j++) {
                    let X = 100 + (j % 2) * 40,
                        Y = -64 + j * 44,
                        spin = s * (j % 2 ? 0.81 : -0.72);
                    cog(X, Y, 27 + (j % 2) * 4, 14, c, spin);
                    lens(X, Y, 14, j % 2 ? c : z);
                    tr(X, Y, t * spin, () => {
                        arch(0, 0, 14, -0.51, 0.51, w, 2.3);
                        dot(14, 0, 2.6, w);
                    });
                }
                plate([0, -90, 80, -90, 70, -71, 13, 0, 64, 74, 82, 94, 0, 95]);
                path([0, -80, 61, -79, 0, 3, 54, 77, 0, 77], grad(0, -78, 0, 81, '#ffce69', '#411c45', '#ff386c'), z);
                l([83, -84, 83, 88], c, 7);
                lens(83, 0, 14, z);
                tr(83, -78, sin(t * 2) * 0.22, () => {
                    l([0, 0, 0, 154], d, 7);
                    l([0, 0, 0, 154], c, 2);
                    lens(0, 154, 15, z);
                });
                let q = (t * 0.19) % 1,
                    h = 65 * abs(1 - 2 * q);
                path([0, -75 + h, 55 - h * 0.69, -75 + h, 0, 0], c + '89');
                path([0, 75, 52, 75, 0, 14 + h * 0.85], z + '8f');

                for (let j = 0; j < 32; j++) dot(noi(j) * 19, ((t * 57 + j * 9) % 138) - 69, 1.2, w);
            }
        });
        if (v === 1) {
            el(0, -33, 25, 35, d);
            mir(() => {
                neon([4, -27, 20, -38], z, 2.6);
                lens(15, -34, 5, z, 0.55 + 0.3 * pulse);
                fin(9, -61, 49, 14, -1.08 + 0.16 * sw, c);
            });
        } else if (v === 0) {
            iris(0, 8, 31, z, true);
            mir((side) => {
                let a = cos(t * 1.42) * 0.2;
                tr(116, -26 + 5 * f, a, () => {
                    arc(
                        [0, 15, -8, -19, -37, -28, -17, -66, 9, -46, 13, -27, 0, 15],
                        grad(-17, -60, 0, 12, c, w, '#ef7644'),
                        c,
                        1.2,
                    );
                    l([0, 22, -16, -55], d, 1.36);
                    for (let j = 0; j < 5; j++) {
                        let y = -12 - j * 7;
                        l([-6 - j * 1.41, y, 6 - j * 2.7, y - 13], shade, 0.8);
                    }
                });
                tr(64, 30, 0, () => {
                    reg(0, 0, 15, 7, '#8a1932', c, 1.1);
                    reg(0, 0, 10, 4, d, c);
                    lens(0, 0, 6, z);
                });
            });
        }
        if (p === 1)
            mir(() => {
                for (let j = 0; j < 3; j++) {
                    let a = t * 1.35 + j * 0.68,
                        x = 55 + j * 28;
                    leaf(x, 52 + 10 * sin(a), 44, 22, 0.45 * sin(a), w);
                    neon([x - 4, -70, x + 16, -94, x + 38, -93], c, 1.3);
                }
            });
        if (p >= 2)
            mir(() => {
                for (let i = 0; i < 5; i++) {
                    let x = 25 + i * 13,
                        y = 22 + sin(3 * t + i) * 11;
                    path(
                        [x - 11, y, x + 3, y - 7, x + 6, y + 23, x, y + 53 + 15 * sin(i + t), x - 3, y + 23],
                        grad(0, y - 7, 0, y + 40, '#10061f05', '#1a0527', '#ff3271'),
                    );
                }
            });
        if (v === 1)
            mir((side) => {
                tr(82, 39, -0.25 + sin(t * 2.21) * 0.17, () => {
                    arc(
                        [-3, -108, 44, -99, 57, -55, 64, -23, 70, -80, 30, -113, -3, -118],
                        grad(0, -113, 57, -41, metal, w, c),
                        z,
                        1.1,
                    );
                    lens(0, -112, 10, c);
                    lens(0, 19, 9, z);
                });
                tr(12, 7, 0.08 * dy, () => {
                    plate([-9, -14, 14, -10, 42, 50, 6, 72, -9, 41]);
                    for (let j = 0; j < 4; j++) fin(2, 9 + j * 9, 16 + j * 4, 5, 0.5, c);
                });
            });
        if (p === 3) {
            mir((s) => {
                tr(36, 18, -0.17 + 0.14 * sin(t * 3 + s * 0.18), () => {
                    arc(
                        [0, -8, 26, 12, 31, 72, 99, 57, 39, 86, 6, 54, 0, 13],
                        grad(0, 8, 54, 68, shade, d, '#762649'),
                        z,
                        1,
                    );
                    arc([4, 2, 29, 34, 22, 65, 81, 61], null, c, 1.4);
                    for (let j = 0; j < 4; j++) fin(11 + 13 * j, 21 + 11 * j, 33 - 4 * j, 6, 0.08 + 0.31 * j + 0.17 * f, z);
                });
                for (let j = 0; j < 3; j++)
                    tr(35 + 16 * j, -44 + 0.08 * j, -1.41 + 0.43 * j + 0.09 * sin(2.4 * t + j), () => {
                        prism([0, -7, 36, -12, 55, -17, 43, 6, -6, 9], 33, -1, z);
                        lens(34, -2, 6, z);
                    });
            });
            ring(0, 0, 87, z, 24, -0.5);
            mir(() => {
                for (let j = 0; j < 4; j++) fin(25, -27, 80 - j * 7, 11, -1.3 + j * 0.28 + 0.07 * f, z);
            });
            spark(0, 0, 13, z);
        }
        for (let j = 0; j < 3 + 2 * p; j++)
            tr(0, 0, (j * TAU) / (3 + 2 * p) + t * 0.33, () => {
                leaf(88, 13 * sin(j + t), 23, 17, 0.6 * sin(t + j), p > 1 ? '#f58177' : '#f1c777');
            });
    } else {
        // A short length of chain pulls taut before the jaws close.
        function links(x, y, dir, side, j, n) {
            tr(x, y, dir, () => {
                let old = [0, 0];
                for (let i = 0; i < n; i++) {
                    let a = (i + 1) / n,
                        q = sin(t * 2.3 - a * 2.7 + j + side * 0.3);
                    let X = (i + 1) * 17,
                        Y = 11 * q * a * (1 - charge) + a * (p && j % 2 && i > 2 ? 8 * p : 0);
                    let dx = X - old[0],
                        dy = Y - old[1],
                        angle = Math.atan2(dy, dx);
                    if (!(p && j % 2 && i === 2)) {
                        tr(X - dx * 0.5, Y - dy * 0.5, angle, () => {
                            let H = 5.5 + 2 * cos(t * 1.61 + i * PI);
                            el(0, 0, 12, H, d, d, 5.4);
                            el(0, 0, 12, H, null, grad(0, -H, 0, H, '#ffabaf', metal, '#ff3455'), 2.7);
                            l([-7, -H, 1, -H], w, 0.82);
                        });
                    } else if (pulse > 0.56) spark(X - dx * 0.5, Y, 3 + 3 * pulse, z);
                    old = [X, Y];
                }
                let [A, B] = old;
                l([A - 4, B, A + 8, B], metal, 6);
                lens(A + 7, B, 7, c);
            });
        }
        function keyhole(x, y, s) {
            tr(
                x,
                y,
                0,
                () => {
                    const col = grad(0, -22, 0, 39, w, z, c);
                    path([-10, 0, 10, 0, 18, 32, -18, 32], d, z, 1.2);
                    dot(0, -5, 19, d, z, 1.2);
                    path([-6, 3, 6, 3, 12, 28, -12, 28], col);
                    dot(0, -5, 15, col);
                    aura(0, 0, 35, z, 0.26 + pulse * 0.23 + charge * 0.36);
                },
                s,
            );
        }
        if (!v) {
            mir((s) => {
                for (let j = 0; j < 4; j++) links(86, 0, (j - 1.5) * 0.574 + 0.096 * sin(t * 2.28 + j), s, j, 5);
                cog(91, 0, 53, 15, c, s * 0.61);
                tr(91, 0, t * s * 0.61, () => {
                    for (let j = 0; j < 4; j++) {
                        let A = j * PI * 0.5;
                        lens(37 * cos(A), 37 * sin(A), 6, z);
                        arch(0, 0, 37, A + 0.18, A + 0.81, z, 2);
                    }
                });
                slits(78, -18, 6, 27, 7, 0, z);
            });
            let h = -21 - 9 * p - 5 * f - 8 * charge;
            arch(0, h, 49, PI, TAU, d, 23);
            arch(0, h, 49, PI, TAU, metal, 19);
            arch(0, h, 49, PI, TAU, c, 13);
            arch(0, h, 49, PI, TAU, w, 2.3);
            mir((s) => {
                box(40, h, 18, -h + 6, grad(40, 0, 58, 0, d, c, metal));
                for (let j = 0; j < 4; j++) box(40, h + 6 * j, 18, 2, shade);
                tr(4 + 6 * p + 3 * sw, -4, 0.038 * dy, () => {
                    plate([0, -30, 41, -41, 76, -23, 84, 15, 54, 25, 21, 19, 0, 12]);
                    slits(46, -12, 5, 27, 6, 0, z);
                    lens(64, -25, 6, z);
                    for (let j = 0; j < 3; j++)
                        tr(29 + j * 11, 14, 0.3, () =>
                            path([-6, 0, 6, -1, 0, 21 - j * 2], grad(0, 0, 0, 23, metal, z, w), d, 1),
                        );
                });
                let jaw = 46 + 8 * f + 18 * charge - 6 * recoil + 4 * p;
                tr(2 + p * 4, jaw, 0.077 * dy, () => {
                    arc(
                        [0, -1, 46, 3, 80, -13, 99, -38, 84, -7, 71, 17, 28, 27, 13, 21, 4, 24, 0, 17],
                        grad(0, -30, 0, 22, metal, d, metal),
                        c,
                        1.8,
                    );
                    neon([4, 9, 33, 17, 66, 1, 84, -19], z, 1.6);
                    for (let j = 0; j < 4; j++)
                        tr(23 + j * 12, -0.92 * j * j, 0.26 + j * 0.074, () =>
                            path([-5, 1, 6, 0, -1, -20 + j * 2], grad(0, 0, 0, -18, metal, z, w), d, 1),
                        );
                    lens(41, 8, 6, c);
                });
            });
            dot(0, -6, 39, d, metal, 3);
            ring(0, -6, 32, c, 14, 0.63);
            keyhole(0, -8, 0.86);
        } else if (v === 1) {
            mir((s) => {
                links(74, 43, 0.29 + 0.11 * sw, s, 1, 5);
                links(76, 16, -0.25 + 0.073 * sw, s, 0, 5);
                plate([14, -66, 29, -92, 81, -84, 91, -45, 81, 58, 62, 95, 18, 107, 3, 38]);
                plate([77, -95, 113, -106, 143, -87, 133, 38, 156, 66, 145, 92, 78, 80, 65, -19]);
                slits(92, -26, 9, 26, 7, 0.04);
                tr(108, 45 + 11 * cos(t * 1.5 + s), 0, () => {
                    plate([-34, -17, 29, -9, 43, 16, 0, 27, -35, 6]);
                    slits(-17, -6, 3, 36, 6, 0, z);
                });
                tr(108, -66 + p * 6 + 5 * sin(2 * t + s), 0.12 * sw, () => {
                    let angle = 0.5 + 0.87 * sin(1.67 * t + s * 0.09) + charge * 0.44;
                    cog(0, 0, 30, 12, c, s * 0.5);
                    tr(0, 0, angle, () => {
                        const light = grad(0, 0, 78, 0, z + 'c9', z + '00');
                        path([5, -9, 78, -31, 78, 35, 5, 9], light);
                        path([4, -6, 72, -11, 72, 10, 4, 6], grad(0, 0, 72, 0, w + 'ac', z + '00'));
                    });
                    lens(0, 0, 21, z);
                    spark(7 * cos(angle), 7 * sin(angle), 7, w);
                });
                tr(5, -70, 0, () => {
                    plate([0, -11, 49, -1, 55, 60, 46, 132, 0, 142]);
                    for (let j = 0; j < 4; j++) {
                        let X = 7 + j * 11;
                        tr(X, 0, 0, () => {
                            let A = max(0, 11 * p + 23 * charge + 8 * sin(2 * t + j));
                            box(-3, A + 5, 6, 119 - A, grad(-3, 0, 3, 0, d, metal, z));
                            path([-3, 124, 3, 124, 0, 133], z);
                        });
                    }
                });
                if (p > 0) fin(77, 55, 44 + 11 * dy, 12, 1.23 + 0.15 * sw, z);
            });
            tr(0, -77, 0, () => {
                plate([-58, 11, -31, -23, 0, -31, 31, -23, 58, 11, 47, 26, -47, 26]);
                slits(-23, -14, 4, 46, 6, 0, z);
                lens(32 * sw, 7, 10, c);
            });
            tr(0, 6 + 11 * sw + 14 * charge, 0, () => {
                plate([-51, -10, -24, -34, 24, -34, 51, -10, 51, 9, 26, 30, -26, 30, -51, 9]);
                keyhole(0, -3, 0.79);
            });
            mir(() => {
                plate([0, 73, 41, 62, 78, 73, 61, 95, 0, 106]);
                slits(16, 79, 3, 37, 6, -0.16);
            });
        } else {
            mir((s) => {
                if (!p) {
                    links(57, -12, -0.21 + 0.06 * dy, s, 1, 6);
                    links(58, 10, 0.24 + 0.09 * dy, s, 0, 6);
                } else {
                    // Short broken lengths hang from the top hinge and swing on the lower hinge.
                    links(88, -56, -0.61 + 0.19 * sin(2 * t + s * 0.33), s, 0, 4);
                    links(87, 53, 0.63 + 0.19 * cos(t * 2 + s * 0.29), s, 0, 4);
                    for (let i of [-1, 1]) {
                        let a = t * 2.9 + s * 0.3 + i * 0.4;
                        tr(144, 84 * i, 0.5 * sin(a), () => {
                            el(4, 0, 12, 6, d, metal, 3);
                            arch(12, 0, 9, 0.65, 5.52, z, 2.6);
                            let j = (a + TAU) % 1;
                            spark(19 + 16 * j, -6 * i * sin(j * PI), 6 * (1 - j), z);
                        });
                    }
                }
                plate([0, -111, 43, -94, 68, -54, 42, 85, 17, 107, 0, 107], z);
                arc(
                    [0, -85, 26, -91, 58, -69, 39, -10, 37, 41, 30, 73, 0, 91],
                    grad(0, -86, 0, 96, metal, d, shade),
                    c,
                    1.6,
                );
                let x = 47 + (p ? 28 : 0) + 8 * charge + 6 * sw;
                tr(x, 0, (p ? -0.19 : 0) + 0.08 * sw, () => {
                    plate([-11, -63, 8, -97, 38, -64, 49, 0, 31, 74, 4, 100, -7, 52, 5, 0]);
                    for (let i = 0; i < 5; i++) {
                        let Y = (i - 2) * 27,
                            W = 32 + 6 * cos(t * 2.32 + i) - 6 * p;
                        if (p && i === 2) {
                            path([4, -24, 11, -11, 21, -18, 32, -12, 27, -3, 34, 5, 23, 11, 28, 25, 7, 21], d);
                            neon([6, -24, 11, -11, 21, -18, 32, -12], z, 2.25);
                            neon([20, 27, 26, 12, 34, 6], c, 2);
                            let A = 20 + 5 * sin(t * 3 + s * 0.5);
                            neon([33, -11, A + 20, -4, 45, 7, 61, -3, 72, 5], z, 1.4);
                            spark(63, -1, 7 + 2 * sw, z);
                            continue;
                        }
                        tr(24, Y, (i - 2) * 0.119 + 0.12 * cos(2 * t + i), () => {
                            arc(
                                [0, -11, 16, -24, W, -13, W + 19, -10, W + 8, 12, 16, 15, 0, 11],
                                grad(0, -11, 0, 12, metal, d, shade),
                                c,
                                1.1,
                            );
                            fin(W + 9, -7, 26 + 8 * cos(2 * t + i), 10, PI + 0.52, z);
                            lens(16, 1, 8, c);
                        });
                        tr(1, Y, 0.11 * dy, () => {
                            let A = 27 - 4 * abs(i - 2) + 12 * recoil + 9 * p;
                            path([0, -5, -A, 0, 0, 6], grad(0, 0, -A, 0, metal, z, w), z);
                        });
                    }
                });
                if (p) {
                    tr(26, -73, -0.44 + 0.09 * sw, () => {
                        plate([-19, 4, 0, -37, 21, -7, 13, 21, 1, 26]);
                        neon([-15, 4, 1, -29, 10, -10], z, 2.5);
                        lens(1, 2, 8, z);
                    });
                    let X = 43 + sw * 4;
                    neon([2, -97, 12, -84, 4, -72, 18, -55, X, -43, X - 9, -17], c, 1.9);
                    neon([39, 16, 27, 38, 32, 43, 7, 68, 11, 87, 2, 96], z, 2.2);
                }
            });
            if (!p) {
                arch(0, -39, 30, PI, TAU, metal, 9);
                arch(0, -39, 30, PI, TAU, z, 1.6);
            } else {
                cog(0, 0, 43 + p * 3, 18, p === 2 ? c : z, -0.42);
                aura(0, 0, 67, z, 0.3 + 0.25 * pulse);
                mir((s) =>
                    tr(17, -54, 0.36 * sw, () => {
                        arch(0, 0, 22, -1.35, 0.12, metal, 10);
                        arch(0, 0, 22, -1.35, 0.12, z, 3);
                        spark(5, -21, 5, z);
                    }),
                );
            }
            for (let i = 0; i < 3; i++)
                tr(0, 0, t * 0.68 + (i * tau) / 3, () => {
                    arch(0, 0, 40, -0.25, 0.25, c, 2);
                    lens(40, 0, 6, z);
                });
            keyhole(0, 0, p === 2 ? 1.16 : 0.89);
            if (!p) fin(0, 38, 55, 14, 1.42 + 0.09 * xx, z);
        }
        if (p === 1 && v !== 2)
            mir(() => {
                arc([2, -32, 12, -58, 37, -40, 29, -75], null, z, 1.8);
                lens(30, -74, 7, z);
            });
    }

    if (p) {
        for (let j = 0; j < p * 2; j++)
            tr(0, 0, 0.74 + j * 2.39, () => {
                let X = 38 + (j % 3) * 11,
                    Y = 6 * sin(t * 1.54 + j),
                    L = u >= 0 ? charge : 0;
                neon([X, 0, X + 14, 6, X + 19, -1, X + 27, 7 + Y, X + 44, -2], j % 2 ? z : c, j % 2 ? 0.82 : 1.4);
                spark(X + 18, 5, 2.4 + pulse * 2 + 3 * L, j % 2 ? c : z);
            });
        for (let j = 0; j < p * 6; j++) {
            let a = (j * TAU) / (p * 6) + t * 0.29,
                R = 92 + 12 * sin(j * 53 + t);
            tr(cos(a) * R * 1.56, sin(a) * R, t + j, () => prism([0, -7, 4, 3, -2, 5], 1, 0, j % 2 ? z : c));
        }
    }
    if (p === (b === 6 ? 3 : 2)) {
        aura(0, 0, 63, z, 0.17 + 0.16 * pulse);
        for (let j = 0; j < 11; j++)
            tr(0, 0, t * 0.42 + j * 2.13, () => {
                let X = 64 + 42 * noi(j);
                spark(X, 6 * sin(t * 2 + j), 1 + 2 * noi(j + 2), j % 2 ? c : z);
            });
        if (!b)
            mir(() => {
                if (!v) {
                    fin(47, 0, 97, 18, -0.95 + 0.08 * f, z);
                    fin(39, 24, 111, 17, 0.69 + 0.09 * sw, c);
                } else if (v === 1) {
                    for (let i = 0; i < 3; i++) {
                        let x = 88 + i * 13;
                        neon([x, -31, x - 7, -9, x + 5, 11, x - 1, 38], z, 0.95);
                        spark(x - 3, 18 * sw, 4, z);
                    }
                } else {
                    fin(26, -35, 71, 12, -1.18 + 0.18 * f, z);
                    fin(14, 25, 76, 15, 0.83 + 0.11 * sw, c);
                }
                neon([2, 23, 12, 45, 6, 61, 24, 83], w, 1.5);
            });
    }
    if (b === 6 && v === 2) {
        const dir = p === 2 ? -1 : 1,
            turn = t * dir;
        cog(0, 0, 50, 16, c, 0.23 * dir);
        dot(0, 0, 46, grad(-33, -33, 29, 32, w, c, '#77312d', '#e9bb64'), d, 1.6);
        dot(0, 0, 42, grad(0, -42, 0, 43, '#351638', '#0a0717', '#2e1129'), d, 1.4);
        dot(0, 0, 39, null, metal, 0.91);
        dot(0, 0, 29, null, c + '48', 1);
        for (let j = 0; j < 12; j++)
            tr(0, 0, (j * tau) / 12, () => {
                if (j % 3) l([33, 0, 38, 0], c, 2.2);
                else path([29, 0, 35, -3.2, 39, 0, 35, 3.2], w, c, 0.8);
            });
        arch(0, 0, 42, turn * 0.84 - 1.1, turn * 0.84, c, 2.35);
        spark(cos(turn * 0.84) * 42, sin(turn * 0.84) * 42, 4.5, w);
        tr(0, 0, turn * 0.23 - 1.28, () => {
            path([-2, 5, -4, -16, 0, -28, 4, -16, 2, 5], z, d, 1.9);
            l([0, -4, 0, -18], w, 1.1);
        });
        tr(0, 0, turn * 1.15 + 0.44, () => {
            path([-1.7, 9, -2.4, -26, 0, -36, 2.4, -26, 1.7, 9], w, d, 1.2);
            dot(0, 10, 3, c);
        });
        dot(0, 0, 5.1, c, d, 1.5);
        dot(0, 0, 2.5, w);
    }
    if (charge > 0) aura(0, 0, 59 + charge * 33, w, charge * 0.45);
    g.restore();
}

const street = (() => {
    const names = {
        1: [
            'Sentry Drone',
            'Heavy Loader',
            'Cyber Arachnid',
            'Riot Suppressor',
            'Drone Swarmling',
            'Mirror',
            'Watcher Pod',
            'Paper Pusher',
            'Signal Jammer',
            'Security Bot',
            'Network Intruder',
            'Maintenance Spike',
            'Transit Warden',
            'Neon Kite',
            'Relay Rider',
            'High Constable',
            'Ledger Maw',
            'Glass Harrier',
        ],
        2: [
            'Cryo Bot',
            'Data Leech',
            'Firewall Sentinel',
            'Cryo Cultivator',
            'Data Mite',
            'Echo',
            'Cargo Hauler',
            'Icicle Sniper',
            'Freezer Drone',
            'Data Phantom',
            'Cryo Wraith',
            'Cryo Lord',
            'Sounding Bell',
            'Brine Harpoon',
            'Rime Skater',
            'Boreal Leviathan',
            'Breakwater King',
            'Polar Seraph',
        ],
    };

    function draw(g, sector, index, t, action = -1) {
        g.save();
        const { sin: S, cos: C, PI } = Math,
            tau = PI * 2,
            k = +index + (sector == 2 ? 18 : 0),
            s = t * 2.1 + k * 0.63,
            u = S(s),
            v = C(s),
            ice = k >= 18;
        const hit = action < 0 ? 0 : Math.exp(-((action - 0.65) ** 2) / 0.011),
            wind = action < 0 ? 0 : Math.exp(-((action - 0.36) ** 2) / 0.025),
            q = hit - wind * 0.6;
        const W = '#ecfcff',
            D = '#060c20',
            M = '#415786',
            A = '#32faff',
            G = '#ffbb42',
            R = '#ff315c',
            F = '#fa45e4',
            V = '#9377ff',
            B = '#31b8ff',
            I = '#58ffcd',
            Z = ice ? I : R;
        const at = (x, y, r, f, a = 1, b = a) => {
            g.save();
            g.translate(x, y);
            g.rotate(r);
            g.scale(a, b);
            f();
            g.restore();
        };
        const pair = (f) => {
                f(1);
                at(0, 0, 0, () => f(-1), -1, 1);
            },
            rep = (n, f) => {
                for (let i = 0; i < n; i++) f(i);
            },
            rot = (n, r, f) => rep(n, (i) => at(0, 0, r + (i * tau) / n, () => f(i)));
        const path = (p, fill, c, w = 1) => {
            g.beginPath();
            g.moveTo(p[0], p[1]);
            for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
            if (fill) {
                g.closePath();
                g.fillStyle = fill;
                g.fill();
            }
            if (c) {
                g.strokeStyle = c;
                g.lineWidth = w;
                g.stroke();
            }
        };
        const l = (p, c, w = 1) => path(p, null, c, w),
            disk = (x, y, r, c, b, w = 1) => {
                g.beginPath();
                g.arc(x, y, r, 0, tau);
                if (c) {
                    g.fillStyle = c;
                    g.fill();
                }
                if (b) {
                    g.lineWidth = w;
                    g.strokeStyle = b;
                    g.stroke();
                }
            };
        const aura = (x, y, r, c) => {
            let h = g.createRadialGradient(x, y, 0, x, y, r);
            h.addColorStop(0, c + 'ac');
            h.addColorStop(1, c + '00');
            disk(x, y, r, h);
        };
        const lit = (p, c = Z, w = 3) => {
            l(p, c + '33', w + 5);
            l(p, c, w);
            if (w > 2) l(p, W, w * 0.28);
        };
        const lamp = (x, y, r, c = Z) => {
            aura(x, y, r * 3.8, c);
            disk(x, y, r, c);
            disk(x, y, r * 0.55, W);
        };
        const plate = (p, c = M, b = W) => {
            let x = 0,
                y = 0,
                lo = 999,
                hi = -999;
            for (let i = 0; i < p.length; i += 2) {
                x += p[i];
                y += p[i + 1];
                lo = Math.min(lo, p[i + 1]);
                hi = Math.max(hi, p[i + 1]);
            }
            const h = g.createLinearGradient(0, lo, 1, hi);
            h.addColorStop(0, c);
            h.addColorStop(0.19, c + 'a8');
            h.addColorStop(0.4 + 0.045 * v, c + '64');
            h.addColorStop(0.5 + 0.035 * v, c + '25');
            h.addColorStop(0.76, '#09132c');
            h.addColorStop(1, c + '8a');
            round(p, D, D, 3);
            round(p, h, c, 1.25);
            x *= 2 / p.length;
            y *= 2 / p.length;
            for (let i = 0; i < p.length; i += 2) {
                let j = (i + 2) % p.length,
                    a = p[i],
                    d = p[i + 1],
                    e = p[j],
                    f = p[j + 1],
                    a1 = a * 0.79 + x * 0.21,
                    d1 = d * 0.79 + y * 0.21,
                    e1 = e * 0.79 + x * 0.21,
                    f1 = f * 0.79 + y * 0.21;
                path([a, d, e, f, e1, f1, a1, d1], (d + f) / 2 < y ? b + '4a' : '#0005228c');
                if (d + f < 2 * y) l([a, d, e, f], b, 1.1);
            }
        };

        function round(p, f, c, w) {
            let n = p.length;
            g.beginPath();
            g.moveTo((p[n - 2] + p[0]) * 0.5, (p[n - 1] + p[1]) * 0.5);
            for (let j = 0; j < n; j += 2) {
                let a = p[j],
                    b = p[j + 1],
                    pr = (j + n - 2) % n,
                    nx = (j + 2) % n;
                let m = 2.7 / Math.max(6, Math.hypot(p[pr] - a, p[pr + 1] - b)),
                    h = 2.7 / Math.max(6, Math.hypot(p[nx] - a, p[nx + 1] - b));
                g.lineTo(a + (p[pr] - a) * m, b + (p[pr + 1] - b) * m);
                g.quadraticCurveTo(a, b, a + (p[nx] - a) * h, b + (p[nx + 1] - b) * h);
            }
            g.closePath();
            g.fillStyle = f;
            g.fill();
            g.strokeStyle = c;
            g.lineWidth = w;
            g.stroke();
        }
        const bowl = (x, y, r, h, c, b, w = 1) => {
            g.beginPath();
            g.ellipse(x, y, r, h, 0, 0, tau);
            if (c) {
                g.fillStyle = c;
                g.fill();
            }
            if (b) {
                g.strokeStyle = b;
                g.lineWidth = w;
                g.stroke();
            }
        };
        const pipe = (p, c, w = 4) => {
            g.beginPath();
            g.moveTo(...p.slice(0, 2));
            g.bezierCurveTo(...p.slice(2));
            g.strokeStyle = D;
            g.lineWidth = w + 2;
            g.stroke();
            g.strokeStyle = M;
            g.lineWidth = w;
            g.stroke();
            g.strokeStyle = c;
            g.lineWidth = w * 0.32;
            g.stroke();
        };
        const bulb = (x, y, r, c) => {
            let h = g.createRadialGradient(x - r * 0.28, y - r * 0.36, 0, x, y, r);
            h.addColorStop(0, W);
            h.addColorStop(0.27, c);
            h.addColorStop(0.82, '#091433');
            h.addColorStop(1, c);
            disk(x, y, r, h, c, 0.9);
            bowl(x - 0.26 * r, y - 0.36 * r, r * 0.37, r * 0.16, W + 'c8');
        };
        const sweep = (x, y, r, c, count = 16, rate = 0.9) =>
            at(x, y, t * rate + q * 0.47, () =>
                rep(count, (i) => {
                    let a = (tau * i) / count;
                    g.beginPath();
                    g.arc(0, 0, r, a, a + (tau / count) * 0.64);
                    g.strokeStyle = i % 4 === 0 ? W : c;
                    g.lineWidth = i % 4 === 0 ? 1.75 : 0.93;
                    g.stroke();
                }),
            );
        const box = (x, y, w, h, c = M, a = 5) => {
            let r = x + w,
                b = y + h;
            plate([x + a, y, r - a, y, r, y + a, r, b - a, r - a, b, x + a, b, x, b - a, x, y + a], c);
        };
        const hub = (x, y, r, c = Z) => {
            disk(x, y, r + 1, D, M, 2);
            disk(x, y, r * 0.76, '#1d3153', c, 1.3);
            disk(x, y, r * 0.54, D);
            if (r > 7) sweep(x, y, r * 0.63, c, 8, 1.2);
            bulb(x, y, r * 0.32, c);
        };
        const shard = (x, y, r, h, b, c = A) =>
            at(x, y, r, () => {
                path([0, 0, -b, -h * 0.34, 0, -h, b, -h * 0.32], c + '96', c);
                path([0, -h, -b, -h * 0.34, 1, -h * 0.23], W + 'ae');
                path([0, -h, b, -h * 0.32, 1, -h * 0.23], M + '9b');
                path([1, -h * 0.23, 0, 0, -b, -h * 0.34], D + 'bb');
                l([0, -h, 1, -h * 0.23, b, -h * 0.32], W, 1.2);
            });
        const vent = (x, y, n, w, c = A) =>
            rep(n, (i) => {
                l([x, y + i * 5, x + w, y + i * 5], D, 4);
                l([x + 1, y + i * 5, x + w - 1, y + i * 5], c, 1.1);
                let n = (0.5 + 0.5 * S(4 * t + i * 0.47)) * (w - 4);
                l([x + n + 1, y + i * 5, x + n + 3, y + i * 5], W, 1.4);
            });
        const eye = (x, y, w, c = Z) =>
            at(x, y, 0, () => {
                path([-w, -6, 0, -3, w, -6, w - 4, 5, 0, 9, 4 - w, 5], D, M);
                pair(() => {
                    lit([2, 3, w - 5, -2], c, 3.5);
                    lamp(w * 0.46 + 2 * v, 1.3, 1.7, c);
                });
                l([-4, 6, 0, 7, 4, 6], c, 1);
            });
        const fin = (x, y, r, c, h = 1) =>
            at(
                x,
                y,
                r,
                () => {
                    plate([0, 0, 10, -30, 47, -51, 33, -9, 5, 9], c);
                    lit([9, 0, 28, -13, 39, -42], c);
                    l([7, -9, 14, -24, 33, -34], W);
                },
                h,
            );
        const claw = (x, y, r, c = Z, h = 1) =>
            at(
                x,
                y,
                r,
                () => {
                    pair(() =>
                        at(0, 0, 0.21 * u - 0.29 * q, () => {
                            plate([0, 1, 14, 5, 15, 18, 4, 32, 7, 15, 0, 10], c);
                            l([11, 9, 12, 17, 6, 27], W);
                        }),
                    );
                    hub(0, 0, 9, c);
                },
                h,
            );
        const fan = (x, y, r, c = A) =>
            at(
                x,
                y,
                0,
                () => {
                    disk(0, 0, 26, D, M, 4);
                    disk(0, 0, 24, null, c);
                    rot(8, t * 2.48 + 1.9 * wind + hit, () => {
                        path([1, -3, 2, -19, 12, -18, 6, -12, 6, -4], M, c);
                        l([4, -16, 9, -17, 5, -11], W, 0.75);
                    });
                    sweep(0, 0, 22, c, 15, -0.93);
                    hub(0, 0, 7, c);
                },
                r / 27,
            );
        g.lineJoin = 'round';
        g.lineCap = 'round';
        g.translate(0, 2 * u + 4 * q);
        g.scale(1 + 0.023 * hit, 1 - 0.035 * wind);
        const size = [
            1, 0.917, 1, 1, 0.86, 1, 1.05, 0.98, 0.99, 0.968, 0.95, 1, 1, 0.94, 1, 0.94, 0.97, 0.92, 1, 1.04, 1.01, 1.05,
            1.07, 1, 0.98, 0.98, 1, 1, 1, 1, 1, 1, 0.94, 0.96, 1, 0.95,
        ][k];
        g.scale(size, size);
        const iceFall = (x, y, n = 3, len = 25) =>
            rep(n, (j) => {
                let h = (t * 0.82 + 0.31 * j) % 1;
                g.save();
                g.globalAlpha *= S(h * PI) * 0.68;
                let X = x + (j - (n - 1) / 2) * 6 + 3 * C(s + j),
                    Y = y + len * h;
                l([X, Y - 4, X - 1.2, Y + 2], j === 1 ? I : W, 1.5);
                g.restore();
            });
        const tooth = (x, y, h, w, c = A) => {
            path([x - w, y, x + w, y - 1, x + 1, y + h], c + '9e', A + 'd3', 0.65);
            l([x - w, y, x + 1, y + h - 3], W, 1);
        };
        const wire = (p, c, w = 1.4) => {
            g.beginPath();
            g.moveTo(...p.slice(0, 2));
            g.bezierCurveTo(...p.slice(2));
            g.strokeStyle = c;
            g.lineWidth = w;
            g.stroke();
        };
        const sensor = (x, y, w, c) => {
            box(x - w, y - 7, 2 * w, 15, D, 4);
            lit([x - w + 4, y, x + w - 4, y], c, 2);
            lamp(x + v * (w - 9), y, 3 + q, c);
        };
        const bolt = (x, y, r = 2) => {
            disk(x, y, r, D, M, 0.7);
            l([x - r * 0.5, y + r * 0.3, x + r * 0.5, y - r * 0.3], W, 1);
        };
        const ripple = (x, y, r, c, n = 12) =>
            at(x, y, 0, () =>
                rot(n, t * 0.54, () => {
                    l([0, -r, 0, -r + 3], c, 1.4);
                }),
            );
        const slit = (x, y, a, c) =>
            at(x, y, a, () => {
                path([-29, -3, 29, -3, 18, 3, -18, 3], D);
                rep(6, (i) => l([-18 + i * 7, -2, -21 + i * 7, 2], c, 3));
            });
        switch (k) {
            case 0:
                pair((d) => {
                    pipe([8, -24, 51, -47 + u * 6, 63, -45, 58, -13], d > 0 ? R : B, 3);
                    rep(3, (i) => {
                        let h = 10 + 5 * S(s + i);
                        bowl(43, 16 + i * 6, h, 1.65, null, A + '75');
                        l([54, 23 + i * 6, 57, 24 + i * 6], i % 2 ? A : W, 1.3);
                    });
                });
                pair((d) =>
                    at(27, -4, 0.25 * S(s + d) - q * 0.45, () => {
                        plate([-5, 15, 5, -18, 36, -33, 59, -13, 46, 16, 16, 23], d > 0 ? R : B);
                        fan(33, -6, 21, d > 0 ? R : A);
                        lit([18, 13, 31, 17, 47, 8], W, 2);
                        shard(17, 18, 3.3, 27 + u * 5, 5, A);
                    }),
                );
                plate([-38, -24, -18, -35, 18, -35, 38, -24, 27, 23, 0, 41, -27, 23], M);
                disk(0, 0, 27, D, M, 3);
                disk(0, 0, 24, null, R, 1.4);
                sweep(0, 0, 21, R);
                disk(0, 0, 15, null, V);
                bulb(v * 6, u * 5 + 5 * q, 9, R);
                lamp(-7, -10, 2, A);
                pair(() => {
                    bolt(15, -25);
                    pipe([11, 28, 8, 51, 22, 33, 25, 18], A, 2.7);
                    l([21, -25, 31, -52], M, 3);
                    lamp(31, -52, 2.8, R);
                    lit([6, 29, 18, 23], A, 2);
                });
                break;
            case 1: {
                const h = 5 * u + q * 14 - 2 * wind;
                pair((d) => {
                    let o = 11 + 5 * S(s + d);
                    pipe([20, -26, 33, -65, 78, -54 + o, 62, -6], G, 6);
                    at(28, 32, 0.05 * d * v, () => {
                        box(-15, -14, 30, 45, M, 7);
                        box(-10, -8, 20, 33, D);
                        rep(5, (j) => {
                            let y = ((t * 14 + j * 6) % 30) - 7;
                            plate([-10, y, 9, y, 9, y + 3, -10, y + 3], M);
                        });
                        l([-13, -4, -13, 19], G, 1.6);
                    });
                });
                box(-39, -36, 78, 74, M, 9);
                plate([-43, -16, -25, -29, 25, -29, 43, -16, 35, 19, 17, 40, -17, 40, -35, 19], G);
                at(0, -2 + 2 * S(s + 1) - 4 * wind, 0.043 * v, () => {
                    box(-29, -44, 58, 41, M, 8);
                    sensor(0, -24, 24, G);
                    plate([-33, -33, -25, -49, 24, -49, 32, -33, 24, -29, -25, -29], G);
                    slit(0, -39, 0, G);
                    box(-5, -57, 10, 8, M, 2);
                    lamp(0, -56, 3.6 + 1.4 * S(9 * t), G);
                    pair((d) => {
                        bolt(26, -34);
                        l([19, -16, 22, -10, 10, -10], W, 1.2);
                        lamp(16, -12, 1.75, d > 0 ? R : A);
                    });
                });
                pair((d) =>
                    at(37, -21, -0.035 + 0.085 * S(s + d) - 0.19 * q, () => {
                        const y = h + 4 * S(s + d);
                        pipe([6, 2, 45, -18, 60, -3 + y, 34, 31 + y], G, 4);
                        l([15, -1, 19, 33 + y], D, 17);
                        l([15, -1, 19, 33 + y], W, 9);
                        l([14, -1, 18, 33 + y], G, 5);
                        box(-6, -10, 42, 32, G, 7);
                        hub(16, 5, 13, G);
                        bolt(0, -3);
                        bolt(29, 10);
                        at(20, 29 + y, -0.1 * d * v + 0.19 * wind - 0.37 * hit, () => {
                            box(-16, -12, 36, 48, M, 7);
                            box(-9, -8, 22, 21, D, 3);
                            vent(-7, -4, 3, 18, G);
                            plate([-11, 14, 14, 14, 15, 34, -19, 50, -29, 47, -16, 36, -6, 29], G);
                            l([-24, 46, 0, 37, 12, 32], W, 1);
                            l([12, 22, 9, 29, -5, 34], D, 3);
                            hub(0, 20, 10, G);
                            lamp(13, -7, 2, G);
                        });
                    }),
                );
                box(-24, -5, 48, 33, D);
                pair(() => {
                    bolt(22, 11);
                    lit([23, -8, 25, -3, 25, 6], G, 1.4);
                });
                vent(-17, 0, 4, 34, G);
                slit(0, 25, 0, G);
                pair(() => {
                    bolt(20, 1);
                    bolt(20, 16);
                });
                break;
            }
            case 2:
                pair((d) =>
                    rep(4, (i) => {
                        let leg = S(s * 1.43 + i * 1.74 + d),
                            y = -44 + i * 16 + 8 * leg - q * 10,
                            x = 32 + 13 * i + 4 * leg;
                        let h = 1 + i * 18 + 9 * S(s * 1.43 + i * 1.74 + d) - q * 10;
                        l([12, 4, x, y, x + 15, h], M, 8);
                        l([19, 1, x - 4, y], F, 1.2);
                        hub(x * 0.72, y * 0.7, 3, A);
                        plate([x - 5, y, x + 6, y - 5, x + 16, h, x + 4, h - 18], i % 2 ? R : M);
                        lit([x + 5, y + 8, x + 11, h - 10], F, 1.4);
                        hub(x, y, 6, F);
                    }),
                );
                plate([-37, 1, -22, -39, 0, -50, 22, -39, 37, 1, 17, 30, -17, 30], R);
                claw(0, 22, 0, M, 1.25);
                pair(() => {
                    wire([6, -32, 18, -59, 39, -66 + u * 8, 47, -50 + u * 9], F, 1.15);
                    lamp(47, -50 + u * 9, 1.55, F);
                    plate([3, 20, 4, -32, 26, -8, 29, 10], M);
                    rep(3, (i) => lamp(9 + 7 * i, 7 - 7 * i, 4 - i * 0.65, F));
                });
                break;
            case 3:
                pair((d) => {
                    at(28, 20, 0.073 * S(s + d), () => {
                        box(-9, 4, 21, 37, M);
                        vent(-4, 16, 3, 12, A);
                        hub(1, 10, 7, G);
                        shard(1, 35, PI, 10 + 4 * S(s + d), 4, I);
                    });
                });
                box(-32, -55, 64, 104);
                sensor(0, -35, 27, R);
                slit(0, -48, 0, G);
                pair((d) =>
                    at(9 + 8 * u + 11 * wind, 5 * S(s + d), 0.16 * q + 0.07 * v, () => {
                        let c = d > 0 ? R : B;
                        plate([1, -17, 49, -39, 65, -23, 58, 41, 3, 61], c);
                        path([9, -10, 48, -25, 52, 27, 10, 45], D, c);
                        lit([15, 29, 44, 17, 47, -17], c);
                        lit([13, -4, 37, -13, 37, 2, 25, 14, 13, 11, 13, -4], c, 1.7);
                        lit([23, -3, 29, -5, 26, 6], W, 2);
                        lit([11, 50, 50, 36], W, 2);
                        lamp(51, -32, 4, c);
                        rep(4, (j) => {
                            let y = 40 - j * 2 + 4 * u;
                            bolt(17 + j * 10, y, 1.5);
                        });
                        l([13, 27 - 16 * u, 42, 16 - 16 * u], W + '91', 1.2);
                    }),
                );
                break;
            case 4: {
                rep(3, (i) => {
                    const d = i - 1,
                        a = s * 1.6 + d;
                    at(
                        d * (55 - 18 * wind + 3 * v),
                        d ? -23 + 11 * S(a * 1.36) : 18 + 11 * q + 4 * u,
                        0.17 * d + 0.14 * C(a),
                        () => {
                            const col = d ? F : R;
                            pair((r) => {
                                at(10, -2, 0.29 * S(13 * t + i * 0.8) + q * 0.15, () => {
                                    plate([-1, -3, 4, -12, 30, -24, 24, -9, 4, 2], M);
                                    path([2, -3, 24, -20, 21, -8, 7, -1], col + '72', col, 0.9);
                                    lit([5, -5, 18, -11, 26, -19], col, 1.4);
                                    plate([3, 2, 23, -4, 17, 9, 8, 10], col);
                                });
                                lamp(7, -13, 1.86, col);
                                l([4, -9, 9, -22], M, 2.3);
                                lamp(9, -22, 1.5, A);
                                pipe([8, 4, 24, 11, 12, 16, 21, 19 + 4 * S(a + r)], A, 2.4);
                            });
                            rep(3, (j) => {
                                let y = j * 7 + 2,
                                    v = 13 - 3 * j;
                                plate([-v, y, v, y, v - 3, y + 10, 3 - v, y + 10], j % 2 ? M : G);
                                l([2 - v, y + 3, v - 2, y + 3], D, 2.8);
                            });
                            plate([-17, -4, -7, -15, 7, -15, 17, -4, 10, 8, -10, 8], G);
                            eye(0, -2, 15, col);
                            shard(0, 21, PI, 10 + 4 * C(a) + 7 * hit, 3.5, A);
                        },
                        d ? 0.986 : 1.34,
                    );
                });
                break;
            }
            case 5: {
                const gap = 5 + 4 * u + 7 * wind;
                pair((d) => {
                    const c = d > 0 ? A : F;
                    at(gap, 3 * d * v, 0.083 * v * d + 0.086 * q, () => {
                        plate([0, -59, 43, -35, 49, 9, 19, 48, 0, 63], c);
                        let h = g.createLinearGradient(0, -37, 35, 21);
                        h.addColorStop(0, '#071528');
                        h.addColorStop(0.23, c + '87');
                        h.addColorStop(0.33, W + 'cc');
                        h.addColorStop(0.38, c + '7e');
                        h.addColorStop(0.47, '#29143c');
                        h.addColorStop(1, '#092439');
                        path([6, -47, 37, -29, 41, 8, 6, 48], h, W, 1.18);
                        rep(6, (j) => {
                            let x = 7 + j * 5,
                                H = 17 + 7 * S(s + j);
                            l([x, 24 - j * 5, x, 24 - j * 5 - H], D + 'cd', 4);
                            l([x - 1, 18 - j * 5 - H * 0.38, x - 1, 20 - j * 5 - H * 0.38], c, 1.6);
                        });
                        let y = -10 + u * 17;
                        l([8, y, 36, y - 4], W + '8a', 1.6);
                        l([8, y + 3, 36, y - 1], W + '55', 0.92);
                        pipe([5, 38, 22, 26, 19, -8, 38, -18], c, 1.9);
                        bolt(34, -36);
                        bolt(39, 21);
                        lit([1, -40, 1, 10], c, 2.4);
                    });
                    at(57 + 4 * v, 9 * d + 5 * u, 0.28 + 0.14 * S(s + d), () => {
                        shard(0, 7, 0, 41, 9, d > 0 ? F : A);
                        shard(0, 16, PI, 26, 6, W);
                        wire([-4, 2, 20, -14, 19, -42, -3, -46], c, 0.7);
                    });
                });
                at(0, 0, t * 0.59, () => {
                    path([0, -15, 12, 0, 0, 15, -12, 0], D, W);
                    bulb(0, 0, 7, A);
                    sweep(0, 0, 10, F, 6, -0.8);
                });
                break;
            }
            case 6:
                plate([-43, -53, 43, -53, 65, -26, 55, 26, 0, 63, -55, 26, -65, -26], V);
                pair(() => {
                    hub(52, 0, 13, F);
                    vent(34, -37, 3, 13, W);
                });
                disk(0, 0, 43, D, M, 4);
                ripple(0, 0, 42, V, 24);
                pair(() => {
                    wire([10, -46, 17, -70, 48, -56, 51, -39], F);
                    plate([34, 34, 50, 18, 47, 37, 23, 52], V);
                    bolt(41, 33);
                    rep(3, (j) => lamp(33 + j * 4, 37 - j * 4, 1.2, A));
                });
                lit([-23, -47, 23, -47], F, 2);
                slit(0, 47, 0, F);
                at(10 * u, 7 * v + 5 * q, 0.28 * u, () => {
                    hub(0, 0, 30, F);
                    rot(7, t * 0.6, () => {
                        path([0, -21, 14, -18, 8, -3, -7, -9], V, M);
                    });
                    disk(0, 0, 14, V);
                    disk(2, 0, 10, D);
                    bulb(3 + 3 * u, 0, 7, F);
                    lamp(-7, -7, 5, F);
                    lit([-16, 22, 0, 27, 16, 22], A, 2);
                });
                break;
            case 7:
                box(-39, -46, 78, 84, W);
                box(-46, -9, 92, 38, M);
                box(-29, -59, 58, 29, M);
                sensor(0, -44, 21, R);
                pair(() => {
                    bolt(34, -32);
                    bolt(34, -18);
                    l([4, -19, 20, -19], D, 6);
                    l([7, -19, 18, -19], R, 1.6);
                    rep(3, (i) => bolt(25 + i * 3, -32 + i * 4));
                });
                pair(() => {
                    let y = 24 + u * 3;
                    pipe([17, -22, 22, -43, 58, -35, 43, 11], G, 3.2);
                    hub(31, 18, 9, M);
                    l([21, y, 35, y], R, 2);
                    fin(40, 5, 0.15 * u - 0.25 * q, M, 0.84);
                    hub(42, 9, 9, G);
                    at(59 + u * 4, 30 + 12 * v, 0.4 * u, () => {
                        path([-6, -11, 9, -7, 4, 12, -11, 9], W);
                        l([-3, -5, 5, -3], M, 2);
                        l([-4, -1, 4, 1], M, 2);
                        l([-5, 4, 3, 6], R, 2);
                    });
                });
                vent(-29, 2, 2, 58, G);
                at(0, 14, 0.067 * u, () => {
                    let h = 42 + 9 * v + 9 * q;
                    path([-24, 0, 25, 0, 33, h, 10, h - 5, -9, h, -30, h - 4], W);
                    vent(-18, 6 + 3 * u, 3, 35, M);
                    l([-16, 23, 10, 23], R, 4);
                    disk(16, 27, 6, null, R, 2);
                    rep(8, (i) => l([-21 + i * 6, 31, -24 + i * 7, h - 1], D));
                });
                break;
            case 8:
                pair((d) => {
                    let h = 0.27 * S(s + d);
                    at(50, 10, h, () => {
                        disk(10, 2, 18, D, M, 3);
                        disk(10, 2, 14, null, A, 1);
                        sweep(10, 2, 11, F, 12, 1.3);
                        bulb(10, 2, 7, F);
                        wire([7, 2, 25, -9, 34, -1, 35, 12], F, 1.2);
                        wire([13, 18, 33, 13, 34, 0, 29, -13], A, 1.1);
                    });
                    plate([9, 28, 38, 31, 48, 53, 22, 41], V);
                    lit([21, 34, 38, 44], A, 2);
                });
                pair((d) =>
                    at(32, -8, 0.4 + 0.13 * S(s + d) + 0.4 * q, () => {
                        box(-8, -37, 16, 51, V);
                        lamp(0, -40, 5, F);
                        rep(3, (i) => {
                            let h = 9 + i * 7 + 3 * u + 2 * S(s * 2 + i);
                            g.beginPath();
                            g.arc(0, -40, h, 3.6, 5.82);
                            g.strokeStyle = i == 1 ? W : F;
                            g.lineWidth = 2;
                            g.stroke();
                        });
                        vent(-4, -24, 4, 8, F);
                    }),
                );
                plate([-61, 10, -30, -18, 30, -18, 61, 10, 21, 42, -21, 42], M);
                rep(11, (i) => {
                    let y = 5 + 9 * Math.abs(S(5 * t + i * 0.65)) + 6 * hit;
                    lit([(i - 5) * 6, 10 - y, (i - 5) * 6, 10 + y], i % 2 ? F : A, 3);
                });
                shard(0, 41, PI + 0.13 * v, 21, 8, F);
                pair((d) => {
                    pipe([15, 38, 27, 55, 51, 18 + 9 * d * u, 54, 9], F, 3);
                });
                pair(() => {
                    hub(44, 10, 7, F);
                    l([40, 22, 23, 35, 10, 35], W);
                });
                break;
            case 9:
                pair((d) => {
                    at(15, 23 + 4 * S(s + d), 0.1 * S(s + d) + 0.1 * wind, () => {
                        box(-9, -4, 20, 38);
                        box(-7, 22, 27, 17, B);
                        hub(2, 19, 6, A);
                        lit([-2, 29, 11, 29], A, 1.5);
                    });
                    at(31, -9, 0.33 * S(s + d) - q * 0.48, () => {
                        box(-7, -12, 21, 48, M);
                        hub(9, 26, 9, B);
                        box(-5, -16, 26, 23, B);
                        at(9, 26, -0.22 + 0.41 * C(s + d) + 0.29 * wind, () => {
                            lit([1, 0, 6, 30 + 8 * q], A, 4);
                            box(0, 4, 11, 8, M, 2);
                            lamp(6, 30 + 8 * q, 2.7, A);
                        });
                        l([6, -10, 16, -10], W, 2);
                        bolt(11, 2);
                    });
                });
                plate([-31, -23, 31, -23, 20, 28, 0, 38, -20, 28], B);
                box(-25, -49, 50, 35);
                plate([-33, -45, -19, -61, 19, -61, 33, -45, 0, -39], B);
                eye(0, -31, 23, A);
                shard(0, 20, 0, 31, 12, G);
                pair(() => {
                    l([7, 28, 19, 16], W, 1.1);
                    rep(3, (j) => bolt(15 + j * 2, 10 - j * 5, 1.45));
                    l([13, -56, 17, -54, 19, -47], W, 0.9);
                });
                lamp(0, -50, 4, A);
                pair(() => {
                    bolt(18, 4);
                    l([7, 21, 19, 13], A);
                    bolt(16, -49, 1.5);
                });
                break;

            case 10:
                pair((d) => {
                    rep(3, (i) => {
                        let p = [30, -16 + i * 10, 64, 3 + i * 10, 84 + 7 * S(s + i + d), -10 + 24 * i];
                        pipe(
                            [p[0], p[1], 45, -8 + 25 * i + 12 * S(s + i), 68, 17 * i - 30 * C(s + i + d), p[4], p[5]],
                            i % 2 ? F : A,
                            3,
                        );
                        lamp(p[4], p[5], 2.4, F);
                    });
                    at(24, -11, 0.23 * S(s + d) + 0.32 * q, () => {
                        plate([-13, 2, 28, -52, 29, 16, 9, 26], V);
                        shard(14, 9, 0.29, 46, 8, F);
                    });
                    plate([0, -28, 32, -16, 55, 15, 18, 30, 0, 56], d > 0 ? M : V);
                    path([0, -18, 19, -2, 43, -7, 9, 28, 0, 45], D);
                    lit([9, 7, 31, -1, 19, 11], d > 0 ? F : A, 3);
                    l([39, 12, 29, 17, 23, 16], W, 1.7);
                    lit([8, 21, 7, 33], F, 2);
                });
                plate([-10, 35, 10, 35, 0, 51], F);
                pair((d) => {
                    pipe([11, 26, 28, 23, 32, 24, 45, 18 + 5 * S(s + d)], d > 0 ? F : A, 2.1);
                    lamp(45, 18 + 5 * S(s + d), 1.5, W);
                    bolt(19, 13, 1.6);
                });
                shard(0, -u * 5, 0, 38, 7, A);
                bulb(0, -10 - u * 5, 4.5, F);
                break;
            case 11:
                pair((d) => {
                    at(42, 26 + 7 * S(s + d), -0.7 + 0.23 * C(s + d), () => {
                        plate([-12, -4, -10, -20, 9, -24, 14, 12, 0, 29, -9, 13], M);
                        hub(1, -8, 10, G);
                        shard(1, 8, PI, 30, 5, R);
                        bolt(-6, 5);
                        l([6, -17, 11, 8], G, 1.5);
                    });
                });
                rot(8, 0.32 * t + 0.28 * q, (i) => {
                    let c = i % 2 ? G : R;
                    at(0, -26 - 6 * S(s + i * PI) - 12 * q, 0, () => {
                        l([0, 4, 0, 18], M, 5);
                        l([0, 4, 0, 18], G, 1);
                        plate([-10, 7, -8, -15, 0, -27, 8, -15, 10, 7], M);
                        shard(0, -7, 0, 23, 6, c);
                        lit([-7, -4, 7, -4], c, 2);
                    });
                });
                disk(0, 0, 33, D, R, 2);
                rot(3, -t * 0.38 + wind, (i) => {
                    plate([-12, -8, -23, -17, -3, -30, 15, -24, 7, -10], G);
                    l([-13, -14, -3, -21, 6, -20], D, 4);
                });
                ripple(0, 0, 31, R);
                hub(0, 0, 15, R);
                lamp(0, 0, 6 + 2 * u + 4 * hit, R);
                sweep(0, 0, 21, G, 9, -1);
                break;
            case 12:
                at(0, -50, 0.07 * u, () => {
                    pair(() => {
                        l([0, 0, 18, -12, 7, -17], M, 4);
                        l([0, 0, 18, -12, 7, -17], W, 0.83);
                        lamp(9, -16, 2, G);
                    });
                    bar();
                });
                function bar() {
                    l([-35, -17, 35, -17], W, 1.5);
                    lamp(32, -17, 2.5, R);
                }
                pair((d) => {
                    at(27, -26, -0.3 + q * 0.1 + 0.12 * S(s + d), () => {
                        box(2, -9, 33, 53, M);
                        vent(9, 10, 5, 19, G);
                        lit([7, -5, 30, -5], R);
                    });
                    box(38, 4, 22, 37);
                    lamp(48, 27, 6, G);
                    rep(3, (i) => {
                        let p = (t * 1.68 + 0.33 * i) % 1;
                        g.save();
                        g.globalAlpha *= 1 - p;
                        bowl(47, 18 + 30 * p, 7 + 5 * p, 1.6, null, G, 1.35);
                        g.restore();
                    });
                    at(7, 22 + u * 7 + q * 11, 0.09 * S(s + d), () => {
                        plate([0, 1, 42, -8, 65, 19, 0, 32], R);
                        rep(5, (i) => l([4 + 8 * i, 8 - i, 10 + 8 * i, 21 - i * 2], D, 5));
                    });
                });
                plate([-45, -8, -31, -48, -17, -58, 17, -58, 31, -48, 45, -8, 30, 26, -30, 26], M);
                path([-36, -10, -26, -37, 26, -37, 36, -10, 0, 0], D, A);
                pair(() => {
                    path([4, -34, 20, -34, 10, -7, 4, -5], B + '68');
                    l([5, -34, 4, -5], W);
                    l([24, -34, 13, -7], A);
                    l([5, -19 + 6 * S(s), 27, -19 + 6 * S(s)], A, 1.5);
                    lamp(14 + 6 * v, -19 + 6 * u, 1.6, A);
                    bolt(37, 6);
                    lamp(23, 9, 6, A);
                    lit([4, 17, 14, 17], R);
                });
                vent(-15, -51, 2, 30, W);
                break;
            case 13:
                pair((d) => {
                    rep(3, (j) =>
                        wire(
                            [4, 20, 12 + 6 * j, 35, 27 + 9 * j, 34 + 14 * C(s + j + d), 36 + 8 * j, 43 + 8 * S(s + d + j)],
                            (j === 1 ? F : A) + 'ab',
                            1.4,
                        ),
                    );
                });
                at(0, -3, 0.1 * v, () => {
                    pair((d) =>
                        at(8, -2, 0.27 * S(s + d) + 0.34 * q, () => {
                            plate([0, -9, 41, -37, 81, -38, 53, -8, 22, 35, 17, 14, 0, 7], d > 0 ? F : V);
                            path([14, -11, 43, -30, 63, -30, 28, -4, 19, 14], D, A);
                            lit([25, -10, 44, -24, 61, -29], F);
                            l([27, 20, 43, -6, 62, -20], W);
                            shard(26, -21, -0.09, 29, 5, F);
                        }),
                    );
                    plate([-23, -14, 0, -37, 23, -14, 12, 12, 0, 37, -12, 12], M);
                    eye(0, -9, 20, F);
                    shard(0, 1, PI, 35, 7, A);
                    pipe([0, 28, 12 * u, 38, 14 * u, 52, 15 * v, 63], V, 5);
                    lamp(15 * v, 63, 3, F);
                    pair(() => {
                        l([6, -22, 20, -43], V, 3);
                        lamp(20, -43, 2, F);
                    });
                });
                break;
            case 14:
                at(0, 18, 0, () => {
                    disk(0, 0, 43, D, M, 6);
                    disk(0, 0, 40, null, G, 3);
                    disk(0, 0, 23, D, R, 3);
                    rot(12, 1.9 * t + wind + hit, () => {
                        path([-2, -37, 8, -37, 11, -27, 7, -27], G);
                        l([0, -41, 3, -45], W, 2);
                    });
                    sweep(0, 0, 40, G, 25, 2);
                    hub(0, 0, 17, G);
                    ripple(0, 0, 22, G);
                });
                pair((d) => {
                    pipe([25, 24, 45, 4, 25, -13, 46, -15], G, 4);
                    plate([21, 32, 37, 12, 50, 23, 37, 44], M);
                    bolt(34, 28);
                    l([27, 30, 39, 17], W, 1.25);
                });
                at(0, -27 + q * 10 + 4 * v, 0.21 * u, () => {
                    pair(() => {
                        plate([10, 0, 46, -5, 75, 18, 51, 24, 4, 11], R);
                        l([35, 6, 58, 18], G, 3);
                        hub(47, 13, 9, G);
                    });
                    plate([-26, -1, -22, -21, 0, -34, 22, -21, 26, -1, 0, 23], M);
                    eye(0, -6, 23, G);
                    vent(-6, 4, 2, 12, G);
                });
                break;
            case 15:
                at(-86, 10 + 0.65 * u, -0.06 - 0.12 * q, () => {
                    pipe([31, -7, 11, -10, 23, 30, 1, 17], G, 4);
                    box(-4, -28, 8, 79, M, 2);
                    box(-7, -46, 14, 23, B, 3);
                    lit([0, -39, 0, -25], A, 4);
                    hub(0, 28, 10, G);
                    bolt(0, 45);
                });
                pair((d) => {
                    let c = d > 0 ? R : B;
                    pipe([12, -6, 20, -58, 42, -43, 57, 4], G, 5);
                    at(32, -13 + 5 * S(s + d), 0.138 * S(s + d) - 0.26 * q, () => {
                        plate([-7, 18, 37, -20, 51, -10, 53, 47, 17, 69], M);
                        box(8, -19, 40, 35, c);
                        box(11, -27, 28, 11, M, 3);
                        lit([14, -22, 35, -22], c, 5);
                        let siren = 3.3 + 2 * S(s * 4 + d * 1.57);
                        lamp(24 + 7 * C(s * 4 + d * 1.57), -22, siren, c);
                        rep(4, (i) => bolt(12 + i * 8, 8, 1.4));
                        g.save();
                        g.globalAlpha = 0.1 + 0.075 * S(s * 4 + d * 1.57);
                        path([26, -26, 39, -48, 67, -40, 33, -25], c);
                        g.restore();
                        box(16, 19, 17, 37, M, 3);
                        hub(26, 31, 9, G);
                        l([18, 16, 34, 16], W, 0.8);
                        rep(3, (i) => lit([21, 24 + i * 9, 43, 14 + i * 9], i === 0 ? G : c, 3));
                        l([19, 54, 46, 36], G, 2);
                    });
                    plate([0, -13, 48, -8, 30, 36, 0, 62], M);
                    lit([6, 49, 25, 31, 34, 6], G, 2);
                    l([26, 14, 20, 26, 12, 32], W, 2);
                });
                at(0, -2 + 2.5 * v, 0.04 * u + 0.14 * wind, () => {
                    plate([-27, -33, 27, -33, 21, -4, 0, 9, -21, -4], M);
                    eye(0, -18, 24, R);
                    pair(() => {
                        bolt(17, -8, 1.3);
                        l([6, -9, 0, -7], G, 1.5);
                    });
                    plate([-42, -50, 0, -65, 42, -50, 24, -29, 0, -23, -24, -29], M);
                    pair(() => {
                        rep(3, (i) => l([10 + i * 6, -41 - i, 14 + i * 6, -47 - i], G, 2));
                        lamp(31, -47, 2, G);
                    });
                    lit([-24, -37, 0, -32, 24, -37], G);
                    shard(0, -34, 0, 29, 9, G);
                });
                plate([-20, 6, 0, 13, 20, 6, 16, 27, 0, 49, -16, 27], M);
                shard(0, 41, 0, 28, 12, G);
                bulb(0, 24, 5, A);
                pair(() => {
                    rep(3, (i) => l([5, 41 + i * 4, 12 - i * 2, 34 + i * 5], G, 1.5));
                    bolt(20, 18);
                });
                break;
            case 16:
                at(0, 0, 0, () => {
                    bowl(0, 0, 58, 36, D, R);
                    rep(6, (j) => {
                        let a = (j / 6 + t * 0.54) % 1;
                        bowl(0, 0, 55 * a, 32 * a, null, (j % 2 ? R : F) + '88', 0.83);
                    });
                    lit([-55, 0, 55, 0], R, 1.3);
                    bulb(0, 0, 8 + 2 * u, R);
                });
                pair(() => {
                    at(60, 0, -0.14 * u + 0.22 * q, () => {
                        box(-9, -33, 35, 63, M);
                        hub(10, 0, 15, R);
                        vent(0, 19, 2, 13, G);
                        vent(0, -25, 2, 13, G);
                    });
                    l([30, -24, 61, -24, 64, 22, 27, 32], R, 6);
                });
                pair((d) =>
                    at(
                        0,
                        0,
                        0,
                        () => {
                            let y = -24 + 9 * hit - 9 * wind - 6 * u;
                            plate([-62, y, -57, y - 18, -25, y - 32, 25, y - 32, 57, y - 18, 62, y, 0, y + 4], R);
                            rep(11, (i) => {
                                let x = (i - 5) * 10,
                                    h = 10 + ((i * 17) % 7) + 3.8 * S(s * 2 + i);
                                path(
                                    [x - 4, y, x + 4, y, x + 4, y + h * 0.6, x, y + h, x - 4, y + h * 0.6],
                                    i % 2 ? W : G,
                                    R,
                                );
                                l([x - 2, y + 1, x - 2, y + h * 0.55], R, 1.3);
                            });
                            sweep(0, y - 22, 6, G, 8, d);
                            rep(9, (i) => {
                                let H = 4 + 7 * S(i * 1.34 + 3 * s);
                                l([(i - 4) * 8, y - 23, (i - 4) * 8, y - 25 - H * 0.5], W, 1.65);
                            });
                            l([-48, y - 11, 48, y - 11], D, 14);
                            lit([-45, y - 13, -22, y - 6, -9, y - 16, 12, y - 6, 29, y - 11, 46, y - 17], d > 0 ? G : R, 3);
                        },
                        1,
                        d,
                    ),
                );
                break;
            case 17:
                pair((d) =>
                    at(12, 0, 0.22 * S(s + d) - 0.32 * wind + 0.145 * hit, () => {
                        rep(5, (i) => {
                            let c = [A, V, F, V, A][i];
                            shard(
                                4 + i * 5,
                                19 - i * 6,
                                0.42 + 0.22 * i + 0.087 * S(s * 2 + i * 0.62),
                                66 - i * 0.8 + 4 * S(s + i),
                                11,
                                c,
                            );
                            lit([5 + i * 7, 14 - i * 6, 14 + i * 8, -5 - i * 5], W, 1);
                        });
                        plate([-7, -10, 20, -36, 46, -39, 35, -12, 5, 14], M);
                        lit([2, 3, 28, -15, 37, -32], F);
                        hub(17, -8, 7, A);
                        rep(3, (i) =>
                            shard(5 + i * 4, 6 - i * 3, 2.68 - i * 0.23 + u * 0.15, 46 - i * 4, 5, i % 2 ? A : F),
                        );
                        shard(4, 5, 2.46, 58, 9, V);
                    }),
                );
                pair(() => {
                    plate([0, -28, 31, -42, 21, -12, 28, -6, 0, 49], M);
                    lit([4, -5, 20, -16], G, 4);
                    l([3, 28, 16, 7], A, 2);
                });
                shard(0, 12, PI, 52, 11, F);
                shard(0, -6, 0, 46, 10, A);
                plate([-8, 4, 0, -4, 8, 4, 0, 21], G);
                pair(() => {
                    shard(4, -19, 0.33, 44, 5, F);
                    l([18, 14, 21, 0], V, 3);
                });
                break;
            case 18:
                rot(6, -t * 0.31 + 0.25 * wind, (i) => {
                    let y = -44 - 6 * S(s + i * 0.72);
                    shard(0, y, 0.61, 16, 5, B);
                    l([0, -25, 0, y], M, 3);
                    bowl(0, y, 4, 5, D, A);
                    lamp(0, y, 2, A);
                });
                rot(6, 0.37 * t + 0.15 * q, () => {
                    plate([-7, -14, -6, -48, 0, -59, 6, -48, 7, -14], B);
                    pair(() => {
                        plate([0, -37, 16, -52, 9, -36, 1, -29], B);
                        lit([0, -36, 13, -48], A, 1.56);
                    });
                    shard(0, -39, 0, 24 + q * 7 + u * 2, 5, I);
                });
                disk(0, 0, 32, D, A, 2);
                sweep(0, 0, 29, I, 20, -0.8);
                plate([-26, -10, -15, -23, 15, -23, 26, -10, 20, 15, 0, 28, -20, 15], M);
                eye(0, -5, 24, I);
                vent(-8, 6, 3, 16, A);
                pair(() => {
                    bolt(16, 6);
                    lamp(12, -15, 2, A);
                });
                break;
            case 19:
                for (let i = 11; i >= 0; i--) {
                    let a = i * 0.37 + s * 0.47,
                        x = (39 - i) * S(a),
                        y = 26 - i * 7 + 3 * C(s + i * 0.53);
                    at(x, y, -0.24 * C(a), () => {
                        let w = 21 - i;
                        pair((d) => {
                            let a = 9 + 5 * S(s * 2 + i);
                            pipe([w - 3, 0, w + 4, 11, w + 10, 4, w + 9, a], I, 2);
                        });
                        plate([-w, -2, -w * 0.67, -13, w * 0.67, -13, w, -2, w * 0.6, 8, -w * 0.6, 8], i % 2 ? V : M);
                        lamp(0, -7, 1.4 + S(s * 2 + i), A);
                        lit([-w * 0.7, -3, 0, 2, w * 0.7, -3], I, 2.5);
                        if (i % 2 === 0) pair(() => shard(w - 3, 1, 0.91, 24 - i, 4, I));
                        pair(() => bolt(w - 6, -6, 1.8));
                    });
                    if (i === 0)
                        at(x, y + q * 7, t * 0.5, () => {
                            hub(0, 0, 30, I);
                            ripple(0, 0, 29, I);
                            disk(0, 0, 21, D, V);
                            rot(12, 0, (j) => path([-5, -20, 4, -20, 1, -11 - 2 * S(s + j) - 3 * q], W, I));
                            lamp(0, 0, 4, V);
                        });
                }
                break;
            case 20:
                rep(2, (i) => {
                    const r = 65 + i * 5;
                    g.save();
                    g.globalAlpha *= 0.79;
                    g.beginPath();
                    g.arc(0, 1, r, -2.9 + t * 0.36 + i, 1.85 + t * 0.36 + i);
                    g.strokeStyle = A + 'a6';
                    g.lineWidth = 1.25;
                    g.stroke();
                    g.restore();
                });
                box(-29, -41, 58, 29, M);
                pair((d) =>
                    at(0, 4 * S(s + d) - 6 * wind, 0.08 * S(s + d), () => {
                        box(22, -36, 42, 79, M);
                        box(31, -49, 25, 66, B);
                        vent(35, -6, 4, 17, G);
                        rep(3, (i) => box(12 + 19 * i, -49, 11, 19, B, 2));
                        lit([60, -23, 60, 24, 26, 42], A);
                        hub(47, 24, 7, G);
                        l([42, -23, 42, -13], G, 3);
                        rep(3, (i) => {
                            let y = -47 - 9 * S(s * 2 + i) - i * 4 - 7 * q;
                            shard(34 + i * 7, -32, 0.07 * u, Math.abs(y + 32), 4, G);
                        });
                    }),
                );
                pair(() => {
                    rep(3, (i) => tooth(44 + i * 7, 22 - i * 4, 19 + 7 * S(i), 4));
                    shard(54, -8, 0.46, 38, 8, I);
                    iceFall(47, 34, 4, 26);
                });
                plate([-36, -18, 0, -31, 36, -18, 31, 35, 0, 59, -31, 35], M);
                plate([-29, -11, 0, -22, 29, -11, 22, 28, 0, 47, -22, 28], B);
                at(0, -27, 0, () => {
                    box(-17, -18, 34, 18, D, 3);
                    sensor(0, -10, 15, G);
                    pair(() => shard(13, -9, 0.3, 16, 5, I));
                });
                path([-22, 15, -8, 0, -15, 15, 0, -17, 8, 5, 16, -4, 22, 19, 13, 32, 0, 39, -13, 32], R, G, 2);
                shard(0, 34, 0, 34 + 8 * u + 9 * q, 11, G);
                pair(() => {
                    wire([7, 31, 21, 29, 8, 13, 15, 7 + 7 * u], W, 1.25);
                });
                lamp(0, 21, 5, G);
                pair(() => {
                    bolt(24, 24);
                    shard(27, 14, 0.19, 26 + 10 * u, 4, G);
                });
                break;
            case 21:
                pair((d) => {
                    pipe([16, -20, 41, -48, 67, -7, 41, 20], A, 3.2);
                    iceFall(29, 28, 4, 32);
                });
                pair((d) =>
                    at(34, 8, 0.22 + 0.18 * S(s + d) + 0.4 * q, () => {
                        box(0, -24, 21, 47, M);
                        claw(11, 18, 0, I, 0.85);
                        shard(9, -22, 0.2, 31 + 3 * u, 9, I);
                    }),
                );
                box(-43, 6, 86, 36, M);
                vent(-31, 15, 3, 62, I);
                pair(() => {
                    bolt(34, 30);
                    tooth(21, 35, 15, 5);
                    tooth(30, 35, 10, 3.5);
                });
                plate([-32, 4, -32, -24, -13, -49, 13, -49, 32, -24, 32, 4], B);
                path([-27, 3, -27, -22, -12, -43, 12, -43, 27, -22, 27, 3], D, I);
                pair(() => {
                    shard(0, 1, 0.64, 32 + 4 * u, 8, I);
                    shard(4, -7, 0.9, 20 + 5 * v, 4.7, W);
                    l([20, 2, 16, -40], W, 0.75);
                    shard(0, 33, 2.6, 31, 6, A);
                });
                rep(6, (i) => {
                    let h = (3 * i + 9 * t) % 24;
                    disk(13 * S(s + i), -h - 8, 1.5, I);
                });
                shard(0, 3, 0, 37 + 7 * q + 4 * v, 9, A);
                lamp(0, -26, 4, I);
                box(-17, -56, 34, 12, M);
                pair(() => {
                    lamp(8, -50, 2, I);
                    l([14, -34, 22, -20, 22, -12], W, 2);
                    lamp(35, 22, 4, G);
                });
                break;
            case 22:
                pair((d) => {
                    rep(3, (i) => {
                        let a = 38 + i * 12 + 6 * C(s + d + i),
                            y = 13 + i * 10 + 6 * S(s + d + i);
                        let p = [13, 9, a, y - 13, a + 6, y + 12 + 8 * S(s + d + i)];
                        l(p, M, 8);
                        l(p, A, 2);
                        hub(a, y - 13, 5, A);
                    });
                    at(46, -22, 0.23 * u + 0.45 * q, () => {
                        l([-25, 22, 2, 0], B, 8);
                        claw(7, -4, PI - 0.5, I, 1.27);
                    });
                });
                plate([-37, -5, -18, -34, 18, -34, 37, -5, 24, 32, 0, 44, -24, 32], B);
                pair(() => {
                    plate([0, -25, 23, -14, 15, 11, 0, 21], M);
                    bulb(12, -9, 7, G);
                    shard(5, 14, 2.51, 32, 8, I);
                    l([12, 15, 23, 4, 23, -5], A, 1.5);
                });
                break;
            case 23:
                rep(3, (i) => {
                    let j = [1, -1, 0][i];
                    at(
                        j * (39 + 6 * u + 9 * q),
                        11 * Math.abs(j) + 9 * S(s - j),
                        0.1 * j + 0.1 * C(s + j),
                        () => {
                            g.globalAlpha *= j ? 0.58 : 1;
                            pair(() => {
                                plate([0, -59, 30, -17, 15, 23, 0, 50], j ? V : B);
                                l([0, -42, 16, -13, 6, 17], I, 2);
                            });
                            pair(() => {
                                lit([12, -48, 15, -32, 23, -23], I, 1.32);
                                shard(7, -38, 0.23, 19, 4, A);
                                l([8, 26, 12, 16], W, 1);
                            });
                            path([-21, -11, 0, -30, 21, -11, 0, 18], D, A);
                            pair(() => l([10, 14, 0, 31], W));
                            bulb(0, -9, 8, j ? V : I);
                            sweep(0, -9, 13, j ? V : I);
                            pair(() => shard(20, 6, 2.93, 38 + 5 * v, 5, j ? V : I));
                        },
                        j ? 0.83 : 1,
                    );
                });
                break;
            case 24:
                pair((d) =>
                    at(0, 0, 0.04 * S(s + d) + 0.13 * wind, () => {
                        box(54, -45, 29, 58, M);
                        vent(59, -24, 4, 19, G);
                        fan(67, -35, 15, I);
                        lit([42, -39, 42, -17], I, 2);
                    }),
                );
                pair(() => {
                    iceFall(62, 10, 3, 44);
                    pipe([31, -27, 54, -68, 83, -44, 64, -12], I, 3.5);
                });
                box(-62, -47, 124, 24, M);
                box(-33, -56, 66, 22, G);
                eye(0, -37, 24, I);
                pair(() => {
                    bolt(37, -34);
                    bolt(46, -34);
                    l([46, -29, 48, 12], M, 5);
                });
                at(0, 14 + 9 * u + q * 12, 0.11 * v, () => {
                    pair(() => {
                        l([48, -39 - 9 * u - q * 12, 50, -18], W, 3);
                        hub(50, -17, 6, G);
                    });
                    box(-57, -19, 114, 54, B);
                    rep(12, (i) => {
                        let x = i * 9 - 50;
                        l([x, -11, x, 27], D, 5);
                        l([x + 2, -10, x + 2, 25], A, 1);
                    });
                    pair(() => {
                        box(39, -16, 16, 44, M);
                        vent(42, -8, 5, 10, G);
                    });
                    box(-13, -5, 26, 26, M);
                    shard(0, 19, 0, 22, 6, I);
                });
                break;
            case 25:
                pair((d) => {
                    let x = 28 + 16 * d,
                        h = 31 + 7 * S(s + d);
                    pipe([6, 12, x, 25, x, -8, x, -27], A, 3);
                    shard(x, 3, -0.13, h, 7, B);
                    iceFall(x, 5, 3, 34);
                });
                at(-18, -9, 0.06 * v, () => {
                    pair(() => {
                        plate([0, -31, 36, -53, 26, -20, 46, 29, 0, 47], M);
                        lit([8, 33, 27, 17, 17, -9], A, 2);
                    });
                    plate([-32, -14, -18, -35, 18, -35, 32, -14, 15, 8, -15, 8], B);
                    sensor(0, -15, 21, I);
                    vent(-8, 2, 3, 13, A);
                    hub(-27, 12, 7, I);
                });
                at(10, 4, -0.94 + 0.13 * u + q * 0.21, () => {
                    box(-14, -30, 30, 87, M);
                    lit([-8, -20, -8, 0], A, 2);
                    box(13, -17, 9, 37, B, 2);
                    bolt(3, -21);
                    bolt(5, -13);
                    vent(-8, 9, 6, 17, A);
                    hub(-16, 20, 11, R);
                    shard(0, 22, PI, 54 + 10 * q + 7 * v, 9, A);
                    rep(3, (i) => bowl(0, 43 + i * 7 + 3 * u, 12 - i * 2, 3, null, A + '88', 1));
                    box(-11, 24, 22, 18, B);
                    box(-9, -43, 18, 13, B);
                    sweep(0, -36, 8, A);
                    bulb(0, -36, 5, I);
                    lit([-7, 26, -7, 37], I);
                });
                break;
            case 26:
                pair((d) =>
                    at(35, -3, 0.174 * S(s + d) + q * 0.32, () => {
                        plate([-24, 12, -18, -28, 18, -41, 49, -17, 42, 18, 0, 28], M);
                        fan(15, -4, 29, I);
                        iceFall(12, 31, 3, 23);
                        rep(3, (i) => shard(3 + i * 10, 18, PI, 32 - i * 7 + 8 * S(s + i), 6, B));
                    }),
                );
                plate([-36, -27, 0, -48, 36, -27, 16, 31, 0, 40, -16, 31], B);
                sensor(0, -10, 20, A);
                pair(() => l([23, -26, 9, -32], W));
                vent(-9, 2, 4, 18, A);
                shard(0, 21, PI, 38, 7, I);
                break;

            case 27:
                pair((d) =>
                    rep(10, (i) => {
                        let x = 4 + i * 7,
                            y = ((t * 22 + 7 * i + 5 * S(s + d + i)) % 43) + 8 - i;
                        l([x, 6 - i, x, y], i % 2 ? V : B, 5);
                        l([x, y + 8, x, y + 8 + (i % 4)], I, 3);
                        l([x + 4, y - 15, x + 5, y - 12], W, 3);
                    }),
                );
                pair((d) => {
                    at(26, -2, -0.21 * u - 0.28 * q, () => {
                        plate([-4, -22, 35, 4, 56, 26, -3, 11], V);
                        lit([1, -13, 30, 4], I, 2);
                    });
                    plate([0, -56, 20, -45, 37, -2, 0, 23], d > 0 ? M : V);
                });
                pair(() => l([4, -43, 26, -11, 22, 13], W, 1));
                path([0, -38, 24, -6, 15, 15, 0, 23, -15, 15, -24, -6], D, I);
                pair(() => {
                    rep(3, (i) => bolt(26 + i * 4, -5 + i * 5, 1.6));
                    l([17, 5, 8, 16], A, 1.2);
                });
                pair(() => lit([8, -10, 6, 0], A, 4));
                shard(0, 25, PI, 29 + 4 * v, 6, I);
                rep(4, (i) => {
                    let x = ((i * 19 + Math.floor(t * 13)) % 64) - 32;
                    l([x, -32 + i * 8, x + 13, -32 + i * 8], i % 2 ? I : V, 2);
                });
                break;
            case 28:
                pair((d) => {
                    rep(3, (i) => {
                        let y = 38 + C(s + i + d) * 7 + 5 * i;
                        wire([6, -15, 18, 34, 25 + i * 7, y + 9, 38 + 13 * i, y - 2 * i], i % 2 ? I : A, 1.4);
                        shard(38 + i * 13, y - i * 2, 0.2 * S(s + d + i) + 2.7, 20 - i, 6, i % 2 ? A : I);
                    });
                    iceFall(25, 32, 3, 31);
                });
                pair((d) =>
                    at(41, -3, 0.22 * S(s + d) + 0.3 * q, () => {
                        pipe([-26, 4, -22, -2, -11, -2, -4, 1], I, 8);
                        l([-28, 4, -4, 1], A, 1.2);
                        l([-24, 25, 19, -39], M, 6);
                        l([-22, 26, 19, -39], I, 1);
                        hub(-4, 0, 10, B);
                        plate([5, -37, 15, -54, 37, -38, 47, -11, 43, 14, 31, 31, 35, 4, 29, -19], B);
                        l([17, -47, 32, -32, 40, -8, 34, 23], I, 3);
                        hub(12, -29, 8, A);
                        rep(3, (i) => l([36, -21 + i * 6, 42, -24 + 6 * i], W, 1));
                    }),
                );
                pair(() => {
                    plate([0, -47, 21, -31, 29, 9, 7, 25, 19, 62, 0, 49], M);
                    shard(14, 6, 2.87, 42 + 8 * u, 7, A);
                    lit([7, 14, 5, 37], B, 2);
                    l([17, -30, 8, -40], I, 2);
                });
                path([0, -34, 19, -17, 15, -3, 0, 23, -15, -3, -19, -17], D, A);
                eye(0, -15, 17, I);
                vent(-5, -6, 3, 10, V);
                break;
            case 29:
                rep(4, (i) => {
                    let r = t * 0.61 + (i * PI) / 2,
                        x = 64 * S(r),
                        y = -14 + 29 * C(r);
                    shard(x, y, 0.42 * S(r), 22, 5, I);
                    bowl(x, y, 5.5, 1.8, null, G, 0.85);
                });
                pair((d) =>
                    at(0, 0, 0.08 * S(s + d) + 0.14 * wind, () => {
                        plate([0, -5, 52, -21, 44, 20, 54, 49, 0, 36], B);
                        shard(29, 8, 2.66, 51, 9, A);
                        shard(38, 6, 0.66, 47 + 4 * u, 11, I);
                        shard(9, 16, 2.84, 49, 10, V);
                        lit([7, 5, 39, -4, 17, 16], A, 2);
                    }),
                );
                plate([-34, -26, 34, -26, 21, 10, 0, 32, -21, 10], M);
                eye(0, -7, 23, G);
                pair(() => l([19, 6, 10, 15], W));
                shard(0, 34, 0, 31, 8, A);
                at(0, -30 + u * 6 - 6 * q, 0.114 * v, () => {
                    pair(() => {
                        shard(17, 6, 0.44, 35, 10, I);
                        shard(25, 5, 0.94, 31, 6, A);
                    });
                    shard(0, 6, 0, 37, 11, A);
                    plate([-32, -6, 0, 0, 32, -6, 23, 6, 0, 13, -23, 6], G);
                    lamp(0, 5, 5, I);
                });
                break;
            case 30:
                rep(9, (i) => {
                    let x = (i - 4) * 9,
                        a = S(s + i * 0.51);
                    let p = [
                        x,
                        3,
                        x + 6 * a,
                        26 + q * 5,
                        x + 12 * C(s + i * 0.51),
                        40 + 7 * a,
                        x + 17 * a,
                        50 + 9 * C(s + i * 0.3) + 5 * q,
                    ];
                    pipe(p, i % 2 ? I : A, 4.6);
                    lamp(p[6], p[7], 2.7, I);
                });
                pair(() => {
                    rep(3, (i) => tooth(24 + i * 10, 12, 9 + 6 * S(s + i), 4));
                    wire([28, -33, 61, -43, 65, -3, 58, 7], G, 1.4);
                    wire([28, -30, 54, -40, 61, 1, 56, 6], W, 1);
                    bolt(23, -29);
                });
                hub(0, -49, 16, G);
                sweep(0, -49, 21, G, 15, -0.6);
                l([0, -49, 0, -15], G, 3);
                plate([-54, 4, -35, -21, -24, -43, 24, -43, 35, -21, 54, 4], B);
                pair(() => {
                    plate([5, -36, 17, -36, 32, -3, 6, -3], M);
                    lit([11, -28, 15, -8], I);
                    lamp(37, -4, 5, G);
                });
                box(-58, 0, 116, 15, M);
                lit([-49, 7, 49, 7], I);
                pair(() => {
                    bolt(50, 7, 3);
                    l([30, -16, 23, -29], A);
                });
                shard(0, 14, PI, 27 + 5 * v, 8, G);
                break;
            case 31:
                pair((d) => {
                    let r = d > 0 ? 0.88 : 0.73;
                    at(
                        38,
                        -1,
                        0.15 * S(s + d) - q * 0.31,
                        () => {
                            l([-34, 21, 5, 10], M, 13);
                            plate([-9, 6, 7, -34, 34, -46, 45, -17, 23, 24], d > 0 ? B : M);
                            plate([-6, -13, -17, -25, -9, -41, 1, -39, 12, -16], G);
                            l([-11, -35, 2, -29], W, 1.4);
                            at(19, -2, 0.14 * S(s + d) + 0.16 * wind, () => {
                                plate([1, 4, 11, -10, 20, -22, 13, -54, 27, -47, 33, -15, 18, 10], B);
                                l([17, 1, 28, -14, 23, -34], I, 2);
                            });
                            vent(19, -23, 4, 15, I);
                            hub(4, 7, 11, I);
                            shard(12, -21, PI + 0.23, 74 + 15 * q, 11, d > 0 ? A : G);
                            shard(4, 12, PI + 0.38, 31 + 16 * q, 5, d > 0 ? A : G);
                            plate([-6, -7, 34, -3, 34, 14, -8, 7], M);
                            lit([-2, 2, 28, 6], I, 3);
                        },
                        r,
                    );
                    rep(3, (i) => {
                        l([8, 6, 22 + i * 9, 32, 22 + i * 10 + 5 * u, 49 - i * 7], M, 7);
                        l([8, 6, 22 + i * 9, 32, 22 + i * 10 + 5 * u, 49 - i * 7], A, 2);
                        hub(22 + i * 9, 32, 4, I);
                    });
                });
                pair((d) => {
                    let y = -55 - 6 * S(s + d);
                    pipe([5, -25, 17, -45, 31, -33, 32, y], I, 3);
                    bulb(32, y, 4, G);
                });
                plate([-31, -29, 0, -48, 31, -29, 14, 18, 0, 32, -14, 18], M);
                eye(0, -21, 28, G);
                vent(-8, -9, 4, 16, I);
                claw(0, 16, 0, I, 0.9);
                break;
            case 32:
                pair((d) => {
                    wire([31, 54, 57, 56, 75, 42, 91 + 3 * u, 41], I, 1);
                    wire([28, 61, 60, 59, 71, 50, 81, 48], A + 'a8', 1.42);
                    at(11, 2, 0.24 * S(s + d) + 0.27 * q, () => {
                        l([-11, -9, 13, 9], M, 11);
                        l([-11, -9, 13, 9], I, 2);
                        plate([-7, 0, 12, -3, 20, 16, 44, 29, 36, 43, 6, 39], B);
                        l([7, 32, 35, 37], D, 8);
                        l([10, 23, 26, 28], W, 2);
                        lit([10, 38, 32, 43], I, 2);
                        hub(17, 14, 8, A);
                        iceFall(21, 30, 2, 13);
                        shard(-2, 41, 1.78, 64, 7, I);
                    });
                    at(11, -23, 0.19 * S(s + d) + 0.21 * q, () => {
                        plate([2, 3, 38, -22, 61, -11, 26, 0, 20, 16, 0, 24], M);
                        shard(27, -11, 1.08, 49, 8, A);
                        hub(25, -6, 9, I);
                    });
                });
                pair((d) => {
                    shard(12, -32, 0.58 + 0.14 * S(s + d), 34, 8, M);
                    wire([12, -32, 19, -65, 39, -67, 42, -60], I, 1.15);
                    lamp(42, -60, 2, A);
                });
                plate([-17, -17, -22, -39, 0, -53, 22, -39, 17, -17, 0, 17], B);
                pair(() => {
                    l([23, -27, 23, -19], A, 3);
                    bolt(12, -39);
                    lamp(0, -46, 3, I);
                });
                eye(0, -32, 19, I);
                vent(-5, -24, 3, 10, W);
                break;
            case 33:
                for (let i = 10; i > 0; i--) {
                    let x = 47 * S(i * 0.46 + s * 0.53),
                        y = 27 - i * 8 + 4 * S(s + i * 0.48);
                    at(
                        x,
                        y,
                        0.56 * C(i * 0.46 + s * 0.53),
                        () => {
                            plate([-34, -7, 0, -18, 34, -7, 23, 12, -23, 12], i % 2 ? B : M);
                            pair(() => {
                                shard(17, -1, 1, 29 - i, 7, I);
                                lit([1, 3, 19, 0], A, 2);
                            });
                        },
                        1 - i * 0.045,
                    );
                }
                at(12 * u, 4 + q * 6 + 4 * v, 0.14 * v, () => {
                    pair(() => {
                        pipe([18, 9, 76, 2, 40, 34, 65 + 8 * v, 28 + 12 * u], I, 2);
                        shard(31, -11, 1.01 + 0.19 * v, 48 + 4 * u, 11, A);
                        shard(26, -13, 0.59, 50, 9, I);
                        plate([0, -34, 39, -22, 51, -3, 34, 20, 3, 47], M);
                        shard(33, 4, PI + 0.24 - 0.11 * q - 0.19 * v, 53, 10, I);
                        rep(3, (i) => bolt(21 + i * 6, -18 - i, 1.7));
                        l([24, -15, 32, -21, 43, -11], W, 2);
                        l([27, 9, 15, 15], A, 2);
                        lit([12, 4, 37, -9, 27, 2], G, 5);
                    });
                    plate([-19, 10, 0, 0, 19, 10, 16, 28, 0, 35, -16, 28], B);
                    pair(() => l([6, 22, 13, 17], D, 4));
                    at(0, 32 + 5 * u + 7 * wind - 3 * hit, 0.05 * v, () => {
                        plate([-19, 0, -23, 8, 0, 17, 23, 8, 19, 0], M);
                        rep(5, (i) => shard((i - 2) * 6, 8, 0, 10 + 3 * q + (i % 2) * 3, 3, W));
                    });
                    shard(0, 0, 0, 42, 10, A);
                });
                break;
            case 34:
                pair((d) => {
                    at(37, -5 + 6 * S(s + d), 0.17 * S(s + d) + 0.24 * q, () => {
                        plate([-8, 15, 1, -21, 26, -28, 37, 6, 16, 32], B);
                        vent(6, -11, 4, 17, A);
                        l([13, 3, 24, 40], M, 11);
                        hub(15, 7, 10, G);
                        plate([2, 24, 23, 39, 48, 16, 44, 43, 23, 55, 4, 44], M);
                        lit([6, 32, 22, 45, 41, 30], G);
                    });
                    plate([0, -8, 43, -16, 34, 33, 0, 63], M);
                    l([6, 49, 29, 26, 34, -5], I, 2);
                    rep(3, (i) => shard(27 + i * 3, 28 - i * 4, 2.79, 27 - i * 4, 5, A));
                });
                plate([-28, 3, -18, -39, 18, -39, 28, 3, 0, 37], B);
                box(-25, -52, 50, 22, G);
                pair(() => {
                    g.save();
                    g.globalAlpha = 0.26 + 0.18 * u;
                    path([14 * v, -40, 87, -50 + 13 * v, 96, -33 + 14 * v, 14 * v, -40], G);
                    g.restore();
                });
                plate([-33, -50, 0, -67, 33, -50, 20, -47, -20, -47], M);
                l([-21, -40, 21, -40], D, 11);
                bulb(14 * v, -40, 8, G);
                pair(() => {
                    pipe([11, -20, 23, -29, 45, -45, 53, -13], I, 3);
                    bolt(25, -6, 2.5);
                    rep(3, (i) => tooth(54 + i * 6, 31 - i * 4, 12 - i * 2, 4));
                });
                pair(() => {
                    l([33, -8, 24, 22], G, 2);
                    l([21, -28, 8, -28], W, 2);
                    bolt(20, -6);
                    shard(66, -6, 0.48 + 0.14 * u, 40, 7, A);
                    rep(4, (j) => bowl(37, 45 + j * 4 + u * 3, 13 - j * 2, 2.2, null, I + 'ad', 1));
                });
                vent(-13, -18, 4, 26, I);
                shard(0, 31, 0, 24, 8, G);
                break;
            case 35:
                at(0, -4, 0, () => {
                    disk(0, 0, 53, null, I, 1.3);
                    disk(0, 0, 56, null, B);
                    rot(12, -t * 0.3, () => shard(0, -52, 0, 11, 2, I));
                });
                pair((d) => {
                    rep(3, (i) =>
                        at(16, i * 7 - 12, 0.23 * S(s + i + d) + 0.23 * q, () => {
                            let r = 0.82 + 0.56 * i + 0.09 * i * u + 0.08 * q * i;
                            let auraLength = 45 + 8 * S(s * 1.7 + i);
                            shard(10, 6, r + 0.18, auraLength, 7, V);
                            shard(0, 4, r, 71, 15, i === 1 ? I : B);
                            shard(8, 7, r + 0.14, 62, 6, A);
                            shard(12, 2, r - 0.16, 55, 6, W);
                            plate([0, -8, 31, -5, 19, 8, 0, 12], M);
                        }),
                    );
                    shard(9, 7, 2.89, 56, 7, A);
                });
                plate([-21, -18, 0, -42, 21, -18, 11, 25, 0, 46, -11, 25], M);
                shard(0, 20, 0, 57, 13, I);
                shard(0, 12, PI, 57, 8, I);
                lit([-24, -5, 24, -5], G, 3);
                bulb(0, -5, 7, G);
                sweep(0, -5, 14, G, 6, -0.6);
                pair(() => {
                    pipe([7, 24, 23, 28, 41, 4, 33, 58 + 5 * u], A, 3);
                    shard(33, 58 + 5 * u, 2.9, 12, 4, G);
                });
                pair(() => {
                    lit([5, 22, 14, 12], I, 2);
                    l([10, -25, 18, -17], W, 2);
                });
                break;
        }
        g.restore();
    }
    return { names, draw };
})();

const forge = (() => {
    const names = {
        3: [
            'Magma Construct',
            'Core Guardian',
            'Nullifier',
            'Foundry Golem',
            'Slag Geyser',
            'Coolant Tech',
            'Forge Welder',
            'Slag Mech',
            'Ember Swarm',
            'Furnace Knight',
            'Crucible Shaper',
            'Foundry Bulwark',
            'Rail Viper',
            'Cinder Kite',
            'Chain Hammer',
            'Iron Regent',
            'Caldera Drake',
            'Sunbreaker',
        ],
        4: [
            'Praetorian',
            'Sentinel Orb',
            'Phase Stalker',
            'Hive Warden',
            'Phage Pod',
            'Keeper',
            'Hive Conduit',
            'Parasite Carrier',
            'Queen Node',
            'Hive Mender',
            'Phage Drone',
            'Hive Stalker',
            'Thorn Centipede',
            'Prism Moth',
            'Echo Bat',
            'Jade Basilisk',
            'Choir Widow',
            'Vesper Emperor',
        ],
    };

    const pi = Math.PI,
        tau = 2 * pi,
        { cos, sin, abs, max, min } = Math;
    const steel = ['#0e1123', '#272a40', '#535369', '#adb1c3', '#fff1d1'];
    const brass = ['#3b1621', '#a64a26', '#dc7533', '#ffba55', '#ffe9aa'];
    const ash = ['#251329', '#622238', '#ad3b2f', '#ec6229', '#ffcd78'];
    const jade = ['#0b1520', '#0c4146', '#117870', '#4adaae', '#beffe9'];
    const plum = ['#160f28', '#3d2057', '#70448e', '#b387db', '#f3d9ff'];
    const gold = ['#281929', '#875537', '#c78c42', '#ffd576', '#fff2c5'];
    const ice = ['#081c34', '#143e62', '#25779c', '#69dbfe', '#d6ffff'];
    const red = '#ff472c',
        amber = '#ff9c26',
        hot = '#fff09b',
        white = '#ffffee',
        glow = '#65ffd4',
        mint = '#caffdf',
        lilac = '#ef92ff',
        blue = '#73eeff',
        black = '#090917';
    function draw(g, sector, index, t = 0, action = -1) {
        const hive = sector === 4,
            N = hive ? plum : steel,
            K = hive ? jade : brass,
            H = hive ? gold : ash,
            a = hive ? glow : amber,
            b = hive ? lilac : red,
            light = hive ? mint : hot;
        const z = t * 2.5 + index * 0.85,
            pulse = sin(z),
            beat = cos(z * 0.76),
            spin = sin(z * 0.6);
        const onset = action < 0 ? 0 : sin(pi * min(1, action / 0.65)),
            hit = action < 0 ? 0 : max(0, 1 - abs(action - 0.65) * 4),
            q = hit - onset * 0.6;
        const around = (x, y, r, fn, sx = 1, sy = sx) => {
            g.save();
            g.translate(x, y);
            g.rotate(r);
            g.scale(sx, sy);
            fn();
            g.restore();
        };
        const mirror = (fn) => {
            fn(1);
            around(0, 0, 0, () => fn(-1), -1, 1);
        };
        const repeat = (n, fn) => {
            for (let i = 0; i < n; i++) fn(i, (tau * i) / n);
        };
        const ink = (f, l, w = 1) => {
            if (f) {
                g.fillStyle = f;
                g.fill();
            }
            if (l) {
                g.lineWidth = w;
                g.strokeStyle = l;
                g.stroke();
            }
        };
        const line = (p, c, w = 1) => {
            g.beginPath();
            g.moveTo(...p.slice(0, 2));
            for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
            ink(null, c, w);
        };
        const curve = (p, c, w = 1) => {
            g.beginPath();
            g.moveTo(p[0], p[1]);
            g.bezierCurveTo(...p.slice(2));
            ink(null, c, w);
        };
        const shape = (p, f, l, w) => {
            g.beginPath();
            g.moveTo(p[0], p[1]);
            for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
            g.closePath();
            ink(f, l, w);
        };
        const oval = (x, y, r, h, f, l, w = 1, rho = 0) => {
            g.beginPath();
            g.ellipse(x, y, r, h, rho, 0, tau);
            ink(f, l, w);
        };
        const dot = (x, y, r, c) => oval(x, y, r, r, c);
        const ring = (x, y, r, c, w = 1) => oval(x, y, r, r, null, c, w);
        const halo = (x, y, r, c, v = 0.58, h = r) => {
            const m = g.createRadialGradient(x, y, 0, x, y, r);
            m.addColorStop(0, c);
            m.addColorStop(1, c + '00');
            g.save();
            g.globalAlpha *= v;
            oval(x, y, r, h, m);
            g.restore();
        };
        const glowline = (p, c = a, w = 1.7) => {
            line(p, c + '33', w * 4);
            line(p, c, w);
            line(p, white, w * 0.35);
        };
        const gem = (x, y, r, c = a) => {
            halo(x, y, 3 * r, c, 0.74);
            dot(x, y, r, c);
            dot(x, y, r * 0.48, white);
            dot(x - 0.34 * r, y - 0.45 * r, 0.18 * r, white);
        };
        const plate = (p, m = N, s = 1) => {
            let X = 0,
                Y = 0,
                top = 999,
                base = -999;
            for (let i = 0; i < p.length; i += 2) {
                X += p[i];
                Y += p[i + 1];
                top = min(top, p[i + 1]);
                base = max(base, p[i + 1]);
            }
            X *= 2 / p.length;
            Y *= 2 / p.length;
            const r = base - top,
                big = r > 12 && p.length >= 8;
            if (big) {
                let hi = g.createLinearGradient(X - 0.27 * r, top, X + 0.24 * r, base);
                hi.addColorStop(0, m[3]);
                hi.addColorStop(0.2, m[2]);
                hi.addColorStop(0.45 + 0.07 * beat, m[1]);
                hi.addColorStop(0.48 + 0.07 * beat, m[0]);
                hi.addColorStop(0.91, m[1]);
                hi.addColorStop(1, m[3]);
                g.beginPath();
                g.moveTo((p[p.length - 2] + p[0]) * 0.5, (p[p.length - 1] + p[1]) * 0.5);
                for (let i = 0; i < p.length; i += 2) {
                    const j = (i + 2) % p.length;
                    g.quadraticCurveTo(p[i], p[i + 1], p[i] * 0.9 + p[j] * 0.1, p[i + 1] * 0.9 + p[j + 1] * 0.1);
                    g.lineTo(p[i] * 0.1 + p[j] * 0.9, p[i + 1] * 0.1 + p[j + 1] * 0.9);
                }
                g.closePath();
                ink(hi, black, 2.3 * s);
            } else shape(p, m[0], black, 2 * s);
            for (let i = 0; i < p.length; i += 2) {
                const x = p[i],
                    y = p[i + 1],
                    u = p[(i + 2) % p.length],
                    v = p[(i + 3) % p.length];
                const d = (Y - (y + v) / 2) * 0.9 + (X - (x + u) / 2) * 0.39,
                    k = d > 5 ? 4 : d > 0 ? 3 : d > -6 ? 2 : 1;
                if (big) {
                    shape(
                        [x, y, u, v, u * 0.77 + 0.23 * X, v * 0.77 + 0.23 * Y, x * 0.77 + 0.23 * X, y * 0.77 + 0.23 * Y],
                        d > 0 ? m[k] + '79' : '#05051893',
                    );
                    if (d > 4) shape([x, y, u, v, X, Y], m[4] + '19');
                } else shape([x, y, u, v, X, Y], m[d > 4 ? 2 : d > 0 ? 1 : d > -8 ? 1 : 0]);
                line([x, y, u, v], m[k], s);
            }
        };
        const box = (x, y, w, h, m = N, r = 3) => {
            r = min(r, w / 3, h / 3);
            plate(
                [
                    x + r,
                    y,
                    x + w - r,
                    y,
                    x + w,
                    y + r,
                    x + w,
                    y + h - r,
                    x + w - r,
                    y + h,
                    x + r,
                    y + h,
                    x,
                    y + h - r,
                    x,
                    y + r,
                ],
                m,
            );
        };
        const kite = (x, y, w, h, m = K) => plate([x, y - h, x + w, y, x, y + h, x - w, y], m);
        const joint = (x, y, r = 5, m = N, c = a) => {
            dot(x, y, r + 1, black);
            dot(x, y, r, m[2]);
            ring(x, y, r, m[3], 1);
            dot(x, y, r * 0.69, m[0]);
            if (c) {
                dot(x, y, r * 0.36, c);
                dot(x - 0.09 * r, y - 0.12 * r, 0.14 * r, white);
            }
            if (r > 5) {
                around(x, y, t * 1.25 + 0.1 * x + q * 0.7, () =>
                    repeat(3, (_, phi) => {
                        g.beginPath();
                        g.arc(0, 0, 0.82 * r, phi, phi + 0.83);
                        ink(null, m[4], 1.15);
                    }),
                );
            }
        };
        const vents = (x, y, w, n, c = a, step = 4) =>
            repeat(n, (i) => {
                line([x, y + i * step, x + w, y + i * step], black, 3);
                line([x, y + i * step, x + w, y + i * step], c, 1.35);
                let k = x + w * (0.5 + 0.39 * sin(z * 1.8 + i * 0.76));
                line([k - 1, y + i * step, k + 1, y + i * step], light, 1.4);
            });
        const wheel = (x, y, r, n, phase, m = K) =>
            around(x, y, phase, () => {
                dot(0, 0, r, N[0]);
                ring(0, 0, r, m[3], 1.4);
                ring(0, 0, r * 0.8, m[2], r * 0.2);
                repeat(n, (_, p) => around(0, 0, p, () => line([0, -r * 0.62, 0, -r * 0.97], N[0], 1.8)));
                joint(0, 0, r * 0.45, m);
            });
        function limb(x, y, X, Y, w, m = K) {
            const L = Math.hypot(x - X, y - Y);
            around(x, y, Math.atan2(Y - y, X - x), () => {
                line([0, 0, L, 0], black, w + 1.8);
                line([0, 0, L, 0], m[2], w * 0.58);
                line([0, -w * 0.18, L, -w * 0.18], m[4], w * 0.1);
                plate([0, -w * 0.56, L * 0.63, -w * 0.42, L * 0.82, 0, L * 0.59, w * 0.45, 0, w * 0.5], m);
                line([2, -w * 0.22, L * 0.47, -w * 0.18], a, w * 0.12);
                line([L * 0.72, -w * 0.26, L * 0.72, w * 0.26], m[3], 1.95);
                if (w > 14) joint(L * 0.22, 0, w * 0.25, m, a);
            });
        }
        function claw(x, y, r, k = 1, m = K) {
            around(
                x,
                y,
                r,
                () => {
                    mirror(() =>
                        around(0, 0, -0.08 + 0.25 * q + 0.16 * pulse, () =>
                            plate([1, -4, 11, 3, 12, 15, 3, 26, 6, 12, 2, 6, -3, 4], m),
                        ),
                    );
                    joint(0, 0, 6, m);
                },
                k,
            );
        }
        function leg(x, y, X, Y, u, v, w = 11, m = K) {
            if (hive) {
                const side = g.getTransform().a < 0 ? -1 : 1;
                const d = sin(z * 1.5 + y * 0.11 + side * 1.6 + Y * 0.23),
                    h = cos(z * 1.5 + y * 0.11 + side * 1.6 + Y * 0.23);
                Y += d * 4 + onset * 6;
                X += h * 2 - q * 4;
                u += h * 4;
                v -= max(0, d) * 7 + onset * 4;
            }
            limb(x, y, X, Y, w, m);
            plate([X, Y - w * 0.6, X + w * 0.58, Y, u, v, X - w * 0.4, Y + w * 0.61], N);
            line([X + w * 0.48, Y + 1, u, v], m[3], 1.3);
            joint(X, Y, w * 0.47, m);
        }
        function fist(x, y, r, s, m = N) {
            around(
                x,
                y,
                r,
                () => {
                    box(-13, -22, 27, 20, K);
                    vents(-8, -18, 15, 3);
                    box(-17, -8, 34, 30, m, 6);
                    box(-21, -1, 10, 16, K);
                    repeat(4, (i) => {
                        box(-16 + 8 * i, 8, 7, 15, m);
                        line([-14 + 8 * i, 12, -11 + 8 * i, 12], light, 1.4);
                    });
                },
                s,
            );
        }
        function helm(x, y, s = 1, m = N) {
            around(
                x + spin * 1.7,
                y + 1.7 * beat - q * 3,
                0.076 * spin,
                () => {
                    plate([-15, -7, -9, -14, 8, -14, 15, -8, 13, 8, 3, 17, -5, 17, -14, 7], m);
                    mirror(() => {
                        plate([1, -13, 13, -9, 18, -2, 5, 0, 0, 9], K);
                        glowline([4, 2, 11, 0], a, 2.4);
                        line([4, 8, 6, 13, 10, 8], m[3]);
                        dot(9, 1, 1.35, white);
                        dot(8, -8, 1.2, m[4]);
                    });
                    kite(0, 11, 4, 7, m);
                },
                s,
            );
        }
        function beetleFace(x, y, s = 1, m = K) {
            around(
                x + 1.7 * beat,
                y + 2 * pulse + 2 * q,
                0.08 * spin + 0.11 * q,
                () => {
                    mirror((d) => {
                        const r = 13 + sin(z * 1.32 + d) * 4,
                            h = 22 + 3 * cos(z + d);
                        curve([7, -6, 7, -13, r + 6, -11, r, -h], plum[3], 1);
                        gem(r, -h, 1.33, lilac);
                    });
                    mirror(() => {
                        plate([1, -6, 15, -10, 20, -2, 12, 10, 0, 16], m);
                        if (index === 14) {
                            plate([0, 5, 10, 8, 4, 17], H);
                            glowline([5, 0, 13, -4], lilac, 2.1);
                        } else if (index === 7 || index === 16) {
                            around(8, 5, 0.17 * pulse + 0.26 * q, () => plate([-1, 0, 7, -3, 4, 11, -5, 19, -2, 9], N));
                            repeat(3, (i) => gem(6 + 4 * i, -2 + (i % 2) * 2, 2.3 - i * 0.4, index === 7 ? lilac : glow));
                            line([7, 7, 8, 13], glow, 0.9);
                        } else if (index === 8 || index === 17) {
                            plate([3, 2, 15, 1, 11, 15, 0, 19], H);
                            plate([2, -3, 15, -6, 13, 2, 6, 5], N);
                            glowline([5, 1, 12, -2], index === 8 ? amber : glow, 2.4);
                            line([3, 5, 7, 10, 10, 5], gold[4], 1);
                        } else {
                            around(8, 5, 0.17 * pulse + 0.26 * q, () => plate([0, 0, 7, 1, 4, 11, -5, 19, -2, 9], N));
                            oval(11, 0, 7, 3, b, white, 0.8, -0.4);
                            oval(10 + 1.6 * beat, 0, 1.45, 2.5, black);
                            dot(10, -1, 1.2, white);
                        }
                    });
                    kite(0, -4, 6, 14, H);
                },
                s,
            );
        }
        function plume(x, y, h, col = red, k = 0) {
            const r = h * (0.8 + 0.105 * sin(z * 3 + k) + 0.05 * onset),
                x1 = x + 5 * cos(z * 2 + k);
            for (let j = -1; j <= 1; j += 2) {
                let w = x + j * h * 0.12,
                    y1 = y - r * 0.44 + sin(z * 4 + j) * 5;
                g.beginPath();
                g.moveTo(x, y);
                g.bezierCurveTo(
                    x - j * r * 0.23,
                    y - r * 0.21,
                    x + j * r * 0.29,
                    y - r * 0.15,
                    w - 6 * sin(z * 2.4 + j),
                    y1,
                );
                g.quadraticCurveTo(w, y - r * 0.21, w + j * 3, y);
                ink(col + 'b5');
            }
            halo(x, y - r * 0.42, r * 0.66, col, 0.46);
            shape(
                [
                    x - h * 0.23,
                    y,
                    x - h * 0.19,
                    y - r * 0.7,
                    x - 2,
                    y - r * 0.37,
                    x1,
                    y - r,
                    x + 3,
                    y - r * 0.47,
                    x + 8,
                    y - r * 0.68,
                    x + h * 0.22,
                    y,
                ],
                col,
            );
            shape([x - h * 0.14, y, x1 - 1, y - r * 0.7, x + h * 0.13, y], light);
            line([x - h * 0.1, y, x + h * 0.1, y], white, 2);
        }
        function wing(x, y, r, w, h, m = K) {
            around(x, y, r + 0.124 * sin(z * 2.4 + x * 0.13 + y * 0.12) + 0.15 * q, () => {
                const p = [0, 0, w * 0.27, -h * 0.85, w * 0.63, -h, w, -h * 0.48, w * 0.88, h * 0.03, w * 0.52, h * 0.35];
                shape(p, m[2] + 'aa', m[3], 1.2);
                line([0, 0, w, -h * 0.48], m[4], 1.5);
                line([w * 0.31, -h * 0.15, w * 0.27, -h * 0.85, w * 0.88, h * 0.03], m[3], 0.8);
                line([w * 0.6, -h * 0.31, w * 0.63, -h], m[4], 0.9);
                shape([0, 0, w * 0.63, -h, w * 0.37, -h * 0.21], m[4] + '33');
                line([0, 0, w * 0.52, h * 0.35, w * 0.88, h * 0.03], m[4], 0.7);
                curve([0, 0, w * 0.16, -h * 0.87, w * 0.56, -h * 1.42, w, -h * 0.48], m[3], 1.7);
                repeat(4, (i) => {
                    let p = 0.2 + i * 0.185;
                    line([p * w, -p * h * 0.39, p * w * 0.93, -h * (0.44 + 0.45 * sin(pi * p))], m[4] + 'ad', 0.77);
                });
                gem(w * 0.64, -h * 0.38, 1.8 + sin(z * 2) * 0.78, m[4]);
            });
        }
        function shell(x, y, w, h, co = glow, xshift = 0) {
            let p = g.createRadialGradient(x - w * 0.29, y - h * 0.24, 0, x, y, max(h, w));
            p.addColorStop(0, white);
            p.addColorStop(0.32, co);
            p.addColorStop(0.85, '#101028');
            p.addColorStop(1, co);
            oval(x, y, w, h, p, co, 1.15);
            oval(x + xshift, y, w * 0.25, h * 0.89, black);
            dot(x - w * 0.31, y - h * 0.49, min(w, h) * 0.22, white);
        }
        function bolt(x, y, m = K, r = 2) {
            dot(x, y, r, black);
            ring(x, y, r, m[3], 0.7);
            line([x - 0.42 * r, y + 0.42 * r, x + 0.42 * r, y - 0.42 * r], m[4], 0.85);
        }
        function sparks(x, y, n, c = a, h = 45) {
            repeat(n, (i, p) => {
                const v = (t * 0.68 + i * 0.381) % 1;
                dot(x + sin(p * 5) * 14 + cos(p * 3) * v * 9, y - v * h, (1 - v) * 2, c);
            });
        }
        g.save();
        g.lineJoin = 'round';
        g.lineCap = 'round';
        g.translate(0, pulse * 2 + q * 3);
        const fit = (
            hive
                ? [1, 1, 1, 1, 0.95, 0.92, 1, 1, 1, 1, 0.96, 1, 0.96, 0.96, 0.97, 0.97, 1, 0.95]
                : [1, 1, 1, 0.98, 0.98, 1, 1, 1, 1, 0.94, 0.94, 1, 0.98, 0.98, 0.93, 0.98, 0.95, 0.95]
        )[index];
        g.scale(fit, fit);
        if (!hive)
            switch (index) {
                case 0: {
                    halo(0, 7, 63, red, 0.75);
                    mirror((s) => {
                        around(29, -39, 0.22 * spin, () => {
                            plate([-8, 3, -3, -24, 11, -18, 8, 4], H);
                            bolt(0, -9, brass);
                            plume(2, -17, 18, red, s);
                        });
                        repeat(3, (i) => {
                            const y = 4 * sin(z + i + s);
                            plate(
                                [7, 17 + i * 9 + y, 30 - i * 3, 5 + i * 11, 22 - i * 2, 24 + i * 9, 6, 33 + i * 9 + y],
                                N,
                            );
                            glowline([10, 27 + i * 9 + y, 22 - i * 2, 20 + i * 10], red, 1.73);
                        });
                    });
                    mirror((s) => {
                        plate([0, -23, 43, -36, 56, -14, 37, 14, 21, 22, 4, 47], N);
                        glowline([40, -28, 25, -4, 21, -10, 12, 17, 0, 24], red, 3);
                        around(0, 0, 0.14 * pulse - 0.11 * q, () => {
                            plate([29, -24, 38, -43, 58, -39, 67, -18, 48, -6], N);
                            glowline([40, -39, 44, -28, 58, -23], amber, 2.5);
                        });
                        const v = 9 * sin(z + 2 * s) + 15 * q;
                        curve([22, -5, 44, -12, 63, 8 + v, 66, 8 + v], red, 2.2);
                        around(65 - 4 * onset, 10 + v, -0.12 + 0.15 * spin - 0.2 * hit, () => {
                            plate([-12, -12, 7, -23, 23, -8, 25, 14, 4, 27, -22, 14, -22, -3], N);
                            glowline([-13, -6, 9, 1, 6, 17, 21, 10], red, 3);
                            repeat(3, (i) =>
                                plate(
                                    [
                                        -18 + i * 13,
                                        12,
                                        -10 + i * 13,
                                        9,
                                        -5 + i * 13,
                                        19,
                                        -11 + i * 13,
                                        30,
                                        -20 + i * 13,
                                        24,
                                    ],
                                    N,
                                ),
                            );
                        });
                        kite(33, 41 + v, 6, 12, N);
                        kite(45, 57 - v * 0.7, 3, 5, H);
                        sparks(45, -34, 5, amber, 35);
                    });
                    plume(0, -30, 41);
                    helm(0, -22, 1.37);
                    kite(0, 19, 14, 21, H);
                    kite(0, 19, 8, 15, K);
                    gem(0, 17, 4);
                    break;
                }
                case 1: {
                    halo(0, 0, 65, red);
                    repeat(8, (i, p) =>
                        around(0, 0, p - t * 0.31, () => {
                            kite(0, -61 + 4 * beat, 5, 9, K);
                            dot(0, -61 + 4 * beat, 2, white);
                        }),
                    );
                    mirror(() => {
                        around(46 + 4 * spin - 7 * q, 0, 0.15 * pulse, () => {
                            plate([0, -41, 29, -33, 44, -2, 25, 36, 0, 46, 12, 8], K);
                            plate([8, -26, 28, -16, 34, -1, 22, 23, 10, 24, 17, -2], N);
                            vents(18, -8, 10, 5);
                            kite(16, -35, 4, 20, N);
                            kite(16, 37, 4, 19, N);
                        });
                    });
                    ring(0, 0, 45, brass[3], 2);
                    repeat(4, (i, p) =>
                        around(0, 0, t * 0.68 + p + q * 0.44, () => {
                            plate([-34, -39, -14, -52, 12, -53, 31, -41, 13, -35, -12, -35], N);
                            glowline([-19, -45, 0, -49, 17, -45], amber);
                            joint(0, -43, 4, K);
                        }),
                    );
                    dot(0, 0, 31, '#94202a');
                    ring(0, 0, 31, amber, 2);
                    halo(0, 0, 33, amber, 0.93);
                    shell(0, 0, 16 + 2 * pulse, 17 + 2 * beat, hot, 3 * spin);
                    repeat(3, (i, p) => oval(0, 0, 39, 13, null, light, 1.4, t * 0.82 + p));
                    break;
                }
                case 2: {
                    around(-3, 1, -0.46 + q * 0.19 + spin * 0.17, () => {
                        plate([-70, -8, -66, -36, -39, -51, 1, -41, 18, -19, 4, 5], N);
                        plate([-71, -16, -39, -43, -31, -35, -66, -5], K);
                        box(-53, -34, 36, 23, N);
                        vents(-47, -27, 20, 3);
                        plate([-39, 8, -17, 50, 9, 37, 30, 5], N);
                        wheel(-8, 31, 12, 7, t * 0.81, K);
                        curve([-49, 11, -51, 54, 27, 35, 31, 14], steel[1], 6);
                        curve([-49, 11, -51, 54, 27, 35, 31, 14], blue, 1.4);
                        repeat(4, (j) => oval(32 + j * 9 + 4 * pulse, 0, 4, 17, null, blue + '87', 1.16));
                        plate([-6, 1, 42, 2, 13, 15, -14, 17], H);
                        line([-12, 0, 75 + q * 7, 0], black, 19);
                        glowline([6, 1, 80 + q * 7, 1], blue, 4);
                        mirrorBar();
                        function mirrorBar() {
                            repeat(2, (i) =>
                                around(
                                    5 * pulse + q * 8,
                                    -4 * onset,
                                    0,
                                    () => {
                                        plate([0, -9, 17, -18, 67, -17, 79, -7, 22, -5], K);
                                        line([27, -10, 70, -11], N[0], 3);
                                        box(49, -20, 7, 14, N);
                                    },
                                    1,
                                    i ? -1 : 1,
                                ),
                            );
                        }
                        box(-70, -16, 91, 34, N, 7);
                        plate([-61, -10, -15, -13, -3, 12, -57, 11], H);
                        repeat(4, (i) => line([-51 + i * 8, -6, -57 + i * 8, 6], hot, 3));
                        around(-3, -17, 0.2 + pulse * 0.19 - 0.31 * onset, () => {
                            box(-22, -12, 48, 15, K);
                            box(9, -17, 19, 25, N);
                            oval(27, -5, 5, 10, blue, white);
                            gem(26, -6, 3, blue);
                        });
                        joint(6, 0, 14, K);
                        gem(6, 0, 6, blue);
                        halo(76, -1, 12 + onset * 9, blue);
                    });
                    break;
                }
                case 3: {
                    mirror((s) => {
                        const d = 8 * sin(z + 1.7 * s) - 6 * onset;
                        line([58, -16, 60, 17 + d], steel[3], 9);
                        line([58, -16, 60, 17 + d], amber, 4);
                        box(25, -50, 18, 52, N);
                        box(22, -52, 24, 10, H);
                        plume(34, -52, 20, red, s);
                        curve([34, 27, 45, 39, 59, 39 + d, 68, 32 + d], steel[3], 4);
                        curve([34, 27, 45, 39, 59, 39 + d, 68, 32 + d], red, 1.33);
                        limb(21, 25, 37, 54, 24, N);
                        box(17, 41, 37, 22, K);
                        box(15, 54, 44, 14, N);
                        vents(27, 57, 20, 2);
                        limb(50, -14, 69, 12 + d, 16, N);
                        fist(70, 26 + d + q * 13, -0.18 + 0.13 * pulse, 1.13, N);
                        box(42, -31, 40, 35, K, 9);
                        plate([46, -25, 72, -26, 82, -7, 43, 1], N);
                        vents(50, -20, 19, 3, red);
                    });
                    box(-42, -20, 84, 65, N, 12);
                    helm(0, -31, 1.12);
                    box(-30, -9, 60, 43, H);
                    box(-25, -6, 50, 35, N);
                    halo(0, 10, 34, red, 0.97);
                    plume(0, 25, 29);
                    gem(0, 13, 6 + 2 * pulse);
                    repeat(7, (i) => {
                        let x = -22 + i * 7.33;
                        line([x, -6, x, 30], steel[0], 3);
                        line([x - 1, -5, x - 1, 28], steel[3], 0.83);
                    });
                    mirror(() => {
                        joint(35, -9);
                        joint(35, 28);
                    });
                    break;
                }
                case 4: {
                    halo(0, 0, 69, red, 0.74);
                    mirror((s) => {
                        around(56, -14 + 4 * sin(z + s), 0.19 * sin(z + s), () => {
                            plate([-22, 21, -15, -4, -4, -27, 8, -40, 14, -18, 16, -8, 24, 11, 2, 31], N);
                            plate([-15, 11, -5, -2, 4, -32, 5, -3, 17, 13], H);
                            glowline([11, 11, 2, 1, 3, -9, -5, 2, -12, 6], red, 2.5);
                            repeat(3, (j) => bolt(-3 + j * 6, 9 + j * 2, K, 1.53));
                        });
                        curve([7, -14, 43, -63, 66, -25, 62, 23], amber + 'a9', 1.52);
                    });
                    plume(0, 22, 90 + 8 * q);
                    repeat(8, (i) => {
                        let u = (i / 8 + t * 0.8) % 1,
                            x = 44 * sin(i * 6.62 + z * 0.5);
                        kite(x, 24 - 81 * u, 4 * (1 - u) + 1, 7 * (1 - u) + 1, i % 2 ? K : H);
                    });
                    sparks(0, -28, 12, light, 50);
                    mirror((s) => {
                        plume(29, 26, 57, amber, s);
                        plate([4, 22, 20, -3, 33, 8, 41, -18, 50, 1, 81, 33, 91, 57, 5, 61], N);
                        plate([41, 30, 56, 8, 70, 21, 88, 18, 80, 54, 44, 56], H);
                        glowline([23, 15, 40, 34, 53, 27, 74, 51], amber, 3);
                        around(56, -18 + beat * 12, t * 0.51, () => kite(0, 0, 10, 17, H));
                        kite(71, -37 + pulse * 10, 4, 7, K);
                        sparks(51, -28, 4, red, 38);
                    });
                    plate([-42, 12, -12, 26, 7, 5, 32, 17, 43, 52, 24, 65, -31, 62], N);
                    glowline([-33, 23, -10, 42, 8, 32, 2, 51, 16, 64], red, 3);
                    around(0, 29 + 3 * beat, 0.08 * pulse, () => {
                        plate([-40, -13, -26, -21, 0, -13, 26, -21, 40, -13, 24, 3, 0, 14, -24, 3], N);
                        mirror(() => {
                            glowline([6, -5, 28, -12, 18, -4], hot, 3);
                            plate([9, 8, 25, 3, 18, 20], N);
                        });
                        shell(0, 16, 7, 10, amber, 2 * beat);
                        repeat(4, (i) => bolt(-19 + 12 * i, -12 + 4 * sin(i), K, 1.6));
                    });
                    break;
                }
                case 5: {
                    mirror((s) => {
                        const hose = [20, -24, 80 + 9 * beat, -76 + 11 * spin, 48, 21, 66, 20 + 11 * pulse * s];
                        curve(hose, steel[2], 6);
                        curve(hose, blue, 1.5);
                        box(26, -36, 27, 63, ice, 7);
                        box(31, -29, 17, 46, ice);
                        glowline([36, -24, 36, 12], blue, 5);
                        repeat(4, (i) => dot(39 + 3 * sin(z * 2 + i), 9 - ((i * 9 + t * 14) % 36), 1.75, white));
                        repeat(4, (i) => line([28, 7 + i * 4, 51, 7 + i * 4], steel[1], 2));
                        joint(39, -39, 10, ice, blue);
                        limb(44, -9, 69, -4, 11, N);
                        let y = 27 + 12 * pulse * s + 5 * q;
                        limb(69, -4, 64, y, 10, ice);
                        joint(69, -4, 9, K, blue);
                        claw(64, y, 0.14 + 0.33 * beat, 0.9, ice);
                    });
                    mirror(() => {
                        repeat(4, (i) => {
                            let r = (t * 0.58 + i * 0.25) % 1;
                            oval(10 + 20 * r, 41 + 24 * r, 7 + 10 * r, 3 + 4 * r, blue + '16', blue + '44');
                        });
                        curve([12, 15, 22, 49, 47, 22, 41, -11], blue, 1.3);
                    });
                    wheel(0, -44, 20, 10, t * 3, ice);
                    box(-28, -32, 56, 69, N, 9);
                    box(-21, -22, 42, 44, ice, 9);
                    ring(0, 0, 16, blue, 1.5);
                    repeat(6, (i, p) => around(0, 0, p + t * 0.42, () => line([0, 0, 0, -13, -3, -10], mint, 2)));
                    box(-18, 27, 36, 13, N);
                    vents(-12, 31, 24, 2, blue);
                    halo(0, 49, 21, blue, 0.7);
                    break;
                }
                case 6: {
                    mirror((s) => {
                        box(24, -45, 23, 64, H);
                        box(26, -52, 18, 12, N);
                        joint(36, -18, 14, K);
                        limb(31, 22, 34, 50, 17, K);
                        box(19, 45, 36, 18, N);
                    });
                    box(-37, -11, 74, 59, N, 10);
                    vents(-17, 20, 34, 4);
                    around(5 * beat, 6 * spin - 6 * onset, 0.19 * pulse, () => {
                        plate([-28, -36, -14, -54, 18, -53, 30, -29, 22, 15, -23, 14], K);
                        box(-21, -35, 43, 24, N);
                        box(-17, -31, 35, 15, ice);
                        glowline([-13, -22, 14, -22], blue, 3);
                        vents(-9, -4, 18, 3, N[1]);
                        shell(11 * pulse, -22, 6, 6, blue);
                        bolt(-18, -41);
                        bolt(15, -41);
                    });
                    curve([21, 20, 34, 73, 68, 42 + 5 * beat, 57, 26], steel[2], 7);
                    curve([21, 20, 34, 73, 68, 42 + 5 * beat, 57, 26], amber, 1.83);
                    mirror(() => {
                        repeat(3, (j) => bolt(25, 14 + j * 11, K));
                        kite(36, -51, 5, 13, H);
                    });
                    limb(-44, 0, -63, 13 + 10 * beat, 16, H);
                    claw(-63, 13 + 10 * beat, 0.36 + 0.32 * spin, 1.37, K);
                    around(55, 6 + 7 * beat, -0.27 + 0.29 * pulse + 0.23 * q, () => {
                        box(-11, -23, 22, 67, N);
                        box(-15, -11, 30, 26, K);
                        box(-7, -31, 14, 11, H);
                        joint(0, 2, 9, N, blue);
                        plume(0, -31, 33, blue);
                        sparks(0, -34, 8, blue, 34);
                        let reach = 57 + 4 * pulse;
                        glowline([0, -28, 6, -35, -4, -38 + 3 * beat, 5, -46, -5, -47, 0, -reach], blue, 2.25);
                        gem(0, -reach, 2.8, blue);
                    });
                    break;
                }
                case 7: {
                    mirror((s) => {
                        leg(8, 15, 38, 25, 53, 65, 22);
                        leg(28, 3, 60, 20, 75, 53, 14, N);
                        let Y = -17 + 10 * pulse * s + 13 * q;
                        limb(27, -3, 65, Y, 19, H);
                        around(65, Y, t * 2.45 * s + q * 0.5, () => {
                            repeat(12, (_, p) => around(0, 0, p, () => plate([-6, -17, 2, -29, 7, -17, 3, -14], steel)));
                            wheel(0, 0, 19, 8, 0, K);
                            ring(0, 0, 16, amber, 1.21);
                            repeat(3, (i, p) => around(0, 0, p, () => bolt(0, -13, K, 1.8)));
                        });
                        joint(65, Y, 8, N);
                    });
                    box(-30, -32, 60, 56, H, 12);
                    box(-20, -42, 40, 16, K);
                    vents(-12, -38, 24, 2, N[1]);
                    plate([-32, -20, 26, -22, 35, 0, 0, 32, -31, 5], N);
                    glowline([-22, -8, 0, -1, 22, -8], red, 4);
                    kite(0, 11, 5, 11, K);
                    break;
                }
                case 8: {
                    function firefly(x, y, s, r) {
                        around(
                            x,
                            y,
                            r,
                            () => {
                                halo(0, 1, 25, red, 0.5);
                                mirror((d) => {
                                    curve([8, 0, 17, 0, 17, 12, 19, 18 + 4 * pulse], amber, 1.62);
                                    joint(17, 8, 3, K);
                                    line([4, -8, 9, -15, 18, -18], light, 1);
                                    gem(18, -18, 1.7, red);
                                });
                                mirror(() =>
                                    around(0, 1, 0.27 * sin(8 * t + x * 0.06), () => {
                                        plate([1, -6, 34, -24, 23, -2, 4, 5], H);
                                        glowline([4, 1, 25, -15], amber);
                                        plate([2, 0, 26, 5, 13, 13, 1, 11], N);
                                    }),
                                );
                                plume(0, -7, 22);
                                kite(0, 0, 10, 19, N);
                                plate([-11, -9, -6, -14, 6, -14, 11, -9, 8, 3, -7, 3], K);
                                glowline([-7, -6, 0, -3, 7, -6], red, 2.1);
                                gem(0, 5, 5);
                                kite(0, 15, 4, 8, H);
                            },
                            s,
                        );
                    }
                    repeat(6, (i, p) =>
                        firefly(
                            68 * cos(p + t * 0.47),
                            49 * sin(p + t * 0.47),
                            0.58 + 0.07 * sin(p + t),
                            0.28 * cos(z + p),
                        ),
                    );
                    firefly(0, 3 + pulse * 4, 1.4, 0.14 * beat);
                    break;
                }

                case 9: {
                    mirror(() => {
                        limb(6, 7, 23, 45, 17, N);
                        box(9, 32, 24, 21, N);
                        box(10, 47, 32, 13, H);
                        plate([0, -16, 22, -31, 34, -9, 17, 13, 0, 28], N);
                        plate([0, -11, 24, -17, 19, -6, 0, 3], K);
                        glowline([0, 9, 14, 1], red, 2);
                        plate([0, 15, 17, 12, 28, 39, 6, 31], H);
                    });
                    plume(0, -33, 36);
                    helm(0, -30, 1.18);
                    mirror(() => {
                        plate([13, -7, 12, -21, 36, -27, 47, -4, 33, 14, 24, 6], K);
                        bolt(30, -13);
                        glowline([21, -13, 33, -17, 39, -7], red, 1.3);
                    });
                    limb(-20, -12, -52, 19, 20, H);
                    around(-51, 20, -0.28 + 0.435 * q + 0.12 * pulse, () => {
                        plate([-7, 6, -8, -62, 0, -88, 9, -62, 7, 6], N);
                        plate([-4, 2, -4, -64, 0, -78, 5, -64, 3, 3], H);
                        glowline([0, -2, 0, -70], amber, 3);
                        line([-7, -60, -8, 0], hot, 1.7);
                        box(-17, 0, 34, 7, K);
                        box(-4, 3, 8, 26, N);
                        joint(0, 21, 6, K);
                        gem(0, 3, 5);
                    });
                    around(48, 3 + 7 * beat, -0.09 + 0.15 * pulse - 0.12 * q, () => {
                        plate([-30, -27, 0, -45, 33, -35, 39, 9, 9, 53, -17, 37], K);
                        plate([-24, -24, 0, -38, 28, -30, 32, 5, 8, 44, -13, 31], N);
                        kite(5, 2, 20, 34, H);
                        kite(5, 2, 9, 18, K);
                        glowline([5, -8, 6, 15], amber, 3);
                        mirror(() => {
                            joint(19, -24, 3);
                            bolt(12, 18);
                            line([16, 20, 24, 8, 21, -16], H[4], 0.85);
                        });
                        gem(5, 4, 4 + 2 * beat);
                    });
                    break;
                }
                case 10: {
                    halo(0, 4, 68, red, 0.5);
                    mirror((s) => {
                        around(11, -20, 0.144 * pulse + 0.17 * q, () => {
                            plate([6, 3, 34, -33, 46, -37, 66, -17, 59, 24, 28, 48, 39, 18, 34, -10], N);
                            plate([37, -31, 53, -24, 65, 4, 40, -10], K);
                            joint(44, -14, 9, H);
                            glowline([43, 22, 55, 6, 55, -2], red, 2);
                            limb(44, 8, 67, 12 + s * spin * 8, 11, K);
                            claw(68, 12 + s * spin * 8, -0.11, 1.09, N);
                        });
                    });
                    plume(0, -11, 55);
                    plume(-18, -11, 38, amber, 1);
                    plume(16, -11, 46, amber, 2);
                    plate([-48, -18, 48, -18, 33, 12, 8, 28, -8, 28, -33, 12], H);
                    mirror(() => {
                        plate([45, -18, 24, 8, 6, 16, 7, 8, 20, 0, 18, -15], N);
                        line([39, -14, 21, 5, 9, 11], amber, 2);
                    });
                    box(-49, -20, 98, 9, K);
                    mirror(() => {
                        curve([3, 14, 17, 21, 33, 15, 39, -11], K[4], 1.3);
                        bolt(29, -15);
                    });
                    kite(0, 3, 14, 21, N);
                    gem(0, 2, 6);
                    let end = 59 + q * 4 + 5 * pulse;
                    plate([-9, 22, 10, 22, 5 * beat, end], K);
                    glowline([0, 24, 5 * beat, end], hot, 3);
                    repeat(4, (i) => {
                        let v = (t * 0.83 + i * 0.25) % 1;
                        gem(8 * sin(pi * v + i), 33 + 33 * v, 2 * (1 - v));
                    });
                    halo(0, 39, 25, amber, 0.38);
                    break;
                }
                case 11: {
                    box(-74, 20, 148, 43, N, 15);
                    repeat(6, (i) => wheel(-60 + i * 24, 43, 12, 8, t, K));
                    mirror(() => {
                        box(19, -49, 19, 58, H);
                        box(17, -48, 23, 14, N);
                        box(21, -54, 15, 7, K);
                        box(44, -22, 27, 33, N);
                        limb(18, -2, 53, 9, 20, K);
                        around(39 + 3 * beat, -1, 0.04 + 0.15 * pulse + 0.22 * q, () => {
                            plate([-17, -32, 8, -31, 37, -15, 48, 38, -14, 28], N);
                            plate([-14, -28, 4, -27, 31, -11, 38, 24, -12, 16], K);
                            box(-9, -18, 14, 30, N);
                            vents(-6, -11, 8, 4, red);
                            line([12, -13, 25, -7, 29, 16], black, 5);
                            repeat(3, (i) => line([12 + i * 6, 13, 18 + i * 6, 8], N[0], 3));
                        });
                    });
                    mirror(() => {
                        plume(28, -55, 16, red, 2);
                        curve([14, -11, 44, -26, 67, -9, 74, 13], red, 1.4);
                    });
                    repeat(16, (i) => {
                        let X = -69 + ((i * 8 + t * 32) % 126);
                        line([X, 60, X + 6, 60], K[3], 1.8);
                    });
                    box(-26, -23, 52, 59, N, 8);
                    box(-16, -33, 32, 29, N);
                    glowline([-10, -21, 10, -21], red, 4);
                    vents(-14, 0, 28, 6);
                    break;
                }
                case 12: {
                    function vertebra(x, y, w) {
                        around(
                            x,
                            y,
                            0,
                            () => {
                                kite(8, -14, 6, 9, K);
                                plate([-16, -7, 0, -16, 16, -7, 12, 11, 0, 13, -15, 9], N);
                                plate([-16, -7, 0, -13, 17, -7, 8, 0, 0, -6, -8, 0], K);
                                glowline([-10, 3, 0, 8, 10, 3], red);
                            },
                            w,
                        );
                    }
                    const coil = (i) => [
                        (67 - i * 0.85) * sin(i * 0.4 + pulse * 0.33 - 1.7),
                        41 - i * 3 + sin(i * 0.8 + z * 0.66) * 11,
                    ];
                    repeat(23, (i) => {
                        const [x, y] = coil(i),
                            [X, Y] = i === 22 ? [29 + spin * 7, -35 + q * 10] : coil(i + 1);
                        line([x, y, X, Y], ash[1], 12 + i * 0.36);
                        line([x, y, X, Y], amber, 2);
                        vertebra(x, y, 0.55 + i * 0.034);
                    });
                    around(29 + spin * 9, -35 + q * 13 + 5 * beat, 0.18 * pulse, () => {
                        mirror(() => {
                            plate([0, -17, 32, -26, 41, 0, 22, 15, 0, 7], H);
                            plate([20, 2, 30, 5, 20, 35, 13, 19], K);
                            plate([5, -9, 31, -16, 21, -3, 7, 0], N);
                            glowline([11, -6, 22, -9], amber, 3);
                        });
                        kite(0, -7, 9, 15, N);
                        mirror(() => {
                            bolt(25, 2, K);
                            line([10, -15, 26, -21], hot, 1.6);
                        });
                        line([0, 6, 0, 28, 4 * spin + 5, 37], red, 2);
                        line([0, 28, 4 * spin - 4, 37], red, 2);
                    });
                    break;
                }
                case 13: {
                    mirror(() => {
                        around(0, 0, 0.213 * pulse + 0.166 * q, () => {
                            plate([0, -11, 41, -33, 88, -38, 72, -14, 34, 8, 6, 24], K);
                            plate([12, -7, 56, -30, 88, -35, 51, -9, 22, 2], N);
                            plate([10, 8, 80, -17, 54, 11, 16, 22], N);
                            glowline([30, 8, 57, -2, 71, -10], red, 2);
                            around(11, 9, 0.28 * beat, () => plate([3, 11, 36, 5, 12, 36], H));
                            joint(29, -4, 8, H);
                            line([19, 0, 63, -19], hot, 0.9);
                            bolt(46, -15);
                            repeat(3, (i) => line([44 + i * 7, -13 - i * 3, 47 + i * 7, -18 - i * 3], a, 2.5));
                        });
                    });
                    mirror(() => {
                        repeat(3, (i) =>
                            around(0, 0, 0.12 * sin(z + i), () => {
                                kite(33 + i * 14, 15 - i * 7, 7, 18 - i * 3, H);
                                glowline([29 + i * 14, 13 - i * 7, 35 + i * 14, 24 - i * 9], amber, 1.57);
                            }),
                        );
                        curve([6, 18, 46, 30, 39, 50 + 7 * pulse, 58, 44 + 5 * beat], K[4], 1.5);
                        gem(58, 44 + 5 * beat, 1.7, red);
                    });
                    plume(0, -8, 47);
                    plate([-15, -10, 0, -37, 15, -9, 0, 65], N);
                    kite(0, 3, 10, 32, K);
                    kite(0, 8, 7, 19, H);
                    gem(0, 0, 5);
                    break;
                }
                case 14: {
                    around(-31, -13, -0.1 + 0.083 * beat, () => {
                        box(-27, -27, 54, 63, H, 8);
                        plate([-40, -10, -37, -34, -17, -43, 18, -43, 25, -11, 12, -7, -21, -14], K);
                        box(-27, -28, 42, 15, N);
                        glowline([-21, -21, 8, -21], red, 3);
                        vents(-20, 7, 33, 5);
                        limb(-16, 0, -43, 26, 14);
                        claw(-43, 26, 0.24, 1.2);
                        wheel(25, 20, 21, 10, t, K);
                        joint(-14, 15, 8, H);
                        bolt(13, -30);
                        sparks(0, -32, 5, amber, 28);
                        plate([-11, 34, 11, 34, 0, 73], N);
                    });
                    const x = 48 + 12 * spin - 17 * q,
                        y = 16 + 14 * beat + 10 * q;
                    const chain = (r) => [-3 + r * (x + 3), 5 + r * (y - 5) - sin(r * pi) * (41 + 6 * spin)];
                    repeat(14, (i) => {
                        const r = i / 14,
                            [X, Y] = chain(r),
                            [u, v] = chain((i + 1) / 14);
                        line([X, Y, u, v], steel[1], 5);
                        line([X, Y, u, v], steel[4], 2);
                        oval(X, Y, i % 2 ? 3.6 : 5, 5, black, steel[4], 1.6);
                    });
                    around(x, y, t * 0.45, () => {
                        repeat(8, (_, p) => around(0, 0, p, () => plate([-6, -21, 0, -35, 7, -22], K)));
                        wheel(0, 0, 24, 8, 0, N);
                        ring(0, 0, 17, red, 2);
                        kite(0, 0, 9, 15, H);
                        gem(0, 0, 5);
                    });
                    break;
                }
                case 15: {
                    halo(0, 0, 75, red, 0.75);
                    plume(0, -14, 53);
                    mirror((side) => {
                        const h = 5 * sin(z + side) - 4 * onset;
                        plate([0, -22, 10, -60 + h, 27, -26, 42, -64 - h, 43, -12, 10, 15], K);
                        glowline([11, -55 + h, 21, -29, 31, -20, 39, -50 - h], amber, 1.65);
                        curve([6, -30, 25, -22, 24, -55, 39, -43 - h], gold[3], 1.6);
                        repeat(3, (i) => bolt(31 + i * 3, -27 + i * 6, brass, 1.6));
                        plate([0, -9, 13, -23, 35, -8, 54, 55, 15, 39, 0, 66], N);
                        glowline([9, 8, 19, 29, 38, 42], amber, 2);
                        around(42, 4 * sin(z + side), beat * 0.135 + 0.179 * q, () => {
                            plate([-20, -12, 22, -34, 43, -28, 30, -13, 49, 35, 3, 14], H);
                            plate([-18, -9, 21, -29, 42, -26, 17, -12, 36, 21, 4, 12], N);
                            glowline([24, -25, 4, -9, 20, 8], amber);
                            kite(26, 29 + spin * 7, 9, 19, K);
                            joint(4, -3, 9, K);
                            repeat(3, (i) => {
                                let X = 13 + i * 9;
                                line([X, -12, X + 6, -17], K[3], 2);
                            });
                            gem(26, 26 + spin * 7, 4, red);
                        });
                        kite(10, -35 + h * 0.5, 7, 26, H);
                        gem(10, -42 + h * 0.5, 3, red);
                        sparks(31, -28, 9, amber, 43);
                    });
                    helm(0, -9, 1.49, H);
                    around(0, 24, t * 0.32, () => repeat(10, (_, p) => around(0, 0, p, () => kite(0, -15, 2.4, 4, K))));
                    kite(0, 22, 12, 24, K);
                    kite(0, 22, 7, 17, H);
                    glowline([0, 15, 0, 31], amber, 3);
                    break;
                }
                case 16: {
                    halo(0, -6, 73, red, 0.58);
                    mirror((side) => {
                        around(11, -6, 0.15 * pulse + 0.15 * q, () => {
                            plate([0, 1, 25, -44, 63, -52, 80, -24, 65, 35, 49, 8, 28, 30], H);
                            plate([0, -6, 25, -46, 65, -56, 80, -24, 57, -43, 26, -34], N);
                            joint(28, -34, 9, K);
                            shape([28, -34, 72, -19, 61, 22, 41, 10, 30, 26, 11, 2], red + '6e', H[3], 1);
                            repeat(3, (i) => {
                                let Y = 27 + i * 3 + 8 * sin(z + i * 0.82),
                                    X = 26 + i * 21 + 6 * beat;
                                plate([28, -34, 45 + i * 15, -21, X, Y], N);
                                glowline([34, -25, X, Y - 2], red, 1.42);
                                curve([29, -33, 36, -26, X - 7, Y - 8, X, Y - 3], K[4], 0.76);
                                gem(X, Y - 2, 2, amber);
                            });
                        });
                        let y = 25 + 8 * sin(z + side) + 8 * q;
                        limb(11, 6, 42, y, 16, H);
                        claw(42, y, -0.24 + 0.17 * spin, 1.16, K);
                        plate([0, 1, 15, -26, 41, -49, 32, -12, 22, 9, 0, 37], N);
                        glowline([35, -36, 24, -11, 11, -5], amber, 2);
                        plate([0, 4, 27, -5, 22, 14, 4, 19], H);
                        glowline([8, 3, 20, 0], amber, 3);
                        plate([12, 16, 23, 12, 13, 37], K);
                    });
                    mirror(() => {
                        plate([10, -16, 26, -37, 36, -55, 40, -32, 27, -22], K);
                        glowline([19, -17, 27, -32, 36, -47], hot, 1);
                        plate([14, -14, 28, -12, 39, -1, 35, 4, 21, -6], H);
                        gem(15, 1, 3.23, red);
                        plate([5, 12, 10, 13, 8, 26], brass);
                    });
                    kite(0, -10, 10, 22, K);
                    around(0, 11 + 3 * pulse + 3 * onset, 0, () => {
                        plate([-16, 0, 16, 0, 8, 17, -8, 17], N);
                        repeat(5, (i) => plate([-13 + 5 * i, 2, -8 + 5 * i, 2, -10 + 5 * i, 8 + (i % 2) * 3], K));
                        glowline([-7, 13, 7, 13], red, 1.6);
                        around(0, 17, pi, () => plume(0, 0, 34 + q * 9));
                    });
                    break;
                }
                case 17: {
                    halo(0, 0, 81, red, 0.62);
                    ring(0, 0, 57, '#ff873c77', 1);
                    ring(0, 0, 60, '#ff873c55', 1);
                    repeat(3, (i, p) =>
                        around(0, 0, p + t * 0.59 + q * 0.44, () => {
                            plate([0, -23, -27, -25, -36, -52, -18, -67, 16, -70, 53, -50, 7, -50, 0, -43], K);
                            plate([-5, -29, -25, -30, -31, -52, -15, -62, 14, -65, 39, -55, 7, -53, -9, -43], N);
                            glowline([-25, -48, -15, -57, 14, -59], red, 2);
                            joint(-14, -43, 8, H);
                            kite(18, -55, 6, 13, K);
                            gem(18, -55, 2.5 + 1.25 * sin(z + i), hot);
                            repeat(3, (j) => line([-19 + j * 5, -41, -20 + j * 5, -50], K[3], 1));
                            curve([13, -53, 44, -53, 61, -41, 63, -24], amber, 1.12);
                        }),
                    );
                    wheel(0, 0, 34, 24, -t * 0.26, N);
                    ring(0, 0, 24, amber, 2);
                    dot(0, 0, 21, red);
                    gem(0, 0, 17);
                    repeat(9, (i, p) =>
                        around(0, 0, p - t * 0.71, () => {
                            plate([-5, -16, 1, -32, 5, -16], H);
                            dot(0, -26, 2, hot);
                        }),
                    );
                    shell(0, 0, 14 + 2 * pulse, 14 + 2 * pulse, hot, 3 * beat);
                    repeat(3, (i, p) => oval(0, 0, 45, 22, null, amber + '88', 1.1, p + t * 0.32));
                    break;
                }
            }
        else
            switch (index) {
                case 0: {
                    mirror((s) => {
                        plate([18, -27, 49, -36, 57, -10, 38, 17], H);
                        bolt(46, -20, gold);
                        leg(31, -9, 66, -24 + spin * s * 4, 86, 16, 13, N);
                        leg(27, 12, 65, 17, 78, 54 + beat * s * 3, 13, K);
                        leg(21, 21, 49, 33, 56, 66, 11, K);
                        wing(28, -9, -0.15 + beat * 0.13, 47, 23, N);
                        curve([23, -15, 34, -49, 51, -39 + 9 * beat, 54, 7], glow + 'c5', 1.35);
                        around(0, 0, -0.135 * pulse + 0.19 * q, () => {
                            plate([0, -32, 23, -40, 44, -11, 41, 18, 13, 36, 0, 25], K);
                            plate([4, -28, 21, -35, 36, -11, 27, 11, 6, 14], N);
                            plate([6, -24, 21, -29, 31, -9, 8, 9], K);
                            glowline([15, -21, 23, -10, 16, -5], glow, 1.4);
                            repeat(3, (i) => {
                                dot(36 - i * 3, 5 + i * 5, 1.8, light);
                            });
                        });
                    });
                    beetleFace(0, 21, 1.48, N);
                    plate([-8, -8, -6, -42, -20, -64, 0, -54, 20, -64, 6, -42, 9, -8, 0, 15], H);
                    line([0, -45, 0, 3], gold[4], 1.6);
                    gem(0, -35, 4, amber);
                    break;
                }
                case 1: {
                    mirror(() => {
                        repeat(5, (i) =>
                            around(0, 0, (i - 2) * 0.48 + 0.045 * pulse * (i - 2) + 0.12 * q, () => {
                                const u = 65 + 11 * cos((i - 2) * 1.41) + 6 * sin(z + i) + 3 * onset;
                                line([25, 0, u, 0], jade[2], 4);
                                plate([31, -7, u - 16, -12, u + 9, 0, u - 16, 12, 31, 7], i % 2 ? K : N);
                                line([43, -3, u - 6, 0, 43, 3], i % 2 ? glow : lilac, 0.9);
                                joint(u - 13, 0, 6, i % 2 ? H : K);
                                gem(u - 13, 0, 2.5, i % 2 ? amber : glow);
                            }),
                        );
                    });
                    dot(0, 0, 40, N[0]);
                    ring(0, 0, 39, glow, 1.5);
                    repeat(6, (i, p) =>
                        around(0, 0, p + t * 0.26, () => {
                            plate([-19, -34, 0, -42, 19, -34, 13, -26, 0, -21, -13, -26], K);
                            dot(0, -33, 2.5, light);
                        }),
                    );
                    halo(0, 0, 31, lilac, 0.74);
                    oval(0, 0, 26, 15, plum[0], mint, 1.5);
                    shell(spin * 10, 0, 11, 14, lilac, spin * 2);
                    mirror(() => {
                        let h = 13 + 4 * pulse;
                        curve([2, -h, 12, -h, 19, -h, 23, -8], mint, 1);
                        dot(22, -8, 1.2, white);
                    });
                    break;
                }
                case 2: {
                    mirror((s) => {
                        wing(4, -12, -0.32 + 0.08 * beat, 66, 23, N);
                        leg(8, 3, 28, 26, 40, 60 + 6 * s * spin, 13, N);
                        around(19 + 3 * spin, 1, 0.217 * pulse + 0.28 * q, () => {
                            plate([0, 0, 10, -12, 41, -26, 54, -20, 43, -6, 12, 5], N);
                            joint(43, -14, 10, K);
                            repeat(3, (i) => {
                                g.save();
                                g.globalAlpha = 1 - i * 0.42;
                                around(43, -14, i * 0.11 + 0.11 * beat, () => {
                                    plate([-5, 4, 2, -10, 19, 6, 24, 31, 17, 54, -10, 69, 5, 42, 7, 22], K);
                                    glowline([9, -1, 20, 24, 13, 51, -8, 68], glow, 1.5);
                                    curve([16, 5, 39, 37, 1, 66, -9, 68], mint, 0.8);
                                });
                                g.restore();
                            });
                        });
                        plate([0, -5, 23, -28, 28, -7, 8, 15, 0, 33], N);
                        kite(12, 4, 6, 14, K);
                        line([7, -30, 24, -48, 32, -48 + 7 * spin], plum[4], 1.5);
                        gem(32, -48 + 7 * spin, 2, lilac);
                    });
                    beetleFace(0, -23, 1.07);
                    kite(0, 14, 7, 20, K);
                    break;
                }
                case 3: {
                    function comb(x, y, i) {
                        around(x, y + 2 * sin(z + y), 0.16 * sin(z + y * 0.2 + x) + 0.27 * q, () => {
                            plate([0, -21, 18, -11, 18, 11, 0, 21, -18, 11, -18, -11], i ? K : H);
                            shape([0, -16, 13, -8, 13, 8, 0, 16, -13, 8, -13, -8], N[0], i ? glow : amber, 0.9);
                            kite(0, 0, 8, 13, i ? K : H);
                            line([-12, 3, -7, 10, 0, 14, 7, 10, 12, 3], K[3], 0.84);
                            gem(0, 0, 3, i ? glow : amber);
                        });
                    }
                    mirror(() => {
                        const d = 5 * q + 4 * pulse - 2;
                        repeat(2, (i) => comb(30 + d, -17 + 34 * i, i));
                        repeat(3, (i) => comb(68 + d, -33 + i * 33 + 3 * spin, i !== 1));
                        wing(3, 1, 0.94, 56, 22, N);
                    });
                    kite(0, 0, 24, 66, N);
                    kite(0, 5, 16, 52, K);
                    repeat(4, (i) =>
                        plate([-16 + 2 * i, 4 + i * 9, 0, 10 + i * 9, 16 - 2 * i, 4 + i * 9, 0, 17 + i * 9], H),
                    );
                    beetleFace(0, -14, 1.11, N);
                    kite(0, -36, 9, 27, H);
                    break;
                }
                case 4: {
                    mirror((s) => {
                        repeat(3, (i) => {
                            const y = 56 - i * 15 + s * sin(z + i) * 7;
                            curve([7, -41, 92 - i * 10, -55, 39, 37, 72 - i * 9, y], jade[0], 7 - i);
                            curve([7, -41, 92 - i * 10, -55, 39, 37, 72 - i * 9, y], i === 2 ? lilac : glow, 1.4);
                            kite(72 - i * 9, y, 4, 9, i === 2 ? N : K);
                        });
                        wing(4, -23, -0.16 + 0.084 * pulse, 50, 17, N);
                    });
                    around(
                        0,
                        4,
                        0,
                        () => {
                            oval(0, 0, 39, 49, '#18263ee0', glow, 2);
                            oval(0, 0, 34, 44, '#00545799', plum[3], 0.6);
                            repeat(3, (i, p) => oval(0, 0, 32, 7 + 5 * beat, null, glow + '6d', 1, p + t * 0.31));
                            halo(0, 2, 37, glow, 0.46);
                            mirror((side) => {
                                curve([2, -41, 23, -31, 31, 19, 13, 43], jade[3] + 'aa', 1.35);
                                curve([0, 46, 24, 18, 35, 36, 39, 0], gold[4], 1.1);
                                repeat(4, (j) => {
                                    let w = 24 + 8 * sin(j * 0.92 + 0.7),
                                        y = -24 + 15 * j;
                                    plate([w - 3, y - 7, w + 12, y - 17, w + 6, y + 7, w - 2, y + 10], K);
                                    dot(w + 4, y - 2, 1.7, mint);
                                });
                            });
                            repeat(9, (i, p) => {
                                const x = cos(p + t * 0.76) * (i % 2 ? 24 : 13),
                                    y = sin(p + t * 0.76) * (i % 2 ? 32 : 25),
                                    r = 4 + 2 * (i % 3);
                                shell(x, y, r + 1, r + 1, lilac, 1.2 * beat);
                            });
                            mirror(() => {
                                plate([0, 55, 22, 32, 37, 1, 35, 32, 13, 54], K);
                                curve([25, -27, 31, -18, 34, -10, 33, 1], mint, 2.5);
                            });
                        },
                        1 + 0.05 * pulse + 0.08 * onset,
                    );
                    beetleFace(0, -44, 1.04);
                    kite(0, -54, 6, 16, N);
                    break;
                }
                case 5: {
                    repeat(18, (i) => {
                        const p = i * 0.245 - 2.47 + sin(i * 0.19 + z * 0.84) * 0.16;
                        const d = 1 - i * 0.033;
                        const x = 63 * cos(p) + 14 + spin * 6,
                            y = -(44 + 2 * spin) * sin(p) - 12;
                        around(
                            x,
                            y,
                            pi / 2 - p,
                            () => {
                                kite(0, 0, 14, 18, i % 3 ? N : K);
                                plate([-7, -10, 0, -23, 7, -10, 0, -4], i % 2 ? H : K);
                                line([-8, -3, 0, 4, 8, -3], glow, 1.5);
                            },
                            d + 0.23,
                        );
                    });
                    let tail = 1.695 + sin(17 * 0.19 + z * 0.84) * 0.16,
                        tip = 63 * cos(tail) + 14 + spin * 6;
                    kite(tip, -60 + 2 * beat, 7, 13, H);
                    gem(tip, -56 + 2 * beat, 4, amber);
                    around(-20, 11, 0, () => {
                        mirror((s) => {
                            leg(0, 8, 41, 17, 54, 45, 10, K);
                            leg(0, 7, 26, 24, 29, 49, 11, N);
                            limb(19, 3, 56, -5 + 5 * spin * s, 15, N);
                            claw(56, -5 + 5 * spin * s, -0.31, 1.01, K);
                            plate([0, -10, 30, -10, 17, 24, 0, 34], K);
                            plate([0, -2, 18, 5, 4, 29], H);
                            plate([10, -16, 23, -44, 28, -10, 9, 7], H);
                        });
                        beetleFace(0, -7, 1.32, N);
                        kite(0, -24, 7, 24, K);
                        gem(0, -28, 3);
                    });
                    break;
                }
                case 6: {
                    repeat(6, (i, p) => {
                        const h = p + t * 0.57,
                            x = (71 + 6 * pulse - 15 * onset) * cos(h),
                            y = (50 + 5 * pulse - 14 * onset) * sin(h);
                        curve([0, 0, x, -y * 0.4, x * 0.32, y * 0.55, x, y], plum[2], 6);
                        curve([0, 3, x, -y * 0.4 + 4, x * 0.32, y * 0.55 + 3, x, y], jade[4], 0.78);
                        curve([0, 0, x, -y * 0.4, x * 0.32, y * 0.55, x, y], glow, 0.9);
                        let j = (t * 0.7 + i * 0.39) % 1,
                            h1 = 1 - j;
                        gem(
                            x * (3 * h1 * h1 * j + 0.96 * h1 * j * j + j * j * j),
                            y * (-1.2 * h1 * h1 * j + 1.65 * h1 * j * j + j * j * j),
                            2.1,
                            lilac,
                        );
                        around(x, y, h, () => {
                            repeat(3, (ii, angle) =>
                                around(0, 0, angle + t * 0.77, () => plate([-8, -11, 0, -18, 9, -11, 0, -8], ii ? N : H)),
                            );
                            plate([-9, -7, 6, -12, 16, 0, 6, 12, -9, 7, -14, 0], K);
                            kite(1, 0, 10, 6, N);
                            gem(1, 0, 3, lilac);
                        });
                    });
                    around(
                        0,
                        0,
                        0,
                        () => {
                            halo(0, 0, 47, lilac, 0.7);
                            repeat(3, (i, p) =>
                                around(0, 0, p - t * 0.32, () => {
                                    plate([0, -17, -21, -24, -29, -11, -22, 7, -14, 0, -13, -11], K);
                                    line([-25, -11, -20, -18, -7, -17], mint, 2);
                                }),
                            );
                            kite(0, 0, 18, 38, N);
                            kite(0, 0, 12, 29, H);
                            shell(0, 0, 10, 18, lilac, 2 * beat);
                            mirror(() => {
                                curve([2, -31, 29, -11, 29, 17, 0, 30], jade[4], 1.3);
                                joint(21, 0, 4, K);
                            });
                        },
                        1 + 0.06 * pulse,
                    );
                    break;
                }
                case 7: {
                    mirror((s) => {
                        repeat(3, (i) =>
                            leg(31, 0, 76 - i * 9, -7 + i * 13 + s * 4 * beat, 90 - 13 * i, 28 + 15 * i, 12, i % 2 ? K : N),
                        );
                        wing(9, -20, 0.11 * beat, 64, 25, K);
                    });
                    oval(0, -6, 56, 39, N[0], jade[3], 1.5);
                    repeat(3, (i) =>
                        repeat(4 - (i % 2), (j) => {
                            const x = (j - 1.5 + (i % 2) * 0.5) * 23,
                                y = i * 18 - 34 + sin(z + i + j) * 3.4;
                            dot(x, y, 12.5, N[0]);
                            shell(x, y, 10 + sin(i + j + z), 10.5, lilac, 1.7 * beat);
                            dot(x - 4, y - 5, 2, mint);
                        }),
                    );
                    mirror(() => {
                        plate([14, 27, 24, 7, 44, -7, 52, -25, 62, -9, 45, 20, 24, 32], K);
                        line([40, 5, 54, -11], glow, 1.7);
                        claw(32, 26, -0.32, 1, K);
                    });
                    beetleFace(0, 20, 1.5, K);
                    break;
                }
                case 8: {
                    mirror(() => {
                        wing(8, -12, -0.12 + 0.164 * pulse, 76, 31, H);
                        wing(6, -8, 0.63 + 0.19 * beat, 71, 29, K);
                        leg(12, -9, 47, 5, 62, 24, 7, H);
                        leg(18, 4, 39, 25, 43, 50, 7, H);
                        plate([0, -12, 30, -10, 21, 35, 0, 60], N);
                        repeat(4, (i) =>
                            around(0, 1.8 * sin(i + z), 0, () =>
                                plate([0, 7 + i * 10, 25 - i * 4, -1 + i * 10, 22 - i * 4, 9 + i * 10, 0, 16 + i * 10], H),
                            ),
                        );
                        plate([0, -33, 9, -57, 13, -43, 31, -56, 20, -23], H);
                        gem(28, -53, 3, amber);
                    });
                    kite(0, 49, 5, 18, K);
                    beetleFace(0, -21, 1.16, K);
                    kite(0, -40, 8, 24, H);
                    gem(0, -43, 4, lilac);
                    break;
                }
                case 9: {
                    mirror((s) => {
                        repeat(3, (i) => {
                            const x = 24 + i * 19,
                                y = 54 - i * 7 + 5 * cos(z + i + s);
                            curve([0, 0, -14, 46, x - 18, y - 12, x, y], jade[2], 3);
                            curve([0, 0, -14, 46, x - 18, y - 12, x, y], glow, 1);
                            gem(x, y, 3);
                        });
                        repeat(3, (i) =>
                            around(0, 3, -0.43 + i * 0.55 + 0.127 * sin(z + i * 0.7) + 0.23 * q, () => {
                                plate([0, 0, 18, -28, 57, -34, 83, -12, 54, -7, 27, 9], i === 1 ? K : N);
                                line([11, 1, 42, -18, 79, -13], i === 1 ? glow : lilac, 1.5);
                                gem(46, -17, 3 + 1.45 * sin(z + i), i === 1 ? glow : lilac);
                                curve([13, -11, 17, -25, 35, -35, 61, -28], mint + '89', 1.3);
                            }),
                        );
                    });
                    kite(0, -13, 18, 48, K);
                    kite(0, -14, 9, 31, N);
                    repeat(7, (j, r) =>
                        around(0, 4, r + t * 0.26, () => plate([-12, -17, 0, -33, 13, -17], j % 2 ? H : K)),
                    );
                    dot(0, 4, 20, jade[0]);
                    ring(0, 4, 20, glow, 1.6);
                    glowline([-11, 4, 11, 4], glow, 5);
                    glowline([0, -7, 0, 15], glow, 5);
                    break;
                }

                case 10: {
                    mirror(() => {
                        wing(10, -9, -0.37 + 0.1 * pulse, 73, 26, K);
                        wing(16, -6, 0.28 + 0.09 * pulse, 72, 21, N);
                        leg(8, -1, 48, 12, 67, 41, 6, N);
                        leg(18, 2, 33, 22, 38, 46, 6, K);
                        plate([0, -40, 14, -30, 19, -2, 0, 17], K);
                        kite(7, -33, 5, 22, H);
                        gem(7, -42, 2.3, amber);
                        line([10, -33, 15, -7], mint, 1);
                        kite(10, -16, 5, 14, H);
                        plate([0, 2, 20, -10, 24, 7, 13, 20, 0, 18], N);
                        oval(12, 7, 9, 7, lilac, mint, 1, -0.52);
                        gem(12, 6, 3, lilac);
                        around(2, 17, 0.15 * pulse, () => plate([0, 0, 10, -4, 7, 23, 1, 37], K));
                    });
                    kite(0, 34 + 8 * q + 4 * beat, 4, 28, H);
                    line([0, 16, 0, 62 + 8 * q + 4 * beat], amber, 1.5);
                    repeat(6, (i) => oval(0, 22 + i * 5 + 4 * q + 3 * beat, 9 - i, 2.2, null, glow + 'cc', 1));
                    break;
                }
                case 11: {
                    mirror(() => {
                        leg(21, 3, 74, -31, 91, 21, 12, N);
                        leg(28, 15, 59, 7, 72, 50, 15, K);
                        leg(12, 23, 39, 33, 43, 61, 12, K);
                        around(7, 0, 0.153 * pulse + 0.24 * q, () => {
                            plate([1, -7, 16, -45, 50, -59, 46, -21, 21, 9], N);
                            glowline([8, -9, 29, -19, 24, -25, 45, -48], lilac, 2);
                            kite(54, -25 + beat * 8, 5, 10, K);
                            repeat(3, (j) => line([15 + j * 7, -14 - j * 6, 19 + j * 7, -23 - j * 6], jade[4], 1));
                        });
                        plate([0, -22, 21, -12, 33, 21, 0, 40], K);
                        around(18, 22, -0.19 + 0.24 * q + 0.17 * pulse, () => {
                            plate([-10, 0, 5, -9, 12, 9, 5, 31, -14, 47, -5, 16], H);
                            line([3, 1, 0, 19, -8, 33], gold[4], 1.4);
                        });
                        repeat(3, (i) => {
                            shell(8 + i * 7, 0 + i * 5, 4 - i * 0.6, 6 - i, lilac, spin);
                        });
                    });
                    kite(0, 20, 8, 22, N);
                    break;
                }
                case 12: {
                    repeat(13, (i) => {
                        const x = -77 + i * 11,
                            y = 24 * sin(i * 0.53 + z * 0.58) - 12;
                        around(
                            x,
                            y,
                            0.47 * cos(i * 0.53 + z * 0.58),
                            () => {
                                around(0, 0, 0.245 * sin(z + i), () => {
                                    plate([-5, -4, -13, -31, 3, -13, 9, -5], H);
                                    plate([-5, 4, -18, 29, 2, 15, 9, 5], N);
                                });
                                kite(0, 0, 16, 18, i % 3 ? K : N);
                                line([-7, -8, -4, 0, -7, 8], glow, 1.5);
                                gem(2, 0, 2.6, i % 3 ? glow : lilac);
                            },
                            0.52 + i * 0.045,
                        );
                    });
                    around(64, 24 * sin(6.36 + z * 0.58) - 10, -0.37 + 0.23 * pulse, () => {
                        beetleFace(0, 0, 1.22);
                        line([3, -8, 21, -17, 24, -30], glow, 1.5);
                        dot(24, -30, 2, mint);
                    });
                    break;
                }
                case 13: {
                    mirror(() => {
                        around(0, 0, 0.166 * pulse + 0.16 * q, () => {
                            plate([8, 0, 28, -45, 86, -58, 71, -10, 32, 14, 5, 10], N);
                            plate([13, -4, 36, -39, 75, -51, 61, -12, 33, 8], K);
                            plate([9, 9, 29, -8, 81, 0, 53, 31, 39, 58, 19, 31], K);
                            plate([14, 9, 68, 5, 46, 31, 39, 46], N);
                            line([7, 4, 79, -55, 58, -11, 24, 0, 40, 54], mint, 1);
                            kite(47, -24, 13, 15, H);
                            kite(47, -24, 9, 11, N);
                            shell(47, -24, 6.5, 8, lilac, beat);
                            repeat(3, (i) =>
                                curve([14, 9, 23, 16, 42 + i * 5, 10, 40 + i * 7, 30 - i * 4], mint + '8d', 0.9),
                            );
                            repeat(3, (i) => gem(26 + i * 10, 14 + i * 2, 2.7, glow));
                        });
                        line([4, -19, 23, -51, 32, -53], gold[4], 1);
                        dot(32, -53, 2, amber);
                    });
                    kite(0, 3, 10, 46, H);
                    kite(0, 12, 6, 27, K);
                    beetleFace(0, -11, 0.63);
                    break;
                }
                case 14: {
                    mirror(() => {
                        around(0, 0, 0.207 * pulse + 0.19 * q, () => {
                            shape(
                                [0, -4, 50, -48, 79, -39, 95, 3, 67, -4, 62, 20, 37, 9, 27, 31, 0, 8],
                                N[1],
                                plum[3],
                                1.2,
                            );
                            plate([0, -4, 51, -50, 82, -39, 93, 0, 74, -32, 48, -38, 19, 0], K);
                            plate([4, -2, 49, -42, 26, 29], N);
                            plate([51, -41, 66, -4, 60, 19], N);
                            line([48, -40, 39, 7], lilac, 1.7);
                            line([48, -40, 70, -6], lilac, 1.4);
                            joint(51, -41, 6, K);
                            curve([48, -44, 58, -48, 40, -55, 46, -58], mint, 1.6);
                            repeat(3, (i) =>
                                curve([51, -41, 56 + i * 6, -24, 46 + i * 8, -17, 32 + i * 12, 8], mint + '66', 1),
                            );
                        });
                        plate([0, 0, 21, -38, 20, -1, 0, 20], N);
                    });
                    beetleFace(0, 0, 1.32, K);
                    gem(0, 17, 4 + q * 1.4, lilac);
                    mirror(() => {
                        curve([11, -19, 35, -52, 43, -9, 69, -25], lilac, 1.33);
                        kite(13, -13, 7, 16, H);
                        gem(13, -12, 2.3, amber);
                    });
                    repeat(3, (i) => {
                        const r = 14 + i * 7 + ((t * 12) % 7);
                        curve([-r, 24, r * -1, 24 + r, r, 24 + r, r, 24], jade[3 - (i % 2)], 2);
                    });
                    break;
                }
                case 15: {
                    repeat(20, (i) => {
                        const p = i * 0.34 + 0.38 * t;
                        const x = 57 * sin(p) + 6 * beat,
                            y = 42 + 13 * cos(p) + 3 * sin(z + i * 0.4);
                        around(x, y, 0.19 * sin(z + i), () => {
                            kite(0, 0, 16, 13, i % 3 ? N : K);
                            dot(0, 0, 2, glow);
                            line([-8, -3, 0, -8, 6, -4], K[4], 0.75);
                        });
                    });
                    around(spin * 6, -8, 0.08 * pulse, () => {
                        mirror((d) => {
                            around(10, -5, 0.094 * sin(z + d) + 0.16 * q, () => {
                                plate([0, -23, 31, -48, 60, -40, 69, -12, 42, 26, 2, 49], H);
                                plate([3, -17, 28, -42, 55, -35, 63, -11, 37, 26, 9, 33], K);
                                plate([16, -24, 38, -32, 56, -14, 36, 15, 20, 5], N);
                                kite(34, -11, 13, 17, H);
                                kite(34, -11, 10, 13, N);
                                shell(34, -11, 7, 10, lilac, beat * 1.55);
                                repeat(6, (i) => {
                                    let r = -0.8 + i * 0.38;
                                    curve(
                                        [9, 8, 16, -19, 37 + 14 * sin(r), -8, 50 + 9 * cos(r), -15 + 20 * sin(r)],
                                        mint + '6a',
                                        0.82,
                                    );
                                });
                                curve([2, -20, 32, -57, 55, -40, 64, -22], gold[4], 1.1);
                                bolt(58, -19, K, 2.5);
                                repeat(3, (i) => glowline([18, 7 + i * 7, 31, 14 + i * 3], glow, 1.3));
                            });
                            plate([0, -16, 12, -53, 21, -18, 13, 3, 0, 34], K);
                            plate([0, 3, 19, -6, 11, 9], H);
                            glowline([7, 3, 15, -1], lilac, 2.5);
                            plate([9, 15, 15, 13, 9, 36], H);
                            repeat(3, (i) => plate([0, 17 + i * 9, 16, 11 + i * 9, 11, 25 + i * 9, 0, 30 + i * 9], K));
                        });
                        kite(0, -23, 8, 25, H);
                        gem(0, -19, 3, lilac);
                        let l = 55 + 7 * pulse + 6 * onset;
                        curve([0, 38, 3, 48, 6 * beat, 49, 7 * beat, l], lilac, 2);
                        line([7 * beat - 5, l + 6, 7 * beat, l, 7 * beat + 5, l + 6], lilac, 1.6);
                    });
                    break;
                }
                case 16: {
                    mirror((s) => {
                        repeat(4, (i) => {
                            const x = 86 - i * 12,
                                y = 6 + 17 * i + sin(z + i + s) * 5,
                                bend = sin(z * 3 + i) * (5 + 7 * onset),
                                begin = -66 + 6 * i;
                            curve([x, begin, x + bend, begin + 25, x - bend, y - 26, x, y], jade[4] + 'cd', 1.05);
                            let r = (t * 0.79 + i / 4) % 1;
                            gem(
                                x + bend * (3 * (1 - r) * (1 - r) * r - 3 * r * r * (1 - r)),
                                begin * (1 - r) + y * r,
                                1.6,
                                lilac,
                            );
                            leg(17, -2 + i * 6, 72 - i * 9, -40 + 16 * i + 4 * beat, x, y, 10, i % 2 ? K : N);
                            gem(x, y, 1.8);
                        });
                    });
                    oval(0, -14, 38, 47, N[0], plum[3], 1.6);
                    mirror(() => {
                        plate([0, -59, 27, -45, 35, -23, 26, 12, 0, 22], N);
                        plate([5, -46, 25, -32, 8, -15, 23, 6, 4, 2], K);
                        glowline([8, -41, 20, -32, 5, -15, 13, -4], glow, 2);
                        plate([0, -33, 24, -47, 0, -57], H);
                        claw(18, 29, 0.2, 1.12, H);
                    });
                    kite(0, -15, 12, 20, H);
                    shell(0, -15, 7.3, 13, lilac, beat * 2);
                    mirror(() => {
                        repeat(3, (i) =>
                            curve([4, -5, 19, -12 - i * 4, 18, -34 + i * 2, 31, -26 + i * 7], gold[4] + 'ba', 0.84),
                        );
                    });
                    beetleFace(0, 18, 1.57, K);
                    mirror(() => {
                        repeat(3, (i) => dot(6 + i * 7, 8 + 2 * sin(i), 2, lilac));
                    });
                    break;
                }
                case 17: {
                    halo(0, -7, 71, lilac, 0.48);
                    mirror((side) => {
                        around(3, -3, 0.14 * pulse + 0.13 * q, () => {
                            plate([0, -3, 28, -48, 67, -58, 91, -33, 68, -7, 25, 10], H);
                            plate([5, 1, 30, -43, 64, -52, 84, -33, 58, -8], N);
                            plate([0, 4, 69, -8, 82, 25, 37, 64, 18, 43], H);
                            plate([9, 9, 66, -3, 75, 22, 39, 55, 28, 34], K);
                            repeat(2, (i) => {
                                const x = 51 - i * 4,
                                    y = i ? 20 : -29;
                                around(x, y, i ? 0.41 : -0.35, () => {
                                    kite(0, 0, 23, 17, i ? N : K);
                                    oval(0, 0, 15, 11, plum[0], gold[4], 1.4);
                                    shell(2 * cos(z + i), 0, 10, 10, i ? lilac : glow, 2.65 * sin(z + i + side));
                                    let lift = 9 * (1 - Math.pow(max(0, cos(z * 1.08 + i * 0.4)), 17));
                                    curve([-16, 0, -8, -lift * 1.76, 7, -lift * 1.76, 16, 0], gold[4], 1.8);
                                    curve([-16, 0, -8, lift * 1.76, 7, lift * 1.76, 16, 0], K[3], 1.5);
                                });
                                repeat(4, (j) =>
                                    gem(
                                        27 + j * 13,
                                        y + (i ? 18 : -12) + j * 1.6,
                                        1.8 + 0.72 * sin(z * 2 + j + i),
                                        i ? lilac : glow,
                                    ),
                                );
                                repeat(3, (j) =>
                                    curve(
                                        [11, 0, 25 + j * 6, y * 0.8, 42 + j * 6, 1, 49 + j * 7, y * 0.26],
                                        gold[4] + 'af',
                                        0.87,
                                    ),
                                );
                            });
                        });
                        plate([0, 2, 22, -7, 16, 39, 0, 67], K);
                        repeat(4, (i) =>
                            plate([0, 5 + i * 10, 18 - i * 2, -2 + i * 10, 15 - i * 2, 11 + i * 10, 0, 18 + i * 10], H),
                        );
                        plate([4, -16, 23, -58, 22, -25, 10, -3], H);
                        gem(22, -52, 2.6, amber);
                    });
                    beetleFace(0, -9, 1.22, N);
                    kite(0, -36, 10, 31, K);
                    kite(0, -37, 6, 20, H);
                    gem(0, -38, 4, lilac);
                    break;
                }
            }
        if (action > 0 && action < 1) {
            const x = hive
                ? [0, spin * 7, 0, 0, 0, -20, 0, 0, 0, 0, 0, 0, 63, 0, 0, spin * 6, 0, 0][index]
                : [0, 0, 64, 0, 0, 0, 52, 0, 0, -56, 0, 0, 31, 0, 48 + 12 * spin - 17 * q, 0, 0, 0][index];
            const y = hive
                ? [15, 0, -22, -14, 0, 3, 0, 20, -21, 4, 14, 9, 24 * sin(6.36 + z * 0.58) - 10, 10, 17, -12, 18, 0][index]
                : [15, 0, -24, 16, 0, 0, -26, 1, 5, -16, 33, 0, -22, 16, 16 + 14 * beat + 10 * q, -6, 21, 0][index];
            const r = min(96 - abs(x), 73 - abs(y), 28 + 14 * onset);
            halo(
                x,
                y,
                r,
                hive ? (index % 3 ? glow : lilac) : index === 5 || index === 2 ? blue : amber,
                0.16 * onset + 0.48 * hit,
            );
            if (hit > 0.05) {
                g.globalAlpha *= hit;
                halo(x, y, r, light, 0.8, 1.8);
                halo(x, y, 9, light, 0.61, 9);
            }
        }
        g.restore();
    }
    return { names, draw };
})();

const source = (() => {
    const names = {
        5: [
            'Code Fragment',
            'Fatal Error',
            'Null Pointer',
            'Null Priest',
            'Entropy',
            'Silent Observer',
            'Glitch Shard',
            'Echo Phantom',
            'Paradox Loop',
            'Error Cluster',
            'Glitch Cascade',
            'Void Mender',
            'Klein Moth',
            'Memory Leak',
            'Vector Maw',
            'Boundary Seraph',
            'Recursion Engine',
            'The Last Equation',
        ],
        6: [
            'Margin Mite',
            'Quill Reaver',
            'Salt Lantern',
            'Lost Folio',
            'Vellum Saint',
            'Palimpsest',
            'Glass Cantor',
            'Witness Seal',
            'Gilt Scarab',
            'Obituary Bell',
            'Ink Eel',
            'Blind Index',
            'Brass Orrery',
            'Hollow Key',
            'Candle Keeper',
            'Mourning Press',
            'Scribe of Ash',
            'The Unreturned',
        ],
        0: [
            'Cell Lock',
            'Watch Drone',
            'Void Spawn',
            'Hive Drone',
            'Bolster Mech',
            'Swarmling',
            'Archive Wraith',
            'Glitch',
            'Spire Drone',
            'Echo Shard',
            'Echo',
            'Bot Unit',
            'Elite Drone',
            'Core Guard',
            'Tesseract Heart',
            'Tesseract Aegis',
            'Tesseract Hex',
            'Tesseract Mender',
            'Surveillance Drone',
            'Hive Fragment',
            'Glitch Cipher',
            'Wounded Hunter',
            'Corrupted Process',
            'Barrage Turret',
            'Plated Guard',
            'Protocol Officer',
            'Swarm Agitator',
            'Cell Captain',
            'Training Dummy',
        ],
    };

    const pi = Math.PI,
        tau = 2 * pi,
        { sin, cos } = Math;
    const dark = '#080819',
        ink = '#18152f',
        white = '#fffdf6';
    function draw(c, sector, i, t, action = -1) {
        c.save();
        const a = action < 0 ? 0 : Math.max(0, action < 0.65 ? action / 0.65 : (1 - action) / 0.35),
            p = a * a * a;
        const v = t * (1.54 + ((i * 19) % 7) * 0.077) + i * 2.3,
            b = sin(v),
            q = cos(v * 1.34),
            w = b * 5.5,
            osc = (phase = 0, rate = 1) => sin(v * rate + phase),
            pulse = 0.5 + 0.5 * osc(0, 2),
            ready = a * a * (3 - 2 * a),
            snap = action < 0 ? 0 : Math.max(0, 1 - Math.abs(action - 0.56) * 5),
            kick = action < 0 ? 0 : Math.max(0, 1 - Math.abs(action - 0.69) * 6),
            tension = ready - 1.3 * kick,
            gold = sector === 6 || (sector === 0 && i === 6);
        let hot = gold
            ? '#ffb646'
            : sector === 5
              ? ['#ff47ec', '#eb62ff', '#a47dff', '#ff5eb3'][i % 4]
              : [
                    '#ff3953',
                    '#ff364a',
                    '#af5dff',
                    '#b8ff3f',
                    '#ff7636',
                    '#fb45c5',
                    '#ffad4e',
                    '#ff38c7',
                    '#46ecff',
                    '#cf7dff',
                    '#ff73d6',
                    '#4ff0fc',
                    '#ff4d7a',
                    '#2ce8ff',
                    '#ff3355',
                    '#409aff',
                    '#d860ff',
                    '#59ffaa',
                    '#ff4c51',
                    '#beff4a',
                    '#c495ff',
                    '#ff6a43',
                    '#ff4bd3',
                    '#ff9554',
                    '#ff3d5c',
                    '#ff4068',
                    '#b9ff36',
                    '#ff4e45',
                    '#72eaff',
                ][i];
        let cool = gold
            ? '#87ebd9'
            : sector === 5
              ? ['#56faff', '#f8679a', '#ff4bf4', '#9a89ff'][i % 4]
              : [
                    '#ffab68',
                    '#ff9743',
                    '#f147fa',
                    '#45d6ca',
                    '#ffde77',
                    '#f7d5ff',
                    '#81f3ea',
                    '#56edfe',
                    '#ffffcc',
                    '#5ad4ff',
                ][i] || '#fff1a4';
        const kind =
            sector === 0
                ? [0, 0, 2, 4, 3, 4, 6, 5, 5, 5, 1, 1, 1, 1, 5, 5, 5, 5, 0, 4, 5, 1, 5, 3, 1, 1, 4, 0, 0][i]
                : sector;
        if (sector === 0)
            cool = [
                '#ffb966',
                '#ffe483',
                '#49fbff',
                '#70ffd8',
                '#ffd96d',
                '#5affbe',
                '#81f3ea',
                '#56edfe',
                '#e28eff',
                '#61f3ff',
                '#5afaff',
                '#ffca69',
                '#8ffcff',
                '#ffcd75',
                '#ffb07c',
                '#89feff',
                '#ef95ff',
                '#8dfbff',
                '#ffcf55',
                '#7bfbff',
                '#6befff',
                '#f6865f',
                '#54f2ff',
                '#ffe66f',
                '#6feeff',
                '#63ebff',
                '#59f4cc',
                '#ffb655',
                '#ffd96e',
            ][i];
        if (sector === 6) {
            cool = [
                '#39ffff',
                '#83ffef',
                '#9dfbeb',
                '#5effbb',
                '#ff89b3',
                '#7bfbff',
                '#41faff',
                '#ff8d4a',
                '#57ffc5',
                '#ee68a5',
                '#8c86ff',
                '#94edcb',
                '#fff794',
                '#41ffde',
                '#ffd775',
                '#ff6866',
                '#5fffd6',
                '#ff624e',
            ][i];
            if ([4, 7, 9, 15, 17].includes(i)) hot = '#ff6454';
        }
        if (sector === 0 && i === 5) hot = '#7ceeba';
        const light = gold ? '#fff1c5' : '#f1f3ff',
            mid = ['#b191a8', '#7086b0', '#a08bdc', '#d79a67', '#83c8b2', '#998ed8', '#e9b669'][kind],
            shade = ['#7c3f5e', '#3f527e', '#534184', '#8a4a32', '#336558', '#514183', '#8b503c'][kind],
            black = gold ? '#101627' : '#0c1023',
            deep = gold ? '#352133' : '#191d3c';
        const wrap = (x, y, r, k, fn, sy = k) => {
            c.save();
            c.translate(x, y);
            c.rotate(r);
            c.scale(k, sy);
            fn();
            c.restore();
        };
        const pair = (fn) => {
            fn(1);
            wrap(0, 0, 0, -1, () => fn(-1), 1);
        };
        const loop = (n, fn) => {
            for (let j = 0; j < n; j++) fn(j);
        };
        const radial = (n, r, fn) => loop(n, (j) => wrap(0, 0, r + (tau * j) / n, 1, () => fn(j)));
        const grad = (x0, y0, x1, y1, ...stops) => {
            const g = c.createLinearGradient(x0, y0, x1, y1);
            stops.forEach((color, j) => g.addColorStop(j / (stops.length - 1), color));
            return g;
        };
        const shine = (x, y, r, color = hot, alpha = 0.45) => {
            const g = c.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, color);
            g.addColorStop(1, color + '00');
            c.save();
            c.globalAlpha *= alpha;
            c.fillStyle = g;
            c.fillRect(x - r, y - r, 2 * r, 2 * r);
            c.restore();
        };
        const paint = (f, s, l) => {
            if (f) {
                c.fillStyle = f;
                c.fill();
            }
            if (s) {
                c.strokeStyle = s;
                c.lineWidth = l;
                c.stroke();
            }
        };
        const poly = (pts, f, s, l = 1) => {
            c.beginPath();
            c.moveTo(pts[0], pts[1]);
            for (let j = 2; j < pts.length; j += 2) c.lineTo(pts[j], pts[j + 1]);
            if (f) c.closePath();
            paint(f, s, l);
        };
        const line = (pts, s = hot, l = 1) => poly(pts, null, s, l);
        const oval = (x, y, r, h, f, s, l = 1, start = 0, end = tau) => {
            c.beginPath();
            c.ellipse(x, y, r, h, 0, start, end);
            paint(f, s, l);
        };
        const disk = (x, y, r, f, s, l) => oval(x, y, r, r, f, s, l);
        const ring = (x, y, r, s = hot, l = 1, start = 0, end = tau) => oval(x, y, r, r, null, s, l, start, end);
        const star = (x, y, r, color = light) => {
            shine(x, y, r * 1.6, color, 0.32);
            poly(
                [
                    x - r,
                    y,
                    x - 1,
                    y - 1,
                    x,
                    y - r * 1.5,
                    x + 1,
                    y - 1,
                    x + r,
                    y,
                    x + 1,
                    y + 1,
                    x,
                    y + r * 1.5,
                    x - 1,
                    y + 1,
                ],
                color,
            );
        };
        const ngon = (x, y, r, n, f, s, l = 1, ang = -pi * 0.5, h = r) => {
            let pts = [];
            loop(n, (j) => pts.push(x + r * cos(ang + (tau * j) / n), y + h * sin(ang + (tau * j) / n)));
            poly(pts, f, s, l);
        };

        const shape = (P, C, O, L = 1) => {
            c.beginPath();
            c.moveTo(P[0], P[1]);
            for (let j = 2; j < P.length; j += 6) c.bezierCurveTo(...P.slice(j, j + 6));
            if (C) c.closePath();
            paint(C, O, L);
        };
        const bevel = (pts, r = 2.2) => {
            c.beginPath();
            c.moveTo((pts[0] + pts.at(-2)) * 0.5, (pts[1] + pts.at(-1)) * 0.5);
            for (let n = 0; n < pts.length; n += 2)
                c.arcTo(pts[n], pts[n + 1], pts[(n + 2) % pts.length], pts[(n + 3) % pts.length], r);
            c.closePath();
        };
        const hull = (pts, bright = 0, edge = mid) => {
            let y0 = Infinity,
                y1 = -Infinity;
            for (let j = 1; j < pts.length; j += 2) {
                y0 = Math.min(pts[j], y0);
                y1 = Math.max(pts[j], y1);
            }
            let d = y1 - y0;
            if (d < 14) {
                poly(pts, bright === 2 ? mid : bright ? shade : deep, edge, 0.9);
                line(pts.slice(0, 4), light, 1);
                return;
            }
            bevel(pts, Math.min(2.5, 0.047 * d));
            paint(
                bright === 2
                    ? grad(-7, y0, 6, y1, light, mid, shade, mid, deep)
                    : bright === 1
                      ? grad(-12, y0, 6, y1, mid, shade, black, deep, shade)
                      : grad(-15, y0, 12, y1, shade, deep, dark, black, shade),
                dark,
                2.2,
            );
            paint(null, edge, 0.88);
            if (d > 36) {
                c.save();
                c.clip();
                let yy = y0 - 14 + (d + 28) * ((0.18 * t + i * 0.17 + 0.3) % 1);
                let fill = grad(0, yy - 10, 0, yy + 13, white + '00', white + '26', white + '00');
                c.fillStyle = fill;
                c.fillRect(-110, yy - 10, 220, 23);
                c.restore();
            }
            line(pts.slice(0, 4), bright ? light : mid, 1.28);
        };
        const joint = (x, y, r = 4, col = hot, angle = v) =>
            wrap(x, y, angle, 1, () => {
                disk(0, 0, r, grad(0, -r, 0, r, mid, deep, dark), dark, 1);
                ring(0, 0, r, light, 0.86, 0, 2.8);
                ring(0, 0, r, col, 1.15, 3.2, 6.1);
                disk(0, 0, r * 0.45, col);
                line([-0.3 * r, 0, 0.3 * r, 0], white, 0.8);
            });
        const thread = (P, col = hot, tick = t) => {
            shape(P, null, black, 4);
            shape(P, null, col + 'af', 2.2);
            shape(P, null, light, 0.61);
            let s = ((tick % 1) + 1) % 1,
                d = 1 - s,
                at = (j) => P[j] * d * d * d + 3 * P[j + 2] * d * d * s + 3 * P[j + 4] * s * s * d + P[j + 6] * s * s * s;
            disk(at(0), at(1), 1.78, white, col);
        };
        const sliver = (x, y, r, k, col = hot) =>
            wrap(x, y, r, k, () => {
                shape(
                    [0, -24, 8, -12, 7, 4, 0, 21, -6, 11, -9, 0, 0, -24],
                    grad(-6, 0, 6, 0, col, shade, dark, mid, col),
                    col,
                    0.87,
                );
                line([0, -21, 0, 16], white, 0.93);
            });
        const emit = (x, y, r, col = hot, alpha = 0.65) => {
            c.save();
            c.globalCompositeOperation = 'lighter';
            shine(x, y, r, col, alpha);
            oval(x, y, r * 0.53, 0.79, col + '98');
            disk(x, y, 1 + r * 0.054, white);
            c.restore();
        };
        const slit = (x, y, L, count, angle = 0, col = hot) =>
            wrap(x, y, angle, 1, () =>
                loop(count, (j) => {
                    line([0, j * 4, L, j * 4], dark, 3.2);
                    line([1, j * 4, L - 1, j * 4], osc(1.61 * j, 2.41) > 0.44 ? white : col, 1.64);
                }),
            );
        const pupil = (x, y, w, h, angle = 0, col = hot) =>
            wrap(x, y, angle, 1, () => {
                let n = h * (0.87 + 0.12 * b - 0.66 * Math.pow(0.5 + 0.5 * osc(0.84, 1.3), 13));
                shape(
                    [-w, 0, -w * 0.48, -n * 1.41, w * 0.4, -n * 1.29, w, 0, w * 0.3, n * 1.27, -w * 0.49, n * 1.29, -w, 0],
                    grad(0, -n, 0, n, col, white, col),
                    black,
                    1.5,
                );
                oval(0.18 * w * q, 0, 0.15 * w, n * 0.88, dark, col, 0.9);
                shine(0, 0, w * 1.5, col, 0.27);
            });
        const feather = (x, y, L, r, col = hot) =>
            wrap(x, y, r, L / 60, () => {
                shape(
                    [0, 0, 11, -7, 32, -19, 60, -10, 41, 4, 26, 10, 0, 0],
                    grad(0, -11, 0, 6, light, mid, shade, dark),
                    mid,
                    1.06,
                );
                shape([7, -1, 19, -1, 43, -4, 56, -10], null, col, 2.3);
                line([26, -5, 35, -13], shade, 0.97);
                line([15, -4, 23, -10], shade, 0.97);
                disk(16, -2, 1.5, white);
            });
        const gem = (x, y, r, h, col = hot, rot = 0) =>
            wrap(x, y, rot, 1, () => {
                poly([0, -h, r, 0, 0, h, -r, 0], grad(-r, -h, r, h, light, col, shade, black), col, 1.2);
                poly([0, -h, -r, 0, 0, -h * 0.21], grad(-r, -h, r, 0, light, mid));
                poly([0, -h * 0.21, r, 0, 0, h], grad(0, -h * 0.21, 0, h, light, col, deep));
                poly([0, -h, 0, -h * 0.21, r, 0], grad(0, -h, 0, 0, white, col));
                poly([0, -h * 0.21, -r, 0, 0, h], shade);
                line([0, h, 0, -h * 0.21, r, 0], light, 0.7);
                if (h > 14) {
                    let a = 0.45 + 0.36 * osc(x + y * 0.02, 1.7);
                    line([-r * a, h * (a - 1), 0, h * (a - 0.81), r * a, h * (a - 1)], light + 'bc', 0.95);
                    disk(0, h * (a - 0.81), 1.2, white);
                }
            });
        const eye = (x, y, r, col = hot, pupil = 0) =>
            wrap(x, y, 0, 1, () => {
                disk(0, 0, r, grad(-r * 0.3, -r, r * 0.3, r, light, mid, shade, dark, mid), dark, 1.4);
                disk(0, 0, r * 0.85, dark, col, 1.05);
                shine(0, 0, r * 2.18, col, 0.18);
                let rot = v * 0.38 + ready * 0.84;
                loop(5, (j) => {
                    let h = rot + (j * tau) / 5;
                    ring(0, 0, r * 0.71, j === 2 ? light : col, 1.45, h, h + 0.86);
                    ring(0, 0, r * 0.93, light, 0.72, -h, -h + 0.34);
                });
                const rr = r * (0.46 + 0.075 * b + 0.12 * ready);
                shine(0, 0, r * 1.5, col, 0.38);
                wrap(q * r * 0.18, b * r * 0.071, 0, 1, () => {
                    disk(0, 0, rr, grad(-rr, -rr, rr, rr, light, col, col, shade), col, 0.66);
                    if (pupil) oval(0, 0, rr * (0.23 + 0.08 * pulse), rr * 0.83, black, light, 0.7);
                    else disk(0, 0, rr * 0.57, white);
                    disk(-rr * 0.43, -rr * 0.52, r * 0.096, white);
                });
                if (r > 11) {
                    let blink = Math.pow(0.5 + 0.5 * sin(t * 2.41 + i), 28) * 0.95,
                        open = r * (0.83 - 0.73 * blink);
                    loop(2, () => {
                        const lid = [
                            -r * 0.82,
                            0,
                            -r * 0.4,
                            -open * 1.09,
                            r * 0.4,
                            -open * 1.09,
                            r * 0.82,
                            0,
                            r * 0.7,
                            -r * 1.1,
                            -r * 0.64,
                            -r * 1.12,
                            -r * 0.82,
                            0,
                        ];
                        shape(lid, black + 'bd', mid, 0.63);
                        shape(lid.slice(0, 8), null, col, 1.13);
                        c.scale(1, -1);
                    });
                }
            });
        const arc = (x, y, r, l, col = hot, spin = 0.3) =>
            wrap(x, y, spin, 1, () => {
                ring(0, 0, r, black, l + 2);
                ring(0, 0, r, shade, l);
                ring(0, 0, r + l / 2, mid, 0.9);
                loop(3, (j) => {
                    let u = (j * tau) / 3;
                    ring(0, 0, r, col, l, u, u + 1.6);
                    ring(0, 0, r + l * 0.3, light, 1, u, u + 0.7);
                });
            });
        const wing = (x, y, r, len, width, col = hot) =>
            wrap(x, y, r, 1, () => {
                hull([0, 0, len, -width * 0.9, len * 0.72, width * 0.26, len * 0.23, width, 0, width * 0.72], 1);
                poly(
                    [0, 0, len, -width * 0.9, len * 0.55, 0, len * 0.16, width * 0.29],
                    grad(0, 0, len, 0, shade, mid, light),
                );
                line([len * 0.12, width * 0.55, len * 0.63, width * 0.08, len * 0.88, -width * 0.55], col, 2);
                let d = 0.17 + 0.61 * (0.5 + 0.5 * osc(0.13 * len, 1.46));
                shape(
                    [1, 0, 0.21 * len, -width * 0.18, 0.73 * len, -width * 0.73, len * 0.92, -width * 0.83],
                    null,
                    shade,
                    0.8,
                );
                line([len * d, -width * d * 0.83, len * (d + 0.135), -width * (d + 0.135) * 0.83], white, 1.6);
                shine(len * d, -width * d * 0.83, 10, col, 0.42);
                joint(len * 0.13, width * 0.16, Math.max(2, width * 0.21), col);
                loop(3, (j) =>
                    line(
                        [
                            len * (0.27 + 0.09 * j),
                            width * (0.33 - 0.08 * j),
                            len * (0.24 + 0.09 * j),
                            width * (0.57 - 0.08 * j),
                        ],
                        light,
                        1.3,
                    ),
                );
            });
        const fangs = (y, k = 1) =>
            pair(() =>
                wrap(1.5 + b, y, -0.2 - 0.19 * q - 0.34 * tension, k, () => {
                    hull([3, 0, 18, -3, 15, 17, 3, 32, 8, 14], 2);
                    line([5, 29, 10, 12], hot, 1.5);
                }),
            );
        const hood = (x, y, k = 1) =>
            wrap(x, y, 0, k, () => {
                hull([0, -38, 22, -19, 30, 22, 0, 32, -30, 22, -22, -19], 1);
                poly([0, -22, 18, -9, 25, 18, 0, 33, -25, 18, -18, -9], dark, hot);
                pair(() => {
                    hull([0, -38, 19, -21, 29, 20, 14, -10, 0, -22], 2);
                    poly([0, 26, 6, 16, 15, 5, 11, 23, 0, 33], shade, mid);
                });
                let cx = 4 * q,
                    cy = 2 * b;
                oval(cx, cy, 6, 9 + 1.7 * b, hot);
                shine(cx, cy, 18);
                star(cx, cy - 2, 4);
                pair(() => {
                    shape([1, -33, 11, -26, 15, -25, 20, -12], null, light, 1);
                    line([10, 8, 17, 4, 12, 13], cool, 1.5);
                    disk(17, 4, 1, white);
                });
            });
        const teeth = (r, n, rot, col = hot) =>
            radial(n, rot, (j) => {
                line([0, -r, 0, -r - (j % 3 ? 3 : 6)], j % 3 ? mid : col, j % 3 ? 1 : 2);
            });
        const gear = (x, y, r, rot) =>
            wrap(x, y, rot, r / 35, () => {
                radial(12, 0, () => hull([-5, -27, -5, -36, 5, -36, 5, -27], 2));
                disk(0, 0, 30, black, mid, 3);
                radial(6, 0, () => hull([-3, -7, -5, -27, 5, -27, 3, -7], 1));
                ring(0, 0, 26, hot, 1);
                disk(0, 0, 13, dark, mid, 2);
                ring(0, 0, 8, cool, 2);
            });
        const inkdrop = (x, y, k, col = hot) =>
            wrap(x, y, 0, k, () => {
                poly([0, -12, 5, 1, 4, 5, 0, 8, -4, 5, -5, 1], col, light, 0.65);
                line([-2, -1, -2, 3], light, 1.5);
            });
        const strut = (pts, d = 8, col = hot) => {
            line(pts, dark, d + 3);
            line(pts, shade, d);
            line(pts, col, 1.5);
            for (let j = 2; j < pts.length - 2; j += 2) {
                joint(pts[j], pts[j + 1], d * 0.78, col);
            }
        };
        const fold = (x, y, k = 1) =>
            wrap(x, y, 0, k, () => {
                pair(() => {
                    hull([0, -16, 17, -24, 44, -26, 48, 15, 18, 19, 0, 25], 1);
                    poly(
                        [0, -20, 17, -28, 42, -30, 43, 11, 17, 13, 0, 21],
                        grad(0, 0, 43, 0, shade, light, mid, light),
                        mid,
                    );
                    loop(6, (j) => line([6, j * 5 - 17, 17, j * 5 - 21, 34 - (j % 3) * 4, j * 5 - 22], shade, 0.8));
                    line([1, 22, 19, 16, 44, 14], hot, 1.5);
                });
                let turn = cos(v * 1.24) + 0.15 * ready;
                if (Math.abs(turn) > 0.025)
                    wrap(
                        0,
                        0,
                        0,
                        turn,
                        () => {
                            shape(
                                [0, -20, 15, -31, 30, -28, 40, -34, 42, -20, 39, -1, 44, 10, 25, 9, 18, 9, 0, 21],
                                grad(0, 0, 41, 0, shade, mid, light),
                                light,
                                0.72,
                            );
                            loop(5, (j) =>
                                line([6, j * 5 - 18, 18, j * 5 - 21, 34 - (j % 2) * 6, j * 5 - 24], shade, 0.72),
                            );
                        },
                        1,
                    );
                gem(0, 3, 4, 20, cool);
            });
        c.lineJoin = 'round';
        c.lineCap = 'round';
        c.translate(0, 1.5 * b - 3 * tension + 3 * kick);
        const size =
            sector === 0 && i === 26
                ? 0.89
                : sector === 5 && i >= 15 && i <= 16
                  ? 0.885
                  : sector === 6 && i === 15
                    ? 0.918
                    : sector === 0 && i === 23
                      ? 0.84
                      : sector === 5 && (i === 1 || i === 9)
                        ? 0.87
                        : 0.95;
        c.scale(size, size);
        c.scale(1 + 0.017 * ready - 0.024 * kick, 1 - 0.025 * ready + 0.035 * kick);
        const flash = action < 0 ? 0 : Math.max(0, 1 - Math.abs(action - 0.65) * 4);
        const beat = 0.42 + 0.19 * b;
        if (!gold && sector !== 5) {
            shine(0, -15, 68, hot, 0.17);
            shine(0, 18, 52, cool, 0.1);
        }
        if (gold || sector === 5) {
            shine(0, 0, 72, hot, 0.13 + 0.06 * q);
            shine(0, -8, 38, cool, 0.1 + beat * 0.13);
        }
        if (a > 0.01) {
            shine(0, 0, 74, hot, 0.55 * a);
            radial(6, t * 0.41, () => {
                let d = 71 - 19 * a;
                line([0, -d, 0, -d + a * 14], hot, 2);
                star(0, -d + 9 * a, a * 3);
            });
        }
        if (sector === 5) {
            pair((s) =>
                loop(6, (j) => {
                    let k = j * 127 + i * 39 + s,
                        d = (v * 0.19 + j / 6) % 1;
                    let x = 45 + 33 * (0.5 + 0.5 * cos(k)),
                        y = 60 - d * 120;
                    c.save();
                    c.globalAlpha *= sin(pi * d) * 0.75;
                    line([x, y, x + 5 + sin(k) * 5, y], j % 2 ? hot : cool, j % 3 === 1 ? 3 : 1);
                    if (j % 3 === 1) line([x - 6, y + 3, x - 3, y + 3], light);
                    c.restore();
                }),
            );
            switch (i) {
                case 0:
                    wrap(0, -2, -0.12 + q * 0.13, 1, () => {
                        ring(0, 0, 43, hot, 0.8);
                        teeth(43, 12, t * 0.28);
                        pair(() => {
                            wrap(6 + w + snap * 7, 2 * q, 0.08 * osc(1) - 0.14 * tension, 1, () => {
                                hull(
                                    [
                                        24, -48, 47, -53, 34, -30, 40, -19, 59, -12, 74, 0, 44, 20, 34, 41, 17, 48, 19, 30,
                                        30, 10, 45, 0, 22, -17, 17, -24,
                                    ],
                                    1,
                                );
                                poly(
                                    [24, -48, 47, -53, 34, -30, 22, -17, 17, -24],
                                    grad(18, -21, 45, -48, shade, mid, light),
                                );
                                slit(23, -37, 16, 3, -0.39, cool);
                                joint(28, -24, 5);
                                thread([22, -24, 10, 0, 14, 10, 25, 23], hot, t * 0.81);
                                line([20, -26, 27, -18, 50, 0, 30, 12, 18, 46], hot, 3);
                                hull([55, -12, 76, 0, 46, 17, 61, 0], 2);
                                joint(60, 0, 4, cool);
                                sliver(29, 27 + 5 * osc(0.5), 0.4, 0.58, cool);
                            });
                        });
                        wrap(0, 0, t * 0.5, 1, () => {
                            ngon(0, 0, 27, 4, black, cool, 2);
                            ngon(0, 0, 20, 4, null, hot, 2);
                        });
                        gem(0, 0, 11, 26);
                        star(0, -4, 6);
                        pair((s) => {
                            let y = 48 + 6 * osc(s);
                            thread([1, 17, 3, 30, 15, 31, 18, y], hot, t * 1.13);
                            gem(18, y, 5, 10, cool, -0.44);
                        });
                        emit(0, -4, 17);
                    });
                    break;
                case 1:
                    pair(() => {
                        let r = 42 - w + 8 * snap;
                        thread([16, -9, 8, -62, 16, -73, r, -41], hot, t * 0.72);
                        gem(r, -41, 6, 17, cool, -0.39);
                    });
                    ngon(0, -6, 67, 3, deep, hot, 1);
                    ngon(0, -6, 61, 3, null, shade, 2);
                    pair(() =>
                        wrap(26 + q * 4, -9 - 11 * ready + 16 * kick, 0.21 + q * 0.113 - 0.24 * ready, 1, () => {
                            hull([-9, -34, 3, -43, 21, -32, 27, 3, 17, 13, 14, 63, -2, 74, -1, 14, -9, 5], 1);
                            hull([3, -43, 21, -32, 27, 3, 19, -3, 14, -24], 2);
                            line([0, -29, 0, 4, 8, 12, 8, 60], hot, 3);
                            line([13, 9, 13, 55], light, 1.5);
                            loop(4, (j) => line([7, j * 6 - 22, 16, j * 6 - 18], cool, 2));
                            wing(24, -8, -0.32 + 0.22 * b - 0.22 * tension, 35, 13);
                            joint(24, -8, 5, cool);
                            wrap(8, 33 + 8 * b - 10 * tension, 0, 1, () => {
                                hull([-9, -8, 10, -6, 9, 7, -8, 9], 1);
                                line([-7, 4, 7, 2], hot, 2.3);
                            });
                            star(8, 65, 4 + snap * 7);
                        }),
                    );
                    hull([0, -43, 24, -20, 16, 11, 0, 33, -16, 11, -24, -20], 0);
                    pair(() => {
                        line([0, 1, 13, -15, 0, 1, 13, 14], hot, 4);
                        slit(4, -23, 9, 2, 0.23, cool);
                        emit(13, 14, 11, hot);
                    });
                    joint(0, 23, 4, cool);
                    emit(0, 0, 21);
                    shine(0, 0, 30);
                    star(0, 0, 7);
                    break;
                case 2:
                    wrap(0, 0, -0.52 + b * 0.13 + p * 0.4, 1, () => {
                        arc(0, -4, 42, 5, cool, -t * 0.77);
                        teeth(46, 30, t * 0.54);
                        hull([0, -76, 41, 22, 11, 6, 11, 59, -11, 65, -11, 6, -41, 24], 1);
                        poly([0, -76, -41, 24, -14, -3], light);
                        poly([0, -76, 41, 22, 12, -3], mid);
                        poly([0, -57, 17, 0, 0, -9, -17, 0], black, hot, 2);
                        gem(0, -21, 6, 18);
                        emit(0, -21, 14, cool);
                        slit(-5, 33, 10, 4, 0, cool);
                        pair(() => {
                            slit(19, -7, 11, 3, 0.24, cool);
                            joint(25, 7, 4, cool);
                        });
                        line([-4, 1, -4, 58], hot, 2);
                        line([6, 2, 6, 53], cool, 2);
                        pair((s) => {
                            let x = 52 + w,
                                y = 14 * osc(s * 2) + 12 * kick;
                            thread([14, 15, 21, 26, 37, 26, x, y], cool, 0.85 * t + s * 0.33);
                            gem(x, y, 7, 19, cool, 0.24 + 0.25 * b);
                        });
                    });
                    break;
                case 3:
                    arc(0, -23, 43, 3, cool, t * 0.5);
                    teeth(43, 30, -t * 0.22);
                    pair(() => {
                        wing(7, -21, 0.92 + 0.22 * b - 0.46 * tension, 80, 22);
                        wing(24, -15, 1.4 + 0.21 * q - 0.36 * tension, 64, 19);
                        hull([0, -10, 18, 3, 24, 54, 0, 72], 1);
                        line([4, 7, 12, 35, 4, 59], hot, 1.5);
                    });
                    pair(() => {
                        wrap(15, -36, 0.27 + 0.18 * b - 0.64 * tension, 1, () => {
                            hull([-6, 2, 3, -32, 9, -21, 9, 6, 0, 14], 2);
                            line([0, 0, 4, -26], hot, 1.5);
                        });
                    });
                    hood(0, -18, 1.04);
                    pair(() => {
                        hull([0, -26, 18, -16, 13, 0, 0, 14], 1);
                        pupil(9, -14, 7, 4, -0.35, hot);
                        line([0, 1, 9, -3, 12, -8], cool, 2);
                        slit(5, 12, 11, 4, 0.2, cool);
                    });
                    gem(0, 31, 6, 27);
                    emit(0, 30, 15);
                    wrap(-57 + q * 6, -6 + 9 * osc(1), 0.38 * b, 1, () => {
                        arc(0, 0, 20, 2, hot, t * 0.72);
                        radial(3, t * 0.47, () => gem(0, -19, 4, 10, cool));
                        sliver(0, 0, 0, 0.73);
                    });
                    wrap(54 + q * 6, w + 15 * kick - 5 * ready, 0.24 * b - 0.4 * tension, 1, () => {
                        line([0, -42, 0, 65], mid, 5);
                        line([1, -42, 1, 65], light);
                        gem(0, -39, 14, 26);
                        gem(0, -40, 5, 15, cool);
                        star(0, -45, 4);
                    });
                    break;
                case 4:
                    radial(5, t * 0.6 + 0.52 * ready, (j) =>
                        wrap(0, 6 * osc(j) - snap * 8, 0.24 * q + 0.31 * tension, 1, () => {
                            hull([0, -25, 3, -45, 26, -61, 20, -42, 41, -35, 19, -31, 9, -12], 1);
                            poly([3, -45, 26, -61, 9, -40], light);
                            line([0, -25, 7, -41, 21, -52], j % 2 ? cool : hot, 2);
                            gem(38, -45, 4, 10, cool, 0.85);
                            hull([3, -42, 25, -60, 32, -27, 19, -31, 11, -24], 1);
                            joint(19, -41, 5, cool);
                            slit(22, -37, 11, 2, -0.3);
                            thread([20, -42, 31, -39, 30, -31, 38, -45], cool, t * 0.88 + j * 0.26);
                        }),
                    );
                    arc(0, 0, 33, 3, cool, -t);
                    disk(0, 0, 23, dark, hot, 1.5);
                    shine(0, 0, 34);
                    radial(3, -t * 1.2, () => {
                        ring(0, 5, 17, hot, 3, 0, 1.85);
                        gem(13, 10, 4, 9, cool, 1.8);
                    });
                    emit(0, 0, 22, cool);
                    star(0, 0, 6 + p * 7);
                    break;
                case 5:
                    pair(() =>
                        loop(3, (j) => {
                            let e = sin(v + j) * 9,
                                d = 6 * osc(j + 0.8) + 12 * tension;
                            strut(
                                [
                                    20,
                                    0,
                                    44 + 8 * j - d,
                                    -52 + j * 27 + e,
                                    83 - j * 11 - d,
                                    -17 + j * 32 - e,
                                    79 - j * 15 - d,
                                    -3 + j * 33 - e,
                                ],
                                7,
                                j === 1 ? cool : mid,
                            );
                            joint(44 + 8 * j - d, -52 + j * 27 + e, 6, j === 1 ? cool : hot);
                            gem(79 - j * 15 - d, 4 + j * 30 - e, 4.5, 12, j === 1 ? hot : cool, 0.29);
                        }),
                    );
                    pair(() => {
                        hull([0, -30, 27, -21, 53, 5, 17, 30, 0, 31], 1);
                        hull([0, -30, 27, -21, 53, 5, 18, -13], 2);
                        line([46, 7, 15, 23, 0, 26], hot, 2);
                        wing(33, -1, 0.49 + b * 0.32, 36, 7, cool);
                    });
                    eye(0, 0, 29, cool, 1);
                    arc(0, 0, 33, 3, hot, t);
                    gem(0, -43 - w, 5, 14);
                    break;
                case 6:
                    pair((s) => {
                        gem(42 + b * 7 + 7 * ready, 13 * s + 10 * q, 15, 41, cool, 0.37 + 0.31 * osc(s));
                        gem(64 + q * 5, -16 * s - w * 2, 5, 17, hot, 0.54 - 0.35 * b);
                        thread([19, 29 * s, 40, 42 * s, 51, 4 * s, 64 + q * 5, -16 * s - w * 2], hot, t * 0.56);
                        gem(43 + b * 7 + 7 * ready, 13 * s + 10 * q, 7, 22, hot, 0.37 + 0.31 * osc(s));
                    });
                    wrap(0, 1, 0.24 + b * 0.09, 1, () => {
                        gem(0, 0, 34, 72);
                        poly([0, -70, 35, 1, -19, -25], grad(0, -60, 0, 0, light, mid, shade), light);
                        line([-26, -15, 4, -9, 17, -23, 31, -9], cool, 2);
                        line([-24, 14, -3, 19, 4, 28, 19, 25], hot, 3);
                        line([-20, 0, -9, -19, 20, -17, 11, 6, -3, 17, -20, 0], shade, 3);
                        pupil(1, -3, 21, 11, -0.29, cool);
                        emit(6, -6, 13, cool);
                        gem(1, 31, 7, 18, cool);
                        gem(0, -38, 5, 17);
                    });
                    break;
                case 7:
                    {
                        // A single spectral head, followed by a tattered, drifting tail. The
                        // spring in the hands runs a quarter cycle ahead of the shroud.
                        const ghost = '#75ffe8',
                            frost = '#99c1ff',
                            plum = '#9156ff',
                            violet = '#ba96ff';
                        const shift = 10 * b + 4 * tension,
                            headX = 5 + shift,
                            headY = -24 + 5 * osc(0.2) + 6 * kick;
                        const tailX = -56 + 12 * q + 7 * tension,
                            tailY = 55 - 8 * osc(0.6);
                        shine(2, 8, 60, plum, 0.22);
                        for (let j = 0; j < 3; j++) {
                            const U = tailX + 6 * j + 4 * osc(0.32 * j),
                                V = tailY + 5 * j;
                            let a = 15 + j * 13 + 9 * osc(0.5 * j),
                                b = 25 + j * 5;
                            const C = j === 2 ? ghost : j === 1 ? plum : frost;
                            shape(
                                [
                                    headX - 10,
                                    headY + 20,
                                    42 + j * 5,
                                    12,
                                    32,
                                    54 + j * 7,
                                    -20,
                                    48 + j * 6,
                                    -32,
                                    46 + j * 6,
                                    U + 6,
                                    31 + j * 8,
                                    U - 9,
                                    V,
                                    -66 + 5 * j,
                                    28,
                                    -29,
                                    29,
                                    -16,
                                    35 + 3 * j,
                                    a,
                                    41,
                                    a - 11,
                                    12,
                                    headX - 10,
                                    headY + 20,
                                ],
                                grad(0, -6, -36, 65, C + 'cf', plum + '79', C + '11'),
                                C + 'c0',
                                1.1,
                            );
                            thread([headX - 1, headY + 22, a + 14, b, 15, 70 + j * 4, U, V - 6], C, t * 0.33 + j * 0.25);
                        }
                        // Clawed hands hover slightly ahead of the drapery.
                        pair((side) => {
                            let up = osc(side * 1.13),
                                clawX = 59 + 6 * up - 19 * tension,
                                clawY = 5 + 12 * osc(0.4 * side) + 18 * kick;
                            shape(
                                [
                                    side * headX,
                                    -18,
                                    41,
                                    -29 + up * 13,
                                    49,
                                    -10,
                                    clawX,
                                    clawY,
                                    50,
                                    -3,
                                    46,
                                    -13,
                                    26,
                                    -3,
                                    10,
                                    3,
                                    -7,
                                    -1,
                                    side * headX,
                                    -18,
                                ],
                                grad(13, -15, clawX, clawY, frost, plum + 'd0', ghost + '55'),
                                frost,
                                0.8,
                            );

                            shape(
                                [
                                    side * headX,
                                    -21,
                                    30,
                                    -25,
                                    37,
                                    -13,
                                    clawX - 2,
                                    clawY,
                                    38,
                                    clawY - 9,
                                    30,
                                    -11,
                                    25,
                                    5,
                                    15,
                                    5,
                                    side * headX,
                                    -21,
                                    side * headX,
                                    -21,
                                ],
                                grad(10, -20, clawX, clawY, plum, frost + 'ac', ghost + '68'),
                                frost,
                                0.7,
                            );
                            let threadSpot = side * headX + 15;
                            thread(
                                [threadSpot, -15, 45, -42 + up * 13, 54, 5, clawX, clawY],
                                ghost,
                                0.65 * t - 0.31 * side,
                            );
                            shape(
                                [
                                    15,
                                    -13,
                                    24,
                                    -27,
                                    42,
                                    -5,
                                    clawX,
                                    clawY,
                                    41,
                                    -5,
                                    35,
                                    6 + 7 * up,
                                    32,
                                    14 + 10 * up,
                                    31,
                                    7 + 2 * up,
                                    24,
                                    -13,
                                    15,
                                    -13,
                                ],
                                grad(22, -11, 47, 12, plum, ghost + '55', ghost + '11'),
                                frost + 'ae',
                                0.81,
                            );
                            wrap(clawX, clawY, 0.29 * up + 0.19 * side - 0.6 * tension, 1, () => {
                                hull([-9, -3, 1, -8, 11, 1, 9, 12, -8, 8], 1, ghost);
                                gem(0, 3, 4, 9, ghost, 0.53);
                                emit(0, 4, 11, ghost);
                                loop(3, (j) =>
                                    wrap(-6 + j * 7, 8, 0.4 - j * 0.48 + 0.16 * osc(0.41 * j) - 0.3 * tension, 1, () => {
                                        let L = 20 - j * 3 + 6 * osc(0.32 * j + side);
                                        shape(
                                            [0, 0, 4, 9, 1, L, -6, L + 6, 0, L, -3, 8, -4, 2],
                                            grad(0, 0, -1, L, white, ghost, plum),
                                            ghost,
                                            0.65,
                                        );
                                    }),
                                );
                            });
                            loop(5, (j) => {
                                let u = (t * 0.3 + 0.166 * j + 0.32 * (1 + side)) % 1,
                                    x = 53 + 12 * osc(j * 1.76) + u * 15,
                                    y = 33 - u * 83;
                                c.save();
                                c.globalAlpha *= sin(u * pi);
                                line([x, y, x - 4, y], j % 2 ? ghost : plum, j % 2 ? 2 : 3);
                                c.restore();
                            });
                        });
                        wrap(headX, headY, 0.15 * b + 0.23 * tension, 1, () => {
                            let dx = -18 - 14 * osc(0.86) + 10 * tension,
                                H = -47 + 5 * b;
                            shape(
                                [
                                    -24,
                                    10,
                                    -46,
                                    -17,
                                    -13,
                                    -35,
                                    dx,
                                    H,
                                    -11,
                                    -41,
                                    1,
                                    -28,
                                    12,
                                    -29,
                                    21,
                                    -29,
                                    22,
                                    -39,
                                    18,
                                    -48,
                                    46,
                                    -25,
                                    36,
                                    -7,
                                    27,
                                    7,
                                    20,
                                    19,
                                    8,
                                    33,
                                    3,
                                    39,
                                    -14,
                                    33,
                                    -18,
                                    16,
                                    -24,
                                    10,
                                ],
                                grad(-30, -28, 22, 18, white, ghost, plum, deep),
                                ghost,
                                1.5,
                            );
                            pair((side) => {
                                let L = 12 + 6 * osc(0.39 * side) + 8 * ready;
                                shape(
                                    [
                                        3,
                                        -30,
                                        22,
                                        -22,
                                        26,
                                        -31,
                                        36,
                                        -29 - 5 * q,
                                        31,
                                        -22,
                                        41,
                                        0,
                                        16,
                                        23,
                                        20,
                                        -3,
                                        9,
                                        -8,
                                        3,
                                        -30,
                                    ],
                                    grad(22, -24, 19, 20, frost, mid, shade, plum + '81'),
                                    frost,
                                    1.07,
                                );
                                shape(
                                    [16, 0, 34, 3, 22, L, 35, L + 19, 26, L + 6, 8, 31, 16, 0],
                                    grad(18, -2, 26, L + 13, ghost, plum, ghost + '29'),
                                    ghost + 'd8',
                                    0.95,
                                );
                            });
                            shape(
                                [
                                    0, -23, 32, -23, 24, 6, 10, 27, 8, 34, 2, 36, 0, 39, -9, 34, -11, 20, -21, 6, -26, -13,
                                    -19, -23, 0, -23,
                                ],
                                grad(0, -24, 0, 38, shade, black, deep, plum + 'bf'),
                                light,
                                1.25,
                            );
                            pair(() => {
                                let h = 9 + 2 * q;
                                shape(
                                    [4, -5, 7, -6, 14, -7, 17, -13, 17, -5, 16, h, 10, h, 6, h, 4, 4, 4, -5],
                                    grad(0, -9, 0, h, ghost, white, ghost),
                                    ghost,
                                    0.74,
                                );
                                emit(11, 1, 15, ghost, 0.7);
                                line([18, -4, 17, 6, 14, 8, 14, 13], frost, 0.95);
                            });
                            let mouth = 11 + 4 * q + 5 * snap;
                            shape(
                                [
                                    -6,
                                    17,
                                    -7,
                                    -1,
                                    8,
                                    -1,
                                    6,
                                    17,
                                    5,
                                    23,
                                    3,
                                    17 + mouth,
                                    0,
                                    19 + mouth,
                                    -4,
                                    15 + mouth,
                                    -5,
                                    23,
                                    -6,
                                    17,
                                ],
                                grad(0, 5, 0, 34, black, plum, ghost),
                                violet,
                                1.04,
                            );

                            pair((side) => {
                                shape([2, -25, 8, -28, 19, -22, 25, -26], null, light, 1.37);
                                let k = -28 + 6 * osc(0.4 * side);
                                line([22, -14, 27, -19, 29, k, 36, k - 3], frost, 1.38);
                                line([21, -12, 29, -17, 29, -10, 41, -11], ghost, 1.54);
                                emit(36, k - 3, 8, ghost, 0.49);
                                gem(16, 13 + 4 * osc(0.44 * side), 3, 8, ghost, 0.29 * side);
                                shape([3, -29, 8, -32, 9, -39, 7 + 5 * osc(side), -44], null, frost, 1);
                            });
                            gem(0, -18, 4, 10, ghost, -0.17);
                        });
                    }
                    break;
                case 8:
                    wrap(0, 0, 0.29 + 0.17 * q + 0.43 * tension, 1, () => {
                        for (let j = 0; j < 2; j++) {
                            let pts = [];
                            loop(81, (n) => {
                                let u = (n / 80 + j) * pi;
                                pts.push(68 * cos(u), 36 * sin(2 * u));
                            });
                            [dark, mid, shade, black, j ? hot : cool].forEach((col, k) =>
                                line(pts, col, [18, 16, 13, 9, 2][k]),
                            );
                        }
                        loop(6, (j) => {
                            let u = t * 0.89 + (j * pi) / 3 + 1.6 * ready;
                            gem(
                                68 * cos(u),
                                36 * sin(2 * u),
                                6,
                                11,
                                j % 2 ? hot : cool,
                                Math.atan2(68 * sin(u), 72 * cos(2 * u)),
                            );
                        });
                        loop(2, (j) => {
                            let u = t * 0.89 + j * pi + 1.6 * ready;
                            wrap(68 * cos(u), 36 * sin(2 * u), Math.atan2(68 * sin(u), 72 * cos(2 * u)), 1, () => {
                                hull([-8, -18, 6, -23, 11, 2, 5, 19, -9, 14, -13, -6], 2);
                                gem(0, -2, 7, 16, cool);
                                emit(0, -2, 16, cool);
                                slit(-6, 9, 13, 2, 0.07, hot);
                            });
                        });
                        pair((s) => {
                            let A = v + s * 0.6;
                            sliver(45 + 6 * cos(A), 26 * sin(A), 0.7 * q, 0.68, cool);
                        });
                        eye(0, 0, 16);
                    });
                    break;
                case 9:
                    {
                        // Data blocks go out of register one slice at a time.
                        const glitch = (phase, k = 1) => k * Math.pow(0.5 + 0.5 * osc(phase, 2.41), 6);
                        const indigo = '#416dff',
                            signal = '#ff467f',
                            cyan = '#44edff';
                        const block = (X, Y, r, k, j) =>
                            wrap(X, Y, r, k, () => {
                                let hue = j % 2 ? cyan : signal;
                                hull([-17, -21, 2, -31, 23, -20, 25, 15, 5, 27, -18, 20], 1, hue);
                                poly(
                                    [-17, -21, 2, -31, 23, -20, 5, -9],
                                    grad(-17, -27, 17, -18, hue, light, mid),
                                    light,
                                    0.99,
                                );
                                poly([5, -9, 23, -20, 25, 15, 5, 27], grad(9, -8, 25, 18, shade, deep, black), hue, 1.35);
                                slit(-13, -9, 14, 3, 0.37, hue);
                                joint(15, 5, 5, hue);
                                for (let p = 0; p < 4; p++) {
                                    let u = (0.72 * t + j * 0.21 + p * 0.1) % 1;
                                    c.save();
                                    c.globalAlpha *= sin(u * pi);
                                    let x = -16 + u * 33,
                                        y = -18 + p * 10 + 2 * q;
                                    line([x - 14, y, x + 2, y], p % 2 ? hue : white, p % 2 ? 3 : 1);
                                    c.restore();
                                }
                                line([-17, 11, 6, 21, 23, 12], hue, 2.5);
                            });
                        const origin = osc(0.72);
                        loop(8, (j) => {
                            let u = (j * tau) / 8 + 0.19 * b + 0.15 * tension,
                                ext = 55 + 7 * osc(j * 0.67) - 11 * ready + 4 * kick;
                            let n = sin(j * 37.11),
                                fault = Math.pow(0.5 + 0.5 * osc(2 * j, 2.1), 13),
                                X = ext * cos(u) + 8 * fault,
                                Y = ext * sin(u) * 0.93;
                            thread(
                                [0, 0, 6 + 17 * q, 32 * n, X - 9 * n, Y - 9, X, Y],
                                j % 2 ? indigo : signal,
                                t * 0.45 + j * 0.367,
                            );
                            block(X, Y, -0.16 + 0.26 * n + 0.21 * osc(0.24 * j), 0.81 + 0.17 * n, j);
                        });
                        wrap(0, 0, -0.11 + 0.093 * origin, 1.05, () => {
                            hull([-36, -29, 11, -43, 42, -15, 35, 31, -13, 43, -42, 15], 1, cyan);
                            hull([-32, -26, 7, -33, 35, -12, 29, 27, -7, 35, -35, 11], 0, signal);
                            poly([-26, 17, 1, -27, 25, 17], grad(0, -24, 0, 17, signal, deep, black), signal, 3);
                            poly([-21, 14, 1, -23, 21, 14], null, light, 1.15);
                            line([-4, -11, 4, -11, 1, 2, -2, 2, -4, -11], signal, 2.7);
                            line([0, -10, 0, 2], light, 3);
                            disk(0, 9, 2.8, light);
                            emit(0, 9, 19, signal, 0.74);
                            emit(-26, 17, 13, signal, 0.82);
                            joint(-28, -19, 4, cyan);
                            joint(27, -9, 4, cyan);
                            line([-20, 24, -6, 28, 19, 23], cyan, 1.9);
                            let d = glitch(0, 9);
                            if (d > 0.04) {
                                c.save();
                                c.globalAlpha *= d / 9;
                                line([-26 - d, 17, 1 - d, -27, 25 - d, 17], cyan, 2.6);
                                line([-26 + d, 17, 1 + d, -27, 25 + d, 17], signal, 2.6);
                                c.restore();
                            }
                        });
                        // A soft displacement travels across the warning, only a few pixels tall.
                        for (let j = 0; j < 10; j++) {
                            let u = (t * 0.53 + j * 0.261) % 1,
                                x = 27 + 35 * osc(0.41 * j, 1.4),
                                y = 60 - 120 * u,
                                sign = j % 2 ? 1 : -1;
                            let weight = 0.34 + 0.64 * Math.pow(0.5 + 0.5 * osc(j * 0.23, 1.85), 3);
                            x = (39 + 0.36 * x) * sign;
                            c.save();
                            c.globalAlpha *= sin(u * pi) * weight;
                            let col = j % 2 ? cyan : signal;
                            line([x - sign * 29, y, x + sign * 23, y], black, 6);
                            line([x - sign * 17, y, x + sign * 18, y], col, 3);
                            line([x - sign * 10, y + 3, x + sign * 7, y + 3], white, 1.3);
                            line([x + sign * 22, y - 4, x + sign * 29, y - 4], col, 2.2);
                            c.restore();
                        }
                    }
                    break;
                case 10:
                    loop(5, (j) =>
                        wrap(
                            20 - j * 10 + sin(v + j) * 11,
                            -48 + j * 24 + 6 * osc(j + 1) + 4 * ready * (j - 2),
                            0.17 * osc(j * 0.9),
                            1 - j * 0.08,
                            () => {
                                hull([-53, -13, 0, 1, 53, -13, 41, 7, 0, 26, -41, 7], 1);
                                poly([-53, -13, 0, 1, 53, -13, 0, 11], j % 2 ? mid : light);
                                line([-39, 6, 0, 20, 39, 6], j % 2 ? hot : cool, 2);
                                pair(() => {
                                    let X = 36 - 8 * q;
                                    slit(17, 4, 14, 2, -0.31, j % 2 ? cool : hot);
                                    joint(X, 2, 4);
                                    if (j < 4) gem(44, 4 + 6 * osc(j), 4, 12, cool, 0.55);
                                });
                                if (j === 0) {
                                    eye(0, 10, 13, cool, 1);
                                    emit(0, 8, 13, cool);
                                } else gem(0, 11, 5, 10);
                            },
                        ),
                    );
                    break;
                case 11:
                    pair(() => {
                        wrap(8 + q * 7 + 8 * ready, 0, 0.18 * b + 0.14 * tension, 1, () => {
                            hull([7, -60, 47, -37, 57, -5, 45, 31, 9, 57, 31, 19, 32, -18], 1);
                            poly([7, -60, 47, -37, 55, -7, 39, -22], light);
                            line([11, -54, 38, -23, 39, 16, 12, 52], cool, 3);
                            slit(32, 17, 14, 4, -0.66, hot);
                            gem(36, -25, 6, 17, hot, -0.45);
                            eye(45, 0, 12, cool);
                            loop(3, (j) => line([13, j * 6 - 6, 31, j * 6 - 6], j === 1 ? cool : shade, 1.4));
                        });
                    });
                    pair((s) => thread([14, 0, 24, 18 * osc(s), 39, -18 * osc(s), 54 + q * 7, -5], cool, t * 0.93));
                    arc(0, 0, 27, 2, hot, t * 0.54);
                    disk(0, 0, 20, ink, mid);
                    line([-12, 0, 12, 0], cool, 8);
                    line([0, -12, 0, 12], cool, 8);
                    shine(0, 0, 20, cool);
                    break;
                case 12:
                    pair(() =>
                        wrap(0, 0, -0.22 * b - 0.34 * ready, 1, () => {
                            c.scale(0.81 + 0.19 * sin(v * 1.82), 1);
                            wing(8, -4, -0.39, 72, 26, cool);
                            wing(11, 12, 0.82 + 0.27 * q, 53, 22);
                            hull([17, -3, 74, -28, 56, 1, 33, 15, 52, 27, 29, 44, 13, 22], 1);
                            slit(21, 10, 14, 3, 0.52, hot);
                            thread([7, -14, 18, -37, 44, -19, 59, -24], cool, t * 0.71);
                            eye(44, -3, 12, cool, 1);
                            line([5, -21, 27, -51, 42, -56], hot, 1.4);
                            star(42, -56, 4);
                        }),
                    );
                    gem(0, 6, 14, 56);
                    eye(0, -18, 12);
                    break;
                case 13:
                    pair(() => {
                        let X = 47 + q * 10;
                        thread([8, -28, 14, -74, X + 19, -50, X, -20], hot, t * 0.85);
                        gem(X, -19, 5, 13, hot, 0.38);
                    });
                    ring(0, -14, 49, mid);
                    pair(() => {
                        wing(21, -13, -0.24 + 0.23 * b + 0.39 * tension, 55, 22);
                        hull([0, -60, 30, -45, 37, -22, 27, 13, 11, 26, 0, 15], 1);
                        poly([0, -60, 30, -45, 22, -26, 0, -38], light);
                        line([29, -24, 19, 8, 10, 13], hot, 2);
                        loop(3, (j) => {
                            let u = (t * 0.57 + j * 0.33) % 1;
                            let x = 6 + j * 10,
                                X = x + 7 * u * osc(j),
                                Y = 9 + u * (54 - j * 10);
                            thread([x, 9 - j * 2, x, Y * 0.4, X + 5 * q, Y * 0.6, X, Y], j % 2 ? cool : hot, u);
                            inkdrop(X, Y, 0.77, j % 2 ? cool : hot);
                        });
                    });
                    gem(0, -16, 14, 29, cool);
                    pair(() => {
                        pupil(18, -21, 9, 5, 0.36, cool);
                        slit(12, -8, 13, 3, 0.2, cool);
                        line([0, -56, 6, -42, 4, -39, 9, -34], hot, 2);
                    });
                    emit(0, -16, 21, cool);
                    star(0, -16, 7);
                    break;
                case 14:
                    arc(0, 0, 36, 4, cool, t * 0.37);
                    eye(0, 0, 22, hot, 1);
                    radial(3, 0.18 * q + 0.36 * ready, (j) =>
                        wrap(0, osc(j * 0.57) * 7 + kick * 12 - 5 * tension, 0.13 * osc(j), 1, () => {
                            hull([-40, -34, -19, -58, 24, -63, 48, -34, 24, -37, 0, -17, -21, -35], 1);
                            poly([-40, -34, -19, -58, 24, -63, -8, -45], light);
                            line([-27, -39, -12, -48, 22, -52, 35, -40], hot, 3);
                            gem(0, -44, 6, 12, cool);
                            fangs(-35, 0.79);
                            pair(() => {
                                gem(22, -28, 5, 13, hot, -0.2);
                                joint(26, -45, 5, cool);
                                slit(8, -50, 12, 3, 0.18, cool);
                                emit(21, -27, 12);
                            });
                        }),
                    );
                    break;
                case 15:
                    pair((side) => {
                        let swing = osc(side * 0.38, 1.4);
                        for (let j = 0; j < 3; j++)
                            wrap(
                                14 + 12 * j,
                                -46 + 7 * j + 3 * swing,
                                0.29 + 0.17 * j + 0.12 * q - 0.25 * tension,
                                0.92 - j * 0.13,
                                () => {
                                    shape(
                                        [0, 15, -5, -2, -4, -16, 0, -30, 9, -7, 6, 3, 0, 15],
                                        grad(-6, 0, 6, 5, hot, shade, black, mid),
                                        cool,
                                        0.91,
                                    );
                                    line([0, -23, 0, 5], light, 1);
                                    joint(0, 5, 3);
                                },
                            );
                        thread([8, -30, 13, -6, 65, 12 + swing * 6, 63 + 6 * b, 32 + 6 * swing], cool, t * 0.49);
                    });
                    arc(0, -16, 53, 2, cool, -t * 0.4);
                    teeth(56, 36, 0.5 * t);
                    pair((s) => {
                        loop(3, (j) => {
                            const r = -0.49 + j * 0.61 + 0.27 * osc(j * 0.61) - 0.44 * tension;
                            wrap(13, -17 + j * 13, r, 1, () => {
                                const L = 69 - j * 8;
                                wing(0, 0, 0, L, 19, j % 2 ? cool : hot);
                                wrap(L * 0.67, 3, 0.34 + 0.23 * osc(j * 0.6 + 0.7) + 0.32 * ready, 1, () => {
                                    wing(0, 0, 0, 31, 9, cool);
                                    joint(0, 0, 4.5, cool);
                                    sliver(14, 1, pi / 2, 0.55, hot);
                                });
                            });
                        });
                        hull([0, -28, 31, -12, 14, 36, 0, 74], 1);
                        line([25, -7, 12, 26, 3, 39], hot, 2);
                        gem(22 + q * 6, 37 + w, 6, 26, cool, -0.22 + b * 0.32);
                        thread([11, -12, 40, 0, 23, 3, 22 + q * 6, 37 + w], cool, t * 0.59);
                    });
                    pair(() => {
                        hull([0, -15, 26, -34, 48, -57, 32, -14, 0, 12], 2);
                        line([0, -8, 34, -31], cool, 2);
                        line([0, -4, 33, -22], hot, 3);
                    });
                    gem(0, -18, 19, 43);
                    arc(0, -14, 21, 3, hot, t * 0.6);
                    eye(0, -14, 14, cool, 1);
                    gem(0, 30, 10, 32);
                    star(0, 20, 7);
                    break;
                case 16:
                    loop(3, (j) =>
                        wrap(
                            0,
                            0,
                            t * (j % 2 ? -0.63 : 0.48) + j * 0.45 + 0.6 * tension * (j % 2 ? 1 : -1),
                            1 - j * 0.26 + 0.045 * osc(j),
                            () => {
                                ngon(0, 0, 74, 4, black, mid, 2);
                                ngon(0, 0, 63, 4, null, j % 2 ? cool : hot, 3);
                                radial(4, 0, () => {
                                    hull([-43, -27, 0, -76, 31, -40, 0, -52], 2);
                                    gem(0, -60 + 3 * q, 6, 12, cool);
                                    line([-23, -41, 0, -64, 17, -47], shade, 2);
                                    let L = -74 - 6 * osc(j, 1.5);
                                    joint(0, L, 5, j % 2 ? cool : hot);
                                    thread([-21, -45, -23, -60, -11, L, 0, L], cool, t * 0.8);
                                });
                            },
                        ),
                    );
                    radial(4, t * 0.48 + 0.6 * tension, () => {
                        let r = 56 + 5 * q;
                        shape([-19, -r + 6, -9, -r - 8, 6, -r - 8, 20, -r + 6], null, light, 1.24);
                        gem(0, -r + 3, 4, 8, hot);
                    });
                    eye(0, 0, 15, hot, 1);
                    break;
                case 17:
                    arc(0, -7, 52, 3, cool, t * 0.26);
                    teeth(55, 24, -t * 0.2);
                    wrap(0, -7, 0.29 * b + 0.14 * tension, 1, () => {
                        pair((s) => {
                            wing(0, 0, -0.14, 78, 14);
                            wrap(64, -8, s * (-0.29 * b - 0.14 * tension) + 0.08 * q, 1, () => {
                                thread([-17, 35, -8, 13, -5, 13, 0, 0], mid, t * 0.52);
                                thread([17, 35, 8, 13, 5, 13, 0, 0], mid, t * 0.52);
                                hull([-22, 35, 22, 35, 1, 52], 2);
                                line([-11, 40, 0, 45, 11, 40], s === 1 ? cool : hot, 2.1);
                                emit(0, 35, 10, s === 1 ? cool : hot);
                                gem(0, 20 + s * w, 7, 12, s === 1 ? cool : hot, 0.29 * q);
                                joint(0, 0, 5);
                            });
                        });
                    });
                    pair(() => {
                        hull([0, -27, 28, -40, 19, -17, 24, 16, 6, 42, 10, -4], 1);
                        line([19, -21, 15, 14, 8, 27], cool, 1.4);
                    });
                    pair((s) =>
                        wrap(0, -6, 0, 1, () => {
                            let d = 34 + 5 * osc(s * 0.52);
                            shape(
                                [3, 38, 27, 30, d, 20, d, -7, d - 5, 13, 19, 23, 3, 27],
                                grad(0, 33, 36, -7, shade, black, cool),
                                hot,
                                0.91,
                            );
                            joint(d, -7, 4, cool);
                        }),
                    );
                    gem(0, 2, 21, 74);
                    line([-15, -9, 0, 23, 15, -9], cool, 2);
                    eye(0, -12, 21, hot, 1);
                    star(0, -50, 6);
                    break;
            }
        } else if (gold) {
            const flame = (x, y, k = 1) =>
                wrap(x, y, 0.18 * osc(x * 0.22, 2.31) + 0.12 * q, k, () => {
                    c.scale(1 + 0.14 * b, 0.92 + 0.17 * osc(0.32 * x, 2.9));
                    shine(0, 0, 26, hot);
                    shape(
                        [0, -22, 7 + 4 * q, -9, 15, 4, 8, 12, 2, 19, -11, 11, -10, 1, -6, 5, -3, -11, 0, -22],
                        grad(0, -19, 0, 11, shade, hot, light),
                        light,
                        0.8,
                    );
                    poly([0, -8, 5, 7, 0, 14, -6, 8], white);
                    star(0, 7, 5);
                });
            const candle = (x, y, h) =>
                wrap(x, y, 0, 1, () => {
                    poly([-8, 0, -8, -h, 7, -h - 1, 7, 0], grad(-8, 0, 8, 0, mid, light, shade), mid);
                    line([-5, -h, -5, 0], light, 1.2);
                    flame(0, -h - 11, 0.71);
                    hull([-13, -3, 13, -3, 7, 6, 0, 10, -8, 6], 1);
                });
            const quill = (x, y, k, r) =>
                wrap(x, y, r, k, () => {
                    hull(
                        [0, -58, 15, -21, 10, -15, 18, -16, 15, -1, 7, 7, 11, 7, 0, 24, -11, 9, -16, -11, -8, -8, -12, -26],
                        2,
                    );
                    poly(
                        [0, -58, -5, -15, 0, 24, -12, 7, -16, -11, -8, -8, -12, -26],
                        grad(0, -54, 0, 10, light, mid, shade),
                    );
                    loop(4, (j) => line([0, -16 + j * 8, 10, -27 + j * 9], shade, 1.1));
                    line([0, -46, 0, 43], hot, 2.5);
                    gem(0, 42, 4, 13, cool);
                });
            const key = (x, y, k, r) =>
                wrap(x, y, r, k, () => {
                    hull([-4, -22, 5, -22, 5, 21, 22, 21, 22, 33, 16, 33, 16, 43, 23, 43, 23, 56, -4, 56], 2);
                    line([0, -19, 0, 50], light, 1.5);
                    ring(0, -31, 22, shade, 9);
                    ring(0, -31, 22, mid, 7);
                    ring(0, -31, 20, light, 1.6);
                    ring(0, -31, 12, cool, 1);
                    pair(() => {
                        disk(22, -31, 6, dark, mid, 2);
                        disk(22, -31, 3, hot);
                    });
                    gem(0, -31, 6, 13);
                });
            const page = (x, y, k, r) =>
                wrap(x, y, r, k, () => {
                    poly([-12, -20, 5, -20, 12, -13, 12, 20, -12, 20], grad(-10, -13, 11, 18, light, mid, light), mid);
                    poly([5, -20, 5, -13, 12, -13], shade);
                    loop(5, (j) => line([-8, -9 + j * 5, 8 - (j % 3) * 2, -9 + j * 5], shade, 1.2));
                });
            const ribbon = (x, y, k, r, col = hot) =>
                wrap(x, y, r, k, () => {
                    let drift = 8 * osc(x * 0.1, 1.24) + 6 * tension;
                    shape(
                        [
                            -10,
                            -27,
                            -4,
                            -14,
                            2,
                            -26,
                            10,
                            -27,
                            6,
                            -3,
                            16 + drift,
                            6,
                            10 + drift,
                            29,
                            4 + drift,
                            24,
                            1 + drift,
                            20,
                            drift,
                            16,
                            -3 + drift,
                            23,
                            -8 + drift,
                            26,
                            -11 + drift,
                            31,
                            -7 + drift,
                            0,
                            -16,
                            -14,
                            -10,
                            -27,
                        ],
                        grad(-8, 0, 12, 0, shade, deep, shade),
                        mid,
                        0.85,
                    );
                    for (let s of [-1, 1])
                        shape([s * 6, -21, s * 6 - 8, -6, s * 6 + 9 + drift, 6, s * 6 + drift, 18], null, col, 1.3);
                });
            pair((s) =>
                loop(6, (j) => {
                    const y = 64 - ((0.12 * t + j * 0.197 + 0.1 * s) % 1) * 125,
                        x = 45 + 36 * (0.5 + 0.5 * cos(j * 6.78 + i + s));
                    c.save();
                    c.globalAlpha *= 0.5 + 0.35 * sin(v + j);
                    if (j % 3) disk(x, y, 1 + (j % 2) * 0.45, hot);
                    else star(x, y, 3);
                    c.restore();
                }),
            );
            switch (sector === 0 ? 18 : i) {
                case 0:
                    pair((s) =>
                        loop(3, (j) => {
                            const e = sin(v * 1.76 + j * 1.9 + s) * 9 + 8 * tension;
                            strut(
                                [15, 12, 46 + 7 * j - e * 0.47, -27 + 21 * j - e * 0.48, 80 - j * 8, -5 + j * 22 + e],
                                6,
                                mid,
                            );
                            gem(80 - j * 8, 5 + j * 22 + e, 5, 12, cool, -0.21 + e * 0.025);
                        }),
                    );
                    wrap(0, -9, 0, 1, () => {
                        gear(0, -7, 43, t * 0.43);
                        pair(() => {
                            hull([0, -37, 31, -18, 35, 11, 6, 32], 2);
                            line([4, -24, 20, -15, 28, 1, 16, 18], shade, 2);
                            pupil(17, 2, 11, 6, -0.45, cool);
                            slit(6, -17, 10, 2, 0.36, shade);
                        });
                        gem(0, 3, 7, 32, cool);
                    });
                    pair(() => {
                        let X = 54 + w;
                        thread([21, -23, 23, -64, 40, -47, X, -56 + 4 * b], hot, t * 0.83);
                        sliver(X, -56 + 4 * b, 0.56, 0.6, cool);
                    });
                    fangs(24, 1.3);
                    eye(0, 22, 14, cool, 1);
                    break;
                case 1:
                    wrap(0, 0, -0.63 + b * 0.1 + p * 0.81, 1, () => {
                        pair(() => wing(5, 0, -0.55 + 0.36 * q - 0.51 * ready, 51, 14));
                        quill(0, -6, 1.27, 0);
                        pair(() => {
                            feather(4, -17, 46, 0.06 + 0.3 * q, cool);
                            thread([8, 4, 26, -6, 41, 14, 36, 21 + w], hot, t * 0.79);
                            gem(36, 21 + w, 5, 11, cool);
                        });
                        hull([-29, 19, 0, 23, 29, 19, 0, 34], 2);
                        gem(0, 52, 10, 27, cool);
                        line([0, 33, 0, 74], shade, 1.5);
                        eye(0, 22, 10);
                    });
                    inkdrop(54 + 5 * q, 32 + 12 * b, 0.73);
                    inkdrop(63 - 4 * q, 24 - w, 0.43, cool);
                    break;
                case 2:
                    ring(0, -44, 23, mid, 5);
                    ring(0, -44, 20, light);
                    pair(() => {
                        strut([0, -40, 35, -26, 26, 33, 0, 49], 8, hot);
                        wing(36, 0, -0.5 - 0.2 * b - 0.61 * tension, 36, 14, cool);
                        line([18, -30, 16, 34], mid, 3);
                        line([19, -30, 17, 34], light);
                        wrap(35, -21, -0.26 + 0.27 * osc(1) + 0.14 * tension, 1, () => {
                            line([0, 0, 0, 43], mid, 1.45);
                            joint(0, 0, 4);
                            gem(0, 50, 5, 12, cool);
                        });
                    });
                    hull([-43, -24, 0, -50, 43, -24, 35, -20, -34, -20], 2);
                    hull([-31, 29, 31, 29, 40, 40, 0, 54, -40, 40], 1);
                    pair(() => {
                        slit(9, -30, 12, 2, 0.32, shade);
                        joint(26, 34, 4, cool);
                    });
                    oval(0, 22, 22, 5, shade, mid);
                    flame(0, 1 + q * 3, 1.27);
                    gem(0, 52, 7, 18);
                    break;
                case 3:
                    pair(() => {
                        loop(3, (j) =>
                            page(
                                35 + j * 13 + 4 * osc(j) + 9 * snap,
                                -19 + j * 16 + 12 * osc(j + 0.1) + 10 * kick - 19 * ready,
                                0.74 - j * 0.09,
                                0.37 * j + 0.21 * osc(0.21 + j),
                            ),
                        );
                        wing(21, -10, -0.49 + 0.28 * b - 0.38 * tension, 52, 16);
                    });
                    fold(0, 16, 1.28);
                    wrap(0, 9, -0.29, 1, () => page(0, -13, 0.8 + 0.16 * b, 0.24 * q));
                    pair(() => {
                        thread([0, -27, 24, -46, 43, -51, 58 + w, -19], hot, t * 0.87);
                        gem(58 + w, -19, 5, 12, cool, 0.31);
                        pupil(23, 11, 14, 6, -0.3, hot);
                    });
                    ring(0, -30, 24, mid, 2);
                    eye(0, -30, 15, cool, 1);
                    ribbon(0, 48, 0.83, -0.12 * b);
                    gem(0, 44, 4, 10);
                    break;
                case 4:
                    disk(0, -23, 43, black, hot, 2);
                    ring(0, -23, 37, mid, 2);
                    teeth(44, 28, t * 0.08);
                    pair(() => {
                        loop(3, (j) =>
                            quill(
                                29 + j * 5,
                                15 - j * 14,
                                0.82 - j * 0.08,
                                0.63 + j * 0.36 + 0.28 * osc(j * 0.69) + 0.37 * tension,
                            ),
                        );
                        wrap(0, 0, -0.19 * q - 0.32 * ready, 1, () => {
                            hull([0, -7, 30, 14, 48, 54, 15, 36, 0, 67], 1);
                            line([2, 6, 23, 23, 41, 49], hot, 1.2);
                            thread([21, 27, 41, 32, 54 + w, 38, 62 + w, 47 + 3 * q], cool, t * 0.61);
                        });
                    });
                    pair(() => {
                        wrap(3, -18, 0.12 * osc(0.8) - 0.33 * tension, 1, () => {
                            hull([0, -30, 24, -17, 39, 31, 15, 13, 10, 36, 0, 46], 2);
                            shape(
                                [0, -24, 21, -21, 18, 10, 36, 28, 16, 21, 14, 3, 0, 19],
                                grad(10, -23, 21, 18, mid, deep, shade),
                                hot,
                            );
                            line([0, 2, 14, -6, 20, -3], cool, 1.6);
                            pupil(9, -9, 8, 4, -0.38, hot);
                        });
                        ribbon(23, 43, 0.85, 0.12 * q, cool);
                        loop(2, (j) => feather(14, 12 + j * 8, 59 - j * 9, -0.11 + 0.24 * b + 0.36 * j, cool));
                    });
                    gem(0, -41, 9, 20, cool);
                    gem(0, 26, 10, 27);
                    emit(0, 24, 18, hot);
                    break;
                case 5:
                    pair(() => {
                        page(42 + q * 8 + 9 * ready, 5 + w - 16 * ready, 1.68, 0.31 + 0.14 * b + 0.19 * tension);
                        line([18, -27, 40, -36, 69, -26, 57, 43, 32, 36], hot, 1.5);
                    });
                    wrap(16 + q * 14, -15 + w, 0.24 + 0.1 * b, 1, () => hood(0, 0, 1.25));
                    wrap(-13 - q * 13 + 22 * ready, 6 - w + 9 * snap, -0.2 + 0.08 * q + 0.23 * tension, 1, () => {
                        hull([0, -44, 35, -25, 30, 22, 0, 52, -35, 25, -35, -24], 2);
                        pair(() => {
                            poly([3, -4, 30, -12, 20, 3, 5, 6], dark);
                            line([6, 1, 23, -6], cool, 2);
                            line([12, 8, 9, 27, 0, 42], shade, 1.5);
                        });
                        pair(() => {
                            joint(24, -20, 4, cool);
                            emit(14, -4, 10, cool);
                        });
                        loop(3, (j) => line([-23 + j * 4, 12 + 5 * j, -12, 12 + 5 * j], shade, 2));
                        gem(0, -23, 6, 13);
                    });
                    break;
                case 6:
                    pair(() =>
                        loop(4, (j) =>
                            wrap(
                                12 + j * 17,
                                1 + sin(v * 1.32 + j) * 9 + 5 * ready * cos(j),
                                0.11 * j + 0.07 * osc(j),
                                1,
                                () => {
                                    let h = 65 - j * 13;
                                    hull([-8, -h, 8, -h, 7, h * 0.72, 0, h, -7, h * 0.72], 2);
                                    oval(0, -h, 9, 4, deep, mid, 2);
                                    hull([-6, -h + 7, 6, -h + 6, 6, h * 0.38, 0, h * 0.62, -6, h * 0.38], 0, cool);
                                    line([0, -h + 8, 0, h * 0.43], cool, 2);
                                    emit(0, (-0.78 + 0.98 * (0.5 + 0.5 * osc(j * 0.9, 1.2))) * h, 11, cool);
                                    oval(0, -h - 4 - 6 * pulse, 8 + 3 * pulse, 2.5, null, cool, 1.14);
                                    loop(3, (n) => line([-6, h * 0.48 + 4 * n, 6, h * 0.48 + 4 * n], shade, 1.5));
                                },
                            ),
                        ),
                    );
                    oval(0, 4, 30, 11, dark, mid, 3);
                    eye(0, 0, 19, cool);
                    gem(0, 37, 8, 25);
                    break;
                case 7:
                    pair(() => {
                        ribbon(24, 33, 1.36, -0.34 + 0.12 * b, '#ff6651');
                        wing(16, -5, -0.27 + 0.24 * q - 0.26 * tension, 62, 18);
                    });
                    gear(0, -10, 52, -0.14 * t);
                    wrap(0, -10, 0.12 * b, 1, () => {
                        ngon(0, 0, 40, 12, grad(-5, -40, 8, 45, '#ff966d', '#9a2946', '#541633'), mid, 2);
                        radial(4, 0.31 * t, () => {
                            gem(0, -33, 4, 8, cool);
                            emit(0, -33, 9, cool);
                        });
                        ring(0, 0, 32, hot, 1.5);
                        teeth(26, 18, 0, light);
                        oval(0, 0, 22, 12, dark, light, 1.3);
                        eye(0, 0, 13, hot, 1);
                    });
                    gem(0, 44, 7, 16, cool);
                    break;
                case 8:
                    pair((s) => {
                        loop(3, (j) =>
                            strut(
                                [
                                    8,
                                    -20 + j * 17,
                                    43,
                                    -23 + j * 25 + 4 * osc(j + s),
                                    72 + 4 * osc(j + s),
                                    -51 + j * 54 + 8 * osc(j + s, 1.53),
                                ],
                                5,
                                hot,
                            ),
                        );
                        loop(3, (j) => {
                            let X = 72 + 4 * osc(j + s),
                                Y = -51 + j * 54 + 8 * osc(j + s, 1.53);
                            gem(X, Y, 4, 11, cool, 0.52 - j * 0.51);
                        });
                        wrap(4, 0, 0.26 + 0.33 * b - p * 0.95, 1, () => {
                            hull([0, -28, 28, -24, 47, 2, 42, 35, 21, 56, 3, 16], 2);
                            poly([3, -14, 23, -17, 34, 1, 28, 32, 9, 22], deep, mid);
                            line([9, -11, 14, 14, 28, 26], cool, 2);
                            loop(4, (j) => line([21 + j * 4, -17 + j * 6, 30 + j * 3, -22 + j * 7], shade, 1.6));
                        });
                    });
                    pair(() => {
                        thread([0, -31, 15, -59, 27, -47, 22 + w, -39], cool, t * 0.74);
                        emit(22 + w, -39, 9, cool);
                        slit(12, 10, 11, 3, 0.66, cool);
                    });
                    gem(0, 6, 9, 44);
                    eye(0, -27, 16, cool, 1);
                    ring(0, -47, 15, hot, 3);
                    disk(0, -47, 9, mid);
                    break;
                case 9:
                    pair(() => {
                        thread([7, -47, 32, -25, 60 + q * 12, -10, 59 + 8 * q, 12 + w], mid, t * 0.51);
                        gem(59 + 8 * q, 18 + w, 6, 15, cool);
                    });
                    wrap(0, -22, 0.24 * b + 0.4 * p, 1, () => {
                        ring(0, -24, 12, mid, 4);
                        hull([0, -23, 24, -11, 31, 18, 46, 42, 49, 52, -49, 52, -46, 42, -31, 18, -23, -12], 2);
                        pair(() => {
                            hull([4, -17, 20, -6, 27, 22, 4, 31], 1);
                            line([7, -7, 15, 6, 16, 17], hot, 2);
                        });
                        oval(0, 52, 49, 10, dark, mid, 3);
                        wrap(0, 54, -0.69 * osc(0.68) + 0.44 * tension, 1, () => {
                            line([0, 0, 0, 18], mid, 5);
                            disk(0, 21, 10, mid, light);
                            shine(0, 21, 16);
                        });
                        pair(() => {
                            slit(13, 32, 15, 2, -0.22, hot);
                            gem(27, 22, 4, 10, cool, -0.39);
                        });
                        eye(0, 10, 12, cool, 1);
                        line([-39, 35, 0, 40, 39, 35], shade, 2);
                    });
                    break;
                case 10:
                    loop(24, (j) => {
                        let u = j / 23,
                            r = 5 + u * 10,
                            x = (46 + u * 4) * sin(7.3 * u + v * 0.81 + 0.87 * tension),
                            y = 61 - 116 * u;
                        if (j) {
                            let prev = (j - 1) / 23;
                            line(
                                [x, y, (46 + prev * 4) * sin(7.3 * prev + v * 0.81 + 0.87 * tension), 61 - 116 * prev],
                                shade,
                                r * 0.88,
                            );
                        }
                        wrap(x, y, 0.72 * cos(7.3 * u + v * 0.81 + 0.87 * tension), 1, () => {
                            if (j % 3 === 0)
                                pair(() => {
                                    feather(r * 0.19, 0, r * 1.93, -0.24 + 0.32 * osc(j * 1.49), cool);
                                    gem(r, 4, r * 0.24, r * 0.74, cool, -0.7);
                                });

                            oval(0, 0, r, r * 0.72, grad(-r, -r, r, r, mid, deep, ink), j % 3 ? cool : mid, 1.3);
                            line([-r * 0.5, -1, r * 0.5, -1], j % 2 ? hot : cool, 1.4);
                            if (j === 23) {
                                hull([-21, 1, 0, -16, 18, -6, 10, 26, 0, 15, -13, 21], 1);
                                pair(() => {
                                    sliver(16, -5, 0.51, 0.64, cool);
                                    emit(13, -6, 8, cool);
                                });
                                eye(0, -2, 12, cool, 1);
                                fangs(10, 0.69);
                            }
                        });
                    });
                    break;
                case 11:
                    pair(() => {
                        loop(3, (j) =>
                            strut(
                                [
                                    0,
                                    10,
                                    29 + 12 * j + 5 * osc(j),
                                    -37 + j * 20 + sin(j + v) * 7,
                                    31 + 19 * j - 7 * osc(j),
                                    -52 + j * 20 + sin(j + v) * 12 + 14 * snap,
                                ],
                                8,
                                mid,
                            ),
                        );
                        loop(3, (j) => {
                            let X = 31 + 19 * j - 7 * osc(j),
                                Y = -52 + j * 20 + sin(j + v) * 12 + 14 * snap;
                            gem(X, Y, 5, 14, cool, 0.48 + 0.19 * osc(j));
                            joint(X, Y + 9, 4);
                        });
                        ribbon(8, 42, 1, -0.19);
                        line([24, 7, 39, 24, 66, 21, 73, 4], mid, 3);
                    });
                    loop(5, (j) => page(0, 6, 1.65, (j - 2) * 0.39 + 0.19 * b));
                    pair(() => {
                        hull([0, -16, 39, -20, 31, 6, 0, 11], 1);
                        slit(6, -9, 23, 2, -0.17, cool);
                    });
                    hull([-30, 2, 0, -8, 30, 2, 22, 20, 0, 34, -22, 20], 1);
                    gem(0, 12, 8, 14, cool);
                    star(0, 8, 5);
                    break;
                case 12:
                    wrap(0, 0, -0.32 + 0.21 * b, 1, () => {
                        loop(3, (j) =>
                            wrap(0, 0, (j * pi) / 3, 1, () => {
                                oval(0, 0, 73, 23, null, mid, 2);
                                oval(0, 0, 69, 20, null, shade, 1);
                                let u = j * 2 + t * (0.83 + j * 0.27) + 0.64 * ready;
                                disk(71 * cos(u), 22 * sin(u), 8, deep, light, 1.7);
                                star(71 * cos(u), 22 * sin(u), 4, cool);
                                oval(71 * cos(u), 22 * sin(u), 13, 3, null, hot, 1);
                            }),
                        );
                        radial(6, 0.27 * t, () => {
                            hull([0, -49, 8, -32, 4, -20, -11, -31], 1);
                            gem(0, -37, 4, 8, hot);
                            joint(0, -28, 4);
                        });
                        gear(0, 0, 30, -t * 0.27);
                        eye(0, 0, 17);
                        emit(0, 0, 22, hot);
                    });
                    break;
                case 13:
                    pair(() => {
                        let X = 41 + 10 * q;
                        thread([5, -23, 72, -12, 26, 21, X, 33 + w], hot, t * 0.83);
                        ribbon(X, 39 + w, 0.81, -0.37, cool);
                        joint(X, 29 + w, 6, cool);
                        wing(13, -8, -0.42 + 0.17 * b, 68, 21);
                        wing(11, 3, 0.25 + 0.14 * q, 47, 11, cool);
                    });
                    wrap(
                        0,
                        0,
                        0.38 * b + snap * 0.48,
                        0.28 + 0.72 * Math.abs(cos(v * 0.64)),
                        () => {
                            key(0, -3, 1.26, 0);
                            arc(0, -42, 32, 2, hot, t * 0.43);
                            pupil(0, -42, 14, 8, 0, cool);
                            slit(-6, 2, 12, 4, 0, cool);
                        },
                        1,
                    );
                    break;
                case 14:
                    arc(0, 7, 39, 3, hot, t * 0.51);
                    pair(() => {
                        ribbon(38, 39, 0.77, 0.23 * q);
                        feather(11, 35, 61, -0.23 + 0.22 * q, cool);
                        joint(31, 21, 9);
                        strut([0, 37, 20, 12, 48, 12 + w, 56 + 6 * ready, 0 + w - 18 * tension], 9, mid);
                        candle(55 + 6 * ready, 3 + w - 18 * tension, 22);
                        candle(32, 27 + 9 * q - 14 * ready, 22);
                        ribbon(12, 46, 0.83, -0.31);
                    });
                    pair(() => {
                        joint(35, 18, 6, cool);
                        thread([5, 27, 23, 24, 22, 40, 46, 39 + q * 8], hot, t * 0.87);
                        gem(46, 39 + q * 8, 4, 10, cool, -0.24);
                    });
                    candle(0, 9, 49);
                    gear(0, 32, 21, -0.3 * t);
                    eye(0, 32, 13, cool, 1);
                    gem(0, 57, 6, 15);
                    break;
                case 15:
                    pair(() => {
                        gear(52 + 6 * b, 1, 32, 0.76 * t + 1.6 * snap);
                        strut([45, -49, 71, -42 + 8 * b + 8 * snap, 72, 35, 46, 49], 9, hot);
                        ribbon(51, 49, 0.67, -0.12);
                        wrap(65, 0, 0, 1, () => {
                            hull([-7, -46, 8, -46, 7, 39, -8, 39], 1);
                            let j = -3 + 10 * b + snap * 15;
                            line([0, -36, 0, 32], mid, 6);
                            line([0, -26, 0, 24], hot, 1.5);
                            hull([-8, j - 8, 8, j - 8, 8, j + 9, -8, j + 9], 2);
                            joint(0, j, 4, cool);
                        });
                    });
                    wrap(0, 3 + 10 * b + 24 * snap - 8 * tension, 0, 1, () => {
                        hull([-55, -55, -15, -65, 0, -73, 17, -65, 56, -55, 47, -23, -47, -23], 2);
                        loop(6, (j) => gem(-35 + 14 * j, -18 + 2 * osc(j * 0.84, 1.7), 6, 13 + 2 * osc(j * 0.84, 1.7)));
                        eye(0, -44, 16, cool, 1);
                        line([-39, -30, 39, -30], shade, 3);
                    });
                    pair((s) => thread([0, -25, 19, 3 + b * 8, 45, 11, 50, 38], cool, t * 0.84));
                    fold(0, 30 + 4 * q, 0.87);
                    hull([-53, 35, 53, 35, 39, 57, 0, 73, -39, 57], 1);
                    line([-34, 44, 0, 52, 34, 44], hot, 2);
                    gem(0, 54, 7, 12);
                    break;
                case 16:
                    pair((s) => {
                        for (let j = 0; j < 2; j++) {
                            let r = 0.76 + 0.23 * osc(j * 0.4 + s * 0.17) + 0.31 * tension;
                            quill(34 + 14 * j, -19 + 14 * j, 0.82 - 0.17 * j, r + 0.38 * j);
                        }
                    });
                    ring(0, -20, 48, hot, 2);
                    arc(0, -20, 41, 3, cool, -t * 0.4);
                    pair(() => {
                        hull([0, -17, 36, 0, 71, 54, 40, 43, 8, 64], 1);
                        line([14, -7, 37, 17, 60, 44], mid, 2);
                        page(61 + q * 5 + 3 * ready, 2 + 2 * w - 23 * tension, 0.83, 0.35 + 0.29 * b - 0.41 * tension);
                    });
                    pair((s) => {
                        loop(4, (j) => {
                            let r = pi * (0.6 + j * 0.14 + 0.08 * sin(t * 1.1));
                            let x = 46 * sin(r),
                                y = -20 + 46 * cos(r);
                            gem(x, y, 4, 8, cool, r * 0.31);
                            emit(x, y, 9, hot);
                        });
                    });
                    hood(0, -23, 1.15);
                    fold(0, 35, 1.05);
                    wrap(24 + q * 16 + 6 * kick, 1 + w + 7 * snap, 0.58 + 0.25 * b + 0.39 * tension, 0.98, () => {
                        quill(0, -10, 1, 0);
                        star(0, 43, 7, cool);
                    });
                    let N = 9 + Math.floor(9 * osc(0, 1.3));
                    loop(N, (j) => {
                        let xx = 9 + (j % 6) * 4.9,
                            yy = 20 + 7 * Math.floor(j / 6) - (j % 6) * 0.86;
                        line([xx, yy, xx + 3, yy - 0.6], shade, 1.8);
                    });
                    gem(0, 61, 6, 12);
                    break;
                case 17:
                    arc(0, -20, 51, 3, hot, t * 0.23);
                    pair((s) => {
                        loop(4, (j) => {
                            let R = 0.26 * osc(0.75 * j + s * 0.68) + 0.19 * tension;
                            wrap(17 + j * 10, -2 + 3 * j + 4 * osc(j), -0.41 - j * 0.07 + R, 1, () => {
                                shape(
                                    [0, 0, 6, 6, 11, 23, 11, 47, 2, 36, -1, 21, 0, 0],
                                    grad(0, 0, 9, 46, mid, shade, dark, shade),
                                    hot,
                                    0.77,
                                );
                                line([3, 6, 8, 39], mid, 0.84);
                            });
                        });
                    });
                    pair(() => {
                        wing(10, 3, -0.27 + 0.23 * b - 0.2 * tension, 68, 21);
                        hull([0, -14, 42, -8, 65, 22, 37, 25, 27, 51, 0, 75], 1);
                        line([12, 7, 38, 19, 19, 42, 3, 51], mid, 3);
                        ribbon(62, 26, 0.88, -0.21);
                        gear(54, 5, 15, t * 0.42);
                        wrap(0, -6 - 5 * q - 5 * snap, 0.08 * b, 1, () => {
                            hull([3, -44, 19, -64, 22, -48, 42, -63, 27, -30, 8, -28], 2);
                            gem(21, -45, 4, 12, cool, 0.41);
                            thread([6, -30, 1, -14, 17, -15, 24, -23], hot, t * 0.62);
                        });
                    });
                    hull([0, -38, 26, -25, 22, 1, 12, 18, 0, 24, -12, 18, -22, 1, -26, -25], 2);
                    pair(() => {
                        hull([0, -24, 28, -30, 24, -12, 10, -4, 0, -4], 0);
                        line([5, -12, 20, -18], cool, 2);
                        loop(3, (j) => line([4 + j * 4, -1, 4 + j * 3, 20 - j * 3], dark, 2.3));
                        wrap(46, 5 + w, -0.16 + 0.21 * q - 0.31 * tension, 1, () => {
                            hull([-10, -5, 13, -1, 30, -12, 23, 14, 8, 21], 1);
                            joint(4, 5, 6, cool);
                            sliver(19, 30, 0.32, 0.86);
                        });
                    });
                    pair(() => {
                        slit(18, 19, 15, 3, -0.46, cool);
                        thread([0, 30, 19, 76, 48, 6, 61, 17], hot, t * 0.57);
                        emit(17, -17, 9, cool, 0.43);
                    });
                    gem(0, 39, 9, 22, cool);
                    star(0, 34, 8, cool);
                    break;
                case 18:
                    pair((s) => {
                        let X = 52 + 12 * osc(s),
                            Y = -14 + 14 * osc(s, 1.53);
                        page(X, Y, 0.82, 0.39 * osc(s, 1.4));
                        thread([0, 4, 23, 25, X - 16, Y - 16, X, Y], cool, 0.7 * t);
                    });
                    ring(0, -20, 44, mid, 1.6);
                    pair(() => {
                        ribbon(14, 38, 1.17, 0.28 + 0.11 * b);
                        wrap(0, 0, -0.12 * b - 0.36 * tension, 1, () => {
                            hull([0, -22, 33, -6, 65, 45, 36, 24, 28, 59, 0, 12], 1);
                            line([26, -8, 51, 31, 31, 16, 25, 44], hot, 2);
                            sliver(42, 28, 0.21 * b - 0.42, 0.59, cool);
                        });
                    });
                    hood(0, -15, 1.17);
                    wrap(0, 13, 0.29 * q + 0.3 * tension, 1, () => key(0, 11, 0.68, 0.83));
                    pair((s) => thread([14, 4, 30, 24, 33 + 16 * q, 18, 49 + 3 * b, 50 + w], cool, 0.49 * t + 0.23 * s));
                    break;
            }
        } else {
            const thruster = (x, y, r, k = 1) =>
                wrap(x, y, r + 0.081 * osc(0.09 * x + 0.57, 1.8) + 0.23 * tension, k, () => {
                    hull([-14, -33, 6, -36, 16, -27, 15, 20, 10, 32, -11, 32, -16, 14], 1);
                    hull([-13, -32, 5, -35, 14, -25, -1, -22, -14, -18], 2);
                    poly([-9, -15, 10, -15, 9, 16, -8, 16], dark, shade);
                    loop(4, (j) => {
                        let y = j * 7 - 10;
                        line([-6, y, 6, y], osc(j * 1.64, 3.2) > 0.53 ? light : hot, 2.5);
                        line([-7, y + 2, 7, y + 2], shade, 0.86);
                    });
                    wrap(0, 13 + w * 0.5 - 6 * tension, 0, 1, () => {
                        hull([-14, -1, 14, -1, 11, 5, -11, 5], 2);
                        line([-10, 2, 10, 2], hot, 1.2);
                    });
                    line([-8, 26, 8, 26], light, 1.5);
                    line([-6, 32, 6, 32], hot, 3);
                    let H = 47 + 6 * osc(0.17 * x, 5.6) + 12 * ready;
                    shape([-7, 34, -7, 40, -2, H - 4, 0, H, 2, H - 6, 7, 40, 7, 34], grad(0, 33, 0, H, hot, hot + '00'));
                    line([-3, 34, 0, H * 0.79, 3, 34], light, 0.91);
                    shine(0, 35, 15);
                });
            const shell = (x, y, k = 1, col = hot) =>
                wrap(x, y, 0, k, () => {
                    pair(() => {
                        hull([0, -36, 26, -30, 39, 2, 22, 33, 0, 39], 1);
                        poly([0, -36, 26, -30, 39, 2, 21, -21, 0, -28], mid);
                        line([0, -31, 20, -26, 32, -4], light, 1.2);
                        line([34, 4, 20, 27, 0, 34], col, 2);
                        line([17, 22, 8, 26], mid, 2);
                    });
                    pair(() => {
                        joint(26, 10, 4, col);
                        line([2, -27, 17, -24, 23, -15], shade, 1.5);
                    });
                    eye(0, -1, 24, col, 1);
                });
            const blade = (x, y, r, k = 1) =>
                wrap(x, y, r, k, () => {
                    hull([-14, -30, 5, -42, 16, -22, 14, 9, -7, 43, -1, 4], 1);
                    joint(-4, -6, 4, cool);
                    slit(-9, -22, 9, 2, 0.29, cool);
                    emit(3, 7, 11, hot, 0.46);
                    poly([5, -42, 16, -22, 14, 9, 7, 1], light);
                    line([0, -23, 6, -8, 4, 12, -5, 34], hot, 3);
                    line([4, -29, 11, -12, 7, 12], light, 1);
                    disk(0, -22, 2, white);
                });
            const bug = (x, y, k = 1) =>
                wrap(x, y, 0, k, () => {
                    pair(() => {
                        hull([0, -29, 18, -19, 24, 6, 6, 37, 0, 26], 1);
                        line([2, -12, 15, -16, 19, 3, 7, 19], hot, 2);
                    });
                    gem(0, 0, 7, 22, cool);
                    eye(0, -17, 10);
                });
            const pane = (x, y, r, k = 1) =>
                wrap(x, y, r, k, () => {
                    hull([0, -36, 23, -23, 20, 15, 0, 39, -20, 15, -23, -23], 1);
                    line([0, -27, 17, -17, 13, 12, 0, 28, -13, 12, -17, -17, 0, -27], hot, 2);
                    pair(() => poly([0, -36, 23, -23, 17, -17, 0, -26], light));
                    gem(0, -3, 6, 16);
                    let H = 14 * b;
                    line([-11, H - 4, 0, H, 11, H - 4], light, 1.25);
                    joint(0, 21, 3, cool);
                });
            const tentacle = (x, y, r, k = 1) =>
                wrap(x, y, r, k, () => {
                    let px = 0,
                        py = 0;
                    const phase = 0.071 * x + 0.68 * y;
                    loop(19, (j) => {
                        const u = (j + 1) / 19,
                            X = u * (11 + 18 * osc(4.1 * u + phase, 1.35)) + 3 * osc(6 * u + phase),
                            Y = u * (55 + 8 * tension) + 5 * u * osc(3 * u + phase);
                        const d = 11.6 - 10.1 * u;
                        let tilt = Math.atan2(py - Y, px - X) - pi / 2;
                        line([px, py, X, Y], dark, 2 * d + 2);
                        line([px, py, X, Y], shade, 2 * d);
                        line([px - d * 0.42, py, X - d * 0.42, Y], mid, d * 0.32);
                        line([px + d * 0.36, py, X + d * 0.36, Y], black, d * 0.76);
                        if (j % 2 === 0)
                            wrap(X, Y, tilt, 1, () => {
                                oval(d * 0.54, 0, d * 0.32, d * 0.21, black, osc(3 * u + phase) > 0 ? hot : cool, 0.78);
                                line([-d * 0.73, -0.15 * d, -d * 0.23, 0.13 * d], light, 0.72);
                            });
                        px = X;
                        py = Y;
                    });
                    star(px, py, 3.2, cool);
                    shine(px, py, 9, cool, 0.29);
                });
            const cube = (x, y, k, r) =>
                wrap(x, y, r, k, () => {
                    const size = 39;
                    ngon(0, 0, size, 6, grad(0, -size, 0, size, mid, shade, dark), hot, 1.5);
                    poly([0, -39, 34, -19, 0, 0, -34, -19], grad(-29, -30, 23, -27, light, mid, hot), light);
                    poly([0, 0, 34, -19, 34, 19, 0, 39], ink, hot, 1.2);
                    line([0, 39, 0, 0, 34, -19], light, 1.2);
                    pair(() => {
                        line([6, 27, 28, 14, 28, -8, 6, 5, 6, 27], hot, 1.4);
                        slit(11, 10, 16, 3, -0.49, cool);
                        emit(28, 14, 8, cool, 0.57);
                    });
                    wrap(
                        0,
                        -20,
                        0,
                        1,
                        () => {
                            disk(0, 0, 13, deep, hot, 1);
                            radial(3, t * 1.6, () => {
                                ring(0, 0, 10, cool, 2, 0, 1.47);
                                disk(10, 0, 1.1, light);
                            });
                            disk(0, 0, 5, hot);
                            star(0, 0, 5, white);
                        },
                        0.54,
                    );
                });
            const gun = (x, y, r, k = 1, recoil = 0) =>
                wrap(x, y + 4 * osc(x * 0.21) + 8 * ready - 13 * recoil, r + 0.055 * b - 0.12 * tension, k, () => {
                    hull([-14, -36, 14, -36, 18, 14, 10, 28, -11, 28, -17, 17], 0);
                    hull([-14, -36, 14, -36, 11, 10, -10, 10], 1);
                    line([0, -30, 0, 5], hot, 4);
                    line([-6, -29, -4, 5], light);
                    loop(3, (j) => line([-14, 13 + j * 6, 14, 13 + j * 6], mid, 3));
                    oval(0, 29, 12, 5, black, hot, 2);
                    shine(0, 29, 16);
                    star(0, 29, recoil * 13 + snap * 5 + 3);
                });
            switch (i) {
                case 0:
                    pair(() =>
                        wrap(-8 + 8 * b + 7 * kick - 5 * ready, 0, 0, 1, () => {
                            hull([41, -1, 78, -1, 97, 13, 97, 43, 63, 45, 41, 32], 1);
                            line([62, 12, 95, 12], hot, 2);
                            loop(3, (j) => {
                                let x = 66 + 8 * j;
                                line([x, 22, x, 36], mid, 2);
                                line([x, 23, x, 29 + 6 * osc(j, 1.75)], hot, 2);
                            });
                            joint(89, 26, 4, cool);
                        }),
                    );
                    wrap(0, -6 - 5 * b - 5 * ready, 0, 1, () => {
                        [dark, shade, hot, light].forEach((col, j) => {
                            let d = [24, 18, 12, 2][j];
                            ring(0, -27, 32, col, d, pi, tau);
                            pair(() => line([32, -27, 32, 3], col, d));
                        });
                        shine(0, -51, 27);
                        pair(() => {
                            loop(3, (j) => {
                                let h = -18 - j * 5;
                                line([25, h, 39, h], black, 2);
                                line([27, h - 1, 31, h - 1], light, 1);
                            });
                            ring(0, -27, 29, white, 2.1, -1.52, -0.95 + b * 0.15);
                        });
                    });
                    hull([-48, -17, 47, -17, 61, -4, 61, 50, 48, 62, -48, 62, -61, 50, -61, -4], 1);
                    poly(
                        [-46, -10, 46, -10, 54, -2, 54, 47, 45, 55, -45, 55, -54, 47, -54, -2],
                        grad(0, -10, 0, 55, '#441932', '#190e25', black),
                        hot,
                        2,
                    );
                    pair(() => {
                        line([29, -3, 44, -3, 48, 2, 48, 12], light, 1.5);
                        line([28, 48, 44, 48, 48, 44, 48, 34], hot, 2);
                    });
                    pair((s) => {
                        let d = 28 + w + 4 * ready;
                        line([d, 10, d + 4, 16, d + 4, 29, d, 35], hot, 2.2);
                        joint(40, 21, 4, cool);
                        loop(2, (j) => {
                            let y = 4 + 37 * j;
                            line([17, y, 26, y], hot, 1.6);
                            let x = 21 + 4 * osc(j, 2.8);
                            disk(x, y, 1.5, light);
                        });
                    });
                    pair(() => {
                        hull([22, -17, 43, -17, 42, -23, 34, -29, 23, -26], 1);
                        line([25, -22, 36, -22], hot, 2);
                        slit(31, 48, 10, 2, 0, cool);
                    });
                    shine(0, 19, 46, hot, 0.54 + 0.32 * pulse);
                    disk(0, 16, 13, cool, light, 2);
                    poly([-6, 19, 6, 19, 12, 41, -12, 41], cool);
                    disk(0, 16, 10, light);
                    poly([-4, 19, 4, 19, 8, 38, -8, 38], light);
                    star(0, 17, 6 + q * 2);
                    break;
                case 1:
                    pair(() => {
                        wing(6, -8, -0.22 + 0.19 * q - 0.26 * tension, 73, 21);
                        thruster(61 + 4 * q, 3 + w, 0.39 + 0.23 * b, 0.93);
                        hull([4, -35, 40, -46, 69, -36, 36, -32, 17, -16], 1);
                        line([17, -30, 39, -40, 58, -37], hot, 2);
                        emit(43, -39, 10, hot);
                        thread([40, -14, 36, 12, 43, 26, 61 + q * 4, 19 + w], cool, 0.51 * t);
                    });
                    shell(0, 0, 1.15);
                    wrap(q * 5.3, w * 0.82, 0.29 * b, 1, () => {
                        disk(0, -1, 13, hot, cool);
                        line([-13, -1, 13, -1], light, 2);
                        line([0, -12, 0, 12], light, 2);
                    });
                    break;
                case 2:
                    pair((s) => {
                        tentacle(21, -3, -0.68 + 0.17 * osc(0.51 * s) - 0.36 * tension, 1);
                        tentacle(9, 3, -0.21 + 0.23 * osc(1.2 * s), 1.1);
                        tentacle(28, -14, -1.89 + 0.35 * osc(1.72 * s), 0.83);
                        wrap(0, -11, 0.11 * b + 0.22 * tension, 1, () => {
                            hull([0, -3, 32, -51, 31, -8, 15, 13], 1);
                            line([7, -3, 26, -37, 19, -1], hot, 2);
                            joint(25, -19, 4, cool);
                        });
                    });
                    eye(0, -13, 31, hot, 1);
                    arc(0, -13, 32, 3, cool, -0.55 * t);
                    fangs(11, 0.94);
                    pair(() => {
                        pupil(24, -34, 6, 3, -0.82, cool);
                        emit(21, -32, 9, cool, 0.58);
                        shape([26, -8, 38, -1, 26, 11, 15, 18], null, cool, 1.4);
                    });
                    break;
                case 3:
                    pair(() => {
                        loop(2, (j) =>
                            wrap(
                                4,
                                -12,
                                0.23 * osc(j * 0.71, 4.2) + j * 0.59 - 0.54 * tension,
                                0.78 + 0.16 * osc(j * 0.91, 4.2) + 0.1 * ready,
                                () => {
                                    poly(
                                        [0, 5, 56, -33, 86, -26, 76, -4, 42, 8],
                                        grad(5, -11, 64, 5, shade, cool + '99', hot + '55'),
                                        hot,
                                        1.5,
                                    );
                                    line([8, 3, 57, -19, 85, -26], light);
                                    line([57, -19, 76, -4], hot);
                                    loop(4, (k) =>
                                        shape([10, -1, 31, -7, 37 + k * 4, -16, 56 + k * 6, -30 + 7 * k], null, cool, 0.74),
                                    );
                                },
                            ),
                        );
                        let X = 39 - w + 10 * tension,
                            Y = -48 + 4 * q;
                        thread([10, -24, 24, -34, 23, -48, X, Y], cool, t * 1.2);
                        star(X, Y, 4);
                    });
                    gem(0, 43 + w * 0.72 + 7 * ready, 7, 27);
                    bug(0, -3, 1.28);
                    pair(() => {
                        pupil(11, -21, 9, 6, -0.34, cool);
                        loop(3, (j) => line([1, 17 + j * 5, 13 - j * 3, 14 + j * 5], j % 2 ? cool : hot, 2));
                        joint(23, -6, 4, cool);
                    });
                    break;
                case 4:
                    pair((s) => {
                        const P = osc(0.86 * s, 1.16),
                            X = 60 + P * 5 - 12 * ready,
                            Y = 19 + P * 11 + kick * 18 - 6 * ready;
                        strut([0, -19, 45 + 3 * P, -23, Y * 0.14 + X, 11 + P * 9], 12, hot);
                        thruster(48, -18, 0.2 + 0.12 * b, 0.84);
                        wrap(X, Y, 0.14 + P * 0.22 - 0.52 * tension, 1, () => {
                            hull([-22, -21, 13, -24, 24, -13, 19, 22, -15, 29, -23, 19], 1);
                            loop(3, (j) => line([-14 + j * 12, -13, -12 + j * 12, 17], hot, 6));
                            line([-19, -19, 11, -21, 20, -13], light);
                            loop(3, (j) =>
                                wrap(-13 + j * 12, 17 + 2 * osc(j), 0.13 * j - 0.2, 1, () => {
                                    hull([-5, 0, 5, 0, 5, 12, -4, 9], 1);
                                    line([-3, 3, 3, 3], cool, 1.3);
                                }),
                            );
                        });
                    });
                    shell(0, -8, 0.93);
                    pair(() => {
                        slit(25, -26, 11, 3, 0.33);
                        emit(34, -18, 12, hot, 0.38);
                    });
                    hull([-31, 9, 0, 23, 31, 9, 20, 41, 0, 52, -19, 41], 1);
                    loop(3, (j) => line([-16, 20 + j * 6, 0, 27 + j * 6, 16, 20 + j * 6], osc(j, 2) > 0 ? hot : cool, 2));
                    break;
                case 5:
                    pair(() => {
                        wing(10, 0, -0.5 - 0.22 * osc(0.82, 3.8) - 0.48 * tension, 61, 16);
                        loop(3, (j) =>
                            strut(
                                [
                                    11,
                                    2,
                                    36 + j * 12,
                                    -11 + j * 18 + 6 * osc(j),
                                    29 + j * 10 + 5 * osc(j),
                                    16 + j * 19 + 7 * osc(j, 2),
                                ],
                                4,
                                hot,
                            ),
                        );
                        blade(29 + 6 * q, 20 + w, 0.49 - 0.68 * tension, 0.62);
                    });
                    fangs(-29, -0.9);
                    bug(0, -4, 1.31);
                    pair(() => {
                        pupil(11, -23, 8, 4, -0.38, cool);
                        feather(14, -6, 39, 0.88 + 0.55 * osc(1, 2), hot);
                    });
                    pair(() => thread([12, -15, 17, -31, 21, -34, 24 + 4 * q, -39 + 4 * b], hot, t * 0.88));
                    break;
                case 7:
                    loop(3, (j) =>
                        wrap(
                            (j - 1) * (39 + 12 * b - 11 * ready),
                            (j - 1) * 23 + sin(v + j) * 11,
                            0.29 * (j - 1) + 0.21 * osc(j),
                            1,
                            () => {
                                cube(0, 0, j === 1 ? 1.03 : 0.65, b * 0.12);
                                line([-35, 1, 8, 1], hot, 2);
                                let x = -20 + 28 * osc(j);
                                line([x, 6, 42, 6], cool, 1.5);
                                emit(x, 6, 12, cool);
                            },
                        ),
                    );
                    break;
                case 8:
                    pair(() => {
                        loop(3, (j) =>
                            wing(
                                0,
                                18 - j * 16,
                                0.37 - j * 0.41 + 0.23 * osc(j * 0.81) - 0.24 * tension,
                                57 + 10 * osc(j * 0.81 + 1) - j * 5,
                                14,
                            ),
                        );
                        gem(25, 34 + w, 7, 19, cool);
                    });
                    gem(0, 0, 21, 71);
                    loop(3, (j) => {
                        let k = 0.69 * t + j * 2.1,
                            R = 26 + j * 5;
                        oval(0, 2 + 9 * j, R, 6, null, cool, 1, k, k + 4.1);
                        emit(R * cos(k), 2 + 9 * j + 6 * sin(k), 9, hot);
                    });
                    eye(0, 0, 20, hot, 1);
                    star(0, -55, 6);
                    break;
                case 9:
                    {
                        for (let j = 0; j < 4; j++) {
                            let X = -55 + j * 34 + 5 * osc(j),
                                Y = 17 - j * 10 + 8 * osc(j),
                                K = 0.61 + 0.124 * j,
                                H = 42 + 6 * j;
                            wrap(X, Y, 0.26 + 0.19 * osc(0.34 * j) + 0.21 * tension, K, () => {
                                c.globalAlpha *= 0.5 + 0.164 * j;
                                let col = j % 2 ? hot : cool;
                                if (j > 0) thread([-35, 2, -32, -23, -6, 36, 14, 13], col, t * 0.85);
                                hull([0, -H, 21, -4, 0, H, -21, 6], 1, col);
                                gem(0, 0, 15, H - 4, col);
                                shape([-19, -7, -37, 25, 5, 36, 24, 10], null, light, 1);
                                line([-17, -6, 0, -14, 17, -1], cool, 2.1);
                                emit(0, -14, 12, hot);
                                pupil(0, 0, 12, 6, -0.13, col);
                                line([0, 8, 0, H - 13], mid, 1.3);
                            });
                        }
                    }
                    break;
                case 10:
                    {
                        for (let j = 0; j < 3; j++) {
                            const X = (j - 1) * (38 + 7 * osc(j) - 13 * ready),
                                Y = -12 + j * 12 + 9 * osc(j);
                            wrap(X, Y, -0.26 + 0.12 * osc(0.5 * j), 0.93, () => {
                                c.globalAlpha *= 0.4 + 0.3 * j;
                                let col = j === 0 ? cool : hot;
                                hull([0, -52, 28, -30, 32, 5, 17, 29, 0, 49, -17, 29, -32, 5, -28, -30], 1, col);
                                pair(() => {
                                    hull([0, -50, 32, -29, 28, -14, 0, -30], 2, col);
                                    line([4, 17, 22, 6, 16, 28, 0, 43], col, 2);
                                    pupil(13, -6, 10, 5, -0.44, col);
                                });
                                pair(() => {
                                    joint(22, 6, 4, col);
                                    thread([5, 8, 19, 7, 18, 22, 2, 40], col, t * 0.76 + 0.12 * j);
                                    emit(13, -7, 10, col);
                                });
                                slit(-6, 18, 12, 3, 0.03, col);
                                gem(0, -24, 6, 13, col);
                                emit(0, -17, 11, col);
                            });
                        }
                    }
                    break;
                case 11:
                    {
                        pair((s) => {
                            const Lift = 7 * osc(s * 1.24) + 7 * snap,
                                trail = 6 * osc(s * 1.17, 4);
                            strut([0, -11, 38, -6, 60, Lift], 9, cool);
                            thruster(61, Lift, -0.24 + b * 0.22, 0.83);
                            wing(18, -9, -0.31 - 0.17 * q - 0.34 * tension, 63, 18, cool);
                            let xx = 23 + q * 7;
                            strut([14, 2, 28, 16, xx, 38 + Lift * 0.46], 7, hot);
                            oval(xx, 40 + Lift * 0.46, 12, 5, black, cool, 2);
                            emit(xx, 40 + Lift * 0.46, 12 + trail, hot, 0.54);
                        });
                        hull([-36, -12, -24, -43, 23, -43, 37, -12, 27, 21, 0, 33, -27, 21], 1);
                        hull([-22, -32, 23, -32, 29, -12, 17, -4, -17, -4, -29, -12], 0, hot);
                        pair(() => {
                            joint(30, -10, 5);
                            line([8, -38, 23, -38, 27, -33], cool, 1.8);
                            slit(13, 8, 11, 2, -0.18);
                            gem(22, 19, 4, 10, cool, 0.5);
                        });
                        line([-21, -17, 0, -12, 21, -17], hot, 3.3);
                        emit(16 * b, -15, 13, hot);
                        slit(-10, 4, 20, 3, 0, cool);
                        gem(0, 30, 7, 16, cool);
                    }
                    break;
                case 12:
                    pair(() => {
                        wing(7, -11, 0.26, 59, 21);
                        blade(61 + w, -1 + 8 * b, 0.36 * q + 0.26 * tension, 1.22);
                        blade(39 + q * 6, 14 - w, -0.31 - 0.21 * b - 0.4 * tension, 1.1);
                    });
                    hull([-24, -24, 0, -44, 25, -24, 18, 28, 0, 51, -18, 28], 1);
                    pair(() => {
                        pupil(10, -12, 9, 5, -0.34, cool);
                        line([4, 3, 14, 8, 6, 29], hot, 2.7);
                        thread([16, 8, 33, 12, 41, 2, 60 + w, -1 + 8 * b], cool, t * 0.84);
                    });
                    gem(0, -38, 8, 18);
                    gem(0, 20, 4, 24, cool);
                    break;
                case 13:
                    pair(() => {
                        pane(56 + 7 * q - 13 * ready, 9 * b, -0.17 + 0.22 * b, 1.31);
                        hull([0, -34, 29, -42, 34, 21, 0, 49], 1);
                        line([0, -22, 23, -33, 22, 13, 0, 35], hot, 2);
                    });
                    eye(0, -6, 20);
                    fangs(18, 0.9);
                    pair(() => {
                        pupil(22, -19, 8, 5, -0.36);
                        slit(17, 13, 13, 3, -0.59, cool);
                        emit(21, -18, 11, cool, 0.38);
                    });
                    star(0, -7, 7);
                    break;
                case 14:
                    pair(() => {
                        gem(42 + 8 * b - 6 * ready, 1 + 9 * q, 9, 39, hot, 0.35 + 0.2 * q);
                        hull([0, -16, 21, -38, 34, -30, 34, 3, 0, 46], 1);
                        poly([0, -8, 16, -24, 25, -17, 25, 0, 0, 31], hot, light);
                        line([8, 3, 13, -6, 17, 4, 26, 3], light, 2);
                    });
                    let h =
                        0.5 +
                        0.28 * Math.pow(0.5 + 0.5 * sin(v * 1.75), 8) +
                        0.16 * Math.pow(0.5 + 0.5 * sin(v * 1.75 + 0.96), 8);
                    ring(0, 0, 51 * h, hot, 2);
                    pair(() => {
                        let x = 42 + 8 * b - 6 * ready;
                        thread([12, -12, 18, -21, 28, -26, x - 3, -6], cool, t * 0.84);
                        disk(x - 3, -6, 2, light);
                    });
                    arc(0, 0, 54, 2, hot, t * 0.5);
                    shine(0, 0, 42);
                    star(0, 0, 8 + q * 2);
                    break;
                case 15:
                    {
                        pair(() => {
                            let K = 46 + 10 * osc(0.74) - 21 * ready;
                            wrap(K, -11 + q * 8, 0.21 * osc(0.17), 1, () => {
                                hull([-12, -28, 15, -47, 29, -18, 22, 25, 5, 48, -10, 28], 1, cool);
                                line([16, -39, 22, -17, 14, 20, 4, 34], hot, 3.54);
                                joint(5, 1, 9, cool);
                                slit(0, -16, 11, 3, -0.44, hot);
                            });
                        });
                        hull([0, -45, 46, -31, 39, 23, 0, 62, -39, 23, -46, -31], 1, hot);
                        hull([0, -35, 36, -24, 30, 18, 0, 51, -30, 18, -36, -24], 0, cool);
                        pair(() => {
                            line([0, -27, 28, -18, 24, 12, 0, 40], hot, 3);
                            shape(
                                [0, -33, 8, -13, 8, 5, 0, 39, 25, 7, 17, -19, 0, -33],
                                grad(0, -24, 0, 36, cool, shade, black),
                                hot,
                            );
                            joint(26, -18, 3.6, cool);
                        });
                        gem(0, 1, 8, 24, cool);
                        emit(0, 1, 18, hot);
                    }
                    break;
                case 16:
                    radial(6, 0.53 * t + 0.39 * tension, (j) => {
                        blade(0, -42 + 6 * osc(j), 0.58 + 0.27 * osc(j + 0.8), 0.67);
                    });
                    radial(3, -0.64 * t, () => sliver(0, -47, 0.42, 0.89, cool));
                    ngon(0, 0, 41, 6, deep, hot, 2);
                    radial(3, 0.22 * t, (j) => {
                        hull([0, -34, -8, -16, 1, -21, 11, -11, 9, -23], 1, cool);
                        joint(1, -27, 3);
                        line([7, -27, 18, -20], hot, 2);
                    });
                    ring(0, 0, 34, mid, 1);
                    eye(0, 0, 14);
                    break;
                case 17:
                    radial(4, -0.39 * t, (j) =>
                        wrap(0, 8 * osc(j) + 7 * snap, 0.09 * b, 1, () => {
                            hull([-13, -60, 13, -60, 16, -19, 30, -9, -26, -9, -16, -21], 1);
                            gem(0, -41, 9, 25);
                            star(0, -41, 4);
                            pair(() => {
                                shape([12, -52, 26, -46, 24, -23, 13, -22], null, hot, 2);
                                joint(14, -24, 4, cool);
                            });
                            emit(0, -36, 12, hot, 0.58);
                        }),
                    );
                    disk(0, 0, 23, black, hot, 2);
                    line([-14, 0, 14, 0], hot, 8);
                    line([0, -14, 0, 14], hot, 8);
                    shine(0, 0, 24);
                    radial(4, 0.44 * t, () => {
                        ring(0, 0, 28, light, 1.23, 0, 0.61);
                        disk(28, 0, 2, hot);
                    });
                    break;
                case 18:
                    pair((side) =>
                        wrap(35, 12, 0.35 + 0.25 * osc(side * 0.47) - 0.58 * tension, 1, () => {
                            wing(0, 0, 0, 45, 14, hot);
                            feather(4, 2, 38, 0.45 - 0.27 * q, cool);
                            joint(8, 3, 5, cool);
                            line([13, 2, 33, -7], cool, 1.6);
                        }),
                    );
                    // Articulated recorder dish to the left, short aerial opposite.
                    wrap(-33, -22, -0.14 + 0.32 * b + 0.27 * tension, 1, () => {
                        strut([0, 0, -12, -11, -19, -23], 5, hot);
                        wrap(-19, -23, -0.52 + 0.28 * q - 0.34 * tension, 1, () => {
                            shape([-18, 0, -18, 19, 15, 16, 18, 0], grad(0, 0, 0, 15, light, mid, shade, black), hot, 1.33);
                            oval(0, 0, 19, 6, deep, mid, 1.32);
                            oval(0, 0, 13, 3, null, hot, 0.91);
                            line([0, 0, 0, -14], light, 1.6);
                            emit(0, -14, 10, cool);
                        });
                    });
                    let d = 47 + 6 * q;
                    shape([0, 0, d, -22, d, -47, d + 5, -50], null, hot, 1.71);

                    pair(() => {
                        wing(12, -5, 0.33 + b * 0.13 - 0.53 * tension, 68, 19);
                        gem(47 + w, -22 + 7 * q - 10 * ready, 5, 16, cool, 0.58 + 0.45 * ready);
                    });
                    arc(0, 0, 43, 4, hot, t * 0.53);
                    eye(q * 8, 0, 34, hot, 1);
                    pair(() => {
                        slit(31, -5, 13, 3, 0, cool);
                        joint(50, 10, 5);
                        line([18, 27, 33, 19, 45, 20], cool, 1.3);
                    });
                    wrap(0, 31, 0.24 * q + 0.45 * tension, 0.86, () => {
                        gun(0, 10, 0, 0.81);
                        joint(0, -3, 6, cool);
                    });
                    thread([24, -25, 49, -32, 38, -46, 54, -53 + q * 4], hot, t * 0.92);
                    emit(54, -53 + q * 4, 9, hot);
                    break;
                case 19:
                    pair((side) => {
                        let X = 43 + w;
                        wrap(19, -7, -0.46 - 0.23 * osc(0.44 * side) - 0.33 * tension, 1, () => {
                            shape(
                                [4, -7, 11, -38, 47, -39, 63, -9, 40, -8, 21, 2, 4, -7],
                                grad(6, -15, 37, -3, black, shade, mid, cool + '76'),
                                hot,
                                1.25,
                            );
                            line([12, -8, 33, -17, 58, -12], cool, 1.34);
                            line([24, -14, 34, -25, 42, -21], hot, 1.1);
                            loop(3, (j) => {
                                let X = 23 + j * 8,
                                    Y = -17 + (j === 1 ? -5 : 2);
                                ngon(X, Y, 5, 6, deep + '44', light, 0.84);
                            });
                            disk(37, -15, 2, light);
                        });
                        // Breathing vents shed motes in staggered waves.
                        loop(7, (j) => {
                            let u = (t * 0.49 + j * 0.14 + side * 0.24 + ready * 0.22 + 2) % 1;
                            let xx = X + u * (21 + 13 * osc(0.51 * j + 0.1 * side)),
                                yy = 6 + 7 * osc(j * 2) + u * (49 + 9 * sin(j * 2));
                            c.save();
                            c.globalAlpha *= Math.pow(sin(u * pi), 0.72);
                            let R = (2.6 + 1.5 * osc(j * 3.47)) * (1.26 - 0.52 * u);
                            disk(xx, yy, R, mid, j % 2 ? cool : hot, 1.15);
                            if (j % 2) emit(xx, yy, R * 2.6, hot, 0.31);
                            else disk(xx + 0.5, yy - 0.6, R * 0.56, white);
                            c.restore();
                        });
                    });

                    radial(3, 0.23 * b + 0.42 * ready, (j) => {
                        let k = (j === 1 ? 0.62 : 1) + 0.19 * osc(j + 0.57),
                            y = -32 - 5 * osc(j) - 9 * snap;
                        thread([0, 0, -8, -12, 4, y + 3, 0, y], hot, t * 0.95 + j * 0.36);
                        wrap(0, y, 0.25 * q + 0.2 * j, k, () => {
                            ngon(0, 0, 29, 6, deep, hot, 2);
                            ngon(0, 0, 23, 6, grad(-16, -29, 0, 20, mid, shade, dark), light);
                            radial(3, 0, () => {
                                line([8, -20, 20, -10, 20, -3], cool, 1.4);
                                disk(20, -3, 1.4, white);
                            });
                            pupil(0, 0, 14, 9, -0.18, cool);
                            shape([-9, 9, 2, 7, 12, 11, 0, 19], null, hot, 2);
                        });
                    });
                    pair(() => {
                        let r = 0.46 + 0.39 * q - 0.34 * tension;
                        wrap(4, 12, -r, 1, () => {
                            hull([-5, -1, 9, -1, 7, 21, -2, 37], 1, cool);
                            line([-1, 8, 0, 29], hot, 2.3);
                        });
                    });
                    eye(0, 0, 17);
                    inkdrop(-3, 44 + w, 0.78);
                    inkdrop(38, 49 - w, 0.64, cool);
                    break;
                case 20:
                    {
                        arc(0, 0, 48, 4, cool, t * 0.53);
                        teeth(57, 25, -t * 0.46);
                        pair((s) =>
                            wrap(49 + w + 6 * snap, 10 * q, 0.24 * b, 1, () => {
                                hull([-8, -37, 12, -52, 23, -18, 19, 19, -7, 36], 1);
                                slit(-3, -15, 17, 5, -0.36, cool);
                                joint(5, 16, 5, hot);
                            }),
                        );
                        wrap(0, 0, 0.36 * b + 0.55 * ready, 1, () => {
                            ngon(0, 0, 41, 4, deep, hot, 2);
                            radial(3, 0.44 * t, (j) => {
                                let B = -18 - 4 * osc(j);
                                hull([0, B - 19, 9, B - 3, 8, B + 14, -7, B + 14, -7, B - 3], 1);
                                slit(-5, B, 10, 3, 0, cool);
                            });
                            eye(0, 0, 13, hot, 1);
                            radial(4, 0, () => {
                                joint(0, -37, 4, cool);
                                gem(0, -48, 4, 10, hot);
                                emit(0, -37, 11, cool);
                            });
                        });
                    }
                    break;
                case 21:
                    pair((s) => {
                        loop(3, (j) =>
                            strut(
                                [
                                    15,
                                    5,
                                    42 + j * 11 - 7 * ready,
                                    -44 + j * 22 + 7 * osc(j + s),
                                    85 - j * 13 + 5 * osc(j + s) - 11 * ready,
                                    3 + j * 24 + sin(v + j * 2 + s) * 11 + 12 * tension + (s === 1 ? -10 : 5),
                                ],
                                7,
                                s === 1 ? shade : hot,
                            ),
                        );
                    });
                    wrap(0, 4, 0.32, 0.97, () => {
                        bug(0, 0, 1.3);
                        fangs(24);
                    });
                    thread([16, -12, 22, -30, 32, -15, 36, 18], hot, t);
                    star(36, 18, 7 + q * 4);
                    pair((s) => {
                        let xx = 66 + 8 * b;
                        feather(12, -20, 0.78 * xx, 0.17 * q - 0.34 * tension, s > 0 ? mid : cool);
                        joint(37, 0, 5);
                        if (s < 0) {
                            blade(xx, 19 + w, 0.15 * q, 0.67);
                        } else {
                            line([35, -5, 43, 6, 54, 2], hot, 2);
                            emit(54, 2, 12, hot);
                        }
                    });
                    break;
                case 22:
                    pair(() => {
                        thruster(46 + w, 8 * q, 0.43 + 0.24 * q);
                        wing(5, -19, -0.23 + 0.23 * b - 0.37 * tension, 63, 12);
                    });
                    pair(() => thread([0, 6, 23, 24, 57, 24 + w, 65, 14 + w], hot, t * 0.6));
                    cube(0, -10, 1.04, 0.24 * b);
                    gem(0, 34, 12, 27);
                    line([-36, 7, 24, 7], hot, 3);
                    line([7, 14, 37, 14], light);
                    break;
                case 23:
                    pair((s) => {
                        let recoil = (j) =>
                            Math.max(0, 1 - Math.abs(action - (0.43 + 0.15 * j + (s > 0 ? 0.075 : 0))) * 10);
                        wing(13, 4, -0.28 + 0.25 * b - 0.39 * ready, 51, 22);
                        gun(59, 10, 0.22 + 0.17 * q, 1.24, recoil(0));
                        gun(26, 23, 0.12 + 0.12 * b, 1.2, recoil(1));
                    });
                    pair(() => {
                        loop(2, (j) => {
                            let x = 26 + 33 * j,
                                y = 17 - 11 * j - 4 * osc(j);
                            slit(x - 10, y, 14, 3, -0.21, cool);
                            joint(x + 11, y + 8, 5);
                            thread([18, -27, 23, -48, 63, -39, x, y - 7], hot, t * 0.71);
                            emit(x, y + 8, 16, hot, 0.47);
                        });
                    });
                    shell(0, -21, 0.91);
                    pair(() => {
                        slit(16, -43, 12, 2, -0.36, cool);
                        line([0, -52, 19, -47, 26, -35], hot, 1.8);
                    });
                    emit(0, -21, 15, hot);
                    break;
                case 24:
                    pair(() => {
                        blade(70 + w, 5 * b, 0.23 * q, 0.81);
                        pane(42 + 9 * b - 12 * ready, -5 * w * 0.4, -0.23 + 0.21 * q, 1.43);
                    });
                    hull([-28, -13, 27, -13, 33, 37, 0, 62, -32, 37], 1);
                    loop(4, (j) => {
                        let h = 4 + j * 11 + 3 * osc(0.7 * j);
                        hull([-27, h, 0, h + 6, 27, h, 22, h + 9, 0, h + 16, -22, h + 9], 1, j % 2 ? cool : hot);
                    });
                    eye(0, -28, 19, hot, 1);
                    break;
                case 25:
                    pair(() => {
                        wing(19, 12, -0.16 + 0.24 * b - 0.3 * tension, 56, 21, cool);
                        hull([0, -4, 44, 12, 24, 44, 0, 60], 1);
                        line([4, 37, 26, 21], hot, 2);
                    });
                    wrap(0, -2 + w, 0.11 * q, 1, () => {
                        hull([-26, -26, 26, -26, 17, 19, 0, 33, -17, 19], 1);
                        pupil(0, -4, 17, 5, 0, cool);
                        slit(-7, 9, 13, 3, 0, hot);
                        hull([-51, -31, 0, -57, 51, -31, 30, -14, -30, -14], 1);
                        line([-44, -28, 0, -42, 44, -28], hot, 2);
                        pair(() => {
                            loop(3, (j) => line([12 + 6 * j, -30 - 2 * j, 16 + 6 * j, -28 - 2 * j], light, 1.65));
                            joint(20, -17, 4, cool);
                            slit(25, 13, 12, 3, 0.38, hot);
                            thread([21, -14, 44, -4, 22, 27, 30, 24], cool, t * 0.66);
                            emit(21, -12, 8, hot);
                        });
                        gem(0, -33, 6, 13);
                        emit(0, -29, 17);
                        line([-25, -10, 0, -7, 25, -10], cool, 1.6);
                        emit(8 * q, -6, 13, cool);
                        gem(0, 45, 4, 10, cool);
                    });
                    break;
                case 26:
                    pair(() => {
                        wing(3, -19, -0.31 + 0.31 * osc(0, 3.3) - 0.53 * tension, 73, 21);
                        wing(3, -3, 0.52 + 0.3 * osc(0.97, 3.3) - 0.53 * tension, 58, 25);
                        thruster(39, -4, 0.22, 0.59);
                    });
                    pupil(0, -18, 20, 10, -0.05, hot);
                    pair(() => {
                        hull([0, -7, 25, -22, 20, 21, 0, 43], 1);
                        slit(3, 8, 13, 4, -0.22, cool);
                        thread([0, -18, 20, -39, 17, -29, 29 + w, -49], cool, t * 0.8);
                        emit(29 + w, -49, 9, hot);
                    });
                    fangs(35, 0.92);
                    break;
                case 27:
                    pair(() => {
                        wing(8, 9, -0.29 + 0.21 * b, 69, 16);
                        blade(53 + w, 14 + q * 11, 0.18 + 0.35 * q + 0.58 * ready, 0.9);
                        hull([0, -19, 31, -52, 28, 28, 0, 56], 1);
                    });
                    hood(0, -6);
                    pair(() => {
                        let y = 26 + w * 0.2;
                        ring(21, y, 7, cool, 2, pi, 2 * pi);
                        hull([12, y, 29, y, 29, y + 12, 12, y + 12], 1);
                        line([20, y + 4, 20, y + 9], hot, 3);
                        pupil(9, -9, 7, 3.9, -0.23, cool);
                    });
                    gem(0, 36, 11, 19, cool);
                    hull([-29, -26, 0, -60, 29, -26, 0, -36], 2);
                    break;
                case 28:
                    // A ratchet on the left and a hinged hit flag on the right.

                    wrap(-53, -7, 0.23 * b + 0.53 * ready, 1, () => {
                        gear(0, 0, 20, t * 1.3 + tension * 0.72);
                        hull([-8, -18, 6, -18, 10, 18, -7, 21, -12, -2], 1);
                        slit(-6, -8, 13, 4, 0.05, cool);
                        joint(-3, 8, 5, hot);
                    });
                    wrap(47, 1, 0.11 + 0.16 * b + 0.99 * snap - 0.24 * tension, 0.856, () => {
                        line([0, 0, 2, -60], deep, 6);
                        line([0, 0, 2, -60], mid, 4);
                        line([0, 0, 2, -60], cool, 1.4);
                        disk(2, -60, 3, light, cool, 1.1);
                        let drift = w * 0.84;
                        shape(
                            [
                                2,
                                -56,
                                11,
                                -61,
                                19,
                                -53,
                                34,
                                -52 + drift,
                                29,
                                -48 + drift,
                                25,
                                -45,
                                25,
                                -42,
                                29,
                                -39,
                                30,
                                -37,
                                32,
                                -32 + drift,
                                22,
                                -32 + drift,
                                16,
                                -39,
                                2,
                                -35,
                            ],
                            grad(4, -58, 32, -34, '#ffcc4d', '#f24849', '#801b47'),
                            cool,
                            1.1,
                        );
                        line([6, -53, 16, -51, 21, -48 + drift * 0.42], white, 2);
                        joint(0, 0, 6, cool);
                    });
                    let Y = 41 - 9 * ready + 7 * b;
                    hull([-34, Y - 15, 32, Y - 15, 25, Y + 12, -25, Y + 12], 1);
                    slit(-17, Y + 3, 34, 2, 0, hot);

                    pair(() => {
                        strut([0, 5, 55, 5, 65 + 10 * q, 42 + 9 * b], 9, mid);
                        joint(55, 5, 8, hot);
                    });
                    pair(() => {
                        let X = 65 + 10 * q,
                            Y = 42 + 9 * b;
                        hull([X - 13, Y - 5, X + 5, Y - 11, X + 13, Y + 6, X - 22, Y + 6], 1);
                        line([X - 15, Y + 3, X + 4, Y + 3], cool, 2.6);
                        joint(56, 5, 10, cool);
                    });
                    wrap(0, -5, 0, 1, () => {
                        c.scale(0.94 + 0.06 * b, 0.89 + 0.1 * q - 0.34 * snap);
                        arc(0, 0, 48, 5, hot, 0.5 * b);
                        disk(0, 0, 41, grad(0, -41, 0, 41, shade, deep, black), mid, 2);
                        loop(3, (j) => ring(0, 0, 12 + j * 10, j === 1 ? cool : hot, 4));
                        radial(8, t * 0.41, () => {
                            line([0, -42, 0, -35], light, 1.5);
                            disk(0, -40, 2, hot);
                        });
                        radial(4, 0.81 + 0.24 * q, () => {
                            hull([-8, -51, 8, -51, 3, -36, -4, -36], 1, cool);
                            line([-3, -46, 3, -46], light, 1.7);
                        });
                        eye(0, 0, 10, cool);
                        emit(0, 0, 12, cool);
                    });
                    break;
            }
        }
        if (flash > 0.001) {
            c.save();
            c.globalAlpha *= flash;
            const radius = 13 + (1 - flash) * 37;
            shine(0, 0, radius + 17, hot, 0.65);
            wrap(0, 0, 0.27 * (i + v), 1, () => {
                star(0, 0, flash * 11, cool);
                star(0, 0, flash * 4, light);
            });
            radial(5, -v * 0.31, (j) =>
                poly([-1, -radius - 2, 0, -radius - flash * (17 + 6 * sin(j)), 1, -radius + 2], hot),
            );
            c.restore();
        }
        c.restore();
    }
    return { names, draw };
})();

function adorn(g, a, t, c) {
    const { tr, mir, fade, el, l, path, dot, reg, arch, neon, spark, aura } = brush(g);
    if (a === 0) reg(0, 0, 89, 6, '#1ad5ff17', '#6aeaff', 1.1, t * 0.08);
    if (a === 1)
        for (let j of [0, 1, 2]) {
            let k = (t * 0.56 + j / 3) % 1;
            fade(sin(PI * k), () => el(0, 68 - k * 112, 78, 10, null, '#74ffb3', 1.4));
        }
    if (a === 2)
        mir(() => {
            for (let j = 0; j < 3; j++) arch(53, 0, 35 + 8 * j, -0.62, 0.62, '#ff9983', sin(j - t * 4) + 1.4);
        });
    if (a === 3)
        mir(() => {
            for (let j of [0, 1]) l([97 + 5 * j, -23, 86 + 5 * j, 0, 97 + 5 * j, 23], '#7ffaff', 2.2);
        });
    if (a === 4)
        for (let j = 0; j < 12; j++)
            fade(0.6, () => l([-97 + 40 * sin(t + j), -63 + j * 11, 64 + 48 * cos(t + j), -63 + j * 11], '#d87aff', 1.4));
    if (a === 5)
        for (let j = 0; j < 2; j++)
            tr(0, 0, j * PI + t * 0.55, () => {
                reg(87, 0, 12, 4, '#1b0730', '#f9aeff', 1);
                reg(87, 0, 6, 4, c);
            });
    if (a === 6)
        mir(() => {
            for (let j = 0; j < 6; j++) el(26 + j * 13, 24 + j * 10, 11, j % 2 ? 5 : 3, null, '#ffc264', 1.6, 0.66);
        });
    if (a === 7)
        for (let j = 0; j < 12; j++)
            tr(0, 0, (j * TAU) / 12, () => {
                let X = 70 + 16 * cos(t * 3 + j);
                spark(X, 0, 3.6, '#ff3768');
            });
    if (a === 8)
        mir(() => {
            neon([77, -58, 67, -39, 79, -30, 56, -11], '#ffbe76');
            neon([80, 52, 63, 48, 64, 33, 41, 27], '#ffbe76');
        });
}

export { brush, ink, twin, cut, sat, mix, noi, PI, TAU, source };
const rigs = [source, street, street, forge, forge, source, source];
// Watchtower, Sunwatch, Siphon Queen, Blast Giant, Needle Queen, Fourth Fold, Paper Reaper.
const variants = [1, 0, 0, 0, 1, 0, 1];
const leaders = new Map(Object.entries(BOSS_DATA).map(([sector, data]) => [data.name, Number(sector)]));
leaders.set('CAGE GUARDIAN', 0);
leaders.set('WATCH DRONE', 0);
const bodies = new Map();
for (const [b, rig] of rigs.entries()) {
    rig.names[b].forEach((name, i) => bodies.set(name.toUpperCase(), { b, i, boss: false, v: 0, p: 0 }));
}
export function enemyDesign(entity, sector = 1, visible = entity) {
    if (!entity) return null;
    const name = entity.name;
    if (entity.isBoss || name === 'WATCH DRONE') {
        const b = leaders.get(name) ?? entity.bossData?.spireBossVisualSector ?? sector;
        if (variants[b] === undefined) return null;
        // A healed boss retains its phase. The contact snapshot also holds the
        // previous phase during wind-up, even when the hit crossed a threshold.
        const p = Math.min(b === 6 ? 3 : 2, (visible.phase || 1) - 1);
        return { b, v: variants[b], boss: true, p, i: 0 };
    }
    const key = String(name)
        .replace(/\s+\d+$/, '')
        .toUpperCase();
    const design =
        key === 'ECHO' && entity.isPlayerSide === false ? { b: 0, i: 10, p: 0, boss: false, v: 0 } : bodies.get(key);
    if (!design) return null;
    return entity.isElite ? { ...design, elite: true, trait: ELITE_AFFIXES.indexOf(entity.affixes?.[0]) } : design;
}
export function paintEnemyArena(g, design, t, w, h) {
    const { b, v, p } = design;
    g.save();
    g.scale(w / 390, h / 694);
    arena(g, b, v, p, t);
    const { box, grad, aura } = brush(g);
    box(0, 0, 390, 694, grad(0, 0, 0, 694, '#06041977', '#0706226e', '#06061e66', '#07071d55'));
    aura(195, 198, 173, '#040719', 0.74, 0.75);
    g.restore();
}
export function paintWatchTower(g, t, motion) {
    g.save();
    g.scale(0.76, 0.63);
    beast(g, 0, variants[0], 0, t, motion.m, motion.u);
    g.restore();
}
// Boss shapes are authored with circular bearings. Keep one scale as allies
// arrive or die, and compensate for the field's non-square logical pixels.
export const BOSS_SCALE = 2.4;
export const bossOffset = -10;
// Place boss HP in the free middle of the toolbar, above attack warnings.
export const healthBarTop = entity => entity.isBoss ? 80 : entity.y - entity.radius - 46;
export function bossScaleY(canvas) {
    const { width, height } = canvas || {};
    return width && height ? BOSS_SCALE * (width / CONFIG.CANVAS_WIDTH) / (height / CONFIG.CANVAS_HEIGHT) : BOSS_SCALE;
}
export function paintEnemy(g, design, t, motion, summon = false, heightScale = BOSS_SCALE) {
    const { b, v, i, p, boss, elite, trait } = design;
    const { u, m, mirrored } = motion;
    g.save();
    if (boss) {
        g.translate(0, bossOffset);
        g.scale(BOSS_SCALE, heightScale);
        beast(g, b, v, p, t, m, u, mirrored);
    } else {
        const factor = summon ? 0.85 : elite ? 2.12 : 1.78;
        g.scale(factor, Math.min(1.66, factor));
        const { fade, tr, grad, path, aura } = brush(g);
        if (elite) {
            fade(0.9, () => {
                for (const side of [-1, 1])
                    tr(0, 0, side === 1 ? 0 : PI, () => {
                        for (let j = 0; j < 3; j++) {
                            const angle = sin(t * 1.4 + j * 0.96) * 0.26 + j * 0.27 - 0.3;
                            tr(0, 0, angle, () => {
                                const x = 99 + 5 * sin(t * 2 + j * 0.7);
                                path(
                                    [x + 8, -6, x + 14, 0, x, 14, x + 4, 1],
                                    grad(x, -7, x, 16, '#ffe8a9', '#b46533', '#493844'),
                                    '#ffd770',
                                    0.65,
                                );
                                aura(x, 3, 18, '#ffb13f', 0.31);
                            });
                        }
                    });
            });
        }
        rigs[b].draw(g, b, i, t, u);
        if (elite && trait >= 0) fade(0.52, () => adorn(g, trait, t, ink[b]));
    }
    g.restore();
}
