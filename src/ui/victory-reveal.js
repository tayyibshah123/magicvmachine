import { AudioMgr } from '../audio.js';
import { CONFIG, PLAYER_CLASSES, getSpireSector } from '../constants.js';
import { brush, cut, enemyDesign, mix, noi, paintEnemy, paintEnemyArena, sat, TAU } from '../effects/enemy-art.js';
import { paintOperator } from '../effects/facets.js';
import { equippedStyle } from './mastery.js';
import { Perf } from '../services/perf.js';

const { sin, cos } = Math;
const colours = {
    tactician: '#69f8ff', sentinel: '#ffe4ad', arcanist: '#dcabff',
    bloodstalker: '#ff627a', annihilator: '#ffab4a', summoner: '#79ffbe'
};
const locations = ['', 'Downtown Glass', 'Cryo Docks', 'Foundry Ravine', 'Hive Vectors', 'The Source'];
const out = (x, a, b) => 1 - (1 - sat((x - a) / (b - a))) ** 3;
const between = (x, a, b, c, d) => cut(x, a, b) * (1 - cut(x, c, d));
const playing = new WeakMap();
// Stable spark paths across frames without drawing from the run's random stream.
const sparks = Array.from({ length: 133 }, (_, i) =>
    Array.from({ length: 5 }, (_, j) => noi(i * 5 + j + 155)));

export function victoryCue(name) {
    try { return AudioMgr.playSound('reward-' + name); }
    catch { /* A missing audio device cannot delay the reward. */ }
}

export function paintVictoryBadge(canvas, classId, boss) {
    if (!canvas || typeof Path2D === 'undefined') return;
    canvas.width = 500;
    canvas.height = 134;
    const g = canvas.getContext('2d');
    if (!g) return;
    g.scale(2, 2);
    const { tr, mir, path, grad, dot } = brush(g);
    const edge = colours[classId] || colours.tactician;
    tr(125, 34, 0, () => {
        g.shadowColor = '#001124';
        g.shadowBlur = 9;
        mir(() => {
            for (let j = 0; j < 3; j++) {
                const d = j * 5, arm = 97 - j * 19;
                path([19,-10+d, arm-14,-16+d*1.5, arm,-22+d*1.5, arm-13,-10+d*1.5, 22,-4+d],
                    grad(22,0,arm,0, '#421c25', boss ? '#ffb542' : edge, '#fff7d6'), '#fff5b9', .6);
            }
        });
        dot(0,0,29, '#090d22fa', boss ? '#ffda87' : edge, 1.6);
    });
    paintOperator(g, classId, 125, 35, 22, 0, .4, { victory: 1, time: 1500, style:equippedStyle(classId) });
}

// The arena, medallion and type all share the combat artist's 390 x 694 stage.
function stage(g, { boss, elite, sector, enemyName, classId, archive }) {
    const { tr, mir, fade, box, path, l, grad, aura, arch, dot } = brush(g);
    const low = Perf.tier === 'low';
    const style = equippedStyle(classId);
    const tint = colours[classId] || colours.tactician;
    const operator = PLAYER_CLASSES.find(c => c.id === classId)?.name || 'Tactician';
    const spire = archive ? null : getSpireSector(sector);
    const name = archive ? 'The Archive' : (spire?.name || locations[sector] || enemyName);
    const foe = { name: enemyName, isBoss: boss, isElite: elite, phase: boss ? 3 : 1 };
    const design = enemyDesign(foe, spire?.boss || sector);
    const result = boss ? 'CLEARED' : elite ? 'ELITE DEFEATED' : 'COMBAT WON';
    const heading = 'SECTOR  ' + (archive ? 'X' : String(sector).padStart(2, '0')) + '   /   ' + result;
    const title = (boss || elite) && enemyName ? enemyName + ' defeated' : name;
    const next = boss && !archive && locations[sector + 1];
    const subtitle = next ? next + ' unlocked' : operator;
    const vertical = (top, bottom, ...stops) => grad(0, top, 0, bottom, ...stops);
    const backdrop = vertical(0, 660, '#080826', '#29182b', '#100d22', '#070719');
    function star(x, y, r, colour) {
        path([x,y-r, x+r*.16,y-r*.12, x+r*.77,y, x+r*.1,y+r*.1, x,y+r,
            x-r*.1,y+r*.1, x-r*.77,y, x-r*.13,y-r*.1], colour);
    }
    function caption(text, y, size, spacing, colour, display = false) {
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = display ? '900 ' + size + 'px Orbitron, sans-serif' : '700 ' + size + 'px Rajdhani, sans-serif';
        g.letterSpacing = spacing + 'px';
        g.fillStyle = colour;
        g.fillText(text, spacing * .5, y, 350);
        g.letterSpacing = '0px';
    }
    function burst(time, x, y, count, scale, colour, duration) {
        if (time <= 0 || time >= duration) return;
        const a = time / duration;
        tr(x, y, 0, () => {
            g.globalCompositeOperation = 'lighter';
            for (let i = 0; i < (low ? count / 3 : count); i++) {
                const [angle, speed, fall, weight, trail] = sparks[i], theta = TAU * angle;
                const r = out(a, 0, 1) * (.35 + speed * .65) * 150;
                const colourAtTip = i % 6 ? colour : '#fff4c4';
                g.globalAlpha = 1 - cut(a, .15 + weight * .36, .84 + .16 * weight);
                tr(r * cos(theta), r * sin(theta) + 65 * fall * a * a, theta, () => {
                    l([0,0, -(1-a)*(4+15*trail),0], colourAtTip, .6 + weight * 1.5);
                    if (i % 6 === 0) star(0, 0, 3, colourAtTip);
                });
            }
        }, scale);
    }
    function impact(u, t) {
        const shake = between(u, .25, .29, .33, .6);
        tr(195 + sin(t * 121) * 4 * shake, 355 + cos(t * 110) * 3 * shake, 0, () => {
            g.translate(-195, -355);
            if (design) paintEnemyArena(g, design, t + 3.1, 390, 694);
            if (u > .4) fade(cut(u, .4, 1.86), () => box(-20,-10,450,750, backdrop));
            if (design && u < .57) {
                const shrink = 1 - cut(u, .29, .57);
                fade(shrink, () => tr(195,188,0, () =>
                    paintEnemy(g, design, t + 1, { u: 0, m: 'idle', mirrored: false }), shrink * (boss ? 390 / CONFIG.CANVAS_WIDTH : 1)));
            }
            if (u < .49) fade(1 - cut(u,.28,.46), () => tr(195, 473 - 285 * cut(u,.02,.29), 0, () => {
                g.globalCompositeOperation = 'lighter';
                aura(0,0,21, '#41ebff');
                path([0,-21,5,0,0,86,-5,0], vertical(-20,86,'#ffffff','#59faff','#14aaff00'));
                star(0,0,14,'white');
            }));
        }, 1 + cut(u, .12, .59) * .09);
        if (u < .27) return;
        const shock = cut(u, .27, .78);
        if (u < 1.05) fade(1 - cut(u,.57,1.05), () => {
            g.globalCompositeOperation = 'lighter';
            aura(195,188,193,'#ff9029',1-shock*.94);
            arch(195,188,15+265*shock,0,TAU,'#ffd283',3*(1-shock)+.25);
            aura(195,188,245,'#fff3b5',1-shock,.18);
            star(195,188,85*(1-shock),'#fff3bd');
        });
        burst(u-.28,195,188,105,1.85,'#ff9671',.94);
        const m = u - .31;
        if (m > 0 && m < 1.24) fade(1 - cut(m,.32,1.24), () => {
            for (let j = 0; j < (low ? 12 : 40); j++) {
                const [a,b,c,d] = sparks[j];
                tr(195+cos(a*TAU)*m*(90+250*b), 188+sin(a*TAU)*m*230+176*m*m, m*8*c, () =>
                    path([0,0,5+5*c,3,3,11+d*13], j%2 ? '#895244' : '#152140', '#ffa86c', .65));
            }
        });
    }

    function wings(age, gold) {
        mir(() => {
            for (let i = boss ? 5 : 2; i >= 0; i--) {
                const open = out(age, .025*i, .45+.032*i);
                const x = (boss ? 161 : 130)-14*i, y = (boss ? -74 : -52)+i*23;
                if (!open) continue;
                fade(open, () => tr(27,0,(-.82+i*.05)*(1-open), () => {
                    const face = boss ? vertical(y,y+46,'#fff5af','#e19a42','#773117','#201830')
                        : vertical(y,y+46,'#abfff7','#24abc2','#274a73','#201830');
                    const bevel = boss ? vertical(y,y+46,'#ffe28a','#bd732b','#563127','#29162b')
                        : vertical(y,y+46,'#77feff','#2b8d99','#26316a','#11182c');
                    path([10,-29+8*i, x-49,y+21, x-27,y+5, x,y, x-27,y+33, x-55,y+39, 21,5+i*9],
                        face, boss ? '#ffe194' : '#a8faff', .9);
                    path([x,y,x-27,y+33,x-55,y+39,17,i*8,x-62,y+26], bevel);
                    l([x-5,y+2,x-62,y+26],'#fff4af',1.3);
                    l([x-43,y+31,x-21,y+13],'#ffecba',.6);
                }, open));
            }
            for (let i = 0; i < 9; i++) {
                const p = out(age,.12+i*.028,.38+i*.04);
                if (p) tr(0,0,1.44-i*.134, () => tr(85,0,-.8, () => {
                    path([0,0,17,-3,26,1,17,6],gold,'#ffdb92');
                    l([1,0,25,1],'#fffaca',.6);
                }, p));
            }
        });
    }
    function flourish(t) {
        if (classId === 'tactician') return;
        aura(0,0,135,tint,.23);
        for (let i = 0; i < 12; i++) tr(0,0,t*.35+TAU*i/12, () => {
            const s = 1.5 * sin(2.5*t+i*4);
            switch (classId) {
                case 'sentinel':
                    path([-9,92,-10,98,0,106+s,10,98,9,92,0,96],tint,'#ffffff');
                    break;
                case 'arcanist':
                    path([-3,98,0,85,4,98,0,111+s],tint,'#fbeaff');
                    star(0,115+s,3,'#fff0dd');
                    break;
                case 'bloodstalker':
                    path([0,88,11,100+s,3,112,-3,119,4,100],tint,'#ffc9bd');
                    break;
                case 'annihilator':
                    l([0,95,0,105+s*4],tint,4);
                    star(0,108+s*4,4,'#ffdb9b');
                    break;
                case 'summoner':
                    path([0,92,8,99,10,113+s,0,107,-2,97],tint,'#eaffce');
                    l([0,92,10,113+s],'#117566');
            }
        });
    }
    function crest(age, t) {
        const first = out(age,.02,.58);
        const metal = boss ? vertical(-72,78,'#fffbea','#ffc35d','#ffefa2','#bd5d18','#ffe297')
            : vertical(-72,78,'#d7ffff','#48ceff','#e3ffff','#35bced','#dffafa');
        const rays = low ? 18 : 54;
        tr(0,0,age*.11, () => {
            g.globalCompositeOperation = 'lighter';
            aura(0,0,186,'#fb8a25',.65);
            aura(0,0,225,'#ffb659',.6,.08);
            for (let i = 0; i < rays; i++) {
                const [p,,j,k] = sparks[i], r = 100+j*240;
                fade((.12+k*.38)*first, () => tr(0,0,i*TAU/rays, () =>
                    path([-2,25,(p-.3)*43,r,2,25],vertical(20,r,'#fff0ab99','#ffce5700'))));
            }
        });
        wings(age, metal);
        if (first) tr(0,0,0, () => {
            dot(0,0,76,vertical(-72,76,'#38263b','#0a172c','#101027'),metal,3);
            dot(0,0,69,null,'#ea9248',.85);
            dot(0,0,87,null,'#ffcd7c97',.75);
            for (let j = 0; j < 72; j++)
                tr(0,0,j*TAU/72+age*.19, () => l([69,0,j%6 ? 72 : 76,0],'#ffedb5',.9));
            for (let j = 0; j < 3; j++) {
                const a = age*.5+j*TAU/3;
                arch(0,0,81,a,a+1.09,'#ffeaba',1.5);
                star(81*cos(a),81*sin(a),4,'#fffce0');
            }
            mir(() => path([77,-5,91,0,77,5,66,0],metal,'#fff7d1'));
            aura(0,0,65,tint,.39);
            if (boss) tr(0,-75,0, () => {
                path([-35,-11,-17,-5,-18,-23,-7,-13,0,-31,7,-13,18,-23,17,-5,35,-11,24,8,-24,8],
                    vertical(-32,10,'#ffffde','#ffcd70','#8d4120','#ffe390'),'#ffefb5');
                path([-8,-2,0,-16,8,-2,0,6],'#63ffed','#fff8ca');
                star(0,-32,7+sin(4*t)*2,'#fff7d3');
            });
        }, first);
        for (let j = 0; j < 3; j++) {
            const a = (j-1)*.28, lift = out(age,.31+.09*j,.61+.09*j);
            if (lift) tr(86*sin(a),86*cos(a),-a, () => {
                aura(0,0,18,'#ffca39',.98);
                star(0,0,j===1 ? 16 : 10,'#ffffde');
            }, lift);
        }
        fade(.85*cut(age,.2,.62), () => flourish(t));
    }

    function gilded(age, exit) {
        const open = out(age,0,.34);
        const scale = (.7 + .3 * open + .035 * sin(open * Math.PI)) * (1 - .19 * exit);
        fade(open, () => tr(195,404-exit*343,0, () => {
            aura(0,0,201,'#ff8a39',.65,.36);
            if (!low) {
                g.shadowColor = '#ff8427';
                g.shadowBlur = 26;
                caption('VICTORY',3,46,1.2,'#ff9c38',true);
                g.shadowBlur = 0;
            }
            for (let i = 5; i > 0; i--)
                caption('VICTORY',i,46,1.2,i===1 ? '#ffe391' : i===5 ? '#39102c' : '#983d23',true);
            caption('VICTORY',0,46,1.2,vertical(-19,17,'#fffef0','#fff2bd','#ffd977','#ff9e31','#ffe69b','#fffcdf'),true);
            if (age < .87) {
                const x = -190 + cut(age,.18,.87) * 380;
                g.globalCompositeOperation = 'lighter';
                aura(x,0,36,'#fff1b7',.65,1.05);
                star(x,-11,11,'#fffbe9');
                g.globalCompositeOperation = 'source-over';
            }
            mir(() => {
                l([18,38,136,38],'#ffa448',.8);
                path([22,37,134,38,29,40],'#ffdb83');
                star(146,38,5,'#fffdd4');
            });
            star(0,38,9,'#fff8d6');
        }, scale));
    }

    function confetti(age) {
        const count = low ? 32 : boss ? 133 : 64;
        for (let i = 0; i < count; i++) {
            const [x,y,z,j,p] = sparks[i], a = age*.65 - y*.53;
            if (a <= 0) continue;
            const dx = 195 + (x*580 - 290)*(1 - Math.exp(-a*4));
            const dy = 255 - z*470*a + 255*a*a;
            tr(dx,dy,a*(4+x*5), () => {
                g.globalAlpha = cut(a,0,.08)*(.35+.63*Math.abs(sin(7*age+j*9)));
                const colour = i%4 !== 1 ? '#ffdc7c' : '#85fff2';
                if (i%7 === 0) star(0,0,3+j*4,colour);
                else box(0,0,1+j*2,1+p*7,colour);
            });
        }
    }

    return (u, t) => {
        const arrive = cut(u,.31,1.1), exit = cut(u,2.22,2.95);
        box(0,0,390,694,backdrop);
        if (u < 1.86) impact(u, t);
        const y = mix(boss ? 250 : 259, 111, exit) + 2*sin(t*3.2);
        const scale = mix(boss ? 1 : .92, .39, exit);
        if (u > .64) fade(cut(u,.64,.88), () => tr(195,y,0, () => crest(u-.64,t), scale));
        paintOperator(g, classId, 195, mix(494,y,arrive), (47+arrive*2)*scale, 0, .67,
            { time: 2700+t*1000, victory: arrive, low, style });
        if (boss) {
            burst(u-.97,38,155,55,.82,'#66eafb',1.25);
            burst(u-1.25,355,166,55,.86,'#faa451',1.22);
            burst(u-1.52,69,552,44,.65,'#fbbd78',1.38);
            burst(u-1.76,320,585,45,.55,'#5bd6ff',1.17);
        }
        if (u > 1) {
            fade(between(u,1,1.42,2.1,2.29), () => tr(195,88,0, () =>
                caption(heading,0,16,2.7,'#ffe1a5')));
            fade(between(u,1.37,1.65,2.07,2.35), () => tr(195,480-exit*80,0, () => {
                caption(title.toUpperCase(),0,boss ? 14 : 15,1.6,'#fff5d0',true);
                caption(subtitle,32,21,1,'#94fff5');
            }));
        }
        if (u > 1.09) gilded(u-1.09,exit);
        if (u > .71) confetti(u-.71);
        if (u > .28 && u < .59)
            fade(.5 * between(u,.28,.32,.32,.59), () => box(0,0,390,694,'#ffdfaf'));
    };
}

// The caller already owns the saved offer. Cancelling an old
// screen must never start the next screen's XP or unlock its controls.
export function playVictoryReveal(game, host, {
    boss = false, elite = false, sector = game.sector || 1, enemyName = '',
    classId = game.player?.classId || 'tactician', archive = game.archiveMode,
    finale = false, onFinish, onCancel
} = {}) {
    playing.get(host)?.();
    if (!host) {
        onCancel?.();
        return () => {};
    }
    const canvas = document.createElement('canvas');
    const width = host.getBoundingClientRect().width || 390;
    const density = Math.min(2, window.devicePixelRatio || 1);
    const scale = Perf.tier === 'low' ? 1 : Math.min(4, Math.max(2, width * density / 390));
    canvas.width = Math.ceil(390 * scale);
    canvas.height = Math.ceil(694 * scale);
    canvas.setAttribute('aria-hidden', 'true');
    let paint;
    if (typeof Path2D !== 'undefined' && typeof requestAnimationFrame === 'function') {
        try {
            const g = canvas.getContext('2d');
            if (g) {
                g.scale(scale, scale);
                paint = stage(g, { boss, elite, sector, enemyName, classId, archive });
            }
        } catch { /* Show the text-only victory instead. */ }
    }

    const overlay = document.createElement('div');
    overlay.className = 'victory-reveal';
    overlay.setAttribute('role', 'group');
    overlay.setAttribute('aria-label', boss ? 'Sector cleared' : 'Combat won');
    const proceed = document.createElement('button');
    proceed.className = 'victory-continue';
    proceed.type = 'button';
    proceed.disabled = true;
    const prompt = document.createElement('span');
    prompt.textContent = finale ? 'Continue' : 'View rewards';
    proceed.setAttribute('aria-label', prompt.textContent);
    proceed.append(prompt);
    function fallback() {
        const title = document.createElement('strong');
        title.textContent = boss ? 'Sector cleared' : elite ? 'Elite defeated' : 'Victory';
        canvas.replaceWith(title);
        paint = null;
    }
    const locked = [...host.children].filter(element => !element.hasAttribute('inert'));
    for (const child of locked) child.setAttribute('inert', '');
    host.dataset.revealing = '';
    overlay.append(canvas, proceed);
    if (!paint) fallback();
    host.append(overlay);

    const offer = game.pendingReward, state = game.currentState;
    const current = () => overlay.isConnected && overlay.parentNode === host
        && game.pendingReward === offer && game.currentState === state;
    const still = game._userReducedMotion || game._isReducedMotion?.() || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const pace = boss ? 1 : elite ? .8 : .67;
    // Full crest, heading and sector text, just before the exit choreography.
    const hold = 2, exitDuration = .3;
    let frame, elapsed = 0, last = performance.now(), exitTime = 0;
    let leaving = false, press = null;
    let closed = false, impactPlayed = false, medalPlayed = false;
    const sounds = [];
    function close(finish) {
        if (closed) return;
        closed = true;
        const notify = finish && current();
        if (frame != null) cancelAnimationFrame(frame);
        playing.delete(host);
        delete host.dataset.revealing;
        overlay.remove();
        for (const child of locked) child.removeAttribute('inert');
        for (const stop of sounds) if (typeof stop === 'function') stop();
        if (notify) onFinish?.();
        else onCancel?.();
    }
    const cleanup = () => close(false);
    playing.set(host, cleanup);
    function ready() {
        proceed.disabled = false;
        proceed.focus({ preventScroll: true });
    }
    // Only a press begun on the ready screen can advance it. Native keyboard
    // and assistive activations have no pointing-device click count.
    proceed.onpointerdown = event => {
        press = !proceed.disabled && event.isPrimary && event.button === 0
            ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
    };
    proceed.onpointermove = proceed.onpointerup = event => {
        if (press && (event.pointerId !== press.id ||
            Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10)) press = null;
    };
    proceed.onpointercancel = () => { press = null; };
    proceed.onkeydown = event => {
        if (event.repeat || event.key === 'Escape') event.preventDefault();
        event.stopPropagation();
    };
    proceed.onclick = event => {
        event.stopPropagation();
        const accepted = !event.detail || press;
        press = null;
        if (!accepted || proceed.disabled || closed || document.hidden || game.paused) return;
        if (!current()) return cleanup();
        leaving = true;
        proceed.disabled = true;
        if (typeof requestAnimationFrame !== 'function') return close(true);
        last = performance.now();
        frame = requestAnimationFrame(tick);
    };
    function tick(stamp) {
        frame = null;
        if (closed || !current()) return cleanup();
        const dt = Math.min(.12, Math.max(0, stamp - last) / 1000);
        last = stamp;
        if (!document.hidden && !game.paused) {
            if (leaving) {
                exitTime += dt;
                if (exitTime >= exitDuration) return close(true);
                overlay.style.opacity = 1 - cut(exitTime, .06, exitDuration);
            } else elapsed += dt;
            const u = still ? hold : leaving ? hold + exitTime / exitDuration : Math.min(hold, elapsed / pace);
            try {
                if (paint && (!still || !medalPlayed)) paint(u, still ? hold * pace : elapsed + exitTime);
            } catch (error) {
                console.warn('Could not draw the victory reveal', error);
                fallback();
            }
            if (paint && !still && !impactPlayed && u >= .27) {
                impactPlayed = true;
                sounds.push(victoryCue('impact'));
            }
            if (!medalPlayed && (u >= 1.09 || !paint)) {
                medalPlayed = true;
                sounds.push(victoryCue(boss ? 'crown' : 'crest'));
            }
            // Leave the finished frame on the canvas without an idle render loop.
            if (!leaving && (still || !paint ? elapsed >= .45 : u >= hold)) return ready();
        }
        frame = requestAnimationFrame(tick);
    }
    if (typeof requestAnimationFrame === 'function') tick(last);
    else ready();
    return cleanup;
}
