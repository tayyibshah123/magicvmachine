import { FORGE_BONUS } from '../constants.js';
import { REST_NAMES, forgeOptions, forgeRepair, marketOffer, repairOffer, splitChoices } from '../services/rest.js';
import { moduleIcon } from './icons.js';
import { confirmAction } from './station.js';
import { paintRestScene } from './rest-art.js';

const paths = {
    pin: 'M12 1L22 12L12 23L2 12Z M12 7L16 12L12 17L8 12Z',
    heart: 'M12 20L3 11Q-1 5 6 3Q9 2 12 6Q16 0 21 5Q24 8 20 12Z',
    shard: 'M4 8L10 2H17L22 8L12 22Z M4 8H22 M10 2L9 8L12 22L16 8L14 2',
    right: 'M8 5L15 12L8 19',
    arrow: 'M3 12H21M15 6L21 12L15 18',
    heal: 'M9 3H15V9H21V15H15V21H9V15H3V9H9Z',
    defend: 'M12 2L21 5V11Q21 17 12 22Q3 17 3 11V5Z M12 6L17 8V11Q17 14 12 17Q7 14 7 11V8Z',
    attack: 'M3 21L8 16M4 12L12 20M7 14L16 4L21 3L20 8L10 17M17 14V20M14 17H20M7 3V7M5 5H9',
    mana: 'M12 2L19 12L12 22L5 12Z M12 8L15 12L12 16L9 12Z M2 10V14M22 10V14',
    kit: 'M8 7V4H16V7M4 7H20L22 9V18L20 20H4L2 18V9Z M12 10V17M8.5 13.5H15.5',
    moon: 'M19 16Q14 23 7 19Q1 15 4 8Q6 4 11 3Q7 9 11 13Q14 17 19 16Z M17 3V11M13 7H21 M21 11V15M19 13H23'
};

function icon(key) {
    return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${key === 'heart' ? 'currentColor' : 'none'}"
        stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.6"><path d="${paths[key]}"/></svg>`;
}

function el(parent, tag, className, text) {
    const item = document.createElement(tag);
    item.className = className;
    if (text != null) item.textContent = text;
    parent.append(item);
    return item;
}

function button(parent, id, style, pick) {
    const btn = el(parent, 'button', style);
    btn.type = 'button';
    btn.id = 'btn-rest-' + id;
    btn.onclick = pick;
    return btn;
}

const bleed = 'Overhealing causes Bleed.';
const forgeLabels = { attack: 'Attack', defend: 'Defend', mana: 'Mana' };
const units = { attack: 'base damage', defend: 'Shield', mana: 'Mana' };

export function showRest(game, node, checkpoint) {
    const host = document.getElementById('screen-rest');
    const scene = host.querySelector('#rest-scene');
    const panel = host.querySelector('#rest-content');
    const hud = host.querySelector('#rest-status');
    const { player, techFragments: coins } = game;
    const { currentHp: hp, maxHp, classId } = player;
    const kind = node.restKind;
    const sector = node.nodeSector || game.sector;
    const repair = repairOffer(game);
    const choose = (action, value) => game.handleRest(action, value, checkpoint);
    const ask = (title, body, action, accept, danger = false) =>
        confirmAction({ id: 'rest-confirm', title, body, action, accept, danger });
    const paint = choice => paintRestScene(scene, kind, sector, choice, classId);
    host.dataset.kind = kind;
    host.classList.remove('hidden');
    host.classList.add('active');
    host.scrollTop = 0;
    document.getElementById('screen-map')?.setAttribute('inert', '');
    hud.innerHTML = `<span>${icon('pin')}Sector ${sector}</span>
        <span class="rs-life" style="--hp:${100 * hp / maxHp}%">${icon('heart')}${hp} / ${maxHp} HP</span>
        <span aria-label="${coins} Fragments">${icon('shard')}${coins}</span>`;
    panel.replaceChildren();
    const title = el(panel, 'h2', 'rs-heading', REST_NAMES[kind]);
    title.id = 'rest-heading';
    title.tabIndex = -1;
    const line = text => el(panel, 'p', 'rs-lead', text);
    const divider = text => el(panel, 'div', 'rs-divider', text);
    const row = (id, tone, glyph, label, desc, pick, amount = '') => {
        const btn = button(panel, id, 'rs-row rs-' + tone, pick);
        btn.setAttribute('aria-haspopup', 'dialog');
        btn.innerHTML = icon(glyph);
        const copy = el(btn, 'span', 'rs-copy');
        el(copy, 'b', '', label);
        el(copy, 'small', '', desc);
        if (amount) el(btn, 'strong', '', amount);
        btn.insertAdjacentHTML('beforeend', icon('right'));
        return btn;
    };
    const salvage = () => row('meditate', 'violet', 'shard', 'Salvage', coins + ' → ' + (coins + 40) + ' Fragments',
        () => ask('Salvage 40 Fragments?', 'You’ll have ' + (coins + 40) + ' Fragments.', 'Salvage', () => choose('salvage')), '+40');
    const recover = () => row('sleep', 'mint', kind === 'shrine' ? 'moon' : 'heal', 'Recover', repair.text,
        () => ask('Restore ' + repair.gain + ' HP?', repair.text + (repair.risk ? '. ' + bleed : ''),
            'Recover', () => choose('sleep'), repair.risk), '+' + repair.gain + ' HP');

    if (kind === 'market') {
        paint(0);
        const offers = checkpoint.market.map(id => marketOffer(game, id)).filter(Boolean);
        line(offers.some(offer => offer.cost) ? 'Choose one reward before you leave.' : 'One free pick before you leave.');
        if (repair.gain > 0) recover();
        else salvage();
        if (offers.length) divider('or take an upgrade');
        else if (repair.gain > 0) { divider('or'); salvage(); }
        const cards = el(panel, 'div', 'rs-cards');
        for (const [i, offer] of offers.entries()) {
            const tax = offer.cost ? 'Costs ' + offer.cost + ' HP before modifiers.' : '';
            const card = button(cards, 'offer-' + i, 'rs-card rs-' + (i ? 'cyan' : 'gold'), () => {
                if (offer.perk) {
                    const choices=card.parentElement;
                    const original=[...choices.children];
                    choices.replaceChildren();
                    for (const [id,name,desc] of [['rebound','Rebound','Gain 5 Shield after the hit.'],['backlash','Backlash','Deal 8 to the attacker.']]) {
                        const option=button(choices,id,'rs-card rs-gold',()=>ask(name,desc+' '+tax,'Upgrade',()=>game.handleRest('market',offer.id,checkpoint,id),!!tax));
                        el(option,'b','',name);
                        el(option,'small','',desc);
                    }
                    button(choices,'back','rs-card rs-cyan',()=>choices.replaceChildren(...original)).textContent='Back';
                    return;
                }
                ask(offer.name, [offer.detail, tax].filter(Boolean).join(' '),
                    offer.die ? 'Upgrade die' : offer.promotion ? 'Upgrade module' : 'Install module', () => choose('market', offer.id), !!tax);
            });
            card.dataset.reward = offer.die ? 'die' : 'module';
            card.setAttribute('aria-haspopup', 'dialog');
            el(card, 'span', 'rs-type', offer.die ? 'Die upgrade' : 'Module');
            const glyph = el(card, 'span', 'rs-glyph');
            glyph.setAttribute('aria-hidden', 'true');
            glyph.innerHTML = offer.die ? offer.icon : moduleIcon(offer.id, offer.item.icon);
            el(card, 'b', '', offer.name);
            el(card, 'small', '', offer.short);
            if (tax) el(card, 'small', 'rs-risk', tax);
        }
    } else if (kind === 'shrine') {
        paint(0);
        line(game.repairKit ? 'You already have a repair kit.' : repair.gain > 0
            ? 'Use the shrine now or carry its gift.' : 'Choose a gift for the road.');
        if (repair.gain > 0) recover();
        else salvage();
        if (!game.repairKit) {
            divider('or');
            row('kit', 'pink', 'kit', 'Keep a repair kit', 'Heal up to 15 HP once on the map.',
                () => ask('Keep a repair kit?', 'Use it between fights. You can carry one kit at a time.',
                    'Take kit', () => choose('kit')));
        } else if (repair.gain > 0) {
            divider('or');
            salvage();
        }
    } else {
        // Update the totals and scene in place so focus stays on the chosen die or charge.
        const split = kind === 'split';
        const choices = split ? splitChoices(game) : forgeOptions(game);
        const labels = { ...forgeLabels, ...(classId === 'bloodstalker' && { defend: 'Heal' }) };
        const tuneHeal = split ? null : forgeRepair(game);
        if (split) line('Each charge gives up to 10 HP or 20 Fragments.');
        else {
            if (tuneHeal.gain > 0) el(panel, 'p', 'rs-bonus', '+' + tuneHeal.gain + ' HP with any choice');
            line(game.forgeBoost ? 'Replace your boost for the next fight.' : 'Boost one die for the next fight.');
        }
        const group = el(panel, 'div', 'rs-group');
        const result = el(panel, 'div', 'rs-result');
        result.setAttribute('aria-live', 'polite');
        const submit = button(panel, 'apply', 'rs-apply');
        const select = i => {
            const option = choices[i];
            const heal = split ? option : tuneHeal;
            Array.from(group.children).forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
            paint(split ? i : Object.keys(units).indexOf(option));
            result.replaceChildren();
            if (split) {
                const stat = (label, tone, total, gain) => {
                    const column = el(result, 'div', 'rs-stat rs-' + tone);
                    el(column, 'span', '', label);
                    el(column, 'b', '', total);
                    el(column, 'small', '', gain);
                };
                stat('Health', 'mint', option.after + ' / ' + maxHp, option.gain ? '+' + option.gain + ' HP' : 'No change');
                stat('Fragments', 'gold', coins + option.fragments, option.fragments ? '+' + option.fragments + ' Fragments' : 'No change');
                submit.textContent = 'Use both charges';
            } else {
                el(result, 'b', '', '+' + FORGE_BONUS[option] + ' ' + units[option]);
                el(result, 'span', '', 'Every time you play ' + labels[option] + ' next fight.');
                submit.textContent = 'Tune ' + labels[option];
            }
            submit.insertAdjacentHTML('beforeend', icon('arrow'));
            const commit = () => choose(kind, split ? i : option);
            submit.onclick = heal.risk ? () => ask('Confirm repair', heal.text + '. ' + bleed, 'Continue', commit, true) : commit;
        };
        choices.forEach((value, i) => {
            const label = split ? ['Repair ×2', 'Split', 'Salvage ×2'][i] : labels[value];
            const btn = button(group, split ? 'split-' + i : 'forge-' + value, 'rs-choice', () => select(i));
            btn.disabled = split && !value.available;
            const icons = el(btn, 'span', 'rs-choice-icon');
            icons.innerHTML = split ? icon(i === 2 ? 'shard' : 'heal') + icon(i === 0 ? 'heal' : 'shard') : icon(value);
            el(btn, 'span', '', label);
        });
        select(split ? (hp <= maxHp * 0.3 && choices[0].available ? 0 : choices[1].available ? 1 : 2) : 0);
    }
    title.focus({ preventScroll: true });
}
