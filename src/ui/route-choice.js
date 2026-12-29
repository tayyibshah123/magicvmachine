import { confirmAction } from './station.js';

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
    const hot = game.sector === 3 && node.hot;
    const diverted = game.map.glitchedEdges?.has(edge) && game.map.nodes.some(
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

export function showRoutes(game) {
    const list = document.getElementById('map-choices');
    if (!list) return;
    const host = document.getElementById('screen-map');
    const gain = document.getElementById('map-gain');
    if (gain) {
        const item = game._newRunUpgrade;
        gain.hidden = !item;
        if (item) {
            gain.textContent = (item.instant ? 'Applied · ' : 'Installed · ') + item.name;
            game._newRunUpgrade = null;
        }
    }
    list.replaceChildren();
    const moves = game.map.nodes.filter(node => node.status === 'available').sort((a, b) => a.x - b.x);
    for (const node of moves) {
        const { title, detail, frozen, hot, diverted } = route(game, node);
        const button = document.createElement('button');
        button.type = 'button';
        button.disabled = frozen;
        button.textContent = title;
        button.className = hot || diverted ? 'at-risk' : '';
        if (detail) {
            const note = document.createElement('small');
            note.textContent = detail;
            button.append(note);
        }
        button.onclick = () => chooseRoute(game, node);
        list.append(button);
    }
    const legend = host.querySelector('#btn-route-key');
    if (legend) legend.onclick = () => {
        const dialog = document.getElementById('route-key');
        if (!dialog.open) dialog.showModal();
    };
}
