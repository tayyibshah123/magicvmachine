import { MODULE_FUSIONS } from '../constants.js';
import { EXCHANGE_COUNT, EXCHANGE_RECIPES, getExchangeDestinations,
    getExchangeModule, getExchangeSources } from '../services/module-exchange.js';

const byId = id => document.getElementById(id);
const titleCase = text => text[0].toUpperCase() + text.slice(1);

function choiceRow(type, value, item, extra = '') {
    const row = document.createElement('label');
    row.className = 'shop-exchange-choice';
    const control = document.createElement('input');
    control.type = type;
    control.name = type === 'checkbox' ? 'exchange-source' : 'exchange-target';
    control.value = value;
    control.setAttribute('aria-label', item.name);
    const name = document.createElement('strong');
    name.textContent = item.name;
    const details = document.createElement('span');
    details.append(name, document.createTextNode(item.desc));
    if (extra) {
        const note = document.createElement('small');
        note.textContent = extra;
        details.append(note);
    }
    row.append(control, details);
    return row;
}

export const ModuleExchangePanel = {
    renderButtons({ available, offer, relics, classId, manaCap, open, game }) {
        const actions = byId('shop-exchange-actions');
        if (!actions) return;
        actions.hidden = !available;
        if (!available) return;
        const status = byId('shop-exchange-status');
        const result = getExchangeModule(offer?.used);
        status.hidden = !result;
        status.textContent = result ? `Traded for ${result.name}` : '';
        for (const [sourceTier, targetTier] of Object.entries(EXCHANGE_RECIPES)) {
            const button = byId(`btn-shop-exchange-${sourceTier}`);
            const count = getExchangeSources(sourceTier, relics).length;
            const destinations = getExchangeDestinations(sourceTier, classId, relics, offer?.[sourceTier], manaCap, game);
            button.hidden = !!result;
            button.disabled = count < EXCHANGE_COUNT || !destinations.length || !!result;
            if (count < EXCHANGE_COUNT) {
                button.textContent = `${titleCase(sourceTier)} modules ${count}/${EXCHANGE_COUNT}`;
            } else if (!destinations.length) {
                button.textContent = `No ${titleCase(targetTier)} modules available`;
            } else {
                button.textContent = `Trade ${EXCHANGE_COUNT} ${titleCase(sourceTier)} for 1 ${titleCase(targetTier)}`;
            }
            button.onclick = () => open(sourceTier);
        }
    },

    open({ sourceTier, sources, destinations, confirm, valid }) {
        const dialog = byId('shop-exchange-dialog');
        if (!dialog || dialog.open || sources.length < EXCHANGE_COUNT || !destinations.length) return false;
        const form = byId('shop-exchange-form');
        const feedback = byId('shop-exchange-feedback');
        const submit = byId('btn-shop-exchange-confirm');
        const sourceList = byId('shop-exchange-sources');
        const targetList = byId('shop-exchange-targets');
        const targetTier = EXCHANGE_RECIPES[sourceTier];
        byId('shop-exchange-title').textContent = `Trade for ${targetTier === 'epic' ? 'an' : 'a'} ${titleCase(targetTier)} module`;
        byId('shop-exchange-source-label').textContent = `Give up ${EXCHANGE_COUNT} ${titleCase(sourceTier)} modules`;
        byId('shop-exchange-target-label').textContent = 'Choose 1 module to install';
        sourceList.replaceChildren(...sources.map(({ item, index }) => {
            const recipes = MODULE_FUSIONS.filter(fusion => fusion.ids.includes(item.id)).map(fusion => fusion.name);
            return choiceRow('checkbox', index, item, recipes.length ? `Fusion component for ${recipes.join(', ')}` : '');
        }));
        targetList.replaceChildren(...destinations.map(item => choiceRow('radio', item.id, item)));

        const checkedSources = () => [...sourceList.querySelectorAll('input:checked')];
        const updateSelection = () => {
            const selected = checkedSources();
            const count = selected.length;
            const target = targetList.querySelector('input:checked');
            for (const input of sourceList.querySelectorAll('input')) {
                input.disabled = count >= EXCHANGE_COUNT && !input.checked;
            }
            submit.disabled = count !== EXCHANGE_COUNT || !target;
            if (!submit.disabled && valid && !valid(selected.map(input => Number(input.value)),target.value)) {
                submit.disabled = true;
                feedback.textContent = 'Keep a module needed by your other equipment.';
                return;
            }
            const module = getExchangeModule(target?.value);
            feedback.textContent = submit.disabled ? `${count} of ${EXCHANGE_COUNT} selected`
                : `Give up ${selected.map(input => input.getAttribute('aria-label')).join(', ')}. Install ${module.name}.`;
        };
        form.onchange = updateSelection;
        form.onsubmit = event => {
            event.preventDefault();
            if (!dialog.open || submit.disabled) return;
            const selected = checkedSources().map(input => Number(input.value));
            const target = targetList.querySelector('input:checked')?.value;
            submit.disabled = true;
            if (confirm(selected, target)) {
                this.close();
            } else {
                updateSelection();
                feedback.textContent = 'Trade could not be saved. Your modules are still installed.';
            }
        };
        byId('btn-shop-exchange-cancel').onclick = () => this.close();
        dialog.onclose = () => {
            if (dialog.open) return;
            form.onchange = null;
            form.onsubmit = null;
            const trigger = byId(`btn-shop-exchange-${sourceTier}`);
            const fallback = byId('btn-leave-shop');
            if (trigger?.getClientRects().length && !trigger.disabled) trigger.focus({ preventScroll: true });
            else if (fallback?.getClientRects().length) fallback.focus({ preventScroll: true });
        };
        updateSelection();
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
        return true;
    },

    close() {
        const dialog = byId('shop-exchange-dialog');
        if (!dialog?.open) return false;
        if (typeof dialog.close === 'function') dialog.close();
        else {
            dialog.removeAttribute('open');
            dialog.onclose?.();
        }
        return true;
    },
};
