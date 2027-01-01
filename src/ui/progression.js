import { bindPortrait } from './operator-motion.js';
import { getIntelEntry } from '../data/intel-codex.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text != null) node.textContent = text;
    if (tag === 'button') node.type = 'button';
    return node;
}

export function operatorPortrait(id, width = 180, height = 112) {
    const canvas = el('canvas', 'operator-portrait');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.width = width;
    canvas.height = height;
    bindPortrait(canvas, id, Math.min(width * 0.31, height * 0.41));
    return canvas;
}

// Selecting a portrait is free. The separate detail card owns the purchase.
export function showSpecialisations(grid, classes, upgrades, buildCard) {
    const choices = el('div', 'specialisation-choices');
    const detail = el('div', 'specialisation-detail');
    detail.setAttribute('aria-live', 'polite');
    grid.append(choices, detail);
    const list = grid.closest('#upgrade-list');
    const select = (u, choice) => {
        list.dataset.operator = u.appliesToClass;
        for (const node of choices.children) node.setAttribute('aria-pressed', String(node === choice));
        detail.replaceChildren(buildCard(u));
    };
    for (const u of upgrades) {
        const choice = el('button', 'specialisation-pick');
        choice.dataset.operator = u.appliesToClass;
        choice.append(operatorPortrait(u.appliesToClass),
            el('span', '', classes.find(c => c.id === u.appliesToClass)?.name || u.appliesToClass));
        choice.onclick = () => select(u, choice);
        choices.appendChild(choice);
    }
    const idx = Math.max(0, upgrades.findIndex(u => u.appliesToClass === list.dataset.operator));
    select(upgrades[idx], choices.children[idx]);
}

export function showResidents(game, hasAscension) {
    const controls = document.querySelector('#screen-meta .meta-controls');
    if (!controls) return;
    let residents = controls.querySelector('.sanctuary-residents');
    if (!residents) {
        residents = el('div', 'sanctuary-residents');
        controls.prepend(residents);
    }
    residents.replaceChildren();
    for (const [id, name, available, service, requirement] of [
        ['smith', 'Smith', game.metaUpgrades?.length >= 5, 'Choose a starting module', 'Install 5 upgrades'],
        ['oracle', 'Oracle', hasAscension, 'First shop and daily reroll', 'Select an Ascension level'],
        ['curator', 'Curator', game.unlockedLore?.length >= 6, 'Trophies and challenges', 'Decrypt 6 files']
    ]) {
        const choice = el('button', 'sanctuary-resident');
        choice.disabled = !available;
        choice.append(el('strong', '', name), el('span', '', available ? service : requirement));
        choice.onclick = () => game.openSanctuaryNPC(id);
        residents.appendChild(choice);
    }
}

export function intelFile(id, unlocked, unread, open) {
    const tile = el('button', 'intel-cipher-tile');
    tile.disabled = !unlocked;
    tile.classList.toggle('unlocked', unlocked);
    tile.classList.toggle('unread', unlocked && unread);
    tile.append(el('span', 'file-no', String(id).padStart(2, '0')),
        el('span', 'file-name', unlocked ? getIntelEntry(id)?.shortTitle : 'Encrypted'));
    if (unlocked) {
        tile.append(el('span', 'file-state', unread ? 'New' : 'Read'));
        tile.onclick = () => open(id);
    }
    return tile;
}

export function showEnemyCodex(grid, entries, ledger, portrait) {
    const sectors = [...new Set(entries.map(e => e.sector))].sort((a,b) => a - b);
    const nav = el('div', 'codex-sectors');
    const slots = el('div', 'codex-records');
    grid.replaceChildren(nav, slots);
    const choose = sector => {
        grid.dataset.sector = sector;
        grid.scrollTop = 0;
        for (const tab of nav.children) tab.setAttribute('aria-pressed', String(tab.dataset.sector === String(sector)));
        slots.replaceChildren();
        for (const item of entries.filter(e => e.sector === sector).sort((a,b) => Number(b.boss) - Number(a.boss))) {
            const { name, boss, subtitle } = item;
            const kills = ledger[name]?.count || 0;
            const card = el('div', 'codex-card sector-' + sector);
            card.classList.toggle('codex-unseen', !kills);
            card.classList.toggle('codex-boss', boss);
            if (kills && boss) card.append(portrait(name, sector));
            card.append(el('div', 'codex-name', kills ? name : '◇ Sealed'),
                el('div', 'codex-meta', kills + (kills === 1 ? ' kill' : ' kills')));
            if (boss) card.append(el('div', 'codex-sub', kills ? subtitle : 'Sector boss'));
            slots.appendChild(card);
        }
    };
    for (const sector of sectors) {
        const tab = el('button', '', sector === 6 ? 'X' : sector);
        tab.setAttribute('aria-label', 'Sector ' + sector);
        tab.dataset.sector = sector;
        tab.onclick = () => choose(sector);
        nav.appendChild(tab);
    }
    choose(sectors.includes(Number(grid.dataset.sector)) ? Number(grid.dataset.sector) : sectors[0]);
}

// Treat filters as a view on the same saved stock. A purchase or a hack
// redraws the cards but should not move the player to a different shelf.
export function showStockSections(grid, inventory, canTrade) {
    const nav = document.getElementById('shop-sections');
    if (!nav) return;
    const buttons = Array.from(nav.querySelectorAll('[data-stock]'));
    const trade = document.getElementById('shop-exchange-actions');
    const swap = document.querySelector('#screen-shop .shop-footer [data-stock="trade"]');
    const stock = new Set(inventory.map(item => item.type === 'upgrade' ? 'upgrade' : 'item'));
    const available = canTrade || !!grid.querySelector('.shop-fuse');
    const filters = stock.size > 1;
    const select = key => {
        const trading = key === 'trade';
        nav.hidden = trading || !filters;
        if (swap) {
            swap.hidden = !available;
            swap.querySelector('span').textContent = trading ? 'Stock' : 'Trade';
            swap.setAttribute('aria-pressed', String(trading));
        }
        for (const button of buttons) {
            button.setAttribute('aria-pressed', String(key === button.dataset.stock));
        }
        if (trade) trade.hidden = !canTrade || !trading;
        for (const item of grid.children) {
            const shelf = item.dataset.shelf || 'trade';
            item.classList.toggle('stock-filtered', key !== 'all' && shelf !== key);
        }
        grid.dataset.section = key;
        grid.scrollTop = 0;
    };
    for (const button of buttons) {
        const key = button.dataset.stock;
        button.hidden = key !== 'all' && !stock.has(key);
        button.onclick = () => select(key);
    }
    if (swap) swap.onclick = () => select(grid.dataset.section === 'trade' ? 'all' : 'trade');
    const previous = buttons.find(button => !button.hidden && button.dataset.stock === grid.dataset.section);
    if (grid.dataset.section === 'trade' && available) select('trade');
    else select(filters && previous ? previous.dataset.stock : 'all');
}

import { confirmAction, recovery } from './station.js';

// Keep price, ability and purchase result together. Returning to stock never
// calls the action, and a refreshed price or shelf invalidates an old quote.
export function reviewPurchase(game, { title, details, cost, accept }) {
    const balance = game.techFragments;
    const stock = game.shopInventory;
    confirmAction({
        id: 'shop-purchase', title, action: 'Buy for ' + cost + ' Fragments',
        body: details + '\n\n' + balance + ' now · ' + (balance - cost) + ' Fragments left',
        accept: () => {
            if (game.techFragments === balance && game.shopInventory === stock) accept();
        }
    });
}

export function showShopTransfer(button) {
    const target = document.getElementById('btn-shop-modules');
    const from = button.querySelector('.shop-icon');
    if (!target || !from?.animate || !from.getClientRects().length
        || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const a = from.getBoundingClientRect(), b = target.getBoundingClientRect();
    const x = b.x - a.x + (b.width - a.width) / 2, y = b.y - a.y + (b.height - a.height) / 2;
    const icon = from.cloneNode(true);
    icon.className = 'shop-transfer';
    Object.assign(icon.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' });
    document.body.append(icon);
    const motion = icon.animate([
        { transform: 'translate(0,0)' },
        { transform: 'translate(' + x + 'px,' + y + 'px) scale(.42)', opacity: .25 }
    ], { duration: 440, easing: 'cubic-bezier(.2,.62,.4,1)' });
    motion.onfinish = motion.oncancel = () => icon.remove();
    target.animate([{ borderColor: '#73f7c5', backgroundColor: '#145149' }, {}], { delay: 350, duration: 450 });
}

export function healthPreview(player, fraction) {
    return recovery(player, fraction).text;
}

// Values deliberately exclude temporary effects such as the opening-turn
// Cellkey, and contributions from other modules when labelling one bonus.
export function rewardComparison(game, item) {
    const { player } = game;
    const range = (label, before, plus) => `${label} ${before} → ${before + plus}`;
    if (!player || item._isFusion) return '';
    if (item.id === 'hull_plating') return range('Max HP', player.maxHp, 10);
    if (item.id === 'reinforced_shell') return range('Max HP', player.maxHp, 20);
    if (item.id === 'mana_battery') return range('Base Mana', player.baseMana, 1);
    const copies = game._customRelicPickDupe ? 2 : 1;
    if (item.id === 'nano_shield') return range('Shield from this module', 5 * game.stackCount(item.id), 5 * copies);
    if (item.id === 'stim_pack') return range('Recovery per win', 5 * game.stackCount(item.id), 5 * copies);
    if (item.id === 'reroll_chip' && !game._customDisableReroll && !player.traits?.noRerolls) {
        if (game.challengeMode || game._ascEffects?.rerollPenalty || player._customExtraRerolls) {
            return range('Extra rerolls from this module', game.stackCount(item.id), copies);
        }
        const base = 2 + game.stackCount(item.id) + game.stackCount('gamblers_chip') * 2 + Number(!!game.hasMetaUpgrade('m_reroll'));
        return range('Base rerolls', base, copies);
    }
    return '';
}
