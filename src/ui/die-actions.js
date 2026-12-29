import { DICE_TYPES, DICE_UPGRADES, STATE } from '../constants.js';
import { Breakout } from '../services/breakout.js';

const combatStates = [STATE.COMBAT, STATE.TUTORIAL_COMBAT, STATE.BREAKOUT];
// Scripted lessons use the core die effects before class bonuses unlock.
const lessonEffects = {
    TAC_ATTACK: 'Deal 5 damage.',
    TAC_DEFEND: 'Gain 5 Shield.',
    TAC_MANA: 'Gain 1 Mana.'
};

function available(game, die) {
    return !!die && game.dicePool?.includes(die) && !die.used && !die.archived && !!DICE_TYPES[die.type]
        && combatStates.includes(game.currentState) && game.player?.currentHp > 0 && game.enemy?.currentHp > 0
        && !game.paused && !document.hidden && !game.inputLocked
        && !game._endTurnRunning && !game._combatActionDepth && game._rerollTimeout == null
        && !game._isCombatHelpOpen();
}

function targets(game, die) {
    const data = DICE_TYPES[die.type];
    const enemies = [game.enemy, ...(game.enemy.minions || [])].filter(entity => entity?.currentHp > 0);
    const allies = (game.player.minions || []).filter(entity => entity?.currentHp > 0);
    if (game._dieSlot(die.type) === 'minion') return [null, ...(game._stagedOnboarding ? [] : allies)];
    switch (data.target) {
        case 'enemy': return game._stagedOnboarding ? enemies.slice(0, 1) : enemies;
        case 'self': return [game.player, ...(game._stagedOnboarding ? [] : allies)];
        case 'all_enemies': return enemies.slice(0, 1);
        default: return [game.player];
    }
}

function label(game, die, target) {
    const minionDie = game._dieSlot(die.type) === 'minion';
    if (!target) return game.player.minions.length >= game.player.maxMinions && game.player.minions.length
        ? 'Upgrade a random ally' : 'Empty space (summon ally)';
    if (DICE_TYPES[die.type].target === 'all_enemies') return 'All enemies';
    if (target === game.player) return `Your operator (${target.currentHp} HP)`;
    const list = target.isPlayerSide ? game.player.minions : game.enemy.minions;
    const index = list?.indexOf(target) ?? -1;
    const slot = index >= 0 && !/\d+$/.test(target.name) ? ` ${index + 1}` : '';
    return `${minionDie ? 'Upgrade ' : ''}${target.name}${slot} (${target.currentHp} HP${target.shield > 0 ? `, ${target.shield} Shield` : ''})`;
}

export const DieActions = {
    dialog: null,
    close(restoreFocus = true) {
        if (!this.dialog) return false;
        const { element, source } = this.dialog;
        this.dialog = null;
        element.classList.add('action-dialog-exit');
        element.inert = true;
        if (typeof element.close === 'function') element.close();
        else element.removeAttribute('open');
        element.removeAttribute('id');
        for (const labelled of element.querySelectorAll('[id]')) labelled.removeAttribute('id');
        // A non-modal copy of the closing surface can fade without
        // delaying the combat action or leaving the page inert.
        setTimeout(() => element.remove(), 130);
        if (restoreFocus && source.isConnected) source.focus({ preventScroll: true });
        return true;
    },

    open(game, die, source, pointerRelease) {
        if (this.dialog || !source || !available(game, die)) return false;
        const canPlay = !game._stagedOnboarding || Breakout.canUseDie(die);
        const canKeep = game._canSelectDie(die);
        if (!canPlay && !canKeep) return false;
        const owner = { gen: game._combatGen, turn: game.turnCount, player: game.player, enemy: game.enemy };
        const current = () => available(game, die) && owner.gen === game._combatGen && owner.turn === game.turnCount
            && owner.player === game.player && owner.enemy === game.enemy;
        const data = DICE_TYPES[die.type];
        const upgraded = game.player.hasDiceUpgrade(die.type) && DICE_UPGRADES[die.type];
        const options = canPlay ? targets(game, die) : [];

        const element = document.createElement('dialog');
        element.id = 'die-action-dialog';
        element.className = 'action-dialog';
        element.setAttribute('aria-labelledby', 'die-action-name');
        element.setAttribute('aria-describedby', 'die-action-description');
        element.innerHTML = `<h2 id="die-action-name"></h2><p id="die-action-description"></p>
            <label for="die-action-target">Target</label><select id="die-action-target"></select>
            <div class="encounter-panel-actions">
                <button class="btn primary" type="button" data-apply>Apply</button>
                <button class="btn secondary" type="button" data-keep></button>
                <button class="btn ghost" type="button" data-close>Cancel</button>
            </div>`;
        element.querySelector('h2').textContent = upgraded?.name || data.signatureName || data.name;
        const effect = game._stagedOnboarding && lessonEffects[die.type];
        element.querySelector('p').textContent = canPlay ? effect
            || game._dieCombatDescription?.(die, data, upgraded, options[0])?.replace(/^[^\n]*\n/, '').replace(/<\/?strong[^>]*>/g, '')
            || upgraded?.desc || data.desc : 'Keep this die for the reroll.';
        const select = element.querySelector('select');
        options.forEach((target, index) => select.add(new Option(label(game, die, target), index)));
        select.hidden = element.querySelector('label').hidden = !options.length;
        const apply = element.querySelector('[data-apply]');
        apply.hidden = !options.length;
        apply.onclick = () => {
            const target = options[select.selectedIndex];
            const slot = game.dicePool.indexOf(die);
            this.close(true);
            if (!current() || !targets(game, die).includes(target)
                || (game._stagedOnboarding && !Breakout.canUseDie(die))) return;
            game.useDie(die, source, target);
            if (!die.used) announce('Die still available. Check the target or your Mana.');
            else announce(`${upgraded?.name || data.signatureName || data.name} used.`);
            if (die.used && !document.querySelector('.encounter-panel[open]')) focusNext(game, slot);
        };
        const keep = element.querySelector('[data-keep]');
        keep.hidden = !canKeep;
        keep.textContent = die.selected ? 'Release die' : 'Keep for reroll';
        keep.onclick = () => {
            this.close(true);
            if (current() && game._toggleDieSelection(die)) {
                document.querySelector(`#dice-container [data-die-id="${die.id}"]`)?.focus({ preventScroll: true });
                announce(die.selected ? 'Die kept.' : 'Die released.');
            }
        };
        const close = element.querySelector('[data-close]');
        close.onclick = () => this.close();
        // A touch release can dispatch a compatibility click into the dialog
        // it just opened. Require a fresh press before a pointer can act.
        let ignoreReleaseClick = !!pointerRelease;
        element.addEventListener('click', event => {
            if (!ignoreReleaseClick || event.detail === 0) return;
            event.preventDefault();
            event.stopImmediatePropagation();
        }, true);
        element.addEventListener('cancel', event => { event.preventDefault(); this.close(); });
        element.addEventListener('pointerdown', event => {
            ignoreReleaseClick = false;
            if (event.target !== element) return;
            const rect = element.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right
                || event.clientY < rect.top || event.clientY > rect.bottom) {
                event.preventDefault();
                this.close();
            }
        });
        this.dialog = { element, source };
        document.body.append(element);
        if (typeof element.showModal === 'function') element.showModal();
        else element.setAttribute('open', '');
        (options.length > 1 ? select : options.length ? apply : canKeep ? keep : close).focus();
        return true;
    },
};

function focusNext(game, slot) {
    const remaining = [...game.dicePool.slice(slot + 1), ...game.dicePool.slice(0, slot)].filter(die => !die.used && !die.archived);
    const next = remaining.map(die => document.querySelector(`#dice-container [data-die-id="${die.id}"]`))
        .find(node => node && node.tabIndex >= 0);
    (next || document.getElementById('btn-end-turn'))?.focus({ preventScroll: true });
}

export function announce(message) {
    const region = document.getElementById('combat-action-announcement');
    if (region) region.textContent = message;
}
