import { paintOperator } from '../effects/facets.js';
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
    const ctx = canvas.getContext('2d');
    if (ctx) paintOperator(ctx, id, width / 2, height / 2, Math.min(width * 0.31, height * 0.41));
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
    const stock = new Set(inventory.map(item => item.type === 'upgrade' ? 'upgrade' : 'item'));
    const select = key => {
        for (const button of buttons) {
            button.setAttribute('aria-pressed', String(key === button.dataset.stock));
        }
        if (trade) trade.hidden = !canTrade || !['all', 'trade'].includes(key);
        for (const item of grid.children) {
            item.classList.toggle('stock-filtered', key !== 'all' && key !== (item.dataset.shelf || 'trade'));
        }
        grid.dataset.section = key;
        grid.scrollTop = 0;
    };
    for (const button of buttons) {
        const key = button.dataset.stock;
        button.hidden = key === 'trade' ? !canTrade && !grid.querySelector(':scope > :not([data-shelf])')
            : key !== 'all' && !stock.has(key);
        button.onclick = () => select(key);
    }
    nav.hidden = buttons.filter(button => !button.hidden).length < 3;
    const previous = buttons.find(button => !button.hidden && button.dataset.stock === grid.dataset.section);
    select(!nav.hidden && previous ? previous.dataset.stock : 'all');
}

export function healthPreview(player, fraction) {
    const { currentHp, maxHp } = player;
    const amount = Math.floor(maxHp * fraction);
    const reduced = player.hasEffect?.('constrict');
    const after = player.hasEffect?.('reality_shift') && amount > 0
        ? Math.max(0, currentHp - amount)
        : Math.min(maxHp, currentHp + (reduced ? Math.floor(amount * reduced.val) : amount));
    return `${currentHp} → ${after} / ${maxHp} HP`;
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
