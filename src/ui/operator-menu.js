import { STATE, PLAYER_CLASSES, getSpireSector } from '../constants.js';
import { getMastery } from './mastery.js';
import { Progress } from '../services/class-progress.js';
import { SaveSync } from '../services/save-sync.js';
import { bindPortrait } from './operator-motion.js';
import { showLaunch, skyline, wordmark } from './launch.js';

const byId = id => document.getElementById(id);
const setText = (id, value) => { const el = byId(id); if (el) el.textContent = value; };
const locations = ['', 'Downtown Glass', 'Cryo Docks', 'Foundry Ravine', 'Hive Vectors', 'The Source'];
const tooltips = {
    tactician: 'Roll an extra die each turn.',
    arcanist: 'Your attacks hit harder as Mana builds.',
    bloodstalker: 'Heal when an attack lowers enemy HP.',
    annihilator: 'Crush enemies with heavy attacks.',
    sentinel: 'Gain Shield each turn and hit harder with it.',
    summoner: 'Start with two Spirits that strengthen your attacks.'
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
    if (kicker) dialog.append(element('div', kicker, 'menu-kicker'));
    dialog.append(heading, ...body);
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
    bindPortrait(canvas, classId, 165);
}
function stale(game) {
    game._showSaveProblem('Another tab changed this campaign. Reload to continue from the latest saved progress.');
}

export const OperatorMenu = {
    paint(id, classId) { draw(byId(id), classId); },

    launch(game, resume, fresh, lesson, chooseClass, roomIndex) {
        let save = resume ? decode(game._readSaveRaw()) : null;
        const result = game._returnRecord;
        if (resume && result?.status === 'pending' && (!save || save.runStartedAt === result.run)) {
            save = { sector: result.sector, player: { classId: result.classId, hp: 0 } };
        }
        const summary = describe(save);
        let lead = summary?.cls || PLAYER_CLASSES[0];
        if (!fresh && !resume) {
            let previous;
            try { previous = localStorage.getItem('mvm_last_class'); } catch (_) {}
            lead = PLAYER_CLASSES.find(cls => cls.id === previous) || lead;
        }
        this.paint('launch-portrait', lead.id);
        // The formation introduces the neighbouring classes only when
        // returning to class choice or the home carousel without a save.
        if (chooseClass || (!fresh && !resume && !lesson)) {
            byId('intro-overlay')?.classList.add('launch-formation');
            const index = PLAYER_CLASSES.indexOf(lead);
            for (const [side, step] of [['left', -1], ['right', 1]]) {
                const neighbour = PLAYER_CLASSES[(index + step + PLAYER_CLASSES.length) % PLAYER_CLASSES.length];
                bindPortrait(byId('launch-' + side), neighbour.id, 82);
            }
        }
        return showLaunch({ save, summary, resume, fresh, lesson, chooseClass, roomIndex });
    },

    home(game, save, previous) {
        const root = byId('screen-start');
        if (!root) return;
        const summary = describe(save);
        const lesson = game.hasFirstLaunchCheckpoint();
        const fresh = !save && (lesson || game.shouldStartFirstLaunchTutorial());
        const choose = fresh && game.firstClassPending();
        root.classList.toggle('first-visit', fresh);
        root.classList.toggle('has-checkpoint', !!save);
        byId('btn-intel')?.classList.toggle('intel-alert', game.encryptedFiles > 0 || game._unreadSecrets?.().length > 0
            || game.unlockedLore?.some(index => !game.readLore?.includes(index + 1)));
        const title = byId('home-title');
        if (title && !title.childElementCount) title.innerHTML = wordmark();
        skyline(byId('home-city'));
        const resume = byId('btn-load-save');
        if (resume) {
            resume.classList.toggle('hidden', !save);
            resume.style.display = '';
            resume.textContent = 'Resume run';
        }
        const sparks = byId('menu-sparks-pill');
        if (sparks) sparks.hidden = fresh || byId('btn-upgrades')?.classList.contains('feature-locked-hidden');
        setText('menu-sparks', String(game.sparks || 0));
        const switchable = !save && !fresh;
        const canvas = byId('home-operator');
        const initial = summary?.cls || (fresh ? null : game._homeClass || previous) || PLAYER_CLASSES[0];
        const select = cls => {
            if (canvas) {
                canvas.dataset.classId = cls.id;
                bindPortrait(canvas, cls.id, 174);
            }
            root.style.setProperty('--pilot', cls.color);
            game._homeClass = switchable ? cls : null;
            setText('menu-operator', fresh ? '' : summary?.label || getMastery(cls.id, Progress.xp(cls.id)).next);
            setText('menu-location', summary ? (save.pendingReward ? 'Choose your reward' : summary.place) : '');
            setText('btn-start-label', choose ? 'CHOOSE CLASS' : fresh ? lesson ? 'Resume escape' : 'Play'
                : save ? 'New run' : 'Play as ' + cls.name);
        };
        select(initial);
        const stage = byId('home-stage');
        if (!stage) return;
        const move = delta => {
            if (!switchable || game.currentState !== STATE.MENU || root.inert) return;
            const index = PLAYER_CLASSES.indexOf(game._homeClass);
            select(PLAYER_CLASSES[(index + delta + PLAYER_CLASSES.length) % PLAYER_CLASSES.length]);
        };
        byId('home-class-prev').onclick = () => move(-1);
        byId('home-class-next').onclick = () => move(1);
        stage.onkeydown = event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            if (!event.repeat) move(event.key === 'ArrowLeft' ? -1 : 1);
        };
        let start;
        stage.onpointerdown = event => {
            if (!switchable || !event.isPrimary || event.target.closest('button')) return;
            start = { id: event.pointerId, x: event.clientX, y: event.clientY };
            stage.setPointerCapture?.(event.pointerId);
        };
        stage.onpointercancel = () => { start = null; };
        stage.onpointerup = event => {
            if (event.pointerId !== start?.id) return;
            const dx = event.clientX - start.x, dy = event.clientY - start.y;
            start = null;
            if (Math.abs(dx) > Math.max(32, Math.abs(dy) * 1.4)) move(dx < 0 ? 1 : -1);
        };
    },

    preview(game, cls) {
        const canvas = byId('select-portrait');
        if (!canvas) return;
        const index = PLAYER_CLASSES.indexOf(cls);
        const screen = byId('screen-char-select');
        const carousel = canvas.parentElement;
        const start = byId('btn-view-operator');
        const replay = () => bindPortrait(canvas, cls.id, 142);
        canvas.dataset.operator = cls.id;
        replay();
        setText('operator-name', cls.name);
        setText('operator-ability', tooltips[cls.id]);
        setText('operator-position', cls.name + ', ' + (index + 1) + ' of ' + PLAYER_CLASSES.length);
        screen.style.setProperty('--operator', cls.color);
        document.querySelectorAll('#char-grid .char-card').forEach(card => {
            card.classList.toggle('selected', card.dataset.classId === cls.id);
            card.setAttribute('aria-pressed', String(card.dataset.classId === cls.id));
        });
        const move = step => this.preview(game,
            PLAYER_CLASSES[(index + step + PLAYER_CLASSES.length) % PLAYER_CLASSES.length]);
        byId('operator-prev').onclick = () => move(-1);
        byId('operator-next').onclick = () => move(1);
        byId('btn-replay-class').onclick = replay;
        byId('btn-class-guide').onclick = () => game.openCharDetail(cls);
        screen.onkeydown = event => {
            if (event.target.closest('#custom-run-modal, #difficulty-frames, #ascension-picker')) return;
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            if (!event.repeat) move(event.key === 'ArrowLeft' ? -1 : 1);
        };

        let swipe;
        carousel.onpointerdown = e => {
            if (!e.isPrimary || e.target.closest('button')) return;
            swipe = { x: e.clientX, y: e.clientY, id: e.pointerId };
            carousel.setPointerCapture?.(e.pointerId);
        };
        carousel.onpointercancel = () => { swipe = null; };
        carousel.onpointerup = e => {
            if (!swipe || swipe.id !== e.pointerId) return;
            const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
            swipe = null;
            if (Math.abs(dx) > Math.max(32, Math.abs(dy) * 1.4)) move(dx < 0 ? 1 : -1);
        };

        // A drag finishing on the action or a pointer held during a class
        // change must never choose the new class.
        start.hidden = !!game._browseClasses;
        start.dataset.classId = cls.id;
        start.textContent = 'Start as ' + cls.name;
        let down;
        start.onpointerdown = e => { down = e.isPrimary ? performance.now() : null; };
        start.onpointercancel = () => { down = null; };
        start.onclick = e => {
            if ((e.detail || e.type === 'pointerup') && (down == null || performance.now() - down > 650)) return;
            down = null;
            if (!start.hidden && !screen.inert && canvas.dataset.operator === cls.id) game._startSelectedClass(cls);
        };
    },

    wire(game) {
        const modes = byId('btn-modes');
        if (modes) modes.onclick = () => {
            const routes = [
                ['btn-challenge', 'Challenge', 'Five bosses and a daily twist.'],
                ['btn-gauntlet-preset', 'Tactician Gauntlet', 'Play a fixed setup with friends.']
            ];
            const choices = routes.filter(([id]) => byId(id) && !byId(id).classList.contains('feature-locked-hidden'))
                .map(([id, label, desc]) => ({id:'route-' + id, label, desc, run: () => byId(id).click()}));
            if (choices.length) show('Modes', '', [], choices, 'Back');
        };
        const settings = byId('modal-settings');
        if (settings?.querySelector('#quick-levels')) {
            // Move the live controls between quick pause and their category.
            // There must only be one source of truth for each saved preference.
            const levels = [
                ['sld-music-vol', 'chk-music', 'M9 17V5L19 3V15M9 17A3 3 0 1 1 3 17A3 3 0 1 1 9 17M19 15A3 3 0 1 1 13 15A3 3 0 1 1 19 15'],
                ['sld-sfx-vol', 'chk-sfx', 'M2 9V15M7 5V19M12 2V22M17 8V16M22 10V14'],
                ['sld-combat-pace', null, 'M3 18A10 10 0 1 1 21 18M12 14L18 7M12 13A1 1 0 1 0 12 15A1 1 0 1 0 12 13']
            ];
            this._levels = levels.map(([id, toggle, path]) => {
                const input = byId(id);
                const row = input.closest('.setting-row');
                const home = document.createComment(id);
                row.before(home);
                const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                icon.setAttribute('aria-hidden', 'true');
                icon.setAttribute('viewBox', '0 0 24 24');
                const shape = document.createElementNS(icon.namespaceURI, 'path');
                shape.setAttribute('d', path);
                icon.append(shape);
                if (toggle) {
                    const button = element('button', '', 'quick-mute');
                    button.type = 'button';
                    button.append(icon);
                    row.prepend(button);
                    const checkbox = byId(toggle);
                    const label = row.querySelector('label').textContent;
                    const sync = () => {
                        button.setAttribute('aria-label', (checkbox.checked ? 'Mute ' : 'Enable ') + label.toLowerCase());
                        row.classList.toggle('muted', !checkbox.checked);
                    };
                    button.onclick = () => checkbox.click();
                    checkbox.addEventListener('change', sync);
                    return { row, home, sync };
                }
                row.prepend(icon);
                return { row, home };
            });
            for (const button of settings.querySelectorAll('[data-settings-page]')) {
                button.onclick = () => this.settingsPage(button.dataset.settingsPage);
            }
            const directory = settings.querySelector('[data-pane="directory"]');
            directory.onkeydown = event => {
                const choices = [...directory.querySelectorAll('button:not([hidden])')];
                const i = choices.indexOf(event.target);
                const to = { ArrowDown:i+1, ArrowRight:i+1, ArrowUp:i-1, ArrowLeft:i-1, Home:0, End:choices.length-1 }[event.key];
                if (i < 0 || typeof to !== 'number') return;
                event.preventDefault();
                choices[(to + choices.length) % choices.length].focus();
            };
            byId('btn-settings-back').onclick = () => this.backInSettings();
            byId('btn-stay').onclick = () => game._closeSettings();
        }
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
            element('p', 'You lose this route, modules and Fragments. You keep class XP, learned moves, Sparks and permanent upgrades.')
        ], [{id:'btn-replace-run', label:'Replace this run', tone:'danger', run: () => {
            if (game._readSaveRaw() !== raw) return stale(game);
            game._newRunConsent = {raw};
            byId(source).click();
        }}], 'Keep current run');
        return true;
    },

    confirmReturn(game) {
        if (game._sharedGauntletStarted) return game.saveAndReturn();
        const note = game._firstLaunchReplay ? 'Leave practice and return to the menu?'
            : game._firstLaunchSession ? 'You can resume from this lesson.'
            : game.currentState === STATE.COMBAT ? 'When you resume, this fight starts again from the beginning.'
            : 'You can resume from your saved checkpoint.';
        show('Save and return?', 'Pause', [element('p', note)],
            [{ id:'btn-save-confirm', label:'Save and return', run: () => game.saveAndReturn() }],
            'Keep playing', 'btn-save-cancel');
    },

    confirmAbandon(game) {
        const raw = game._readSaveRaw();
        show('Abandon this run?', 'Saved progress', [
            lines(['You lose', 'Checkpoint, modules and Fragments'], ['You keep', 'Class XP, learned moves, Sparks and permanent upgrades'])
        ], [{id:'btn-abandon-confirm', label:'Abandon run', tone:'danger', run: () => {
            if (game._readSaveRaw() !== raw) return stale(game);
            game.abandonRun({confirmed:true});
        }}], 'Keep playing', 'btn-abandon-cancel');
    },

    confirmImport(game, blob) {
        const raw = game._readSaveRaw();
        const incoming = decode(blob?.data?.save_v1__A);
        if (!SaveSync.canImport(blob) || blob?.version !== 1 || !blob?.data || typeof blob.data !== 'object'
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
            ...(Progress.active ? [lines(...Object.entries(Progress.parse(blob.data.class_progress_v1).xp)
                .map(([id, xp]) => [id === 'bloodstalker' ? 'Blood Stalker' : id[0].toUpperCase() + id.slice(1),
                    Progress.xp(id) + ' to ' + xp + ' XP']))] : []),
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

    refreshSettings(game, active) {
        const modal = byId('modal-settings');
        if (!modal?.querySelector('#quick-levels')) return;
        modal.dataset.home = active ? 'quick' : 'directory';
        setText('btn-stay', active ? 'Resume' : 'Done');
        this.describeTouch();
        this.settingsPage(modal.dataset.home, false);
    },

    settingsPage(page, focus = true) {
        const modal = byId('modal-settings');
        const quick = page === 'quick';
        const home = page === modal.dataset.home;
        const source = byId('settings-tab-' + page);
        if (source?.hidden) return;
        const previous = modal.dataset.page;
        modal.dataset.page = page;
        for (const { row, home: anchor, sync } of this._levels || []) {
            if (quick) byId('quick-levels').append(row);
            else anchor.after(row);
            sync?.();
        }
        for (const pane of modal.querySelectorAll('.settings-pane')) {
            pane.hidden = pane.dataset.pane !== page;
            pane.classList.toggle('active', !pane.hidden);
        }
        byId('btn-settings-back').hidden = home;
        byId('session-actions').hidden = !home;
        byId('reset-progress-confirm').classList.add('hidden');
        byId('settings-troubleshooting').open = false;
        setText('settings-title', quick ? 'Paused' : source?.querySelector('span').firstChild.textContent || 'Settings');
        modal.querySelector('.settings-body').scrollTop = 0;
        if (focus) {
            const from = previous === 'directory' ? byId('btn-all-settings') : byId('settings-tab-' + previous);
            const back = byId('btn-settings-back');
            (from?.closest('.settings-pane.active') ? from : back).focus({ preventScroll: true });
        }
    },

    backInSettings() {
        const modal = byId('modal-settings');
        if (!modal || modal.classList.contains('hidden')) return false;
        const { page, home } = modal.dataset;
        if (!page || page === home) return false;
        if (page === 'more' && !byId('reset-progress-confirm').classList.contains('hidden')) {
            byId('btn-reset-cancel').click();
            byId('btn-reset-progress').focus();
        } else {
            this.settingsPage(page === 'directory' ? 'quick'
                : ['credits', 'dev'].includes(page) ? 'more' : 'directory');
        }
        return true;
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
