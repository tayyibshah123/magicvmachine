import { Progress } from '../services/class-progress.js';
import { Achievements } from '../services/achievements.js';

// Only the player's cosmetic preferences are stored. Eligibility is always
// reconstructed from the career and the class victory, including older saves.
const designs = {
    tactician: ['Prism trim', 'Solar Trail'],
    sentinel: ['Glacier armour', 'Aegis Trail'],
    arcanist: ['Crystal orbit', 'Astral Trail'],
    bloodstalker: ['Ruby blades', 'Crimson Trail'],
    annihilator: ['Reactor plating', 'Ember Trail'],
    summoner: ['Golden lotus', 'Bloom Trail']
};
const parts = ['trim', 'trail', 'crest'];
const styleKey = 'mastery_styles_v1';
const format = n => n.toLocaleString('en-GB');
const object = value => value != null && typeof value === 'object' && !Array.isArray(value);
export function validMasteryStyles(value) {
    return object(value) && Object.entries(value).every(([id, prefs]) =>
        Object.hasOwn(designs, id) && object(prefs) && Object.entries(prefs).every(
            ([part, enabled]) => parts.includes(part) && typeof enabled === 'boolean'
        ));
}

export function getMastery(id, xp = Progress.xp(id), earned = Achievements.getUnlocked()) {
    const names = designs[id] || designs.tactician;
    const trim = xp >= 1400, trail = xp >= 2800, crest = earned.includes('CLASS_' + id.toUpperCase());
    const skill = Progress.next(id, xp);
    const goal = skill?.xp || 2800;
    const label = skill?.name || (!trail ? names[1] : !crest ? 'Victory crest' : 'Mastered');
    const next = !trail ? format(goal - xp) + ' XP to ' + (skill ? label : 'your ' + label)
        : !crest ? 'Clear Sector 5 to earn your crest' : 'Mastered · ' + format(xp) + ' lifetime XP';
    return { xp, trim, trail, crest, next, label, goal, names: [...names, 'Victory crest'] };
}

// Rendering reads these snapshots, never storage. Refresh on screen entry,
// a changed class achievement or a changed preference in this or another tab.
const appearances = new Map();
export function refreshMastery() { appearances.clear(); }

function preferences() {
    try {
        const value = JSON.parse(localStorage.getItem('mvm_' + styleKey));
        if (validMasteryStyles(value)) return value;
    } catch (_) {}
    return {};
}
export function equippedStyle(id) {
    const xp = Progress.xp(id);
    let style = appearances.get(id);
    if (!style || style.xp !== xp) {
        const progress = getMastery(id, xp);
        const settings = preferences()[id] || {};
        style = { xp };
        for (const part of parts) style[part] = progress[part] && settings[part] !== false;
        appearances.set(id, style);
    }
    return style;
}

const paths = [
    'M12 2 4 12l8 10 8-10zM4 12h16M12 2v20',
    'M3 21C6 13 11 9 19 7 13 10 10 14 8 18M18 3l4 3-3 5M4 12l5-5',
    'M3 6l5 5 4-8 4 8 5-5-2 11H5zM6 21h12'
];

// Reuse the actual live portrait. A temporary try-on is private to this
// canvas and expires on close. The other portraits show only saved effects.
export function mountMastery(overlay, id, save, cue) {
    const host = overlay.querySelector('.mastery-panel');
    const canvas = overlay.querySelector('.char-preview');
    if (!host || !canvas) return;
    const progress = getMastery(id);
    const xp = progress.xp;
    const goal = xp < 1400 ? 1400 : 2800;
    const button = overlay.querySelector('.mastery-toggle');
    const body = overlay.querySelector('.char-detail-body');
    const announce = message => { host.querySelector('.style-status').textContent = message; };
    let trial = null;
    const select = open => {
        overlay.classList.toggle('show-mastery', open);
        button.textContent = open ? 'Class guide' : 'Mastery';
        button.setAttribute('aria-expanded', String(open));
        host.hidden = !open;
        canvas.previewStyle = trial = null;
        body.scrollTop = 0;
        update();
    };
    host.innerHTML = '<div class="mastery-meter"><strong></strong><progress></progress></div>' +
        '<div class="mastery-parts"></div><p class="style-status" aria-live="polite"></p>' +
        '<div class="mastery-buttons"><button type="button">Preview all</button><button type="button">Original style</button></div>';
    host.querySelector('strong').textContent = format(xp) + (xp < goal ? ' / ' + format(goal) + ' XP' : ' lifetime XP');
    const meter = host.querySelector('progress');
    meter.max = goal;
    meter.value = Math.min(xp, goal);
    meter.setAttribute('aria-label', 'Class mastery');
    const [preview, reset] = host.querySelectorAll('.mastery-buttons button');
    const choices = parts.map((key, index) => {
        const option = document.createElement('button');
        option.type = 'button';
        option.innerHTML = '<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="' +
            paths[index] + '"/></svg><b>' + progress.names[index] + '</b><span></span>';
        option.onclick = () => {
            if (progress[key]) equip({ [key]: !equippedStyle(id)[key] });
            else {
                trial = trial === key ? null : key;
                update();
            }
        };
        host.querySelector('.mastery-parts').append(option);
        return option;
    });
    const equip = change => {
        const prefs = preferences();
        prefs[id] = { ...prefs[id], ...change };
        if (!save.write(styleKey, prefs)) {
            announce('Could not save this style. Free some storage and try again.');
            return;
        }
        refreshMastery();
        trial = null;
        update();
        cue();
    };
    const update = () => {
        const equipped = equippedStyle(id);
        canvas.previewStyle = trial === 'all' ? { trim:true, trail:true, crest:true }
            : trial ? { ...equipped, [trial]:true } : null;
        choices.forEach((choice, i) => {
            const key = parts[i];
            const earned = progress[key];
            const active = earned ? equipped[key] : trial === key;
            choice.setAttribute('aria-pressed', String(active));
            choice.querySelector('span').textContent = earned ? (active ? 'Equipped' : 'Equip') :
                key === 'crest' ? 'Clear Sector 5' : format((i === 0 ? 1400 : 2800) - xp) + ' XP left';
            choice.setAttribute('aria-label', (earned ? active ? 'Remove ' : 'Equip ' : 'Preview ') +
                progress.names[i] + (earned ? '' : '. ' + choice.querySelector('span').textContent));
        });
        preview.textContent = trial ? 'End preview' : 'Preview all';
        reset.disabled = !trial && !parts.some(key => equipped[key]);
        announce(trial ? 'Preview only · ' + (trial === 'all' ? 'All styles' : progress.names[parts.indexOf(trial)])
            : 'Tap a locked style to preview it. Styles are cosmetic.');
    };
    preview.onclick = () => { trial = trial ? null : 'all'; update(); };
    reset.onclick = () => equip({ trim:false, trail:false, crest:false });
    button.onclick = () => select(host.hidden);
    select(false);
}
