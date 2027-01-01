import { confirmAction } from './station.js';
import { BOSS_DATA } from '../constants.js';

const names = { combat: 'Fight', elite: 'Elite', boss: 'Boss', event: 'Event', shop: 'Shop', rest: 'Rest', pact: 'Pact' };
const xp = { combat: 100, elite: 150, boss: 200 };

// Travel is an unshielded, out-of-combat hit. Use the same deterministic
// scaling as Entity before its one-HP safety floor, without consuming effects.
export function travelHealth(game, amount = 5) {
    const p = game.player;
    let hit = p._incomingPower(amount, null);
    if (p.armorPlating > 0) hit = Math.floor(hit * 0.1);
    if (hit && p.traits?.vulnerable) hit++;
    if (hit && p._glassLensIncomingDebt > 0) hit++;
    hit = game.godMode ? 0 : Math.min(hit, Math.max(1, Math.floor(p.maxHp * 0.85)), Math.max(0, p.currentHp - 1));
    const after = p.currentHp - hit;
    let text = p.currentHp + ' → ' + after + ' HP';
    if (hit && p.hasRelic('hologram')) text += ' if not dodged';
    if (hit && after < p.maxHp * 0.3 && p.hasRelic('emergency_kit')) text += ' before Emergency Kit';
    return text;
}

export function route(game, node) {
    const edge = game.map.currentIdx + '|' + node.id;
    const frozen = !!game.map.icedEdges?.has(edge);
    const hot = game.sector === 3 && !!node.hot;
    const diverted = !!game.map.glitchedEdges?.has(edge) && game.map.nodes.some(
        n => n.layer === node.layer && n.id !== node.id && n.type !== 'boss');
    const title = (names[node.type] || node.type) + (xp[node.type] ? ' · ' + xp[node.type] + ' XP' : '');
    const detail = frozen ? 'Frozen · blocked'
        : hot ? 'Hot · ' + travelHealth(game) + ' through Shield'
        : diverted ? '30% chance of diversion'
        : node.infested ? 'Enemy HP +25% · Double base Fragments'
        : node.watched ? '+5 Fragments' : '';
    return { title, detail, frozen, hot, diverted };
}

export function chooseRoute(game, node) {
    if (!game.map.nodes.includes(node) || node.status !== 'available' || game._campaignCheckpoint) return;
    const { title, detail, frozen, hot, diverted } = route(game, node);
    if (frozen) return;
    if (hot || diverted) {
        confirmAction({
            id: 'route-confirm', title, danger: true, action: 'Enter path',
            body: hot ? detail + '. Heat costs 5 HP before modifiers. Heat alone leaves at least 1 HP.'
                : detail + '. You may land on a different node on the same row. XP depends on the fight you win.',
            accept: () => {
                if (route(game, node).detail === detail) game.visitNode(node);
            }
        });
    } else game.visitNode(node);
}

const sectors = ['', 'Downtown Glass', 'Cryo Docks', 'Foundry Ravine', 'Hive Vectors', 'The Source'];
const stops = { event: 'Unknown', shop: 'Trade', rest: 'Recover', pact: 'Choose' };
const patrols = new Map([
    ['Sentry Drone', '<path d="M5 18 19 12 32 24 22 42 11 40ZM75 18 61 12 48 24 58 42 69 40ZM17 25 27 12H53L63 25 53 49 40 55 27 49Z"/><circle cx="40" cy="31" r="12"/><circle cx="40" cy="31" r="6" fill="currentColor"/><path d="M10 22 18 36M70 22 62 36"/>'],
    ['Heavy Loader', '<path d="M7 20H73V51H7ZM18 19 28 10H52L62 19V52L53 58H27L18 52Z"/><path d="M25 27H55V44H25ZM7 28H17M7 34H17M7 40H17M63 28H73M63 34H73M63 40H73M30 15V4M50 15V4"/><path fill="currentColor" d="M40 29 47 36 40 42 33 36Z"/>'],
    ['Cyber Arachnid', '<path d="M32 23 19 8 6 34M26 27 12 22 2 49M25 37 13 40 9 61M48 23 61 8 74 34M54 27 68 22 78 49M55 37 67 40 71 61M21 25 40 12 59 25 55 42 40 55 25 42Z"/><path fill="currentColor" d="M28 29 38 33 36 37 29 35ZM52 29 42 33 44 37 51 35Z"/>']
]);

function showStatus(game, spire, current) {
    const { sector, map, player, archiveMode, challengeMode } = game;
    const journey = challengeMode ? 'Gauntlet' : spire ? 'Endless' : 'Sector';
    document.getElementById('map-sector-display').textContent = archiveMode ? 'Sector X' : journey + ' ' + String(sector).padStart(2, '0');
    document.getElementById('map-title-text').textContent = archiveMode ? 'The Archive' : spire?.name || sectors[sector] || 'Sector map';
    const hp = document.getElementById('route-hp');
    hp.textContent = Math.ceil(player?.currentHp || 0) + '/' + (player?.maxHp || 0);
    hp.setAttribute('aria-label', 'Health ' + hp.textContent);
    const frags = document.getElementById('route-frags');
    frags.textContent = String(game.techFragments || 0);
    frags.setAttribute('aria-label', frags.textContent + ' Fragments');

    // Counts use the map's own layers, including the Archive and the gauntlet.
    const done = current?.layer ?? map.nodes.filter(n => n.status === 'completed' && n.type !== 'start').length;
    const total = Math.max(done, 1, ...map.nodes.map(n => Number.isInteger(n.layer) ? n.layer : 0));
    const count = document.getElementById('route-count');
    count.textContent = done + '/' + total;
    count.setAttribute('aria-label', done + ' out of ' + total + ' stops complete');
    const bar = document.getElementById('route-progress');
    bar.replaceChildren();
    for (let step = 0; step < Math.min(total, 16); step++) {
        const tick = document.createElement('i');
        if (step < done) tick.className = 'cleared';
        bar.append(tick);
    }
    const gain = document.getElementById('map-gain');
    const item = game._newRunUpgrade;
    gain.hidden = !item;
    if (item) {
        gain.textContent = (item.instant ? 'Applied · ' : 'Installed · ') + item.name;
        game._newRunUpgrade = null;
    }
}

function bridge(x1, y1, x2, y2, type = '') {
    const m = (y1 + y2) / 2;
    const path = `M${x1} ${y1}C${x1} ${m} ${x2} ${m} ${x2} ${y2}`;
    return `<path d="${path}" class="bridge-shadow"/><path d="${path}" class="bridge-line ${type}"/>`
        + (type === 'map-path-active' ? `<path d="${path}" class="bridge-dot"/>` : '');
}

function landing(game, node, modifier, count, index) {
    const { detail, frozen, hot, diverted } = route(game, node);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'map-node-abs available';
    button.classList.toggle('path-frozen', frozen);
    button.classList.toggle('at-risk', hot || diverted);
    button.dataset.type = node.type;
    button.disabled = frozen;
    const patrol = node.type === 'combat' && patrols.get(node.enemyName);
    const icon = frozen ? '<svg viewBox="0 0 32 32" fill="#151d33" stroke="currentColor" stroke-width="2"><path d="M10 15V10a6 6 0 1 1 12 0V15M7 15H25V28H7ZM16 19V24"/></svg>'
        : patrol ? `<svg viewBox="0 0 80 68" fill="#10132c" stroke="currentColor" stroke-linejoin="round" stroke-width="2.2">${patrol}</svg>`
        : game.mapNodeSvg(node.type);
    button.innerHTML = `<span class="sky-pad" aria-hidden="true">
        <svg viewBox="0 0 106 72" class="sky-plate" stroke="currentColor">
            <path d="M2 28 53 5 104 28V39L53 66 2 39Z" fill="#191e3c"/>
            <path d="M2 28 53 5 104 28 53 54Z" fill="#24253b"/>
            <path d="M18 28 53 12 88 28 53 45Z" fill="#0b182d" stroke-dasharray="3 4"/>
            <path d="M16 41 36 51M70 51 90 41" stroke-width="2"/>
        </svg><span class="sky-icon">${icon}</span></span>
        <span class="sky-label"><b></b><span></span></span>`;
    const label = button.querySelector('.sky-label');
    label.firstElementChild.textContent = frozen ? 'Frozen' : patrol ? node.enemyName : names[node.type] || node.type;
    label.lastElementChild.textContent = frozen ? 'Blocked' : xp[node.type] ? xp[node.type] + ' XP' : stops[node.type] || '';
    if (detail && !frozen) {
        const note = document.createElement('small');
        note.textContent = hot ? detail.split(' through Shield')[0] : diverted ? '30% diversion' : node.infested ? 'Infested' : detail;
        label.append(note);
    }
    const threat = modifier && ['combat', 'elite'].includes(node.type) ? '. ' + modifier.label : '';
    const prefix = frozen ? 'Frozen path, ' : 'Enter ';
    const side = count > 1 ? ', path ' + (index + 1) + ' of ' + count : '';
    button.setAttribute('aria-label', prefix + String(node.type).toUpperCase() + threat + side);
    button.setAttribute('aria-description', [patrol && node.enemyName, label.children[1].textContent, detail].filter(Boolean).join('. '));
    button.onclick = () => chooseRoute(game, node);
    return button;
}

// Only the current choice row is interactive. Edges and destination markers
// reflect the saved connections, without rolling an enemy or mutating a route.
export function showRoutes(game, spire, modifier) {
    const { nodes, currentIdx } = game.map;
    const container = document.getElementById('map-nodes');
    if (!container) return;
    const current = nodes.find(n => n.id === currentIdx);
    showStatus(game, spire, current);
    const moves = nodes.filter(n => n.status === 'available');
    const next = nodes.filter(n => n.type !== 'boss' && moves.some(m => m.connections.includes(n.id)));
    const boss = nodes.find(n => n.type === 'boss' && n.status !== 'completed');
    const destination = BOSS_DATA[boss?.nodeSector || spire?.boss || game.sector]?.name;
    const x = (i, total) => (i + .5) * 100 / total;
    const here = game.challengeMode ? 17 : 50;
    const paths = [];
    const afterwards = document.createElement('div');
    afterwards.className = 'sky-horizon';
    if (destination && boss) {
        const name = destination.toLowerCase().replace(/(^|[ _])\w/g, token => token.toUpperCase());
        afterwards.innerHTML = `<div class="sky-boss"><span aria-hidden="true">${game.mapNodeSvg('boss')}</span>
            <div>Boss · ${xp.boss} XP<b>${name}</b></div></div>`;
    }
    for (const [i, stop] of next.entries()) {
        const marker = document.createElement('span');
        marker.className = 'sky-future';
        marker.dataset.type = stop.type;
        marker.style.left = x(i, next.length) + '%';
        marker.setAttribute('role', 'img');
        marker.setAttribute('aria-label', 'Next stop, ' + stop.type + (stop.shifting ? ', may change' : ''));
        marker.innerHTML = game.mapNodeSvg(stop.type);
        if (stop.shifting) marker.classList.add('may-shift');
        afterwards.append(marker);
        if (boss) paths.push(bridge(x(i, next.length), 28, 50, 9));
    }
    const list = document.createElement('nav');
    list.id = 'map-choices';
    list.setAttribute('aria-label', 'Open routes');
    for (const [i, node] of moves.entries()) {
        const mid = game.challengeMode ? 66 : x(i, moves.length);
        const button = landing(game, node, modifier, moves.length, i);
        button.style.left = mid + '%';
        list.append(button);
        const key = currentIdx + '|' + node.id;
        const type = button.disabled ? 'map-path-iced' : game.map.glitchedEdges?.has(key) ? 'map-path-glitched' : 'map-path-active';
        paths.push(bridge(here, 87, mid, 54, type));
        next.forEach((stop, j) => {
            if (node.connections.includes(stop.id)) {
                const edge = node.id + '|' + stop.id;
                const flag = game.map.icedEdges?.has(edge) ? 'map-path-iced' : game.map.glitchedEdges?.has(edge) ? 'map-path-glitched' : '';
                paths.push(bridge(mid, 54, x(j, next.length), 28, flag));
            }
        });
        if (boss && (!next.length || node.connections.includes(boss.id))) paths.push(bridge(mid, 54, 50, 9));
    }
    container.innerHTML = `<div class="map-motes" aria-hidden="true"><span></span></div>
        <div class="map-beam" aria-hidden="true"></div>
        <div class="map-svg-layer" aria-hidden="true"><svg class="map-svg-root" viewBox="0 0 100 100" preserveAspectRatio="none">${paths.join('')}</svg></div>
        <div class="map-node-abs current" role="img" style="left:${here}%">
            <svg viewBox="0 0 32 32" fill="#172f4a" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M16 2 30 24 16 19 2 24ZM16 2V19M10 22 16 30 22 22"/></svg>
            <span>You</span>
        </div>`;
    container.querySelector('.current').setAttribute('aria-label', 'You are here, ' + (current?.type || 'start').toUpperCase());
    container.append(afterwards, list);
    if (!spire && !game.archiveMode && !game.challengeMode) {
        const help = document.querySelector('#screen-map .map-route-help');
        if (help) help.textContent = moves.some(n => n.infested)
            ? 'Infested · 25% more enemy HP, double base Fragments'
            : moves.some(n => n.watched) ? 'Watched · 5 extra Fragments'
                : moves.length > 1 ? 'Choose a route' : 'Tap the platform to continue';
    }
    const legend = document.getElementById('btn-route-key');
    legend.onclick = () => {
        const dialog = document.getElementById('route-key');
        if (!dialog.open) dialog.showModal();
    };
}
