// A read-only view of the settled campaign. No reward, story or sector tap
// ever draws from the campaign RNG or changes a save.
import { paintOperator } from '../effects/facets.js';
import { equippedStyle } from './mastery.js';
import { AudioMgr } from '../audio.js';
import { BOSS_DATA } from '../constants.js';
const sectors = [
    [
        'Downtown Glass',
        '#69f1fd',
        'M-12 0Q0 -13 12 0Q0 13 -12 0ZM0 -4A4 4 0 1 1 0 4 A4 4 0 1 1 0 -4 M-6 -7L-9 -10M6 -7L9 -10M0 -8V-12M0 8V12',
    ],
    [
        'Cryo Docks',
        '#cd9bff',
        'M-10 -8Q2 -14 9 -2Q2 -8 -8 -4ZM0 -2A2 2 0 1 1 0 2A2 2 0 1 1 0 -2 M11 0Q9 11 -6 11Q5 8 6 -3ZM-8 9Q-15 0 -5 -8Q-9 -1 -3 5Z',
    ],
    ['Foundry Ravine', '#ff9b5f', 'M-12 -6L-7 -10H7L12 -6L8 4L0 11L-8 4ZM-5 -5H5M-4 -1H4M-2 3H2'],
    ['Hive Vectors', '#7efac3', 'M0 -12L10 -6V6L0 12L-10 6V-6ZM-6 -5L0 -1L6 -5L4 3L0 6L-4 3Z'],
    [
        'The Source',
        '#ffde8b',
        'M-2 -11L-10 -6V6L-2 11L-6 1L-2 -4ZM2 -11L10 -6V6L2 11L6 1L2 -4ZM0 -3V5M-3 1H3',
    ],
    ['The Archive', '#f5a1ff', 'M0 -12L11 -5L0 12L-11 -5ZM-11 -5L0 0L11 -5M0 -12V12M-6 -8L0 -4L6 -8'],
];

const symbols = [
    `<svg aria-hidden="true" viewBox="0 0 32 32" stroke-width="1.4" fill="none"><path d="M16 1 19 12 30 16 19 19 16 31 13 19 2 16 13 12Z" fill="currentColor"/><path d="M7 5 11 9M21 22 25 26M7 26 11 22M21 9 25 5"/><path d="M16 8 17.5 15 24 16 17.5 17.5 16 25 14.5 17.5 8 16 14.5 15Z" fill="#fff" stroke="none"/></svg>`,
    `<svg aria-hidden="true" viewBox="0 0 32 32" stroke-width="1.5" fill="none"><path d="M16 1 24 15 16 31 8 15Z" fill="currentColor" fill-opacity=".25"/><path d="M16 1 16 31M8 15 24 15"/><path d="M16 1 16 15 8 15Z" fill="#f1e6ff"/><path d="M16 31 16 15 24 15Z" fill="currentColor"/><path d="M7 10 4 15 7 21 M25 10 28 15 25 21" /></svg>`,
    `<svg aria-hidden="true" viewBox="0 0 32 32" stroke-width="1.6" fill="none"><path d="M6 4H19L26 11V28H6Z" fill="currentColor" fill-opacity=".14"/><path d="M19 4V11H26 M2 9V31H20 M13 19V16A3 3 0 0 1 19 16V19"/><rect x="11.5" y="18.5" width="9" height="5.5" rx=".5" fill="currentColor"/><path d="M16 20V23" stroke="#142337"/></svg>`,
];
const byId = (id) => document.getElementById(id);

export function playTransmission() {
    const target = byId('ending-content');
    if (!target) return;
    target.innerHTML = `
 <article class="ending-readable">
 <svg class="broken-seal" viewBox="0 0 320 210" aria-hidden="true">
 <g fill="none" stroke="#e192ff">
 <circle cx="160" cy="105" r="91" stroke-dasharray="2 5"/>
 <circle cx="160" cy="105" r="84" stroke-dasharray="84 48" stroke-width="2"/>
 </g>
 <g stroke="#ffda82" stroke-width="2" fill="#ffd98822">
 <path d="M141 24L74 63V147L141 186L103 109L146 77Z"/>
 <path d="M179 24L246 63V147L179 186L217 109L174 77Z"/>
 </g>
 <path d="M160 61L167 100L190 105L167 111L160 149L153 111L130 105L153 100Z" fill="#fff4cc"/>
 </svg>
 <h1 id="ending-title">THE LAST SIGNAL</h1>
 <p>The Source falls silent. Across five sectors, the lights come back on.</p>
 <p>You trace one last signal through the wreckage. The Source was a proxy.</p>
 <p><strong>Something older is waking up.</strong></p>
 </article>`;
    target.scrollTop = 0;
    byId('btn-finish-ending').classList.remove('hidden');
}

function sectorLights(archive) {
    const host = byId('restoration-lights');
    const status = byId('restore-signal');
    const line = status.textContent;
    host.replaceChildren();
    for (const [i, [sec, color, path]] of sectors.slice(0, archive ? 6 : 5).entries()) {
        const name = BOSS_DATA[i + 1].name;
        const label = 'Sector ' + (i === 5 ? 'X' : i + 1) + ' · ' + sec;
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('aria-label', label);
        b.setAttribute('aria-pressed', 'false');
        b.style.cssText = '--c:' + color + ';--i:' + i;
        b.innerHTML =
            '<svg viewBox="-29 -29 58 58" aria-hidden="true" fill="none" stroke="' +
            color +
            '"><path d="M0 -26L22.5 -13V13L0 26L-22.5 13V-13Z" stroke-width="1.4" fill="#110e22"/><path d="M0 -22L19 -11V11L0 22L-19 11V-11Z" fill="' +
            color +
            '" fill-opacity=".08" stroke-opacity=".4"/><path d="M-22 -6V-13L-14 -18M22 6V13L14 18" stroke="#ffefca"/><g stroke-width="1.7"><path d="' +
            path +
            '" fill="' +
            color +
            '" fill-opacity=".12"/></g></svg><small></small>';

        b.onclick = () => {
            const selected = b.getAttribute('aria-pressed') !== 'true';
            for (const item of host.children) item.setAttribute('aria-pressed', 'false');
            b.setAttribute('aria-pressed', String(selected));
            status.textContent = selected ? label + '\n' + name + ' defeated.' : line;
            AudioMgr.playSound('click');
        };
        host.append(b);
    }
}

function renderRewards(sparks, xp, files) {
    const host = byId('restore-rewards');
    host.replaceChildren();
    for (const [i, [key, amount, tint]] of [
        ['Run Sparks', sparks, '#ffdb88'],
        ['Class XP', xp, '#d7b0ff'],
        [files === 1 ? 'Encrypted file' : 'Encrypted files', files, '#78f6fc'],
    ].entries()) {
        // Older receipts may not say how many files were awarded.
        if (!Number.isSafeInteger(amount) || amount < 0) continue;
        const item = document.createElement('div');
        item.style.setProperty('--reward-ink', tint);
        item.innerHTML = symbols[i];
        const value = document.createElement('strong');
        value.textContent = '+' + amount.toLocaleString();
        item.append(value, key);
        host.append(item);
    }
}

export function renderRestoration({ result, sparks, finale, xp, unlocked, unread, gauntlet, onContinue }) {
    const surface = byId('restoration');
    if (!surface) return null;
    const details = byId('restore-results');
    const screen = byId('screen-victory');
    const archive = finale?.killName === 'THE ARCHIVIST' || result.sectorLabel === 'X';
    const challenge = finale?.challenge || gauntlet;
    const canContinue = !!finale?.endless && !challenge;
    screen.classList.toggle('can-continue', canContinue);
    const next = byId('btn-victory-endless');
    next.classList.toggle('hidden', !canContinue);
    next.onclick = canContinue ? () => {
        AudioMgr.playSound('ui-confirm');
        onContinue();
    } : null;
    byId('restore-route').textContent = archive
        ? 'Archive complete'
        : challenge
          ? 'Challenge complete'
          : 'Campaign complete';
    const cls = result.classId || 'tactician';
    const style = equippedStyle(cls);
    const name = byId('restore-milestone');
    const mark = document.createElement('b');
    mark.textContent = finale?.promoted
        ? 'Ascension ' + finale.promoted + ' unlocked'
        : archive
          ? 'Archivist slain'
          : style.crest
            ? 'Victory crest'
            : 'Five sectors cleared';
    name.replaceChildren(result.className, ' ', mark);
    byId('restore-signal').textContent = archive
        ? 'The keeper falls. The Archive closes.\nFor the first time, the grid is quiet.'
        : challenge
          ? 'Five sectors cleared.\nYour challenge is complete.'
          : 'The Source was a proxy.\nSomething older is waking up.';
    sectorLights(archive);
    renderRewards(sparks, xp, finale?.files);
    const files = byId('btn-victory-files');
    files.classList.toggle('hidden', gauntlet || !finale);
    files.textContent = unread ? 'Review files (' + unread + ')' : 'Review files';
    const extra = byId('restore-transmission');
    extra.hidden = !unlocked;
    extra.querySelector('p').textContent = unlocked || '';
    const show = byId('btn-victory-details');
    show.classList.toggle('has-signal', !!unlocked);
    show.setAttribute('aria-label', unlocked ? 'Run details and transmission' : 'Run details');
    const close = byId('btn-close-results');
    const scroll = details.querySelector('.victory-scroll');
    let guard;
    function toggle(open, focus = true) {
        details.classList.toggle('hidden', !open);
        surface.classList.toggle('hidden', open);
        show.setAttribute('aria-expanded', String(open));
        if (open) scroll.scrollTop = 0;
        // The two panels put different actions under the same thumb.
        // A second tap on Back must not close the completed campaign.
        if (!open) {
            screen.classList.add('restoring');
            clearTimeout(guard);
            guard = setTimeout(() => screen.classList.remove('restoring'), 350);
        }
        if (focus) (open ? scroll : show).focus({ preventScroll: true });
    }
    toggle(false, false);
    show.onclick = () => {
        toggle(true);
        AudioMgr.playSound('ui-confirm');
    };
    close.onclick = () => {
        toggle(false);
        AudioMgr.playSound('click');
    };
    details.onkeydown = (e) => {
        if (e.key === 'Escape') {
            e.stopPropagation();
            toggle(false);
        }
    };
    return scene(surface, cls, style);
}

function scene(surface, cls, style) {
    if (typeof Path2D === 'undefined') return null;
    const ctx = (id) => {
        const canvas = byId(id);
        canvas.width = 780;
        canvas.height = 648;
        const g = canvas.getContext('2d');
        g?.scale(2, 2);
        return g;
    };
    const sky = ctx('restore-sky'),
        anim = ctx('restore-operator');
    if (!sky || !anim) return null;
    let rng = 99;
    function random() {
        rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
        return rng / 4294967296;
    }
    function aura(g, x, y, w, h, c, o = 1) {
        g.save();
        g.translate(x, y);
        g.scale(w, h);
        const a = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        a.addColorStop(0, c);
        a.addColorStop(1, c.slice(0, 7) + '00');
        g.globalAlpha = o;
        g.fillStyle = a;
        g.fillRect(-1, -1, 2, 2);
        g.restore();
    }
    function line(g, a, b, x, y, c, w = 1) {
        g.beginPath();
        g.moveTo(a, b);
        g.lineTo(x, y);
        g.strokeStyle = c;
        g.lineWidth = w;
        g.stroke();
    }
    function loop(g, x, y, w, h, c, b = 0.75, start = 0, end = 2 * Math.PI) {
        g.beginPath();
        g.ellipse(x, y, w, h, 0, start, end);
        g.strokeStyle = c;
        g.lineWidth = b;
        g.stroke();
    }
    function diamond(g, x, y, r, c) {
        g.fillStyle = c;
        g.beginPath();
        g.moveTo(x, y - r);
        g.lineTo(x + r * 0.19, y - r * 0.12);
        g.lineTo(x + r * 0.85, y);
        g.lineTo(x + r * 0.19, y + r * 0.12);
        g.lineTo(x, y + r);
        g.lineTo(x - r * 0.19, y + r * 0.12);
        g.lineTo(x - r * 0.85, y);
        g.lineTo(x - r * 0.19, y - r * 0.12);
        g.fill();
    }
    aura(sky, 195, 190, 251, 202, '#6734a1', 0.54);
    aura(sky, 194, 232, 334, 109, '#f076bb', 0.68);
    aura(sky, 195, 230, 151, 90, '#ff9b57', 0.99);
    aura(sky, 195, 227, 78, 54, '#ffda76', 0.93);
    aura(sky, 195, 217, 22, 204, '#ffb287', 0.61);
    for (let i = 0; i < 152; i++) {
        let x = random() * 390,
            y = 10 + random() * 203,
            d = random();
        sky.fillStyle = '#ffefb7' + (d > 0.87 ? 'ca' : '6a');
        sky.fillRect(x, y, d * 1.15, d * 1.15);
        if (d > 0.966) diamond(sky, x, y, 1 + d * 2, '#ffefcfaf');
    }
    for (let i = 0; i < 37; i++) {
        const x = random() * 390;
        line(sky, x, random() * 157 + 25, 195 + (x - 195) * 0.31, 238, '#f3b5ff08', random() * 8);
    }
    for (let lay = 0; lay < 3; lay++) {
        let x = -6;
        while (x < 390) {
            const w = 4 + random() * 11 + lay * 4,
                weight = Math.abs(x - 195) / 195;
            const y = Math.min(256, 236 + lay * 13 - (0.35 + random()) * Math.pow(weight, 1.52) * 114 - random() * 16);
            const grad = sky.createLinearGradient(0, y, 0, 279);
            grad.addColorStop(0, ['#35214f', '#20183a', '#0d0d21'][lay]);
            grad.addColorStop(1, ['#452449', '#191431', '#090c1b'][lay]);
            sky.fillStyle = grad;
            sky.fillRect(x, y, w, 277 - y);
            sky.fillRect(x + 2, y - 4, w * 0.42, 6);
            line(sky, x, y, x + w, y, '#ffadbe44', 0.6);
            line(sky, x + (x < 195 ? w : 0), y, x + (x < 195 ? w : 0), 246, '#f695ed44', 0.8);
            if (random() > 0.62) {
                line(sky, x + w * 0.35, y - 2, x + w * 0.35, y - 19, '#bda8ff7d', 0.64);
                aura(sky, x + w * 0.35, y - 19, 3, 3, '#ff528f', 0.9);
            }
            for (let j = 0; j < 11; j++)
                if (random() > 0.48)
                    ((sky.fillStyle = random() < 0.5 ? '#e296d46f' : '#79cad376'),
                        sky.fillRect(x + 1, y + 4 + j * 4, 1 + random() * w * 0.45, 0.66));
            x += w + random() * 3;
        }
    }
    const shade = sky.createLinearGradient(0, 211, 0, 340);
    shade.addColorStop(0, '#100c2000');
    shade.addColorStop(0.62, '#0c091b');
    shade.addColorStop(1, '#100e2100');
    sky.fillStyle = shade;
    sky.fillRect(0, 211, 390, 130);
    for (let i = -11; i <= 11; i++) line(sky, 195 + i * 8, 239, 195 + i * 30, 310, '#dfa1e320', 0.6);
    for (let y of [240, 242, 246, 251, 259, 270, 285]) line(sky, 0, y, 390, y, '#ffa3e724', 0.6);
    aura(sky, 195, 202, 118, 119, '#170933', 1);
    aura(sky, 195, 179, 89, 79, '#120730', 0.98);
    aura(sky, 195, 185, 88, 88, '#371561', 0.81);
    aura(sky, 195, 242, 148, 11, '#ff9c59', 0.84);
    aura(sky, 195, 244, 125, 3, '#fff4cd', 0.98);
    loop(sky, 195, 243, 70, 7, '#ffc487ad');
    loop(sky, 195, 243, 88, 10, '#ffe7af50');
    for (let rad of [81, 85, 94, 104]) loop(sky, 195, 188, rad, rad, '#f8bc8e55', 0.7, Math.PI * 1.08, Math.PI * 1.92);
    for (let j = 0; j < 101; j++) {
        const a = Math.PI * (1.05 + j * 0.009);
        const w = j % 10 === 0 ? 12 : j % 5 === 0 ? 6 : 3;
        line(
            sky,
            195 + Math.cos(a) * 87,
            188 + Math.sin(a) * 87,
            195 + Math.cos(a) * (87 + w),
            188 + Math.sin(a) * (87 + w),
            '#ffcc9688',
            j % 10 === 0 ? 1.6 : 0.7,
        );
    }
    for (let side of [-1, 1]) {
        const x = 195 + side * 121;
        for (let j = 0; j < 3; j++) {
            sky.save();
            sky.translate(x + side * 4 * j, 195 + j * 13);
            sky.scale(side, 1);
            sky.beginPath();
            sky.moveTo(-57, 2);
            sky.lineTo(18, -29 + j * 5);
            sky.lineTo(-2, -10 + j * 4);
            sky.lineTo(-42, 3);
            sky.closePath();
            const fill = sky.createLinearGradient(-57, 0, 25, 0);
            fill.addColorStop(0, '#ff784900');
            fill.addColorStop(1, '#ffdb8dcd');
            sky.fillStyle = fill;
            sky.fill();
            sky.restore();
        }
        diamond(sky, x, 137, 4, '#ffe298');
    }
    aura(sky, 195, 92, 110, 5, '#ffc469', 0.72);
    diamond(sky, 195, 92, 7, '#fff9ca');
    const motes = Array.from({ length: 37 }, () => [random() * 376 + 7, random() * 158, random() * 2 + 1, random() * 8]);
    function draw(t, low) {
        anim.clearRect(0, 0, 390, 324);
        const z = t * 0.001;
        for (const [x, y, r, f] of motes) {
            const near = (y + z * f * 1.6) % 152,
                py = 257 - near,
                alpha = Math.pow(Math.sin((Math.PI * near) / 152), 0.68);
            anim.globalAlpha = alpha * 0.82;
            diamond(anim, x, py, r, '#ffdf96');
            anim.globalAlpha = 1;
        }
        const py = 185 + Math.sin(z * 1.24) * 2.5;
        aura(anim, 195, py + 7, 71, 66, '#9f3bff', 0.72);
        aura(anim, 195, py + 7, 41, 52, '#c997ff', 0.72);
        paintOperator(anim, cls, 195, py, cls === 'arcanist' ? 73 : 64, 0, 0, {
            time: t + 60,
            victory: 1,
            mana: 10,
            style,
            low,
        });
    }

    let total = 530,
        delta = 0;
    draw(total, false);
    // Use the game's clock. No timers or animation loops survive the screen.
    return (dt, low) => {
        if (document.hidden || surface.classList.contains('hidden')) return;
        delta += dt;
        if (delta < (low ? 65 : 33)) return;
        total += delta;
        delta = 0;
        draw(total, low);
    };
}
