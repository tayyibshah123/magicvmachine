import { collectIntentPreview } from '../services/intent-preview.js';
import { CONFIG } from '../constants.js';

// Use the battlefield's own coordinates, including on letterboxed phones.
// Only replace the SVG when a target, a value or the layout changes.
const icons = {
    dice: 'M-18 -18H18V18H-18Z M-23 23L23 -23',
    blast: 'M0 -21L23 19H-23Z M0 -5V3 M0 11V12',
    frost: 'M0 -22V22 M-19 -11L19 11 M19 -11L-19 11 M-8 -16L0 -9L8 -16 M-8 16L0 9L8 16',
    void: 'M0 -20L18 -10V10L0 20L-18 10V-10Z M-7 0H7 M0 -7V7',
    shift: 'M-21 -9H18L7 -20 M21 9H-18L-7 20',
    shield: 'M0 -21L18 -12V2Q16 14 0 22Q-16 14 -18 2V-12Z',
    heal: 'M-18 0H18 M0 -18V18',
    info: 'M0 -13V-14 M0 -3V12 M-6 12H6 M0 -22A22 22 0 1 1 -1 -22Z'
};

const ns = 'http://www.w3.org/2000/svg';
function svg(parent, name, attributes, text) {
    const node = document.createElementNS(ns, name);
    for (const attribute in attributes) node.setAttribute(attribute, attributes[attribute]);
    if (text != null) node.textContent = text;
    parent.append(node);
    return node;
}

function pill(root, type, x, y, width, text, kind, font = 44) {
    const group = svg(root, 'g', { class: type, transform: 'translate(' + x + ' ' + y + ')' });
    const half = width / 2;
    const height = type === 'intent-note' ? 72 : 74;
    svg(group, 'rect', { x: -half, y: -height / 2, width, height, rx: 22 });
    if (kind) {
        group.dataset.kind = kind;
        svg(group, 'path', { transform: 'translate(' + (44 - half) + ' 0)', d: icons[kind] || icons.info });
    }
    svg(group, 'text', { x: kind ? 31 : 0, y: font * .35, 'font-size': font }, text);
    return group;
}

// Put one shared warning in the damage lane. When a separate attack also
// targets the party, reserve the lower row for its individual arrows.
function teamWarning(root, game, area, hasDirectHits) {
    const { player, enemy } = game;
    const text = area.player === area.ally && !area.distribution ? 'All take ' + area.player
        : 'You ' + area.player + ' · Allies ' + area.ally + (area.distribution ? '' : ' each');
    const offset = game._stagedOnboarding ? 190 : enemy.isBoss ? 99 : 127;
    const y = player.y - player.radius - 46 - offset - (hasDirectHits ? 92 : 0);
    const width = Math.min(990, 122 + text.length * 23);
    const badge = pill(root, 'intent-hit', player.x, y, width, text, 'blast',
        Math.min(44, Math.floor((width - 104) / (.52 * text.length))));
    badge.dataset.target = 'team';
}

function arrow(root, game, hit) {
    const { player, enemy } = game;
    const { target, text } = hit;
    const index = player.minions?.indexOf(target) ?? -1;
    const hero = target === player;
    const side = Math.sign(target.x - player.x);
    const rear = !hero && index >= 2 && side !== 0;
    // Grove Sapling can add a fifth ally behind the player. Keep its arrow local.
    const middle = !hero && index >= 4 && !side;
    const sign = rear ? side : middle ? -1 : 0;
    const top = target.y - target.radius - 46;
    // Back-row allies receive side arrows so no path covers a front-row HP bar.
    const x = rear ? player.x + side * 430 : middle ? player.x - 130 : target.x;
    // Lift the rear badges clear of the reroll and end turn buttons on short phones.
    const compact = enemy.isBoss && !rear && !middle;
    // Boss fights place the player lower. Aim diagonally above the reroll counter.
    const highSide = rear && enemy.isBoss;
    const y = rear ? target.y - (highSide ? 232 : 130) : middle ? target.y
        : top - (game._stagedOnboarding ? 190 : compact ? 99 : 127);
    const sx = enemy.x + (x - enemy.x) * .12;
    const sy = enemy.y + (enemy.isBoss ? 184 : enemy.radius * .78);
    const path = 'M' + sx + ' ' + sy + ' C' + (rear ? x + side * 65 : sx + (x - sx) * .15)
        + ' ' + (sy + 56) + ' ' + x + ' ' + (y - 115) + ' ' + x + ' ' + (y - 36);
    if (!middle && y - 36 > sy) svg(root, 'path', { d: path, class: 'intent-route' });
    const digits = text.replaceAll(' ', '');
    const width = Math.min(middle ? 130 : rear ? 185 : 238, Math.max(92, 38 + digits.length * 40 + (text.length - digits.length) * 11));
    const font = Math.min(50, (width - 22) / (digits.length * .83 + (text.length - digits.length) * .24));
    const badge = pill(root, 'intent-hit', x, y, width, text, null, font);
    badge.dataset.target = hero ? 'player' : 'ally-' + index;
    const tip = highSide ? 237 : rear ? 176 : middle ? 96 : 80;
    const angle = highSide ? 45 : rear ? 61 : 90;
    const axis = svg(badge, 'g', { transform: compact ? 'translate(0 8) scale(.78)' : 'rotate(' + sign * angle + ')' });
    if (sign) svg(axis, 'path', { class: 'intent-route', d: 'M0 ' + Math.min(width / 2, 90) + ' V' + (tip - 16) });
    svg(axis, 'path', { class: 'intent-tip', d: 'M-26 ' + (tip - 37) + ' l26 15 26 -15 v13 l-26 24 -26 -24Z' });
}

// Preserve urgent phase rules while leaving routine moves as numbers alone.
function phaseNote(game) {
    const { player, enemy } = game;
    if (player._panopticonNullifyFirst) return { kind: 'dice', text: 'Your next die is cancelled' };
    if (player.hasEffect?.('reality_shift')) return { kind: 'shift', text: 'Attacks heal. Healing hurts.' };
    if (enemy._observePattern) {
        const strike = enemy.nextIntents?.find(move => move.type === 'observer_strike');
        if (strike?.watched) return { kind: 'dice', text: enemy._watchedUses >= 2
            ? 'Stronger strike ready' : 'Watching ' + strike.watched + ' · ' + enemy._watchedUses + '/2' };
        if (enemy.nextIntents?.some(move => move.type === 'observer_wait')) return { kind: 'dice', text: 'Watching your first die' };
    }
    if (enemy._markedDrone?.currentHp > 0 && enemy.minions.includes(enemy._markedDrone)) {
        return { kind: 'info', text: 'Marked drone targets you' };
    }
    const title = document.getElementById('boss-combat-status')?.firstChild?.textContent;
    if (!title || enemy._armedDetonate || enemy.name === 'HIVE PROTOCOL') return null;
    if (title.startsWith('Core protected')) return { kind: 'shield', text: 'Break the fragments first' };
    if (title.startsWith('Core exposed · No more')) return null;
    if (title.startsWith('Core exposed')) return { kind: 'void', text: title.split(' · ')[1] };
    if (title === 'Rewind ready') return { kind: 'info', text: 'First hit of 80+ heals the boss' };
    return { kind: 'info', text: title };
}

// Long combinations (especially the Archive) share two lines. The full
// descriptions stay on the accessible parent, including timing and targets.
const shortWarnings = new Map([
    ['Next turn · Attacks heal. Healing hurts.', 'Next turn · Hits heal, heals hurt'],
    ['First die cancelled next turn', 'Next turn · Die 1 lost'],
    ['Your attacks deal half damage', 'Deal half damage'],
    ['You take extra damage', 'Take more damage'],
    ['Your next die is cancelled', 'Next die lost'],
    ['Hits a random target', 'Random hit'],
    ['First hit of 80+ heals the boss', 'First 80+ hit heals boss'],
    ['Break the fragments first', 'Break fragments first'],
    ['Attacks heal. Healing hurts.', 'Hits heal, heals hurt'],
]);

function details(root, notes, support, enemy) {
    // Use the band below the toolbar. Put support on the same line when
    // existing shields, enemy allies or several effects occupy the HP row.
    const band = [];
    for (const note of notes) {
        const width = Math.min(1010, 122 + note.text.length * 21);
        band.push({ ...note, width, type: 'intent-note' });
    }
    for (const effect of support) {
        const width = 116 + effect.text.length * 26;
        if (!enemy.isBoss && support.length === 1 && !enemy.minions?.length && !enemy.shield) {
            pill(root, 'intent-support', enemy.x + 122 + width / 2, enemy.y - enemy.radius - 36,
                width, effect.text, effect.kind);
        } else {
            const ally = effect.target !== enemy;
            const text = ally ? 'Ally ' + effect.text : effect.text;
            band.push({ ...effect, text, width: width + (ally ? 94 : 0), type: 'intent-support' });
        }
    }
    if (band.length >= 3) {
        // Fit each line independently. No DOM measurement in the frame loop.
        const lines = [{ width: 0, items: [] }, { width: 0, items: [] }];
        for (const item of band) {
            item.text = shortWarnings.get(item.text) || item.text;
            item.width = 100 + item.text.length * 20;
        }
        for (const item of band.sort((a, b) => b.width - a.width)) {
            const line = lines[0].width <= lines[1].width ? lines[0] : lines[1];
            line.items.push(item);
            line.width += item.width + 12;
        }
        lines.forEach((line, i) => {
            const scale = Math.min(.84, 1010 / (line.width - 12));
            const y = (enemy.isBoss ? 227 : 246) + i * 70;
            const left = (CONFIG.CANVAS_WIDTH - (line.width - 12) * scale) / 2;
            const strip = svg(root, 'g', { transform: 'translate(' + left + ' ' + y + ') scale(' + scale + ')' });
            let x = 0;
            for (const item of line.items) {
                pill(strip, item.type, x + item.width / 2, 0, item.width, item.text, item.kind);
                x += item.width + 12;
            }
        });
        return;
    }
    const rows = [];
    for (const item of band) {
        let row = rows.find(r => r.width + item.width + 12 < 1030);
        if (!row) {
            row = { width: 0, items: [] };
            rows.push(row);
        }
        row.width += item.width + (row.items.length ? 12 : 0);
        row.items.push(item);
    }
    if (!rows.length) return;
    const gap = rows.length === 1 ? 84 : 118 / rows.length;
    const scale = gap / 84;
    rows.forEach((row, i) => {
        let x = (CONFIG.CANVAS_WIDTH - row.width * scale) / 2;
        const y = enemy.isBoss ? 240 + i * gap
            : (rows.length === 1 ? 336 : 358) - gap / 2 - (rows.length - 1 - i) * gap;
        const strip = svg(root, 'g', { transform: 'translate(' + x + ' ' + y + ') scale(' + scale + ')' });
        x = 0;
        for (const item of row.items) {
            pill(strip, item.type, x + item.width / 2, 0, item.width, item.text, item.kind);
            x += item.width + 12;
        }
    });
}

let previous = '';
let nextUpdate = 0;
export function syncIntentArrows(game, enabled, frame = false) {
    const host = document.getElementById('intent-preview');
    if (!host) return;
    const { player, enemy } = game;
    if (!enabled || game._combatActionDepth || game._endTurnRunning || !player?.currentHp || !enemy?.currentHp
        || enemy.showIntent === false || (game._stagedOnboarding && game.turnCount > 0)) {
        if (host.firstChild) {
            host.hidden = true;
            host.replaceChildren();
            host.removeAttribute('aria-label');
        }
        nextUpdate = 0;
        return;
    }
    // Idle canvas frames need no synchronous layout or repeated DOM writes.
    // Recheck live redirects and damage modifiers between HUD refreshes.
    const now = performance.now();
    if (frame && now < nextUpdate) return;
    nextUpdate = now + 80;
    const { targets, area, notes, support } = collectIntentPreview(game, { groupArea: true });
    const phase = phaseNote(game);
    if (phase && !notes.some(note => note.text === phase.text)) notes.push(phase);
    const description = targets.map(({ target, text }) => {
        const name = target === player ? 'You' : (target.name || 'Ally') + ' ' + (player.minions.indexOf(target) + 1);
        return name + (text === '?' ? ', hidden damage' : ', ' + text.replaceAll('×', 'times') + ' incoming damage');
    });
    if (area) {
        const allies = area.distribution?.map((n, i) => 'Ally ' + (i + 1) + ' takes ' + n + ' damage').join('. ')
            || 'Each ally takes ' + area.ally + ' damage';
        description.unshift(area.player === '?' ? 'You and all allies, hidden damage'
            : ('You take ' + area.player + ' damage. ' + allies).replaceAll('×', 'times'));
    }
    for (const { text } of notes) description.push(text);
    for (const { kind, text, target } of support) description.push(target.name + ' ' + kind + ' ' + text);
    const label = description.join('. ');
    const key = [label, game.turnCount, player.x, player.y, player.radius, enemy.x, enemy.y, enemy.isBoss, enemy.radius, enemy.shield,
        enemy.minions?.length, ...targets.map(({target}) => [target.x, target.y, target.radius])].join('|');
    if (previous === key && (host.firstChild || !label)) return;
    previous = key;
    host.hidden = !label;
    if (!label) {
        if (host.firstChild) host.replaceChildren();
        host.removeAttribute('aria-label');
        return true;
    }
    const fragment = document.createDocumentFragment();
    const root = svg(fragment, 'svg', { viewBox: '0 0 ' + CONFIG.CANVAS_WIDTH + ' ' + CONFIG.CANVAS_HEIGHT,
        preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' });
    // Night Mode treats solid SVG fills as foreground ink. A single stop
    // paints the same flat colour but is handled as a background instead.
    const defs = svg(root, 'defs', {});
    for (const [id, colour] of [['intent-info-bg', '#0c1025'], ['intent-hit-bg', '#230c20'], ['intent-contrast-bg', '#000']]) {
        const paint = svg(defs, 'linearGradient', { id });
        svg(paint, 'stop', { offset: 0, 'stop-color': colour });
    }
    for (const hit of targets) arrow(root, game, hit);
    if (area) teamWarning(root, game, area, targets.length > 0);
    details(root, notes, support, enemy);
    host.setAttribute('aria-label', label);
    host.replaceChildren(fragment);
    return true;
}
