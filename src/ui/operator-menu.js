import { PLAYER_CLASSES, getSpireSector } from '../constants.js';
import { SaveSync } from '../services/save-sync.js';
import { paintOperator } from '../effects/facets.js';

const byId = id => document.getElementById(id);
const setText = (id, value) => { const el = byId(id); if (el) el.textContent = value; };
const locations = ['', 'Downtown Glass', 'Cryo Docks', 'Foundry Ravine', 'Hive Vectors', 'The Source'];
const tooltips = {
    tactician: 'Play dice to build Command. Spend 3 pips on a reroll, Shield or extra damage.',
    sentinel: 'Build Shield to strengthen attacks and charge your next full block.',
    arcanist: 'Hold Mana for stronger attacks. Choose Fire, Ice or Lightning each turn.',
    bloodstalker: 'Turn damage into Blood Pool charges and trade HP for powerful attacks.',
    annihilator: 'Hit harder and vent heat before the reactor overloads.',
    summoner: 'Grow the Sacred Grove to summon Spirits and strengthen your allies.'
};

function decode(raw) {
    try { return JSON.parse(raw); } catch (_) { return null; }
}
function describe(save) {
    const cls = PLAYER_CLASSES.find(c => c.id === save?.player?.classId);
    if (!cls || !Number.isSafeInteger(save.sector)) return null;
    const place = save.archiveMode ? 'The Archive' : save.challengeMode ? 'Challenge'
        : save.endlessActive ? getSpireSector(save.sector)?.name : locations[save.sector];
    return { cls, label: cls.name + ' · Sector ' + (save.archiveMode ? 'X' : save.sector), place: place || 'Campaign' };
}
function element(tag, text, cls) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
}
function lines(...pairs) {
    const panel = element('div', '', 'route-rules');
    for (const [name, value] of pairs) {
        const p = element('p', name);
        p.append(element('b', value));
        panel.append(p);
    }
    return panel;
}
function close(dialog) {
    if (!dialog?.isConnected) return;
    if (dialog.close) dialog.close();
    else dialog.remove();
}
function show(title, kicker, body, actions, cancel = 'Cancel', cancelId = 'btn-menu-cancel') {
    if (byId('operator-sheet')?.open) return;
    const dialog = element('dialog', '', 'checkpoint-dialog operator-sheet');
    dialog.id = 'operator-sheet';
    dialog.setAttribute('aria-labelledby', 'operator-sheet-title');
    const heading = element('h2', title);
    heading.id = 'operator-sheet-title';
    dialog.append(element('div', kicker, 'menu-kicker'), heading, ...body);
    const addButton = ({id, label, desc, tone = 'secondary', run}) => {
        const button = element('button', label, 'btn ' + tone);
        button.id = id;
        button.type = 'button';
        if (desc) button.append(element('small', desc));
        button.onclick = e => {
            e.stopPropagation();
            close(dialog);
            run?.();
        };
        dialog.append(button);
        return button;
    };
    actions.forEach(addButton);
    addButton({id: cancelId, label: cancel, tone: 'primary'}).autofocus = true;
    dialog.onclose = () => dialog.remove();
    // Close events are queued. Remove the old sheet before a second
    // decision (for example Modes followed by Replace) takes its place.
    byId('operator-sheet')?.remove();
    document.body.append(dialog);
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open', '');
}
function cardFor(summary) {
    if (!summary) return element('p', 'No active campaign.');
    const card = element('div', '', 'menu-checkpoint');
    const image = element('canvas', '', 'op-portrait');
    image.width = 640;
    image.height = 500;
    draw(image, summary.cls.id);
    card.append(image, element('strong', summary.place), element('span', summary.label));
    return card;
}
function draw(canvas, classId) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx?.clearRect) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    try { paintOperator(ctx, classId, 320, 250, 165, 0, 0); }
    finally { ctx.restore(); }
}
function stale(game) {
    game._showSaveProblem('Another tab changed this campaign. Reload to continue from the latest saved progress.');
}

export const OperatorMenu = {
    paint(id, classId) { draw(byId(id), classId); },

    launch(game, resume, fresh, lesson, chooseClass) {
        const summary = resume ? describe(decode(game._readSaveRaw())) : null;
        this.paint('launch-portrait', summary?.cls.id || 'tactician');
        if (chooseClass) {
            setText('launch-title', 'Training complete');
            setText('launch-sub', 'Choose your class for Sector 1.');
            return;
        }
        setText('launch-title', summary?.place || (lesson ? 'Back to the prison' : fresh ? 'Escape the prison' : 'Welcome back'));
        setText('launch-sub', summary?.label || (lesson ? 'Continue your last lesson.' : fresh ? 'Six short lessons to learn the dice.' : 'A cyber roguelite'));
    },

    home(game, save, previous) {
        const root = byId('screen-start');
        if (!root) return;
        const summary = describe(save);
        const lesson = game.hasFirstLaunchCheckpoint();
        const fresh = !summary && (lesson || game.shouldStartFirstLaunchTutorial());
        root.classList.toggle('first-visit', fresh);
        root.classList.toggle('has-checkpoint', !!summary);
        this.paint('menu-portrait', summary?.cls.id || previous?.id || 'tactician');
        if (lesson && game.firstClassPending()) {
            setText('menu-operator', 'Training complete');
            setText('menu-location', 'Choose your class for Sector 1');
            setText('btn-start-label', 'CHOOSE CLASS');
            return;
        }
        setText('menu-operator', summary?.label || (fresh ? 'Prison' : previous?.name || 'Campaign'));
        setText('menu-location', summary?.place || (fresh ? lesson ? 'Continue your lesson' : 'Start with one attack die' : 'Choose your next run'));
        if (summary) setText('btn-start-label', 'NEW RUN');
    },

    preview(game, cls) {
        const canvas = byId('select-portrait');
        if (!canvas) return;
        canvas.dataset.operator = cls.id;
        this.paint(canvas.id, cls.id);
        setText('operator-name', cls.name);
        setText('operator-ability', tooltips[cls.id]);
        setText('btn-view-operator', 'Choose ' + cls.name);
        byId('screen-char-select')?.style.setProperty('--operator', cls.color);
        document.querySelectorAll('#char-grid .char-card').forEach(card => {
            card.classList.toggle('selected', card.dataset.classId === cls.id);
            card.setAttribute('aria-pressed', String(card.dataset.classId === cls.id));
        });
        byId('btn-view-operator').onclick = () => game.openCharDetail(cls);
        for (const [id, step] of [['operator-prev', -1], ['operator-next', 1]]) {
            const button = byId(id);
            if (button) button.onclick = () => {
                const idx = PLAYER_CLASSES.findIndex(c => c.id === cls.id);
                this.preview(game, PLAYER_CLASSES[(idx + step + PLAYER_CLASSES.length) % PLAYER_CLASSES.length]);
            };
        }
    },

    wire(game) {
        const modes = byId('btn-modes');
        if (modes) modes.onclick = () => {
            const routes = [
                ['btn-start', 'Campaign', 'Build your deck across five sectors.'],
                ['btn-challenge', 'Challenge', 'Five bosses and a daily twist.'],
                ['btn-gauntlet-preset', 'Tactician Gauntlet', 'Replay a fixed setup with friends.'],
                ['btn-menu-tutorial', 'Tutorial', 'Practise outside your campaign.']
            ];
            const choices = routes.filter(([id]) => byId(id) && !byId(id).classList.contains('feature-locked-hidden'))
                .map(([id, label, desc]) => ({id:'route-' + id, label, desc, run: () => byId(id).click()}));
            show('Choose a route', 'Modes', [element('p', 'Beyond Sector 5, the Archivist Key opens Sector X. Endless Spire lets you continue into Sector 6.')], choices, 'Back');
        };
        const stay = byId('btn-stay');
        if (stay) stay.onclick = () => game._closeSettings();
        const backup = byId('backup-before-reset');
        if (backup) backup.onclick = () => byId('btn-export-save')?.click();
        const replay = byId('preview-impact');
        if (replay) replay.onclick = () => {
            const panel = replay.closest('.impact-sample');
            panel.style.setProperty('--impact-ms', (64000 / (Number(byId('sld-combat-pace')?.value) || 100)) + 'ms');
            panel.classList.toggle('still', !!byId('chk-reduced-motion')?.checked);
            panel.classList.remove('playing');
            void panel.offsetWidth;
            panel.classList.add('playing');
        };
        const method = byId('chk-select-apply');
        if (method) method.addEventListener('change', () => this.describeTouch());
        byId('sel-handedness')?.addEventListener('change', () => this.describeTouch());
    },

    dismiss() {
        const dialog = byId('operator-sheet');
        if (!dialog?.open) return false;
        close(dialog);
        return true;
    },

    confirmReplacement(game, source) {
        const raw = game._readSaveRaw();
        if (!raw || game._newRunConsent?.raw === raw) return false;
        const challenge = source === 'btn-challenge';
        show('Start again?', challenge ? 'Challenge' : 'New run', [
            cardFor(describe(decode(raw))),
            element('p', 'This replaces your current campaign. You keep your Sparks and permanent upgrades.')
        ], [{id:'btn-replace-run', label:'Replace this run', tone:'danger', run: () => {
            if (game._readSaveRaw() !== raw) return stale(game);
            game._newRunConsent = {raw};
            byId(source).click();
        }}], 'Keep current run');
        return true;
    },

    confirmAbandon(game) {
        const raw = game._readSaveRaw();
        show('Abandon this run?', 'Saved progress', [
            lines(['You lose', 'Checkpoint, modules and Fragments'], ['You keep', 'Sparks and permanent upgrades'])
        ], [{id:'btn-abandon-confirm', label:'Abandon run', tone:'danger', run: () => {
            if (game._readSaveRaw() !== raw) return stale(game);
            game.abandonRun({confirmed:true});
        }}], 'Keep playing', 'btn-abandon-cancel');
    },

    confirmImport(game, blob) {
        const raw = game._readSaveRaw();
        const incoming = decode(blob?.data?.save_v1__A);
        if (blob?.version !== 1 || !blob?.data || typeof blob.data !== 'object'
            || (blob.data.save_v1__A != null && !SaveSync.isValidSave(incoming))) {
            show('Cannot import', 'Saved progress', [element('p', 'This backup is invalid or incompatible. Your progress is unchanged.')], [], 'Back');
            return;
        }
        const print = (save, sparks) => {
            const state = describe(save);
            return (state?.label || 'No active run') + ' · ' + (Number(sparks) || 0) + ' Sparks';
        };
        show('Import a backup?', 'Saved progress', [
            lines(['This browser', print(decode(raw), game.sparks)], ['Backup', print(incoming, blob.data.sparks)]),
            element('p', 'Import replaces progress and settings in this browser. The game will reload.')
        ], [
            {id:'btn-import-backup', label:'Export current save', run: () => {
                byId('btn-export-save')?.click();
                this.confirmImport(game, blob);
            }},
            {id:'btn-import-confirm', label:'Replace with backup', tone:'danger', run: () => {
                if (game._readSaveRaw() !== raw) return stale(game);
                if (!SaveSync.importAll(blob)) {
                    show('Cannot import', 'Saved progress', [element('p', SaveSync.lastImportError || 'Invalid save file.')], [], 'Back');
                    return;
                }
                location.reload();
            }}
        ]);
    },

    showReset(game) {
        const confirm = byId('reset-progress-confirm');
        if (!confirm) return;
        const campaign = describe(decode(game._readSaveRaw()));
        byId('reset-losses')?.replaceChildren(...lines(['Campaign', campaign?.label || 'No active run'],
            ['Lessons', 'All progress'], ['Sparks', String(game.sparks || 0)],
            ['Permanent upgrades', 'All'], ['Settings', 'All']).children);
        confirm.classList.remove('hidden');
        byId('btn-reset-cancel')?.focus();
        confirm.scrollIntoView?.({block:'nearest'});
    },

    describeTouch() {
        const viaTap = byId('chk-select-apply')?.checked;
        setText('touch-method', viaTap ? 'Tap a die, then choose Apply or Keep.' : 'Drag Defend onto yourself. Tap once to keep it.');
        const card = byId('touch-method')?.parentNode;
        if (card && byId('sel-handedness')) card.dataset.hand = byId('sel-handedness').value;
    },

    refreshSettings(game, active, saved) {
        const actions = byId('session-actions');
        if (actions) actions.hidden = !(active || saved);
        setText('session-heading', game._firstLaunchSession ? 'Leave the lesson?' : active ? 'Leave this run?' : 'Saved campaign');
        setText('btn-stay', active ? 'Back to game' : 'Back to menu');
        this.describeTouch();
        const scroller = document.querySelector('#modal-settings .settings-body');
        if (scroller) scroller.scrollTop = 0;
    },

    modifiers(game, all) {
        const summary = byId('modifier-summary');
        if (!summary) return;
        const active = all.filter(item => game.customRunModifiers?.has(item.id));
        summary.replaceChildren(...lines(['Standard', '100%'], ...active.map(item =>
            [item.name, (item.payoutBonus > 0 ? '+' : '') + item.payoutBonus + '%'])).children);
    },

    recovery(game, dialog, message) {
        dialog.querySelector('.recovery-info')?.remove();
        const stale = /another tab/i.test(message);
        const newer = /newer game version/i.test(message);
        const map = /last completed map node/i.test(message);
        const failure = /could not be saved/i.test(message);
        const heading = newer ? 'Update needed' : stale ? 'Progress changed' : map ? 'Checkpoint restored' :
            failure ? 'Save paused' : 'Progress paused';
        setText('save-heading', heading);
        const info = element('div', '', 'recovery-info');
        if (map) {
            const checkpoint = game.map?.nodes?.find(n => n.id === game.map.currentIdx);
            if (checkpoint) {
                info.append(lines(['Sector ' + game.sector, checkpoint.type === 'start' ? 'Starting node' : checkpoint.type + ' node']));
                const symbol = element('div', '', 'safe-node');
                symbol.setAttribute('aria-hidden', 'true');
                symbol.textContent = '◇      ━━━      ◉      ━━━      ◇';
                info.append(symbol);
            }
        } else if (newer) info.append(element('b', 'Your campaign is untouched.'));
        else if (failure) info.append(lines(['1', 'Keep this tab open.'], ['2', 'Allow storage and check free space.']));
        dialog.querySelector('p')?.after(info);
    }
};
