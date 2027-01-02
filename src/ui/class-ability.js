// Class Ability Widget
// One active, class-unique mechanic that lives between the reroll and end-phase
// corner buttons during combat. Each of the six player classes gets its own
// interactive widget. Balance values are picked to be useful early (30 HP) and
// still meaningful late (post-relic stacks, sector 5).
//
// Integration points (called from src/game.js):
//   ClassAbility.init(Game)                — once on load, caches the Game ref
//   ClassAbility.startCombat()             — combat start; rebuilds DOM for player.classId
//   ClassAbility.endCombat()               — combat end; hides widget, clears state
//   ClassAbility.onTurnStart()             — player phase begins
//   ClassAbility.onTurnEnd()               — player pressed END PHASE
//   ClassAbility.onEvent(type, payload)    — game events ('dice_used', 'shield_gained', etc.)
//   ClassAbility.consumePreDamageBonus(t)  — additive dmg bonus for the current damage die
//   ClassAbility.consumeDamageMultiplier(t)— multiplicative dmg for the current damage die
//   ClassAbility.consumeAttackBlock()      — Sentinel: nullify the incoming enemy attack?

import { Progress } from '../services/class-progress.js';
function resolveClassStrike(target, damage, player, info) {
    return info.ignoreShield || info.beltPierce
        ? target.takeDamage(damage, player, false, false, info)
        : target.takeDamage(damage, player);
}

function available(action, button) {
    const threshold = action === 'arc-tap' ? [600, 300, 1400][Number(button?.dataset?.idx ?? state?.activeGlyph)]
        : ({ 'tact-reroll': 600, 'tact-dmg': 1400, 'tribute-major': 600, 'tribute-grand': 1400 })[action];
    return Progress.has(classId, threshold || 300);
}
import { AudioMgr } from '../audio.js';
import { ParticleSys } from '../effects/particles.js';
import { ICONS } from './icons.js';
import { Hints } from '../services/hints.js';

// Balance constants in one place so they can be re-tuned without touching render code.
const CFG = {
    tactician: {
        pipMax: 3,
        shieldGain: 8,          // meaningful at 30 HP, also scales well
        rerollsGain: 1,
        attackBonus: 5,         // passes through calculateCardDamage → multiplies with relics
    },
    arcanist: {
        fireDmg: 12,             // via calculateCardDamage
        iceShield: 8,            // base — scales by current mana so high-mana
                                 // players are rewarded for hoarding when they
                                 // commit to defence
        iceShieldPerMana: 1,
        iceWeakTurns: 1,
        iceWeakVal: 0.5,         // halves enemy outgoing damage for 1 turn
        lightningRerolls: 1,
    },
    bloodstalker: {
        // Blood Pool — passively fills as the player takes damage. When full,
        // the player can spend HP for one of three "Blood Tribute" rewards.
        damageToFill: 10,        // total HP-loss needed to ready an offering
        minorPct: 0.05,          // 5% of max HP
        majorPct: 0.15,          // 15% of max HP
        grandPct: 0.30,          // 30% of max HP
        majorAttack: 20,         // direct damage to enemy
        majorBleed: 5,           // bleed value for 3 turns
        bleedTurns: 3,
        grandAttack: 40,
        grandBleed: 8,
        grandManaGain: 2,
        grandRerolls: 2,
    },
    annihilator: {
        heatPerDie: 10,
        yellowMin: 50, yellowMax: 79,
        redMin: 80,  redMax: 100,
        yellowMult: 1.4,         // +40% on next damage die
        redAoeDmg: 20,           // AoE via calculateCardDamage
        redSelfDmg: 5,
        autoVentDmg: 5,
    },
    sentinel: {
        shieldPerPlate: 6,
        plateMax: 3,
    },
    summoner: {
        plotCount: 4,
        growTurns: 3,            // Seed(0) → Sprout(1) → Bloom(2) → picked; ticks 1 per end-turn if any minion alive
    },
};

let Game = null;
let widgetEl = null;
let state = null;
let classId = null;
// Refresh the immutable pose on game events. Rendering a frame must never
// advance class resources or allocate a different class state every frame.
let pose = null;
function recordAction(action) {
    state.action = action;
    state.actionAt = performance.now();
}

function atAllyCap() {
    const p = Game?.player;
    return (p?.minions?.length || 0) >= (p?.maxMinions || 4);
}

function updatePose() {
    const blooms = state.plots?.filter(stage => stage === 2).length || 0;
    const full = classId === 'summoner' && atAllyCap();
    pose = Object.freeze({
        classId, mana: Game.player?.mana || 0, pips: state.pips || 0,
        heat: state.heat || 0, pool: state.bar || 0, plates: state.plates || 0, platesAt: state.platesAt || 0,
        blooms, full, apex: full && Progress.has('summoner', 1400) && blooms === state.plots.length,
        action: state.action || null, actionAt: state.actionAt || 0
    });
}

function iceShield() {
    return CFG.arcanist.iceShield + Math.floor((Game?.player?.mana || 0) * CFG.arcanist.iceShieldPerMana);
}
// Cached widget node refs — populated in _build, cleared on combat end.
// Renderers read from here instead of querySelectorAll-ing every event.
let _nodeCache = null;
// Last-rendered state signature so _renderXxx can short-circuit when
// nothing visible has changed since the prior render.
let _renderSig = null;
// Singleton buff payloads + buffer for peekBuffs — avoids per-frame
// object/array allocation when the status bar polls peekBuffs every
// render. Mutate the singletons in place; the bar consumer never
// retains references between frames.
const _peekBuffsBuf = [];
const _peekTactPrimed  = { id: 'tact_primed',  val: 0, duration: 0, _permanent: true, _hideCount: false };
const _peekAegisPrimed = { id: 'aegis_primed', val: 0, duration: 0, _permanent: true, _hideCount: true };

function $w() {
    if (!widgetEl?.isConnected) widgetEl = document.getElementById('class-ability-widget');
    return widgetEl;
}

// After dealing damage to an enemy from a class ability, resolve the kill
// immediately so combat ends mid-player-phase (instead of waiting for the
// enemy turn to notice the corpse). Returns true if the boss enemy died and
// the caller should bail out of further processing.
function _resolveKill(target) {
    if (!target || target.currentHp > 0) return false;
    if (Game && target === Game.enemy) {
        Game.winCombat();
        return true;
    }
    if (Game && Game.enemy && Game.enemy.minions && Game.enemy.minions.includes(target)) {
        Game.enemy.minions = Game.enemy.minions.filter(m => m !== target);
    }
    return false;
}

function show() { const el = $w(); if (el) el.classList.remove('hidden'); }
function hide() { const el = $w(); if (el) el.classList.add('hidden'); }

function _defaultState(cls) {
    switch (cls) {
        case 'tactician':    return { pips: 0, pendingAttackBonus: 0 };
        case 'arcanist':     return { activeGlyph: 0, usedThisTurn: false };
        case 'bloodstalker': return { bar: 0, ready: false };
        case 'annihilator':  return { heat: 0, pendingDmgMult: 0 };
        case 'sentinel':     return { plates: 0, blockReady: false, shieldBuffer: 0 };
        case 'summoner':     return { plots: Array(CFG.summoner.plotCount).fill(0) };
        default:             return null;
    }
}

// -------- public API --------

export const ClassAbility = {

    init(gameRef) {
        Game = gameRef;
    },

    startCombat() {
        if (!Game || !Game.player) return;
        if (Game._stagedOnboarding || !Progress.has(Game.player.classId, 300)) { this.endCombat(); return; }
        classId = Game.player.classId || null;
        state = _defaultState(classId);
        if (!state) { this.endCombat(); return; }
        this._build();
        this.render();
        show();
        // Arcanist's glyph cycle is always active — no "ready" trigger to
        // hook, so fire the tutorial hint on first combat start.
        if (classId === 'arcanist') {
            Hints.trigger && Hints.trigger('first_arcanist_glyph');
        }
    },

    endCombat() {
        pose = null;
        classId = null;
        state = null;
        _nodeCache = null;
        _renderSig = null;
        hide();
    },

    onTurnStart() {
        // If state was lost mid-combat (hot-reload, stray endCombat on a UI
        // overlay), rebuild from the current player class so the widget is
        // back by the time the player acts this turn.
        if (!state && Game && Game.player && Game.player.classId && Game.enemy) {
            this.startCombat();
            return;
        }
        if (!state) return;
        if (classId === 'arcanist') state.usedThisTurn = false;
        if (classId === 'tactician') state.queuedDice = 0;
        // Sentinel: plates + buffer persist across turns (slow-build combat tool).
        this.render();
    },

    onTurnEnd() {
        if (!state) return;
        if (classId === 'annihilator') state._redVentArmed = false;
        // Annihilator: passive penalty if player lets the core hit 100%
        if (classId === 'annihilator' && state.heat >= 100) {
            Hints.acknowledge('first_overheat_red');
            if (Game.player) {
                // Softlock fix: a fatal autovent must trigger gameOver() —
                // dropping takeDamage's return value and continuing the
                // turn loop on a 0-HP player was the same parry-style
                // bug pattern. Bail immediately on death so endTurn can't
                // walk into a corpse.
                const died = Game.player.takeDamage(CFG.annihilator.autoVentDmg);
                ParticleSys.createFloatingText(Game.player.x, Game.player.y - 80, "OVERHEAT VENT", "#ff4400");
                if (died && Game.player.currentHp <= 0 && Game.gameOver) {
                    Game.gameOver();
                    return;
                }
            }
            state.heat = 0;
        }
        // Summoner: grow plots if any minion is alive (discourages letting them all die)
        if (classId === 'summoner' && Game.player && Game.player.minions.length > 0) {
            state.plots = state.plots.map(p => Math.min(2, p + 1));
        }
        this.render();
    },

    onEvent(type, payload) {
        if (!state) return;
        if (classId === 'tactician' && type === 'dice_used') {
            // pipPerAttack trait (class rework): TAC_ATTACK builds pips faster
            // so the Command Track + reroll/draw synergy rewards aggressive play.
            const traits = (Game && Game.player && Game.player.traits) || {};
            const isTacAttack = payload && payload.type === 'TAC_ATTACK';
            const gain = (isTacAttack && traits.pipPerAttack > 0) ? traits.pipPerAttack : 1;
            const before = state.pips;
            state.pips = Math.min(CFG.tactician.pipMax, state.pips + gain);
            // Pip-fill VFX — small cyan sparks per pip, full burst on track-up.
            if (state.pips > before && Game.player) {
                ParticleSys.createSparks(Game.player.x, Game.player.y - 40, '#00f3ff', 6);
                AudioMgr.playSound('tactician_pip');
            }
            // First time the Command Track fills, surface what the widget does.
            if (before < CFG.tactician.pipMax && state.pips >= CFG.tactician.pipMax) {
                if (Game.player) {
                    ParticleSys.createTacticianBurst(Game.player.x, Game.player.y - 40);
                    AudioMgr.playSound('beam');
                }
                const lesson = Game._firstCampaignStage?.();
                if (lesson !== 'first-fight' && lesson !== 'special-die') {
                    this.render();
                    Hints.trigger && Hints.trigger('first_tactic_ready');
                }
            }
        }
        // Summoner: player-minion SUMMON or UPGRADE (from any source — MINION
        // die, signature die, event, relic, class ability, starting spawn,
        // dice upgrades) immediately blooms the youngest unbloomed plot, so
        // the player can tap it for a Spirit / Amplify on the SAME turn the
        // trigger fired. This replaces the previous +1-stage-per-summon
        // model, which only fully bloomed plots via the end-of-turn passive
        // tick and left new Summoners wondering why nothing was usable.
        // EXCEPTION: when the summon was itself triggered by a bloom-tap
        // (this._suppressBloomOnTap), skip the auto-bloom — otherwise the
        // tap would refund itself by re-blooming a different plot, making
        // the bloom-summon free.
        if (classId === 'summoner' && (type === 'minion_summoned' || type === 'minion_upgraded')) {
            if (this._suppressBloomOnTap) {
                // Bloom-tap consumed the charge already; do NOT refund a
                // bloom on a different plot. Plot growth resumes naturally
                // via the end-of-turn tick.
            } else {
                // Pick the youngest plot so growth spreads across the grove rather
                // than stacking on a single already-bloomed plot.
                let youngestIdx = -1;
                for (let i = 0; i < state.plots.length; i++) {
                    if (state.plots[i] < 2 && (youngestIdx < 0 || state.plots[i] < state.plots[youngestIdx])) {
                        youngestIdx = i;
                    }
                }
                if (youngestIdx >= 0) {
                    state.plots[youngestIdx] = 2; // jump straight to Bloom
                    if (Game.player) {
                        ParticleSys.createFloatingText(Game.player.x - 60, Game.player.y - 40,
                            'BLOOM!', '#00ff99');
                        // Bloom pollen ring — pale green leaves spiral up so the
                        // grove plot reads as "alive" not just "lit".
                        ParticleSys.createSummonerBurst(Game.player.x - 60, Game.player.y - 40);
                        AudioMgr.playSound('summoner_bloom');
                    }
                    if (!atAllyCap()) Hints.trigger('first_grove_bloom');
                }
            }
        }
        if (classId === 'annihilator' && (type === 'dice_used' || type === 'heat_add')) {
            const beforeHeat = state.heat;
            // Mana's extra Heat can cross a threshold independently.
            const gain = type === 'dice_used' ? CFG.annihilator.heatPerDie : Math.max(0, payload?.amount || 0);
            state.heat = Math.min(100, state.heat + gain);
            // Per-die heat shimmer — small orange spark burst on every fill so
            // the heat bar reads as "boiling" rather than just sliding up.
            if (Game.player && state.heat > beforeHeat && !Game._isReducedMotion()) {
                ParticleSys.createSparks(Game.player.x, Game.player.y - 40, '#ff8800', type === 'dice_used' ? 5 : 4);
            }
            // Zone-entry hints — yellow at 50, red at 80. One-time per install.
            const { yellowMin, redMin } = CFG.annihilator;
            if (beforeHeat < yellowMin && state.heat >= yellowMin && state.heat < redMin) {
                if (Game.player) {
                    if (!Game._isReducedMotion()) ParticleSys.createShockwave(Game.player.x, Game.player.y, '#ff8800', 22);
                    ParticleSys.createFloatingText(Game.player.x, Game.player.y - 100, 'OVERCLOCK READY', '#ffbb55');
                    AudioMgr.playSound('upgrade');
                }
                Hints.trigger && Hints.trigger('first_overheat_yellow');
            }
            if (beforeHeat < redMin && state.heat >= redMin) {
                Hints.acknowledge('first_overheat_yellow');
                if (Game.player && !Game._isReducedMotion()) {
                    ParticleSys.createAnnihilatorBurst(Game.player.x, Game.player.y - 40);
                    ParticleSys.createShockwave(Game.player.x, Game.player.y, '#ff4400', 32);
                    if (Game.shake) Game.shake(8);
                    AudioMgr.playSound('explosion');
                }
                Hints.trigger && Hints.trigger('first_overheat_red');
            }
        }
        if (classId === 'bloodstalker' && type === 'damage_taken') {
            // Blood Pool fills as the player loses HP. Once it tops up,
            // the three Tribute buttons unlock and the bar glows red.
            const amt = (payload && payload.amount) || 0;
            if (amt > 0 && !state.ready) {
                state.bar = Math.min(CFG.bloodstalker.damageToFill, state.bar + amt);
                // Spray a few drops on every hit so the Pool reads as "drinking
                // your blood." Quantity scales with damage, capped so a 50-DMG
                // hit doesn't paint the screen.
                if (Game.player) {
                    const drops = Math.min(8, 2 + Math.floor(amt / 4));
                    for (let i = 0; i < drops; i++) {
                        ParticleSys.createTrail(Game.player.x + (Math.random() - 0.5) * 30,
                                                Game.player.y + (Math.random() - 0.5) * 30,
                                                '#ff2244', 0.4);
                    }
                }
                if (Game.player && amt > 0) AudioMgr.playSound('bloodstalker_drain');
                if (state.bar >= CFG.bloodstalker.damageToFill) {
                    state.ready = true;
                    if (Game.player) {
                        ParticleSys.createFloatingText(Game.player.x, Game.player.y - 140, "BLOOD POOL READY", "#ff2244");
                        ParticleSys.createBloodstalkerBurst(Game.player.x, Game.player.y - 30);
                    }
                    AudioMgr.playSound('heartbeat');
                    Hints.trigger && Hints.trigger('first_blood_pool');
                }
            }
        }
        if (classId === 'sentinel' && type === 'shield_gained') {
            // Running buffer — every `shieldPerPlate` shield earned across the combat
            // lights one plate. Buffer persists between turns.
            state.shieldBuffer = (state.shieldBuffer || 0) + (payload?.amount || 0);
            const platesBefore = state.plates;
            while (state.shieldBuffer >= CFG.sentinel.shieldPerPlate && state.plates < CFG.sentinel.plateMax) {
                state.shieldBuffer -= CFG.sentinel.shieldPerPlate;
                state.plates++;
            }
            // Per-plate "click" — small white spark burst so the player sees
            // the plate snap into place rather than just slide on.
            if (Game.player && state.plates > platesBefore) {
                state.platesAt = performance.now();
                ParticleSys.createSparks(Game.player.x, Game.player.y - 40, '#ffffff', 6);
                AudioMgr.playSound('sentinel_clank');
            }
            if (state.plates >= CFG.sentinel.plateMax && !state.blockReady) {
                state.blockReady = true;
                AudioMgr.playSound('defend');
                if (Game.player) {
                    ParticleSys.createFloatingText(Game.player.x, Game.player.y - 120, "WALL READY", "#ffffff");
                    ParticleSys.createSentinelBurst(Game.player.x, Game.player.y - 30);
                }
                Hints.trigger && Hints.trigger('first_shield_wall');
            }
        }
        this.render();
    },

    // Non-consuming variants for tooltip previews.
    peekPreDamageBonus(dieType) {
        if (!state) return 0;
        let bonus = 0;
        if (classId === 'tactician' && state.pendingAttackBonus > 0 && (dieType === 'ATTACK' || dieType === 'TAC_ATTACK')) {
            bonus += state.pendingAttackBonus;
        }
        return bonus;
    },
    peekDamageMultiplier(dieType) {
        if (!state) return 1;
        let mult = 1;
        if (classId === 'annihilator' && state.pendingDmgMult > 1 && isDamageDie(dieType)) {
            mult *= state.pendingDmgMult;
        }
        return mult;
    },

    // Buff badges for the player status bar — synthesized buffs that don't
    // live on `entity.effects`. Returned as `{ id, val, duration, _permanent,
    // _hideCount }` so the unified status renderer treats them like real
    // effects (icon + tooltip). _permanent buffs persist until consumed.
    // Returns a shared module-scope array (cleared + repopulated each call)
    // so the per-frame status-bar render doesn't allocate a fresh array
    // every paint. Singleton buff objects also avoid the per-call object
    // churn the previous push-of-fresh-objects pattern caused.
    peekBuffs() {
        _peekBuffsBuf.length = 0;
        if (!state) return _peekBuffsBuf;
        if (classId === 'tactician' && state.pendingAttackBonus > 0) {
            _peekTactPrimed.val = state.pendingAttackBonus;
            _peekBuffsBuf.push(_peekTactPrimed);
        }
        if (classId === 'sentinel' && state.blockReady) {
            _peekBuffsBuf.push(_peekAegisPrimed);
        }
        return _peekBuffsBuf;
    },

    // Called from useDie BEFORE damage is applied. Returns additive bonus.
    consumePreDamageBonus(dieType) {
        if (!state) return 0;
        let bonus = 0;
        if (classId === 'tactician' && state.pendingAttackBonus > 0 && (dieType === 'ATTACK' || dieType === 'TAC_ATTACK')) {
            bonus += state.pendingAttackBonus;
            state.pendingAttackBonus = 0;
            ParticleSys.createFloatingText(Game.player.x, Game.player.y - 140, "TACTIC +" + CFG.tactician.attackBonus, "#00f3ff");
        }
        if (bonus > 0) this.render();
        return bonus;
    },

    // Called from useDie BEFORE damage. Returns multiplier >= 1.
    consumeDamageMultiplier(dieType) {
        if (!state) return 1;
        let mult = 1;
        if (classId === 'annihilator' && state.pendingDmgMult > 1 && isDamageDie(dieType)) {
            mult *= state.pendingDmgMult;
            ParticleSys.createFloatingText(Game.player.x, Game.player.y - 140, "OVERCLOCK", "#ff8800");
            state.pendingDmgMult = 0;
            this.render();
        }
        return mult;
    },

    // Called from Enemy.attack: if true, the attack is nullified.
    // Public read of class-ability state values for outside callers (e.g.
    // game.js mana-die handlers that branch on heat / plates / blood pool).
    // Previous code reached for `ClassAbility._state.heat` which never
    // existed — `state` is module-private. These accessors expose just the
    // readable scalars without leaking the whole state object.
    getHeat()       { return (classId === 'annihilator' && state) ? state.heat : 0; },
    getPlates()     { return (classId === 'sentinel'    && state) ? state.plates : 0; },
    isBloodReady()  { return (classId === 'bloodstalker' && state) ? !!state.ready : false; },
    getPose()       { return pose; },
    refreshMana() {
        if (state && classId === 'arcanist' && pose?.mana !== Game.player?.mana) this.render();
    },
    refreshGrove() {
        if (state && classId === 'summoner' && pose?.full !== atAllyCap()) this.render();
    },

    consumeAttackBlock() {
        if (!state) return false;
        if (classId === 'sentinel' && state.blockReady) {
            Hints.acknowledge('first_shield_wall');
            recordAction('block');
            state.blockReady = false;
            state.plates = 0;
            state.shieldBuffer = 0;
            ParticleSys.createFloatingText(Game.player.x, Game.player.y - 120, "PERFECT BLOCK", "#ffffff");
            // Aegis slam — wide white shockwave + sentinel burst so the
            // nullify lands as a moment, not a silent dodge.
            ParticleSys.createSentinelBurst(Game.player.x, Game.player.y - 40);
            ParticleSys.createShockwave(Game.player.x, Game.player.y, '#ffffff', 44);
            ParticleSys.createSparks(Game.player.x, Game.player.y, '#c0c0c0', 18);
            if (Game.shake) Game.shake(10);
            if (Game.triggerScreenFlash) Game.triggerScreenFlash('rgba(255, 255, 255, 0.32)', 220);
            if (Game.haptic) Game.haptic('heavy');
            AudioMgr.playSound('sentinel_clank');
            this.render();
            return true;
        }
        return false;
    },

    _onClick(e, button) {
        if (!state || !classId) return;
        const action = button.dataset.action;
        e.preventDefault(); e.stopPropagation();
        if (AudioMgr.ctx && AudioMgr.ctx.state === 'suspended') AudioMgr.ctx.resume();
        AudioMgr.playSound('click');
        const result = this._activate(action, button);
        if (result && typeof result.catch === 'function') {
            result.catch(error => Game._recoverFromCombatError('class ability', error, false));
        }
    },

    _activate(action, el) {
        if (!available(action, el)) return;
        const player = Game && Game.player;
        if (!state || !player || player.currentHp <= 0 || !Game.enemy || Game.enemy.currentHp <= 0
            || Game.inputLocked || Game._endTurnRunning || Game.paused || document.hidden
            || Game._rerollTimeout != null || Game._combatActionDepth > 0 || Game._isCombatHelpOpen?.()) return;
        if (classId === 'arcanist' && action === 'arc-tap') {
            const choice = Number(el?.dataset?.idx ?? state.activeGlyph);
            if (!Number.isInteger(choice) || choice < 0 || choice > 2 || state.usedThisTurn) return;
            state.activeGlyph = choice;
        }
        const glyphAttack = classId === 'arcanist' && action === 'arc-tap'
            && !state.usedThisTurn && state.activeGlyph === 0;
        const tributeCost = this._tributeCost(action);
        const tributeAttack = classId === 'bloodstalker' && state.ready
            && (action === 'tribute-major' || action === 'tribute-grand') && player.currentHp > tributeCost;
        const ventAttack = classId === 'annihilator' && action === 'heat-vent'
            && state.heat >= CFG.annihilator.redMin
            && (player.currentHp > CFG.annihilator.redSelfDmg || state._redVentArmed);
        if (glyphAttack || tributeAttack || ventAttack) {
            return Game._runCombatAction(() => this._applyActivation(action, el), null,
                { minimumPresentationMs: 1200 });
        }
        // Utility actions remain synchronous and responsive. Damage actions
        // above own their full presentation before victory, death or unlock.
        return this._applyActivation(action, el);
    },

    _tributeCost(action) {
        const pct = { 'tribute-minor': CFG.bloodstalker.minorPct,
            'tribute-major': CFG.bloodstalker.majorPct, 'tribute-grand': CFG.bloodstalker.grandPct }[action];
        return pct && Game?.player ? Math.max(1, Math.floor(Game.player.maxHp * pct)) : null;
    },

    _applyActivation(action, el) {
        const p = Game && Game.player;
        if (!p) return;
        switch (classId) {
            case 'tactician':
                if (state.pips < CFG.tactician.pipMax) return;
                if (action === 'tact-reroll') {
                    Game.rerolls += CFG.tactician.rerollsGain;
                    // Guard the reroll badge — same DOM-swap risk as the
                    // Arcanist lightning glyph. Skipped writes recover on
                    // the next renderDiceUI tick.
                    Game._refreshRerolls?.();
                    ParticleSys.createFloatingText(p.x, p.y - 80, "+1 REROLL", "#00f3ff");
                } else if (action === 'tact-shield') {
                    p.addShield(CFG.tactician.shieldGain);
                    ParticleSys.createFloatingText(p.x, p.y - 80, `+${CFG.tactician.shieldGain} SHIELD`, "#00f3ff");
                    AudioMgr.playSound('defend');
                } else if (action === 'tact-dmg') {
                    state.pendingAttackBonus = CFG.tactician.attackBonus;
                    ParticleSys.createFloatingText(p.x, p.y - 80, "ATTACK PRIMED", "#00f3ff");
                } else return;
                recordAction(action);
                state.pips = 0;
                Hints.acknowledge('first_tactic_ready');
                // Class rework: drawOnPipSpend — every 3-pip spend adds an
                // extra die to next turn's hand. Capped at +3 so a player who
                // cascades multiple pip-spends in a single turn can't inflate
                // the hand past a sane layout budget.
                if (p.traits && p.traits.drawOnPipSpend > 0) {
                    const cur = p.bonusDrawNextTurn || 0;
                    const next = Math.min(3, cur + p.traits.drawOnPipSpend);
                    const delta = next - cur;
                    p.bonusDrawNextTurn = next;
                    state.queuedDice = next;
                    if (delta > 0) {
                        ParticleSys.createFloatingText(p.x, p.y - 120, `+${delta} DIE NEXT TURN`, "#00f3ff");
                    }
                }
                break;

            case 'arcanist': {
                if (action !== 'arc-tap') return;
                if (state.usedThisTurn) return;
                // Snapshot what we need from `state` and commit the "used"
                // flag BEFORE firing — `_fire` deals damage that can trigger
                // a fatal Reflector/thorns counter, which calls gameOver →
                // endCombat → `state = null`. Writing to `state` after that
                // would throw.
                const glyph = state.activeGlyph;
                Hints.acknowledge('first_arcanist_glyph');
                recordAction(['fire', 'ice', 'lightning'][glyph]);
                state.usedThisTurn = true;
                if      (glyph === 0) this._fire();
                else if (glyph === 1) this._ice();
                else                  this._lightning();
                break;
            }

            case 'bloodstalker': {
                if (!state.ready) return;
                const cost = this._tributeCost(action);
                if (cost === null) return;
                if (p.currentHp <= cost) {
                    ParticleSys.createFloatingText(p.x, p.y - 100, "NOT ENOUGH HP", "#ff3333");
                    return;
                }
                // Direct HP cost — bypass vulnerable/firewall/dodge so the price is predictable.
                Hints.acknowledge('first_blood_pool');
                p.currentHp = Math.max(1, p.currentHp - cost);
                p.playAnim('shake');
                ParticleSys.createFloatingText(p.x, p.y - 60, `-${cost} HP`, "#ff3333");
                AudioMgr.playSound('heartbeat');

                // Commit bar reset BEFORE damage — Major/Grand strikes can
                // trigger a fatal reflect (Reflector affix, thorns, etc.) or
                // kill the boss; either path nulls `state` via endCombat,
                // and the trailing assignments would otherwise throw.
                state.bar = 0;
                state.ready = false;
                recordAction(action);

                let bossKilled = false;
                // A ranked Reckless charge is reserved for a damaging die.
                const strike = (base) => {
                    const strikeInfo = Game._strikeInfo('ATTACK', { classAction: true });
                    const dmg = Game.calculateCardDamage(base, 'ATTACK', Game.enemy, { strikeInfo });
                    if (!p.moduleProgress || !(p.incomingDamageMult > 1)) p.nextAttackMult = 1;
                    resolveClassStrike(Game.enemy, dmg, p, strikeInfo);
                };
                if (action === 'tribute-minor') {
                    Game.rerolls = (Game.rerolls || 0) + 1;
                    Game._refreshRerolls?.();
                    ParticleSys.createFloatingText(p.x, p.y - 100, "MINOR TRIBUTE +1 REROLL", "#ff8888");
                    ParticleSys.createBloodstalkerBurst(p.x, p.y - 30);
                } else if (action === 'tribute-major') {
                    // Direct strike + bleed.
                    if (Game.enemy && Game.enemy.currentHp > 0) {
                        strike(CFG.bloodstalker.majorAttack);
                        if (Game.triggerVFX) Game.triggerVFX('slash', p, Game.enemy);
                        ParticleSys.createBloodstalkerBurst(Game.enemy.x, Game.enemy.y - 20);
                        ParticleSys.createShockwave(Game.enemy.x, Game.enemy.y, '#ff2244', 28);
                        if (Game.enemy.currentHp > 0) {
                            Game.enemy.addPlayerBleed(CFG.bloodstalker.bleedTurns, CFG.bloodstalker.majorBleed);
                        }
                        bossKilled = _resolveKill(Game.enemy);
                    }
                    ParticleSys.createFloatingText(p.x, p.y - 100, "MAJOR TRIBUTE", "#ff4444");
                    if (Game.shake) Game.shake(8);
                    AudioMgr.playSound('attack');
                } else if (action === 'tribute-grand') {
                    // Big strike + heavy bleed + mana + rerolls.
                    if (Game.enemy && Game.enemy.currentHp > 0) {
                        strike(CFG.bloodstalker.grandAttack);
                        if (Game.triggerVFX) {
                            Game.triggerVFX('slash_heavy', p, Game.enemy);
                            Game.triggerVFX('lightning', p, Game.enemy);
                        }
                        // Grand tribute fans the burst on BOTH ends — player
                        // bleeds out, enemy is drenched. Doubles up the burst
                        // call deliberately for the heavier weight.
                        ParticleSys.createBloodstalkerBurst(p.x, p.y - 30);
                        ParticleSys.createBloodstalkerBurst(Game.enemy.x, Game.enemy.y - 20);
                        ParticleSys.createShockwave(Game.enemy.x, Game.enemy.y, '#ff0044', 48);
                        if (Game.triggerScreenFlash) Game.triggerScreenFlash('rgba(255, 0, 68, 0.35)', 320);
                        if (Game.enemy.currentHp > 0) {
                            Game.enemy.addPlayerBleed(CFG.bloodstalker.bleedTurns, CFG.bloodstalker.grandBleed);
                        }
                        bossKilled = _resolveKill(Game.enemy);
                    }
                    Game.gainMana(CFG.bloodstalker.grandManaGain, { silent: true });
                    Game.rerolls = (Game.rerolls || 0) + CFG.bloodstalker.grandRerolls;
                    Game._refreshRerolls?.();
                    ParticleSys.createFloatingText(p.x, p.y - 100, "GRAND TRIBUTE", "#ff0044");
                    ParticleSys.createFloatingText(p.x, p.y - 130, `+${CFG.bloodstalker.grandManaGain} MANA / +${CFG.bloodstalker.grandRerolls} REROLLS`, "#ffaa44");
                    AudioMgr.playSound('explosion');
                    if (Game.shake) Game.shake(12);
                }

                if (bossKilled) return; // combat already ended; skip render below
                break;
            }

            case 'annihilator':
                if (action !== 'heat-vent') return;
                if (state.heat >= CFG.annihilator.redMin) {
                    // Two-tap confirm when the red vent's self-damage would
                    // kill the player outright. A stray finger on mobile
                    // shouldn't end the run; require a second deliberate
                    // tap within 3 seconds. Once-armed state is local to
                    // this widget so it can't bleed across combats.
                    if (p && p.currentHp <= CFG.annihilator.redSelfDmg && !state._redVentArmed) {
                        const confirmation = {};
                        state._redVentArmed = confirmation;
                        ParticleSys.createFloatingText(p.x, p.y - 80, "TAP AGAIN TO VENT", "#ff4400");
                        AudioMgr.playSound('siren');
                        this.render();
                        // A previous combat or confirmation cannot disarm the new one.
                        Game.setTimer(() => {
                            if (state?._redVentArmed !== confirmation) return;
                            state._redVentArmed = false;
                            this.render();
                        }, 3000);
                        return;
                    }
                    if (state._redVentArmed) state._redVentArmed = false;
                    Hints.acknowledge('first_overheat_red');
                    recordAction('vent');
                    // Red release: AoE + self damage. Drain heat BEFORE the
                    // damage cascade — `p.takeDamage(redSelfDmg)` (and any
                    // reflect from the boss) can be fatal, and gameOver →
                    // endCombat would null `state`, so a trailing
                    // `state.heat = 0` would throw.
                    state.heat = 0;
                    const strikeInfo = Game._strikeInfo('EARTHQUAKE', { classAction: true });
                    const dmg = Game.calculateCardDamage(CFG.annihilator.redAoeDmg, 'EARTHQUAKE', null, { strikeInfo });
                    // Snapshot the minion list before damage — takeDamage may mutate it.
                    const targets = Game.enemy && Game.enemy.minions ? [...Game.enemy.minions] : [];
                    if (Game.enemy && Game.enemy.currentHp > 0) resolveClassStrike(Game.enemy, dmg, p, strikeInfo);
                    targets.forEach(m => { if (m && m.currentHp > 0) resolveClassStrike(m, dmg, p, strikeInfo); });
                    // Softlock guard: a fatal red-vent self-hit must end
                    // the run via gameOver. Previous code dropped the
                    // takeDamage return; on a 0-HP player, the turn loop
                    // would continue and then crash on missing state.
                    const ventDied = p.takeDamage(CFG.annihilator.redSelfDmg);
                    if (ventDied && p.currentHp <= 0 && Game.gameOver) {
                        Game.gameOver();
                        return;
                    }
                    ParticleSys.createAnnihilatorBurst(p.x, p.y - 30);
                    ParticleSys.createExplosion(p.x, p.y, 40, "#ff4400");
                    ParticleSys.createShockwave(p.x, p.y, '#ff4400', 56);
                    if (Game.shake) Game.shake(18);
                    if (Game.triggerScreenFlash) Game.triggerScreenFlash('rgba(255, 68, 0, 0.4)', 280);
                    AudioMgr.playSound('annihilator_vent');
                    AudioMgr.playSound('explosion');
                    ParticleSys.createFloatingText(p.x, p.y - 100, "MELTDOWN!", "#ff4400");
                    targets.forEach(m => _resolveKill(m));
                    if (_resolveKill(Game.enemy)) return;
                } else if (state.heat >= CFG.annihilator.yellowMin) {
                    Hints.acknowledge('first_overheat_yellow');
                    recordAction('overclock');
                    state.pendingDmgMult = CFG.annihilator.yellowMult;
                    ParticleSys.createFloatingText(p.x, p.y - 80, "OVERCLOCK", "#ff8800");
                    ParticleSys.createSparks(p.x, p.y - 30, '#ff8800', 12);
                    ParticleSys.createShockwave(p.x, p.y, '#ff8800', 28);
                    AudioMgr.playSound('annihilator_vent');
                    state.heat = 0;
                } else return;
                break;

            case 'sentinel':
                // Tapping confirms the already automatic block.
                if (action !== 'wall-ready') return;
                if (state.plates < CFG.sentinel.plateMax) return;
                state.blockReady = true; // already true, but keep idempotent
                ParticleSys.createFloatingText(p.x, p.y - 80, "AUTO BLOCK READY", "#ffffff");
                AudioMgr.playSound('defend');
                break;

            case 'summoner': {
                if (!action.startsWith('plot-')) return;
                const idx = parseInt(action.split('-')[1], 10);
                if (isNaN(idx) || idx < 0 || idx >= state.plots.length) return;
                if (state.plots[idx] !== 2) return; // only Bloomed plots
                Hints.acknowledge('first_grove_bloom');
                // APEX path — when the grove is full (4/4 minions live) AND
                // every plot in the canopy is bloomed, a bloom tap empowers
                // every minion at ×2 for the rest of the combat. The grove
                // and the minion cap both sit at 4, so this requires the
                // FULL canopy (not a 3-of-4 short cut).
                const atMax = atAllyCap();
                const bloomCount = (state.plots || []).filter(v => v === 2).length;
                const isApex = Progress.has('summoner', 1400) && !!(atMax && bloomCount >= state.plots.length);
                if (isApex) {
                    recordAction('apex');
                    const color = '#ffd76a';
                    // Apex stacks. Each successful canopy-full bloom doubles
                    // every live minion again — players can chain Apex into
                    // ×4, ×8, ×16 by re-blooming the canopy across multiple
                    // turns. The whole-canopy cost is still paid each time
                    // (every plot resets to seed), so ramping requires real
                    // setup turns rather than a single button mash.
                    const mult = 2;
                    let buffed = 0;
                    p.minions.forEach(m => {
                        if (!m) return;
                        m._apexStacks = (m._apexStacks || 0) + 1;
                        m.maxHp = Math.floor((m.maxHp || 1) * mult);
                        m.currentHp = Math.floor((m.currentHp || 1) * mult);
                        m.dmg = Math.floor((m.dmg || 1) * mult);
                        if (typeof m.playAnim === 'function') m.playAnim('pulse');
                        ParticleSys.createShockwave(m.x, m.y, color, 30);
                        const label = m._apexStacks > 1
                            ? `APEX ×${Math.pow(2, m._apexStacks)}`
                            : 'APEX ×2';
                        ParticleSys.createFloatingText(m.x, m.y - 50, label, color);
                        buffed++;
                    });
                    // APEX consumes the entire canopy — every plot drains
                    // back to seed stage regardless of its current growth.
                    for (let i = 0; i < state.plots.length; i++) state.plots[i] = 0;
                    ParticleSys.createFloatingText(p.x, p.y - 100, `GROVE APEX. x2 EMPOWERS ${buffed} ALLIES`, color);
                    ParticleSys.createShockwave(p.x, p.y, color, 48);
                    ParticleSys.createSummonerBurst(p.x, p.y - 30);
                    if (Game.triggerScreenFlash) Game.triggerScreenFlash('rgba(255, 215, 106, 0.32)', 320);
                    if (Game.shake) Game.shake(16);
                    if (Game.haptic) Game.haptic('heavy');
                    AudioMgr.playSound('upgrade');
                    break;
                }
                // At max but not apex — don't consume the bloom. Let the
                // player keep building toward the three-plot Apex condition.
                if (atMax) {
                    ParticleSys.createFloatingText(p.x, p.y - 80, 'GROVE FULL. NEED FULL BLOOM', '#88eaff');
                    AudioMgr.playSound('defend');
                    break;
                }
                // Otherwise standard spawn path. Reset the plot to seed
                // BEFORE spawning so that when the new minion fires the
                // synchronous 'minion_summoned' event, the plot we just
                // tapped is the youngest-unbloomed candidate — combined
                // with the _suppressBloomOnTap flag below the auto-bloom
                // is skipped entirely. Without this gating the player
                // could chain-tap bloomed plots forever: tapping plot A
                // would spawn a spirit, the spawn would auto-bloom plot
                // B, the player would tap plot B, which would auto-
                // bloom plot C, etc. — effectively a no-cost summon.
                state.plots[idx] = 0;
                recordAction('spirit');
                this._suppressBloomOnTap = true;
                // The synchronous `Game._spawnSpirit` path resolves the
                // minion_summoned event inside the try/finally, so the flag
                // is safe to clear in `finally`. The fallback path uses a
                // dynamic import — it spawns AFTER this stack unwinds, so
                // we must defer the flag clear until the promise resolves
                // (or rejects). Otherwise the suppression lifts before the
                // new minion's constructor fires `minion_summoned`, the
                // auto-bloom handler picks the just-reset plot as the
                // youngest, and re-blooms it — making the tap free.
                if (typeof Game._spawnSpirit === 'function') {
                    try { Game._spawnSpirit(); }
                    finally { this._suppressBloomOnTap = false; this.render(); }
                } else {
                    const clear = () => { this._suppressBloomOnTap = false; this.render(); };
                    const promise = this._spawnSummonerSpirit();
                    if (promise && typeof promise.then === 'function') {
                        promise.then(clear, clear);
                    } else {
                        clear();
                    }
                }
                ParticleSys.createFloatingText(p.x, p.y - 80, "BLOOM → SPIRIT", "#00ff99");
                // Spirit unfurl swirl — leafy spiral at the player so the new
                // minion reads as "growing out of the grove."
                ParticleSys.createSummonerBurst(p.x, p.y - 30);
                ParticleSys.createShockwave(p.x, p.y, '#00ff99', 24);
                AudioMgr.playSound('summoner_bloom');
                break;
            }
        }
        this.render();
    },

    // -------- activation helpers --------

    _fire() {
        const p = Game.player;
        const e = Game.enemy;
        if (!e || e.currentHp <= 0) return;
        const strikeInfo = Game._strikeInfo('ATTACK', { classAction: true });
        const dmg = Game.calculateCardDamage(CFG.arcanist.fireDmg, 'ATTACK', e, { strikeInfo });
        resolveClassStrike(e, dmg, p, strikeInfo);
        if (Game.triggerVFX) Game.triggerVFX('lightning', p, e, null, { flame: true });
        // Element-tinted ember burst at the impact + caster's hand. Distinct
        // orange-red so a player learns "fire = damage" through pure colour.
        ParticleSys.createSparks(p.x, p.y - 30, '#ff4400', 14);
        ParticleSys.createExplosion(e.x, e.y, 28, '#ff6600');
        ParticleSys.createShockwave(e.x, e.y, '#ff8800', 30);
        if (Game.shake) Game.shake(6);
        AudioMgr.playSound('arcanist_chime');
        ParticleSys.createFloatingText(p.x, p.y - 100, `GLYPH-FIRE ${dmg}`, "#ff4400");
        _resolveKill(e);
    },
    _ice() {
        const p = Game.player;
        // Mana-scaled shield: previously a flat 5, which was useless vs
        // sector-5 boss damage (50/hit). Now base 8 + 1 per current mana,
        // so a hoarded pool actually pays off when committing to defence.
        const shieldAmt = iceShield();
        p.addShield(shieldAmt);
        if (Game.enemy && Game.enemy.currentHp > 0) {
            Game.enemy.addEffect('weak', CFG.arcanist.iceWeakTurns, CFG.arcanist.iceWeakVal, '🌀', 'Weakened', 'WEAK');
            // Frost ring on the enemy so the WEAK debuff has a visible cause.
            ParticleSys.createShockwave(Game.enemy.x, Game.enemy.y, '#88eaff', 26);
            ParticleSys.createSparks(Game.enemy.x, Game.enemy.y, '#88eaff', 10);
        }
        // Caster shield bloom — pale-blue for ice/shield association.
        ParticleSys.createSentinelBurst(p.x, p.y - 30);
        ParticleSys.createShockwave(p.x, p.y, '#88eaff', 28);
        AudioMgr.playSound('arcanist_chime');
        AudioMgr.playSound('defend');
        ParticleSys.createFloatingText(p.x, p.y - 100, `GLYPH-ICE +${shieldAmt}`, "#88eaff");
    },
    _lightning() {
        const p = Game.player;
        Game.rerolls += CFG.arcanist.lightningRerolls;
        // Reroll badge can be transiently absent during DOM swaps (sector
        // intro overlay, hint dismiss, mid-rebuild) — guarded write so the
        // glyph tap doesn't throw inside an async DOM transition.
        Game._refreshRerolls?.();
        // Yellow zigzag spark burst — distinct from fire-orange.
        ParticleSys.createSparks(p.x, p.y - 30, '#ffe040', 18);
        ParticleSys.createShockwave(p.x, p.y, '#ffe040', 28);
        if (Game.triggerScreenFlash) Game.triggerScreenFlash('rgba(255, 224, 64, 0.22)', 180);
        AudioMgr.playSound('arcanist_chime');
        AudioMgr.playSound('zap');
        ParticleSys.createFloatingText(p.x, p.y - 100, "GLYPH-LIGHTNING", "#ffe040");
    },

    _spawnSummonerSpirit() {
        // Minimal Summoner spirit spawn — mirrors MINION-die branch in game.js
        // Uses late import to avoid circular deps at module load time. Returns
        // the import promise so callers can chain off of it (e.g. to clear
        // _suppressBloomOnTap AFTER the new minion's constructor has fired
        // the minion_summoned event).
        const player = Game.player;
        const enemy = Game.enemy;
        const generation = Game._combatGen;
        const owner = state;
        return import('../entities/minion.js').then(mod => {
            if (state !== owner || Game.player !== player || Game.enemy !== enemy || generation !== Game._combatGen
                || !player || player.currentHp <= 0 || !enemy || enemy.currentHp <= 0) return;
            // Honour maxMinions so the bloom-tap fallback path can't push a
            // 5th minion past the class cap (the MINION-die path already has
            // this guard; the fallback historically didn't).
            const cap = Game.player.maxMinions || 2;
            if (Game.player.minions.length >= cap) return;
            const m = new mod.Minion(0, 0, Game.player.minions.length + 1, true);
            m.spawnTimer = 1.0;
            // Neural Link's +3 HP / +3 Dmg is already applied inside the
            // Minion constructor (see minion.js:83-87). The previous
            // duplicate apply here was double-paying — every Spirit
            // spawned through this path got +6/+6 instead of +3/+3.
            Game.player.minions.push(m);
            if (Game.triggerVFX) Game.triggerVFX('materialize', null, { x: Game.player.x, y: Game.player.y });
            return Game._swarmArrival(m);
        });
    },

    // -------- DOM build / render --------

    _build() {
        const el = $w();
        if (!el) return;
        // Class-theme border color
        const color = (Game.player && Game.player.classColor) || '#00f3ff';
        el.style.setProperty('--ability-color', color);
        el.className = 'class-ability ca-' + (classId || 'none');
        el.innerHTML = this._templateFor(classId);
        for (const button of el.querySelectorAll('button[data-action]')) {
            const locked = !available(button.dataset.action, button);
            button.classList.toggle('progress-locked', locked);
            button.disabled = locked;
            button.addEventListener('touchstart', event => { event.stopPropagation(); }, { passive: true });
            button.onclick = event => this._onClick(event, button);
            Game._bindCombatButtonTouch(button);
        }
        // Cache the per-widget node refs once at build time. Renderers used
        // to call `el.querySelectorAll('.ca-pip')` (and friends) on every
        // event tick — Sentinel's plate buffer alone fires shield_gained
        // dozens of times per turn, so the renderer was burning hundreds
        // of selector queries per fight. Since the template is rebuilt
        // exactly once per combat (via this._build), nodes captured here
        // remain valid for the whole combat.
        _nodeCache = {
            title:       el.querySelector('.ca-title'),
            ice:         el.querySelector('.ca-ice'),
            glyphPrompt: el.querySelector('.ca-glyph-prompt'),
            wall:        el.querySelector('.ca-wall'),
            progress:    el.querySelector('.ca-progress'),
            heatButton:  el.querySelector('.ca-heat'),
            pips:        el.querySelectorAll('.ca-pip'),
            actions:     el.querySelectorAll('.ca-act'),
            plates:      el.querySelectorAll('.ca-plate'),
            plots:       el.querySelectorAll('.ca-plot'),
            glyphs:      el.querySelectorAll('.ca-glyph'),
            usedLabel:   el.querySelector('.ca-used-label'),
            bloodFill:   el.querySelector('.ca-blood-fill'),
            bloodRead:   el.querySelector('.ca-blood-readout'),
            tributes:    el.querySelectorAll('.ca-tribute'),
            heatFill:    el.querySelector('.ca-heat-fill'),
            heatLabel:   el.querySelector('.ca-heat-label'),
            heatVent:    el.querySelector('.ca-heat-vent'),
        };
        _renderSig = null; // force a fresh render after rebuild

    },

    getArcanistAbilitySummary() {
        const cfg = CFG.arcanist;
        return `Choose one glyph per turn. Fire deals ${cfg.fireDmg} base damage. Ice grants ${cfg.iceShield} shield plus ${cfg.iceShieldPerMana} per mana held and applies Weak for ${cfg.iceWeakTurns} turn. Lightning grants +${cfg.lightningRerolls} reroll.`;
    },

    _glyphDescriptions() {
        const cfg = CFG.arcanist;
        const shield = iceShield();
        return {
            cycle: `Choose Fire, Ice or Lightning once per turn.`,
            fire: `Fire deals ${cfg.fireDmg} base damage before bonuses and enemy defences.`,
            ice: `Ice grants ${shield} shield (${cfg.iceShield} + ${cfg.iceShieldPerMana} per held mana). Weak means ${Math.round((1 - cfg.iceWeakVal) * 100)}% less enemy damage for ${cfg.iceWeakTurns} turn.`,
            lightning: `Lightning gives you +${cfg.lightningRerolls} reroll.`
        };
    },

    _tributeDescription(action) {
        const cfg = CFG.bloodstalker;
        const pct = { 'tribute-minor': cfg.minorPct, 'tribute-major': cfg.majorPct,
            'tribute-grand': cfg.grandPct }[action];
        if (!pct) return '';
        const cost = this._tributeCost(action);
        const effect = action === 'tribute-minor' ? '+1 reroll.'
            : action === 'tribute-major'
                ? `${cfg.majorAttack} base damage and ${cfg.majorBleed} Bleed per tick for ${cfg.bleedTurns} turns.`
                : `${cfg.grandAttack} base damage, ${cfg.grandBleed} Bleed per tick for ${cfg.bleedTurns} turns, +${cfg.grandManaGain} mana and +${cfg.grandRerolls} rerolls.`;
        return `Spend ${Math.round(pct * 100)}% Max HP (${cost} HP). ${effect}`;
    },

    _templateFor(cls) {
        const label = (text, help = '') =>
            `<div class="ca-title" role="status" title="${help}">${text}</div>`;
        const rail = (path) => `<svg class="ca-conduit" viewBox="0 0 370 24" preserveAspectRatio="none" aria-hidden="true">
            <path d="${path}"/><path d="${path}" class="ca-current"/></svg>`;
        const mark = icon => `<span class="ca-mark" aria-hidden="true">${icon}</span>`;
        const cfg = CFG[cls];
        switch (cls) {
            case 'arcanist': {
                const flame = `<svg class="game-icon" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M11 0C14 8 6 5 7 13L3 8C-5 28 29 28 20 7L18 11Q18 4 11 0" fill="#ff8843"/>
                    <path d="M11 7L6 17L12 22L17 17L14 11L13 14Z" fill="#fff3b3"/></svg>`;
                return `
                    ${label('<span class="ca-glyph-prompt"></span> <span class="ca-used-label"></span>', 'One free spell per turn.')}
                    <div class="ca-options ca-hands">
                        ${rail('M1 17Q56 -1 120 12T247 12T369 17')}
                        <button class="ca-glyph" data-idx="0" data-action="arc-tap">
                            ${mark(flame)}<b>Fire</b><span>${cfg.fireDmg} DMG</span></button>
                        <button class="ca-glyph" data-idx="1" data-action="arc-tap">
                            ${mark(ICONS.glyphIce)}<b>Ice</b><span class="ca-ice"></span></button>
                        <button class="ca-glyph" data-idx="2" data-action="arc-tap">
                            ${mark(ICONS.glyphLightning)}<b>Lightning</b><span>+${cfg.lightningRerolls} reroll</span></button>
                    </div>`;
            }
            case 'tactician':
                return `
                    ${label('', 'Spend three charges on one command.')}
                    <div class="ca-track" aria-hidden="true">
                        ${Array.from({ length: cfg.pipMax }, (_, i) => `<i class="ca-pip" data-idx="${i}"></i>`).join('')}
                    </div>
                    <div class="ca-actions ca-hands">
                        <button class="ca-act" data-action="tact-reroll">
                            ${mark(ICONS.reroll)}<b>Reroll</b><span>+${cfg.rerollsGain} reroll</span></button>
                        <button class="ca-act" data-action="tact-shield">
                            ${mark(ICONS.defend)}<b>Guard</b><span>+${cfg.shieldGain} shield</span></button>
                        <button class="ca-act" data-action="tact-dmg">
                            ${mark(ICONS.attack)}<b>Boost</b><span>+${cfg.attackBonus} next attack</span></button>
                    </div>`;
            case 'sentinel':
                return `
                    ${label('', `Each ${cfg.shieldPerPlate} shield adds one plate. Three plates automatically block an attack.`)}
                    <button class="ca-wall" data-action="wall-ready">
                        <span class="ca-plates" aria-hidden="true">
                            ${Array.from({ length: cfg.plateMax }, (_, i) => `<i class="ca-plate" data-idx="${i}">${ICONS.defend}</i>`).join('')}
                        </span>
                        <span class="ca-progress"></span>
                    </button>`;
            case 'bloodstalker': {
                const drop = '<svg class="ca-drop-glyph" viewBox="0 0 10 14"><path d="M5 0Q4 3 1 8A4.3 4.3 0 1 0 9 8Q6 3 5 0" fill="currentColor"/><path d="M2 10L4 8L3 12Z" fill="#fff"/></svg>';
                const tiers = ['minor', 'major', 'grand'];
                const benefits = ['+1 reroll', cfg.majorAttack + ' + Bleed', cfg.grandAttack + ' + Bleed'];
                return `
                    ${label('Blood pool <span class="ca-blood-readout"></span>', 'Losing HP fills the pool. Spend HP on a tribute when it fills.')}
                    <div class="ca-blood-bar" aria-hidden="true"><span class="ca-blood-fill"></span></div>
                    <div class="ca-tributes ca-hands">
                        ${tiers.map((tier, i) => `
                            <button class="ca-tribute ca-tribute-${tier}" data-action="tribute-${tier}">
                                ${mark((i === 2 ? `<span class="ca-extras">+${cfg.grandManaGain}${ICONS.mana}+${cfg.grandRerolls}${ICONS.reroll}</span>`
                                    : drop.repeat(i + 1)) + '<span class="ca-price"></span>')}
                                <b>${benefits[i]}</b><span class="ca-tribute-cost"></span>
                            </button>`).join('')}
                    </div>`;
            }
            case 'annihilator':
                return `
                    ${label('', `Each die adds ${cfg.heatPerDie}% heat. At 100%, you take ${cfg.autoVentDmg} damage when your turn ends.`)}
                    <button class="ca-heat" data-action="heat-vent">
                        <span class="ca-reactor-frame">
                            <span class="ca-heat-bar" aria-hidden="true"><span class="ca-heat-fill"></span></span>
                            <span class="ca-heat-label"></span>
                        </span>
                        <span class="ca-heat-vent"><b></b><span></span></span>
                    </button>`;
            case 'summoner':
                return `
                    ${label('', Progress.has('summoner', 1400)
                        ? 'Fill all ally slots and bloom every plot for Apex.' : 'Pick a bloom to summon a Spirit.')}
                    <div class="ca-plots ca-hands">
                        ${rail('M0 12Q22 -3 46 12T92 12T138 12T184 12T230 12T276 12T322 12T370 12')}
                        ${state.plots.map((_, i) => `
                            <button class="ca-plot" data-action="plot-${i}" data-idx="${i}">
                                ${mark('')}<b></b><span></span>
                            </button>`).join('')}
                    </div>`;
            default:
                return '';
        }
    },

    render() {
        // Recover if combat is live but the widget was never mounted for this
        // class — e.g. a state-reset wiped `state` mid-combat, or the DOM was
        // rebuilt without re-running startCombat(). The widget is critical
        // for Bloodstalker's Blood Pool, so it must never be silently blank.
        if (Game?._stagedOnboarding || !Progress.has(Game?.player?.classId, 300)) return;
        if ((!state || !classId) && Game && Game.player && Game.player.classId && Game.enemy) {
            classId = Game.player.classId;
            state = _defaultState(classId);
            if (state) this._build();
        }
        if (!state || !classId) return;
        updatePose();
        const el = $w();
        if (!el) return;
        // Defensive: if the `hidden` class snuck on (third-party close, tutorial
        // overlay clean-up, etc.) while combat is live, peel it back off.
        if (el.classList.contains('hidden') && Game && Game.enemy) {
            el.classList.remove('hidden');
        }
        if (!_nodeCache || _nodeCache.title?.parentNode !== el) this._build();
        switch (classId) {
            case 'tactician':    this._renderTactician(); break;
            case 'arcanist':     this._renderArcanist(); break;
            case 'bloodstalker': this._renderBloodstalker(); break;
            case 'annihilator':  this._renderAnnihilator(); break;
            case 'sentinel':     this._renderSentinel(); break;
            case 'summoner':     this._renderSummoner(); break;
        }
    },

    _renderTactician() {
        const { pips, pendingAttackBonus: bonus } = state;
        const draw = state.queuedDice || 0;
        const sig = `t:${pips}|${bonus}|${draw}`;
        if (_renderSig === sig) return;
        _renderSig = sig;
        const ready = pips >= CFG.tactician.pipMax;
        const count = `${pips}/${CFG.tactician.pipMax}`;
        const labels = [draw && bonus ? count : 'Command ' + count + (ready && !draw && !bonus ? ' · Ready' : '')];
        if (bonus) labels.push(`+${bonus} attack`);
        if (draw) labels.push(`+${draw} ${draw === 1 ? 'die' : 'dice'} next turn`);
        _nodeCache.title.textContent = labels.join(' · ');
        _nodeCache.pips.forEach((p, i) => p.classList.toggle('lit', i < pips));
        _nodeCache.actions.forEach(b => {
            b.disabled = !ready || b.classList.contains('progress-locked');
            b.setAttribute('aria-label', b.querySelector('b').textContent + '. ' + b.lastElementChild.textContent
                + (ready ? '. Spend three charges.' : '. Command ' + count + '.'));
        });
        $w().classList.toggle('ready', ready);
    },

    _renderArcanist() {
        const { activeGlyph: glyph, usedThisTurn: used } = state;
        const sig = `a:${glyph}|${used}|${pose.mana}`;
        if (_renderSig === sig) return;
        _renderSig = sig;
        const { fire, ice, lightning } = this._glyphDescriptions();
        _nodeCache.ice.textContent = iceShield() + ' shield + Weak';
        _nodeCache.glyphs.forEach((g, i) => {
            const selected = used && i === glyph;
            g.disabled = used || g.classList.contains('progress-locked');
            g.classList.toggle('active', selected);
            g.title = [fire, ice, lightning][i];
            g.setAttribute('aria-label', g.title + (selected ? ' Used this turn.' : used ? ' Available next turn.' : ' Free this turn.'));
        });
        $w().classList.toggle('used', used);
        _nodeCache.glyphPrompt.textContent = used ? ['Fire', 'Ice', 'Lightning'][glyph] : 'One free spell';
        _nodeCache.usedLabel.textContent = used ? 'USED' : 'READY';
    },

    refreshTributes() {
        if (classId === 'bloodstalker' && state && _nodeCache) this._renderBloodstalker();
    },

    _renderBloodstalker() {
        const p = Game.player;
        const sig = `b:${state.bar}|${state.ready}|${p.currentHp}|${p.maxHp}`;
        if (_renderSig === sig) return;
        _renderSig = sig;
        const max = CFG.bloodstalker.damageToFill;
        _nodeCache.bloodFill.style.width = (state.bar / max) * 100 + '%';
        const usable = state.ready && p.currentHp > this._tributeCost('tribute-minor');
        _nodeCache.bloodRead.textContent = `${state.bar}/${max}` + (state.ready ? usable ? ' · Ready' : ' · Heal first' : '');
        $w().classList.toggle('ready', state.ready);
        _nodeCache.tributes.forEach(btn => {
            const cost = this._tributeCost(btn.dataset.action);
            const affordable = p.currentHp > cost;
            btn.disabled = !state.ready || !affordable || btn.classList.contains('progress-locked');
            btn.querySelector('.ca-price').textContent = `−${cost} HP`;
            const costLabel = btn.querySelector('.ca-tribute-cost');
            costLabel.textContent = affordable ? (p.currentHp - cost) + ' HP left' : 'Too low';
            btn.title = this._tributeDescription(btn.dataset.action);
            btn.setAttribute('aria-label', btn.title + ' ' + costLabel.textContent);
        });
    },

    _renderAnnihilator() {
        const { heat, pendingDmgMult: mult, _redVentArmed: confirm } = state;
        const sig = `n:${heat}|${mult}|${!!confirm}`;
        if (_renderSig === sig) return;
        _renderSig = sig;
        const cfg = CFG.annihilator;
        const red = heat >= cfg.redMin;
        const warm = !red && heat >= cfg.yellowMin;
        const zone = red ? 'red' : warm ? 'yellow' : 'cool';
        const { title, heatFill, heatLabel, heatVent, heatButton } = _nodeCache;
        $w().classList.remove('zone-cool', 'zone-yellow', 'zone-red');
        $w().classList.add('zone-' + zone);
        heatButton.disabled = heat < cfg.yellowMin;
        heatFill.style.width = heat + '%';
        title.textContent = heat === 100 ? `100% · ${cfg.autoVentDmg} DMG at turn end`
            : mult ? `${heat}% heat · Next damage die ×${mult}` : `Reactor · ${heat}% heat`;
        const cost = `${cfg.redSelfDmg} self damage`;
        heatLabel.textContent = red ? cost : warm ? `Vent at ${cfg.redMin}%` : `+${cfg.heatPerDie}% per die`;
        heatVent.querySelector('b').textContent = confirm ? 'Confirm vent'
            : red ? 'Vent' : warm ? 'Overclock' : `Overclock ${cfg.yellowMin}%`;
        heatVent.querySelector('span').textContent = red ? `${cfg.redAoeDmg} to all enemies` : `×${cfg.yellowMult} next damage die`;
        heatButton.title = red
            ? `Vent for ${cfg.redAoeDmg} base damage to all enemies and ${cost}.`
            : `At ${cfg.yellowMin}% heat, boost your next damage die by ×${cfg.yellowMult}. At ${cfg.redMin}%, vent for ${cfg.redAoeDmg} damage to all enemies and ${cost}.`;
        heatButton.setAttribute('aria-label', (confirm ? 'Tap again to confirm. ' : '') + title.textContent + '. ' + heatButton.title);
    },

    _renderSentinel() {
        const { plates, shieldBuffer, blockReady: ready } = state;
        const sig = `s:${plates}|${shieldBuffer}|${ready}`;
        if (_renderSig === sig) return;
        _renderSig = sig;
        const { plateMax, shieldPerPlate } = CFG.sentinel;
        const remaining = shieldPerPlate - shieldBuffer;
        _nodeCache.plates.forEach((p, i) => {
            p.classList.toggle('lit', i < plates);
            p.style.setProperty('--charge', (i === plates ? 100 * shieldBuffer / shieldPerPlate : 0) + '%');
        });
        $w().classList.toggle('ready', ready);
        _nodeCache.title.textContent = ready ? 'Perfect Block · Ready' : `Aegis · ${plates}/${plateMax}`;
        _nodeCache.wall.disabled = !ready;
        _nodeCache.progress.textContent = ready ? 'Automatically blocks the next attack'
            : `${remaining} more shield for ${plates === plateMax - 1 ? 'Perfect Block' : 'the next plate'}`;
        _nodeCache.wall.setAttribute('aria-label', _nodeCache.title.textContent + '. ' + _nodeCache.progress.textContent);
    },

    _renderSummoner() {
        const { full, blooms, apex } = pose;
        const sig = `g:${state.plots.join('')}|${full}|${apex}`;
        if (_renderSig === sig) return;
        _renderSig = sig;
        const el = $w();
        el.classList.toggle('apex-ready', apex);
        el.classList.toggle('amplify-ready', apex);
        el.dataset.growth = String(blooms);
        _nodeCache.title.textContent = apex ? 'Apex ready' : full
            ? `Full team · ${blooms}/${state.plots.length} blooms`
            : blooms ? `${blooms}/${state.plots.length} blooms · Free Spirit` : 'Keep an ally to grow blooms';
        _nodeCache.plots.forEach((btn, i) => {
            const stage = state.plots[i];
            const name = ['Seed', 'Sprout', 'Bloom'][stage];
            const icon = [ICONS.grovePlotSeed, ICONS.grovePlotSprout, ICONS.grovePlotBloom][stage];
            const benefit = stage === 2 ? full ? '2/2' : 'Summon' : stage === 0 ? '0/2' : '1/2';
            btn.hidden = apex && i !== 0;
            btn.disabled = btn.hidden || stage !== 2 || (full && !apex);
            btn.classList.remove('stage-seed', 'stage-sprout', 'stage-bloom');
            btn.classList.add('stage-' + name.toLowerCase());
            btn.querySelector('.ca-mark').innerHTML = apex ? '<svg class="game-icon" viewBox="0 0 24 24" fill="currentColor"><path d="M1 6L8 10L12 3L16 10L23 6L20 18H4ZM5 20H19V22H5Z"/></svg>' : icon;
            btn.querySelector('b').textContent = apex ? 'Apex ×2' : stage === 2 && !full ? 'Spirit' : name;
            btn.lastElementChild.textContent = apex ? 'Double ally HP and damage' : benefit;
            btn.title = apex ? 'Use all blooms to double ally HP and damage.'
                : full ? (Progress.has('summoner', 1400) ? 'Bloom every plot for Apex.' : 'All Spirit slots are full.') : stage === 2
                    ? 'Summon a Spirit for free.' : 'Keep an ally alive to grow this plot each turn.';
            btn.setAttribute('aria-label', apex ? 'Apex. ' + btn.title
                : `Plot ${i + 1}. ${name}. Growth ${stage} of 2. ${btn.title}`);
        });
    },
};

function isDamageDie(t) {
    return t === 'ATTACK' || t === 'ANH_ATTACK' || t === 'METEOR' || t === 'EARTHQUAKE';
}
