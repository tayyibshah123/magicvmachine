// Contextual hint system (first-time-see-X tooltips).
// Each hint is shown at most once per install. Call `Hints.trigger(id)` from
// the relevant game code; if the hint hasn't been seen yet it's enqueued and
// a lightweight overlay surfaces on screen. Leaving a prompt unread does
// not mark it seen, and it can be triggered again in the right context.
//
// Content is data-driven so designers can add/tweak hints without touching
// game code.

import { Progress } from './class-progress.js';
import { STATE, DICE_TYPES } from '../constants.js';
import { Analytics } from './analytics.js';

const STORAGE_KEY = 'mvm_hints_seen';
const PENDING_KEY = 'mvm_hints_pending_v1';
// A saved tip may outlive its encounter. Only carry it to a screen where
// the player can still use it. Results and cinematics own their whole frame.
const PLAY_SCREENS = new Set([STATE.MAP, STATE.COMBAT, STATE.REWARD, STATE.SHOP]);
const MODULE_SCREENS = new Set([STATE.MAP, STATE.REWARD, STATE.SHOP, STATE.EVENT]);
const SCREEN_HINTS = new Map([
    ['first_shop', STATE.SHOP], ['first_reward', STATE.REWARD], ['first_fusion', STATE.REWARD],
    ['first_event', STATE.EVENT], ['first_sanctuary_spend', STATE.META], ['first_death', STATE.GAMEOVER]
]);
const COMBAT_HINTS = new Set([
    // Rest and shop already describe their healing. Only teach HEAL in
    // response to healing in battle, never on the next map or encounter.
    'first_heal', 'first_crit', 'first_shield', 'first_shield_break', 'first_shield_decay',
    'first_mana_spent', 'first_reroll', 'combo_double', 'first_momentum', 'first_minion',
    'first_blood_pool', 'first_overheat_red', 'first_overheat_yellow', 'first_shield_wall',
    'first_grove_bloom', 'first_arcanist_glyph', 'first_nullified_die', 'low_refresh'
]);

// Hint library. Keep copy under 8 words per the roadmap.
const HINTS = {
    first_reroll:     { title: "REROLL",      body: "Swap unlucky dice. Costs one charge." },
    first_shield:     { title: "SHIELD",      body: "Absorbs damage before HP. Fades each turn." },
    first_minion:     { title: "MINIONS",     body: "Tank hits and deal damage with you." },
    first_elite:      { title: "ELITE",       body: "Stronger enemies with unique affixes." },
    elite_shielded:   { title: "SHIELDED",    body: "Regenerates a barrier every turn." },
    elite_second:     { title: "SECOND WIND", body: "Revives once at 50% HP." },
    elite_jammer:     { title: "JAMMER",      body: "Steals one of your dice each turn." },
    first_relic:      { title: "MODULE",      body: "Passive upgrade. Stacks with others." },
    first_shop:       { title: "SHOP",        body: "Trade Fragments for modules and heals." },
    first_reward:     { title: "REWARD",      body: "Pick one module for this run. Check its effect and synergies." },
    first_event:      { title: "EVENT",       body: "Read each choice and its cost before committing." },
    first_rest:       { title: "REST",        body: "Recover HP, salvage 40 Fragments, upgrade a die or choose a module." },
    first_boss:       { title: "BOSS AHEAD",  body: "Check their intents. Prepare shields." },
    first_death:      { title: "DEFEAT",      body: "Fragments reset. Sparks and permanent upgrades stay banked." },
    first_ascension:  { title: "ASCENSION",   body: "Harder runs. Better rewards." },
    first_synergy:    { title: "SYNERGY",     body: "Combining modules unlocks bonuses." },
    combo_double:     { title: "COMBO",       body: "Two of a kind grants a bonus." },
    first_heal:       { title: "HEAL",        body: "Restores HP up to your maximum." },
    first_shield_break:{ title: "SHIELD DOWN",body: "Barrier collapsed. Raw damage next." },
    first_crit:       { title: "CRITICAL",    body: "A critical hit deals extra damage automatically." },
    // Sector signature rules — fires once per install on first entry to each
    // affected sector so the player isn't surprised by a silent mechanic.
    sector_rule_2:    { title: "FROST FIELD",      body: "Cryo hostiles carry +6 Shield." },
    sector_rule_3:    { title: "HEAT TILES",       body: "Molten ground burns you and every minion 1 HP each turn end." },
    sector_rule_4:    { title: "HIVE RESONANCE",   body: "Enemy minions hit 20% harder." },
    sector_rule_5:    { title: "REALITY GLITCH",   body: "Every attack rolls ±15% damage." },

    // Class-ability tutorial stubs — fire the first time each class's widget
    // becomes actionable so players learn the beat without reading a wiki.
    learn_keep: { title: 'Keep a die', body: 'Tap a useful die to keep it. Reroll the rest.' },
    learn_skill: { title: 'Mana', body: 'Use Mana on yourself, then play Earthquake on the enemy.' },
    learn_ally: { title: 'Ally', body: 'Drag Ally to your side to summon or onto an ally to reinforce it.' },
    first_volley:         { title: "VOLLEY",         body: "Drag SPECIAL onto the enemy for a free attack and +1 reroll next turn." },
    first_tactic_ready:   { title: "COMMAND TRACK READY", body: "Tap Guard for 8 Shield." },
    first_overheat_yellow: { title: "OVERCLOCK",      body: "Tap Overclock for ×1.4 damage on your next damage die." },
    first_overheat_red:    { title: "VENT",           body: "Vent deals 20 base damage to all enemies and 5 to you." },
    first_blood_pool:      { title: "BLOOD POOL",     body: "Choose a tribute. Each one shows how much HP you will have left." },
    first_shield_wall:     { title: "PERFECT BLOCK",  body: "Your plates block the next attack automatically." },
    first_grove_bloom:     { title: "GROVE BLOOM",    body: "Tap a flower to summon a Spirit for free." },
    first_arcanist_glyph:  { title: "GLYPHS",         body: "Tap Ice to shield yourself and weaken the enemy. One free spell each turn." },

    // Jargon stubs — first time each mechanic hits the player so the
    // vocabulary is taught at point of use, not via wiki or death.
    // (first_boss + combo_double already exist above — don't duplicate.)
    first_nullified_die:   { title: "NULLIFIED",      body: "The boss analysed your first die. It's gone." },
    first_mana_spent:      { title: "MANA",           body: "Paid skills spend mana. You gain more each turn." },
    first_shield_decay:    { title: "SHIELD DECAYS",  body: "Shield fades each turn. Renew with Defend." },

    // Endgame-mode discoverability (audit feedback F2/F3).
    first_pact_available:  { title: "PACTS AVAILABLE", body: "Sign for power. Stays for the run." },
    first_archive_unlock:  { title: "ARCHIVE UNLOCKED",body: "Sector X. Solo prestige fight." },

    // Sparks meta-currency. first_sparks fires the first time a Spark is
    // ever granted (typically on first boss kill). first_sanctuary_spend
    // fires when the player lands on the Sanctuary screen with Sparks
    // banked but no upgrades purchased yet.
    first_sparks:           { title: "✦ SPARKS",         body: "Permanent currency. Spend in Sanctuary." },
    first_sanctuary_spend:  { title: "SANCTUARY",        body: "Tap a node to install. Costs Sparks." },
    // Combat depth onboarding — fires once for each new mechanic.
    first_momentum:         { title: "MOMENTUM",         body: "Combos and full blocks fill it. Apex gives your next attack x1.5." },
    // Module Fusions (Hades-style Duos). Fires on the FIRST reward
    // screen that surfaces a fusion offer — owning both source
    // modules unlocks a prismatic-bordered combined relic. Audit
    // 2026-05 flagged that this system was launching silent.
    first_fusion:           { title: "FUSION OFFERED",   body: "Combine two modules into one stronger relic." },
    // 30Hz / low-refresh device detection (Roadmap Bucket 6). Fires once
    // when a sustained 60-frame sample after combat start averages well
    // below 60fps, suggesting a 30Hz panel or browser throttle. Players
    // should know visuals are running at half-rate so they don't read
    // motion stutter as a game bug.
    low_refresh:            { title: "LOW REFRESH",       body: "30Hz display detected. Visuals run at half-rate." }
};

function readSeen() {
    try { return new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')); }
    catch (e) { return new Set(); }
}
function writeSeen(set) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(set))); } catch (e) {}
}

export const Hints = {
    _seen: null,
    _queue: [],
    _active: false,
    _root: null,

    suspend() {
        this._suspended = true;
        if (this._dismissTimer) clearTimeout(this._dismissTimer);
        if (this._closeTimer) clearTimeout(this._closeTimer);
        this._dismissTimer = this._closeTimer = null;
        if (this._activeId && !this._queue.includes(this._activeId)) this._queue.unshift(this._activeId);
        this._activeId = null;
        this._active = this._closing = false;
        this._root?.classList.remove('open');
        this._root?.classList.add('hidden');
    },

    release() { this._suspended = false; },

    init() {
        this._seen = readSeen();
        try {
            const pending = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]');
            this._queue = [...new Set(Array.isArray(pending) ? pending : [])]
                .filter(id => typeof id === 'string' && Object.hasOwn(HINTS, id) && !this._seen.has(id));
        } catch (_) { this._queue = []; }
        if (!this._visibilityHandler) {
            this._visibilityHandler = () => this.resume();
            document.addEventListener('visibilitychange', this._visibilityHandler);
        }
    },

    _persistPending() {
        const pending = [...new Set([this._activeId, ...this._queue].filter(Boolean))];
        try { localStorage.setItem(PENDING_KEY, JSON.stringify(pending)); } catch (_) {}
    },

    _canShow() {
        const game = typeof window !== 'undefined' && window.Game;
        return !this._suspended && !document.hidden && !(game && game.tutorialHintsEnabled === false)
            && !document.body.classList.contains('breakout-active')
            && !document.getElementById('intro-overlay')
            && !document.getElementById('onboarding-overlay');
    },

    _screenDefersHints(id = this._activeId || this._queue[0]) {
        // Guard has its own space between the turn controls. A persistent
        // enemy warning must not block the first chance to learn it.
        const besideControls = id === 'first_tactic_ready' && document.querySelector('#hud .bottom-controls');
        return [STATE.COMBAT_WIN, STATE.REWARD].includes(globalThis.window?.Game?.currentState) ||
            (!besideControls && !!document.querySelector('#intent-preview .intent-note, #intent-preview .intent-support')) ||
            !!document.querySelector('#screen-rest:not(.hidden), #screen-gameover.active, #screen-module-pick:not(.hidden), #screen-event[data-event-risk]:not(.hidden), .boss-combat-status:not(:empty), #phase-banner.active:not(.compact-notice), #boss-intro:not(.hidden), .dramatic-banner, .class-briefing-overlay');
    },

    _place() {
        if (!this._root) return;
        // The outgoing screen can remain mounted during its fade. Never
        // anchor a new notification in the old (now inert) destination.
        const state = globalThis.window?.Game?.currentState;
        if (state === STATE.COMBAT && (this._activeId === 'first_tactic_ready'
            || (this._closing && this._root.parentElement?.classList.contains('bottom-controls')))) {
            const controls = document.querySelector('#hud .bottom-controls');
            if (controls) {
                if (this._root.parentElement !== controls) controls.appendChild(this._root);
                return;
            }
        }
        const anchor = state === STATE.SHOP && document.querySelector('#screen-shop:not(.hidden) > .shop-header');
        if (anchor) {
            if (anchor.nextElementSibling !== this._root) anchor.after(this._root);
            return;
        }
        const footer = state === STATE.MENU && document.querySelector('#screen-start:not(.hidden) .db-footer');
        if (footer) {
            if (footer.previousElementSibling !== this._root) footer.before(this._root);
            return;
        }
        const parent = document.getElementById('game-container') || document.body;
        if (this._root.parentElement !== parent) parent.appendChild(this._root);
    },

    _appliesHere(id) {
        const game = globalThis.window?.Game;
        const state = game?.currentState;
        if (SCREEN_HINTS.has(id)) return game?.currentState === SCREEN_HINTS.get(id);
        if (id === 'first_rest') return state === STATE.MAP && !!document.querySelector('#screen-rest.active');
        if (id === 'first_synergy' || id === 'first_relic') return MODULE_SCREENS.has(state);
        if (id === 'first_sparks') return [STATE.MAP, STATE.SHOP, STATE.REWARD, STATE.MENU, STATE.COMBAT_WIN, STATE.META].includes(state);
        if (id.startsWith('sector_rule_')) return PLAY_SCREENS.has(state) && id === `sector_rule_${game?.sector}`;
        if (id === 'learn_keep' || id === 'first_reroll') return game?.currentState === STATE.COMBAT && Progress.shared('reroll');
        if (id === 'learn_skill') return game?.currentState === STATE.COMBAT && Progress.shared('mana') && !Progress.seen('skill');
        if (id === 'learn_ally') return game?.currentState === STATE.COMBAT && Progress.shared('ally') && !Progress.seen('ally');
        if (COMBAT_HINTS.has(id)) return game?.currentState === STATE.COMBAT;
        if (id === 'first_boss') return game?.currentState === STATE.COMBAT && !!game.enemy?.isBoss;
        if (id === 'first_elite' || id.startsWith('elite_')) return game?.currentState === STATE.COMBAT && !!game.enemy?.isElite;
        if (id !== 'first_volley' && id !== 'first_tactic_ready') return PLAY_SCREENS.has(state);
        if (game?.currentState !== STATE.COMBAT) return false;
        if (id === 'first_tactic_ready') return game.player?.classId === 'tactician'
            && !!document.querySelector('#class-ability-widget.ready:not(.hidden)');
        return (Progress.active ? !Progress.seen('used-' + game.player?.classId) : game._firstCampaignStage?.() === 'special-die')
            && game.dicePool?.some(die => die.type === 'SIGNATURE' && !die.used);
    },

    _canQueue(id) {
        // The first achievement may pay out before combat switches to rewards.
        return (id === 'first_sparks' && globalThis.window?.Game?.currentState === STATE.COMBAT) || this._appliesHere(id);
    },

    resume() {
        const game = globalThis.window?.Game;
        // Loading an unfinished node draws its map before opening the
        // encounter. Neither the splash nor that map is the destination.
        if (this._suspended || game?.currentState === STATE.BOOT
            || (game?.currentState === STATE.MAP && game._mapAlreadySaved && game._campaignCheckpoint)) return;
        if (this._activeId && !this._appliesHere(this._activeId)) {
            this._dismiss(false);
            this._root?.classList.add('hidden');
        }
        // A dismissal clears _activeId before the fade has finished. Do not
        // move the fading toast over the next result, even for one frame.
        if (this._closing && (this._closingFrom !== game?.currentState || !PLAY_SCREENS.has(game?.currentState))) {
            this._root?.classList.add('hidden');
        }
        this._place();
        // Returning from practice restores the campaign's unread queue on
        // the menu. Wait for a real destination before discarding those tips.
        if (game?.currentState !== STATE.MENU && this._queue.some(id => !this._canQueue(id))) {
            this._queue = this._queue.filter(id => this._canQueue(id));
            this._persistPending();
        }
        const canShow = this._canShow() && !this._screenDefersHints();
        const guardReady = this._queue.includes('first_tactic_ready') && this._activeId !== 'first_volley';
        if (this._active && !this._closing && (!canShow || guardReady)) this._dismiss(false);
        else if (!this._active && canShow) this._showNext();
    },

    // Call this from game code when a condition is first met.
    trigger(id) {
        if (!this._seen) this.init();
        if (this._seen.has(id) && !(id === 'first_volley' && Progress.active)) return;
        if (!HINTS[id]) return;
        // Suppressed teaching stays eligible for the next relevant action;
        // do not drain a backlog of obsolete combat tips onto the first map.
        if (!this._canQueue(id)) return;
        if (!this._canShow() && (id !== 'first_volley' || !document.getElementById('intro-overlay')
            || globalThis.window?.Game?.tutorialHintsEnabled === false)) return;
        if (this._activeId !== id && !this._queue.includes(id)) {
            if (id === 'first_volley' || id === 'first_tactic_ready') this._queue.unshift(id);
            else this._queue.push(id);
        }
        this._persistPending();
        this.resume();
    },

    acknowledge(id) {
        if (this._activeId === id && !this._closing) { this._dismiss(true); return; }
        if (!this._queue.includes(id)) return;
        this._queue = this._queue.filter(pending => pending !== id);
        this._seen.add(id);
        writeSeen(this._seen);
        this._persistPending();
    },

    // Clear a seen flag (useful for re-tutorial setting).
    reset(id) {
        if (!this._seen) this.init();
        if (id == null) {
            this._seen = new Set();
            writeSeen(this._seen);
        } else {
            this._seen.delete(id);
            writeSeen(this._seen);
        }
    },

    _showNext() {
        if (!this._canShow() || this._screenDefersHints()) return;
        const index = this._queue.findIndex(id => this._appliesHere(id));
        if (index < 0) { this._active = false; return; }
        this._active = true;
        const [id] = this._queue.splice(index, 1);
        this._activeId = id;
        this._persistPending();
        // Keep the saved hint ID from the original Tactician opening.
        const special = id === 'first_volley' && DICE_TYPES.SIGNATURE;
        const hint = special && special.signatureName !== 'Volley'
            ? { title: special.signatureName.toUpperCase(), body: 'Use SPECIAL on the enemy for free. ' + special.desc }
            : HINTS[id];
        Analytics.emit('tooltip_shown', { id });
        this._render(hint);
    },

    _render(hint) {
        // Lazy-create the overlay root. Compact toast-style: title +
        // single-line body in a small chip, top-anchored, auto-dismissing
        // after a few seconds. A close button can dismiss it early. The previous design
        // was a centred full-width modal with a GOT IT button which
        // commandeered half the screen the moment a player ran into a
        // new mechanic mid-combat — too disruptive.
        if (!this._root) {
            this._root = document.createElement('div');
            this._root.className = 'hint-toast hidden';
            this._root.setAttribute('role', 'status');
            this._root.innerHTML = `
                <div class="hint-toast-icon">!</div>
                <div class="hint-toast-text">
                    <div class="hint-toast-title"></div>
                    <div class="hint-toast-body"></div>
                </div>
                <button class="hint-toast-dismiss btn-icon" type="button" aria-label="Dismiss hint">×</button>
            `;
            this._root.querySelector('.hint-toast-dismiss').addEventListener('click', () => this._dismiss(true));
        }
        this._place();
        this._root.querySelector('.hint-toast-title').textContent = hint.title;
        this._root.querySelector('.hint-toast-body').textContent = hint.body;
        this._root.classList.remove('hidden');
        const id = this._activeId;
        requestAnimationFrame(() => {
            if (this._activeId === id && !this._closing) this._root?.classList.add('open');
        });
        // Auto-dismiss after a generous reading window. Body copy is
        // ~8 words so 4 seconds is comfortable.
        if (this._dismissTimer) clearTimeout(this._dismissTimer);
        this._dismissTimer = setTimeout(() => this._dismiss(this._canShow() && !this._screenDefersHints()), 4000);
    },

    _dismiss(acknowledged = true) {
        if (!this._root || this._closing) return;
        this._closing = true;
        this._closingFrom = globalThis.window?.Game?.currentState;
        if (this._dismissTimer) {
            clearTimeout(this._dismissTimer);
            this._dismissTimer = null;
        }
        const id = this._activeId;
        if (id && acknowledged) {
            this._seen.add(id);
            writeSeen(this._seen);
        } else if (id && this._appliesHere(id) && !this._queue.includes(id)) {
            // Keep interrupted tips unread, behind the time-sensitive Guard lesson.
            const guard = this._queue.indexOf('first_tactic_ready');
            this._queue.splice(guard + 1, 0, id);
        }
        this._activeId = null;
        this._persistPending();
        this._root.classList.remove('open');
        this._closeTimer = setTimeout(() => {
            this._closeTimer = null;
            this._root.classList.add('hidden');
            this._closing = false;
            this._active = false;
            this.resume();
        }, 180);
    }
};
