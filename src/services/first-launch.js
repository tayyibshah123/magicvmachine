import { STATE, PLAYER_CLASSES } from '../constants.js';
import { Player } from '../entities/player.js';
import { Breakout } from './breakout.js';
import { Onboarding } from './onboarding.js';
import { ClassAbility } from '../ui/class-ability.js';
import { Hints } from './hints.js';
import { Unlocks } from './unlocks.js';
import { CombatStats } from './combat-stats.js';
import { CombatLog } from './combat-log.js';
import { makeRunRules } from './run-rules.js';

const KEY = 'mvm_first_launch_v1';
export const OPENING_FIGHTS = {
    1: { stage: 'first-fight', patrols: ['Sentry Drone'] },
    3: { stage: 'special-die', patrols: ['Sentry Drone', 'Heavy Loader', 'Cyber Arachnid'] },
    4: { stage: 'class-ability', patrols: ['Heavy Loader', 'Cyber Arachnid', 'Heavy Loader'] }
};
export const FIRST_CAMPAIGN_REWARDS = {
    nano_shield: 'Start each fight with 5 Shield.',
    hull_plating: 'Gain 10 Max HP and 10 HP now.',
    stim_pack: 'Recover 5 HP after every victory.'
};
const TRANSIENT = new Set(['currentState', '_combatGen', '_timers', '_loops', '_intervals',
    '_combatPresentations', '_activeCombatPresentation', '_presentationEffectOwners', '_settledCombatVfx',
    '_turnStartOwner', 'dragState', '_endTurnRunning', '_winCombatRunning', '_combatActionDepth',
    '_revivePending', '_menuPulseRaf', '_compactPhaseTimer', 'inputLocked', 'inputCooldown', 'effects',
    'lastTime', '_lastRenderTime', '_statusFrameId', '_targetFrameInterval', '_framePacing', '_canvasSizeDirty', '_canvasShadowScale']);

function cloneValue(value) {
    if (value instanceof Set) return new Set([...value].map(cloneValue));
    if (value instanceof Map) return new Map([...value].map(([key, item]) => [key, cloneValue(item)]));
    if (Array.isArray(value)) return value.map(cloneValue);
    if (value && Object.getPrototypeOf(value) === Object.prototype) {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cloneValue(item)]));
    }
    return value;
}

function snapshot(game) {
    const saved = {};
    const keys = new Set(Object.keys(game));
    for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(game))) {
        if (descriptor.writable && typeof descriptor.value !== 'function' && !TRANSIENT.has(key)) saved[key] = cloneValue(descriptor.value);
    }
    const combat = CombatStats.capturePracticeState();
    const log = CombatLog._entries.map(entry => ({ ...entry }));
    return () => {
        for (const key of Object.keys(game)) if (!keys.has(key) && !TRANSIENT.has(key) && typeof game[key] !== 'function') delete game[key];
        Object.assign(game, saved);
        combat();
        CombatLog._entries = log;
    };
}

function text(tag, className, copy) {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = copy || '';
    return node;
}

function instruction(copy, alternate = false) {
    const node = text('p', 'first-launch-action' + (alternate ? ' first-launch-select-instructions' : ''));
    for (const part of copy.split(/\b(ATTACK|DEFEND|MANA|SKILL|MINION|REROLL|END TURN)\b/)) {
        node.append(/^[A-Z ]{3,}$/.test(part) ? text('strong', '', part) : part);
    }
    return node;
}

export const FirstLaunch = {
    active: false,
    _game: null,
    _restore: null,
    _endPractice: null,

    prepareCampaignMap(map) {
        for (const node of map.nodes) {
            const fight = OPENING_FIGHTS[node.layer];
            if (!fight) continue;
            Object.assign(node, { type: 'combat', shifting: false, enemyName: fight.patrols[node.lane], teachDiceLabels: true });
            if (node.layer === 1) node.x = 25;
        }
    },

    readProgress() {
        try {
            const progress = JSON.parse(localStorage.getItem(KEY) || 'null');
            if (progress?.v === 1 && Number.isInteger(progress.roomIndex) && progress.roomIndex >= 0
                && Breakout.practiceLessons()[progress.roomIndex]?.roomId === progress.roomId && !!progress.roomId) return progress;
        } catch (_) {}
        return null;
    },

    hasCheckpoint(game) {
        return !game._readSaveRaw?.() && !!this.readProgress();
    },

    shouldStart(game) {
        if (game._readSaveRaw?.()) return false;
        if (this.readProgress()) return true;
        if (Onboarding.isComplete()) return false;
        try {
            return localStorage.getItem('mvm_first_run_done') !== '1'
                && localStorage.getItem('mvm_breakout_done') !== '1'
                && !(Number(localStorage.getItem('mvm_runs_started')) > 0);
        } catch (_) { return true; }
    },

    writeProfileSetting(write) {
        if (!this.active) return write();
        this._endPractice?.();
        try { return write(); }
        finally { this._endPractice = window.__MVM_PROFILE_SCOPE__?.beginPractice?.(); }
    },

    _writeProgress(progress) {
        if (!progress || this._game?._firstLaunchReplay) return false;
        // The lesson checkpoint is the only durable write made during training.
        // Rotate the installed storage overlay synchronously so achievements,
        // currency and diagnostics from the exercise never enter the profile.
        try {
            this.writeProfileSetting(() => localStorage.setItem(KEY, JSON.stringify(progress)));
            this._game._firstLaunchProgress = { ...progress };
            return true;
        } catch (_) { return false; }
    },

    saveProgress(progress) {
        const game = this._game;
        if (!this.active || !progress || game._firstLaunchReplay || game._saveProblem) return false;
        if (this._writeProgress(progress)) return true;
        return game._saveFailure(() => this.saveProgress(progress));
    },

    choosePractice(game) {
        if (game.currentState !== STATE.MENU || this.active || game._saveProblem || document.getElementById('practice-picker')) return;
        const dialog = document.createElement('dialog');
        dialog.id = 'practice-picker';
        dialog.setAttribute('aria-labelledby','practice-title');
        const title = text('h2','practice-title','Replay the tutorial');
        title.id = 'practice-title';
        dialog.append(title, text('p','','Start at any lesson. Your campaign stays safe.'));
        const close = () => { dialog.close(); dialog.remove(); };
        for (const lesson of Breakout.practiceLessons()) {
            const button = text('button','', (lesson.roomIndex + 1) + '   ' + lesson.title);
            button.type = 'button';
            button.onclick = () => {
                close();
                game.startMenuTutorial(lesson);
            };
            dialog.append(button);
        }
        const cancel = text('button','practice-cancel','Back');
        cancel.type = 'button';
        cancel.onclick = close;
        dialog.oncancel = event => { event.preventDefault(); close(); };
        dialog.append(cancel);
        document.body.append(dialog);
        dialog.showModal();
    },

    start(game, { replay = false, lesson = null } = {}) {
        if (this.active || game._saveProblem || game._combatActionDepth > 0 || game._endTurnRunning) return false;
        if (![STATE.BOOT, STATE.MENU, STATE.MAP, STATE.CHAR_SELECT].includes(game.currentState)) return false;
        if (!replay && !this.shouldStart(game)) return false;
        const progress = replay ? lesson : this.readProgress();
        // A reload while comparing classes resumes the picker, outside practice.
        if (!replay && progress?.complete) return this.chooseClass(game);
        if (typeof Breakout.cancelStaged !== 'function') return false;
        if (typeof window.__MVM_PROFILE_SCOPE__?.beginPractice !== 'function') return false;
        this._game = game;
        this._restore = snapshot(game);
        this._endPractice = window.__MVM_PROFILE_SCOPE__.beginPractice();
        game._practiceSession = true;
        this.active = true;
        game._firstLaunchSession = true;
        game._firstLaunchReplay = replay;
        game._firstLaunchProgress = progress;
        ClassAbility.endCombat();
        Hints.suspend();
        Unlocks.suspendAnnouncements();
        Object.assign(game, { metaUpgrades: [], metaToggledOff: new Set(), _disabledMetaThisRun: new Set(),
            activePacts: new Set(), customRunModifiers: new Set(), _ascEffects: {}, challengeMode: false,
            archiveMode: false, runStats: null, turnStats: null, techFragments: 0, momentum: 0,
            _momentumApexArmed: false, _activeSectorMech: null, corruptionLevel: 0,
            _runRules: makeRunRules({ difficulty: 'operator' }) });
        const config = PLAYER_CLASSES.find(candidate => candidate.id === 'tactician');
        game.player = new Player(config);
        game.player.classId = config.id;
        game._applyCustomRunModifiers?.();
        game._syncSignatureDie?.();
        document.body.classList.add('first-launch-active');
        const started = Breakout.start(game, { staged: true, progress: game._firstLaunchProgress,
            // Breakout owns the retry while an action or room change is pending.
            onProgress: progress => this.active && (replay || this._writeProgress(progress)),
            onComplete: () => this.finish() });
        if (started === false) this.exit();
        return started !== false;
    },

    _cleanup() {
        const game = this._game;
        Breakout.cancelStaged?.();
        game.clearTrackedTimers?.();
        ClassAbility.endCombat();
        this.clearCoach();
        game._firstLaunchSession = false;
        game.inputLocked = false;
        game.inputCooldown = 0;
        game._endTurnRunning = false;
        game._combatActionDepth = 0;
        this.active = false;
    },

    _restoreProfile() {
        this._restore?.();
        this._restore = null;
        this._endPractice?.();
        this._endPractice = null;
        this._game?.loadSettings?.();
        Hints.init();
        Hints.release();
        Unlocks.init();
        Unlocks.releaseAnnouncements();
    },

    exit() {
        if (!this.active) return false;
        const game = this._game;
        this._cleanup();
        this._restoreProfile();
        game.changeState(STATE.MENU);
        return true;
    },

    finish() {
        if (!this.active) return;
        const game = this._game;
        if (game._saveProblem) return;
        if (game._firstLaunchReplay) { this.exit(); return; }
        if (!game._firstLaunchProgress?.complete
            && !this.saveProgress({ v: 1, roomIndex: 1, roomId: 'shield-and-turn', complete: true })) {
            game._afterSaveRetry(() => this.finish());
            return;
        }
        this._cleanup();
        this._restoreProfile();
        this.chooseClass(game);
    },

    chooseClass(game) {
        if (game._readSaveRaw() || game._protectedSaveError) {
            return game._showSaveProblem('Your campaign changed while you were learning. Reload to continue from your saved progress.');
        }
        game.changeState(STATE.CHAR_SELECT, { firstCampaign: true });
        return true;
    },

    startCampaign(game, cls) {
        if (game.currentState !== STATE.CHAR_SELECT || !game._choosingFirstClass || game._saveProblem) return false;
        // Another tab may already have confirmed a class or cleared the profile.
        if (game._readSaveRaw() || game._protectedSaveError || !this.readProgress()?.complete) {
            return game._showSaveProblem('Your progress changed while you were choosing a class. Reload to continue.');
        }
        // Keep the completed lesson until the initial map is safely stored.
        // A retry of that map write must reuse the class, map and run count.
        const markComplete = () => {
            try {
                localStorage.setItem('mvm_first_run_done', '1');
                localStorage.setItem('mvm_breakout_done', '1');
                Onboarding.markComplete();
                if (!Onboarding.isComplete()) return game._saveFailure(markComplete);
                localStorage.removeItem(KEY);
                return true;
            } catch (_) { return game._saveFailure(markComplete); }
        };
        game.tutorialAutoRun = false;
        game.selectClass(cls, { firstCampaign: true });
        if (game._saveProblem) {
            game._afterSaveRetry(markComplete);
            return false;
        }
        if (game._readSaveRaw()) return markComplete();
        // Storage can also fail before class setup, while reserving the save.
        return game._saveFailure(() => this.startCampaign(game, cls));
    },

    renderCoach({ title, story, action, showOrder, canContinue, continueDelay = 0, onContinue } = {}) {
        const replacing = this.clearCoach(false);
        const game = this._game;
        const host = document.getElementById('game-container');
        if (!host || !this.active) return;
        document.getElementById('tutorial-narration')?.classList.add('hidden');
        const body = document.body;
        body.classList.toggle('first-launch-end-turn', Breakout.canEndTurn());
        body.classList.toggle('first-launch-reroll', Breakout.canReroll());
        game._syncFirstLaunchDice?.();
        const card = document.createElement('section');
        card.id = 'first-launch-coach';
        card.className = replacing ? 'first-launch-coach coach-entering' : 'first-launch-coach';
        card.classList.toggle('coach-reading', !!canContinue);
        card.setAttribute('aria-label', 'Current lesson');
        card.append(text('h2', 'first-launch-title', title));
        if (action) {
            card.append(instruction(action));
            if (/^(Drag|Tap .*keep|Use |Finish )/.test(action)) {
                const die = action.match(/\b[A-Z]{3,}\b/)?.[0];
                const alternative = /^Tap/i.test(action) ? 'Tap ATTACK, then Keep for reroll.'
                    : /^Drag both/.test(action) ? 'Tap each ATTACK and choose Apply.'
                    : /^Drag the ATTACK/.test(action) ? 'You can also tap the die, then Apply.'
                    : 'Tap ' + (die || 'the die') + ', then Apply.';
                card.append(instruction(alternative, true));
            }
        }
        const instructions = document.createElement('div');
        instructions.className = 'first-launch-instructions';
        if (showOrder) {
            const count = game.player.minions.filter(ally => ally.currentHp > 0).length;
            const lead = count === 1 ? 'Pawn fires  ›  ' : count > 1 ? count + ' Pawns fire  ›  ' : '';
            instructions.append(text('p', 'lesson-order', lead + 'Sentry acts  ›  New dice'));
        } else if (story) {
            instructions.append(text('p', 'first-launch-story', story));
        }
        card.append(instructions);
        const controls = document.createElement('div');
        controls.className = 'first-launch-controls';
        if (canContinue) {
            const next = text('button', 'btn primary', 'CONTINUE');
            next.id = 'first-launch-continue';
            next.type = 'button';
            if (continueDelay > 0) {
                next.disabled = true;
                game.setTimer(() => { if (next.isConnected) next.disabled = false; }, continueDelay);
            }
            next.onclick = () => {
                if (!card.isConnected || game._combatActionDepth > 0 || game.inputLocked
                    || game.paused || document.hidden || game._isCombatHelpOpen()) return;
                next.disabled = true;
                onContinue?.();
            };
            controls.append(next);
        }
        if (game._firstLaunchReplay && !host.querySelector('.first-launch-exit')) {
            const exit = text('button', 'first-launch-exit', 'EXIT PRACTICE');
            exit.type = 'button';
            exit.onclick = () => this.exit();
            host.append(exit);
        }
        if (controls.childElementCount) card.append(controls);
        // In normal flow the dice follow the actual height of the lesson,
        // including font scaling, control mode changes and viewport resizes.
        (host.querySelector('.bottom-controls') || host).append(card);
    },

    wrongDrop({ target, dieName } = {}) {
        const card = document.getElementById('first-launch-coach');
        if (!this.active || !card) return;
        let feedback = card.querySelector('.first-launch-feedback');
        if (!feedback) {
            feedback = text('p', 'first-launch-feedback', '');
            feedback.setAttribute('role', 'status');
            card.querySelector('.first-launch-instructions').append(feedback);
        }
        const destination = target === 'enemy' ? 'the enemy above' : target === 'ally' ? 'your ally'
            : target === 'player' ? 'your operator below' : target || 'the highlighted target';
        const label = dieName === 'EARTHQUAKE' ? 'SKILL' : dieName;
        feedback.textContent = `Drag ${label || 'this die'} onto ${destination}.`;
        Breakout.spotlightCorrection(label);
    },

    clearCoach(removeClass = true) {
        const card = document.getElementById('first-launch-coach');
        const animate = card && !document.body.classList.contains('reduced-motion');
        if (animate) {
            card.style.setProperty('--coach-leaving-opacity', getComputedStyle(card).opacity);
            card.style.setProperty('--coach-bottom', (card.parentElement.clientHeight - card.offsetTop - card.offsetHeight) + 'px');
            card.parentElement.querySelector('.coach-leaving')?.remove();
            card.removeAttribute('id');
            card.querySelector('#first-launch-continue')?.removeAttribute('id');
            for (const button of card.querySelectorAll('button')) button.onclick = null;
            card.setAttribute('aria-hidden', 'true');
            card.setAttribute('inert', '');
            card.classList.add('coach-leaving');
            // Removal is cosmetic; progression and the next controls are synchronous.
            setTimeout(() => card.remove(), 160);
        } else {
            card?.remove();
        }
        if (removeClass) {
            document.querySelector('.first-launch-exit')?.remove();
            document.body.classList.remove('first-launch-active', 'first-launch-end-turn', 'first-launch-reroll');
        }
        return !!animate;
    }
};
