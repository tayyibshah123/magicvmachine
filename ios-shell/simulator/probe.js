// Compiled into OpeningTests.xctest only. Read actual DOM hit points and
// expose them to XCTest. No synthetic taps, victory calls or accelerated time.
(() => {
    const requested = '__CLASS__';
    const goal = '__GOAL__';
    const post = value => window.webkit.messageHandlers.mvmStatus.postMessage(JSON.stringify(value));
    let fault;
    addEventListener('error', event => { if (event.message) fault = event.message; });
    addEventListener('unhandledrejection', event => { fault = String(event.reason); });
    addEventListener('securitypolicyviolation', event => { fault = 'Blocked ' + event.violatedDirective; });
    const query = selector => document.querySelector(selector);
    const point = (x, y) => [x / innerWidth, y / innerHeight];
    function centre(selector) {
        const element = query(selector);
        if (!element || element.disabled || element.classList.contains('die-entering')) return null;
        const box = element.getBoundingClientRect();
        const x = box.left + box.width / 2, y = box.top + box.height / 2;
        if (!box.width || !box.height || !element.contains(document.elementFromPoint(x, y))) return null;
        return point(x, y);
    }
    function tap(step, selector) {
        const from = centre(selector);
        return from ? { step, from } : { step: 'waiting-' + step };
    }
    // XCTest can spend several seconds preparing a tap. A hit point
    // sampled during a stagger can land on an entirely different card.
    // Compare two layout samples even when animations have been disabled.
    let lastTarget;
    function settled(selector) {
        const el = query(selector);
        const hit = centre(selector);
        const prior = lastTarget;
        lastTarget = null;
        if (!hit || document.fonts?.status === 'loading') return null;
        for (let node = el; node; node = node.parentElement) {
            const style = getComputedStyle(node);
            if (style.visibility !== 'visible' || Number(style.opacity) < .99) return null;
            if (node.getAnimations().some(a => (a.pending || a.playState === 'running') &&
                Number.isFinite(a.effect?.getComputedTiming().endTime))) return null;
            if (node.classList.contains('screen')) break;
        }
        const { x, y, width, height } = el.getBoundingClientRect();
        const rect = [x,y,width,height];
        lastTarget = { el, rect };
        if (prior?.el !== el || rect.some((n, i) => Math.abs(n - prior.rect[i]) > .5)) return null;
        return hit;
    }
    const check = (test, message) => { if (!test) throw Error(message); };
    function checkWidth(selector) {
        const box = query(selector)?.getBoundingClientRect();
        if (!box?.width) return;
        check(box.left >= -1 && box.right <= innerWidth + 1,
            selector + ' outside screen ' + [box.left, box.right, innerWidth].join('/'));
    }
    function drag(g, die, target, step) {
        const from = centre('#dice-container .die[data-die-id="' + die.id + '"]');
        const box = g.canvas.getBoundingClientRect();
        if (!from || !target) return { step: 'waiting-' + step };
        return { step, from, to: point(box.left + box.width * target.x / 1080, box.top + box.height * target.y / 1920) };
    }

    // Disposable profile only. Jump to the sector boss, start the actual
    // encounter and set up a single finishing blow. The test runner must drag
    // the normal attack die. Never call victory, XP or reward code here.
    async function fixture(g) {
        const boss = g.map.nodes.find(node => node.type === 'boss');
        check(boss && g.map.currentIdx === 'start' && g.sector === 1, 'Missing initial boss node');
        check(!g.pendingReward && !g.sparks && !g.player.relics.length, 'Expected a clean profile');
        g.map.currentIdx = boss.id;
        boss.status = 'available';
        g._opening = null;
        await g.startCombat('boss');
        await window.__MVM_IOS_STORAGE__.flush();
        check(g.enemy?.isBoss && g.enemy.name === 'THE PANOPTICON' && g.enemy.currentHp === g.enemy.maxHp,
            'Expected a full-health Sector 1 boss');
        check(g._campaignCheckpoint?.enemyName === g.enemy.name && !g.pendingReward, 'Boss checkpoint missing');
        // Phase 1 and 2 cannot take a lethal hit. Start in the finishing
        // state directly, without firing the random Blind Protocol intro.
        g.enemy.phase = 3;
        g.enemy.currentHp = 1;
    }

    let seeded = false, testedWrongDrop = false, finishingDie;
    let Breakout, STATE;
    async function next() {
        const g = window.Game;
        if (!g?.ctx) return { step: 'boot' };
        if (!STATE) {
            ({ STATE } = await import(new URL('src/constants.js', location.href).href));
            ({ Breakout } = await import(new URL('src/services/breakout.js', location.href).href));
        }
        const screen = g.currentState;
        checkWidth('#game-container');
        if (query('#intro-overlay')) {
            if (goal === 'claim' || goal === 'restored' || goal === 'reopened') return { step: 'resuming' };
            checkWidth('#btn-intro-sound');
            check(query('#btn-intro-continue')?.textContent === 'Learn to play', 'Unexpected entry point');
            check(!g._readSaveRaw() && !g.sparks, 'Expected an empty profile');
            return tap('learn', '#btn-intro-continue');
        }
        check(!g._saveProblem && !query('#ios-save-recovery'), 'Unexpected save error');
        check(!g.qte?.active, 'Unexpected timing prompt');
        if (screen === STATE.CHAR_SELECT) {
            if (query('#btn-view-operator')?.dataset.classId !== requested) {
                return tap('pick', '.char-card[data-class-id="' + requested + '"]');
            }
            return tap('confirm', '#btn-view-operator');
        }
        if (screen === STATE.MAP) {
            check(g.player?.classId === requested, 'Wrong class on map');
            check(goal !== 'reopened', 'An unclaimed offer returned to the map');
            if (goal === 'fixture') {
                if (!seeded) { seeded = true; await fixture(g); }
                return { step: 'seeding' };
            }
            if (goal === 'claim' || goal === 'restored') {
                if (g.sector !== 2 || g.pendingReward) return { step: 'waiting-map' };
                await window.__MVM_IOS_STORAGE__.flush();
                check(g.map.nodes.some(n => n.status === 'available'), 'No reachable node after update');
                const xp = JSON.parse(localStorage.getItem('mvm_class_progress_v1')).xp[requested];
                check(xp === 200, 'Boss XP changed after claim');
                return { step: 'complete', xp };
            }
            if (centre('#route-confirm-confirm')) return tap('confirm-route', '#route-confirm-confirm');
            const from = settled('.map-node-abs.available[data-type="combat"]');
            return from ? { step: 'map', from } : { step: 'waiting-map' };
        }
        if (screen === STATE.REWARD) {
            const card = '#screen-reward .reward-card';
            if (!settled(card)) return { step: 'waiting-reward' };
            const xp = goal === 'opening' || goal === 'reopened' ? 100 : 200;
            const offer = g.pendingReward;
            check(offer?.status === 'offered' && offer.payoutState === 'settled', 'Payout missing');
            check(offer.options.length && offer.encounterType === (xp === 100 ? 'combat' : 'boss'), 'Wrong offer');
            if (xp === 200) {
                check(offer.killName === 'THE PANOPTICON' && offer.loot?.files === 1 && offer.loot.frags > 0,
                    'Missing Sector 1 boss loot');
                if (goal === 'fixture') check(finishingDie?.used, 'Boss fell without using the finishing die');
            }
            check(g.player.classId === requested && g._lastClassAward?.after === xp, 'XP receipt mismatch');
            check(query('.xp-caption b')?.textContent.includes(xp + ' XP'), 'XP label missing');
            await window.__MVM_IOS_STORAGE__.flush();
            const { values } = await window.Capacitor.Plugins.SaveBridge.load();
            const key = 'mvm-edition:progression:';
            const profile = JSON.parse(values[key + 'mvm_class_progress_v1']);
            const saved = JSON.parse(values[key + g._saveKey()]);
            check(saved.pendingReward.id === offer.id &&
                JSON.stringify(saved.pendingReward.options) === JSON.stringify(offer.options) &&
                profile.xp[requested] === xp && profile.wins.length === 1,
                'Native save does not match the reward');
            if (xp === 200) {
                check(offer.loot.sparks > 0 && Number(values[key + 'mvm_sparks']) === offer.loot.sparks
                    && saved.pendingReward.loot.sparks === offer.loot.sparks, 'Boss wallet disagrees with reward');
            }
            // Confirm the point again after the asynchronous disk read.
            const from = settled(card);
            if (!from) return { step: 'waiting-reward' };
            if (goal === 'claim') return { step: 'claim', from };
            return { step: 'reward', xp, choices: offer.options.length, offer: [offer.id, ...offer.options] };
        }
        if (g.inputLocked || g._combatActionDepth || g._endTurnRunning || g._winCombatRunning ||
            g.paused || !g.enemy?.currentHp) return { step: 'animation' };
        const nextDie = slot => g.dicePool.find(die => !die.used && g._dieSlot(die.type) === slot);
        if (screen === STATE.BREAKOUT) {
            const room = Breakout._room;
            const wait = room?.sequence[Breakout._beatIdx]?.wait;
            if (!wait || !query('#first-launch-coach')) return { step: 'waiting-tutorial' };
            check(!centre('#btn-settings'), 'Unexpected tutorial Settings button');
            if (wait === 'enemy_turn') return tap('tutorial-end-turn', '#btn-end-turn');
            const defend = wait === 'die_used:defend';
            const die = nextDie(defend ? 'defend' : 'attack');
            if (!die) return { step: 'waiting-die' };
            if (room.id === 'first-attack') {
                if (!testedWrongDrop) {
                    if (!query('.first-launch-feedback')) return drag(g, die, g.player, 'wrong-target');
                    check(!die.used && g.enemy.currentHp === 5, 'Bad drop caused damage');
                    testedWrongDrop = true;
                }
                return drag(g, die, g.enemy, 'retry-lock');
            }
            return drag(g, die, defend ? g.player : g.enemy, defend ? 'defend' : 'drone');
        }
        if (screen === STATE.COMBAT && g.turnCount && g.dicePool.length) {
            if (goal === 'fixture') {
                check(seeded && g.turnCount === 1 && g.enemy?.name === 'THE PANOPTICON' && g.enemy.phase === 3 &&
                    g.enemy.currentHp === 1 && !g.enemy.shield, 'Unexpected boss turn');
                finishingDie = nextDie('attack');
                check(finishingDie, 'Fresh Tactician has no opening attack');
                return drag(g, finishingDie, g.enemy, 'boss-attack');
            }
            checkWidth('#btn-end-turn');
            checkWidth('#btn-reroll');
            check(g.enemy.name === 'Sentry Drone', 'Wrong opening encounter');
            const attack = nextDie('attack'), defend = nextDie('defend');
            if (attack) return drag(g, attack, g.enemy, 'attack');
            // The lessons already exercise DEFEND. Keep the opening a normal
            // fight and skip surplus shield gestures when the player is safe.
            const incoming = (g.enemy.nextIntents || []).filter(i => i.type === 'attack')
                .reduce((n, i) => n + (i.effectiveVal ?? i.val ?? 0) * (i.hits || 1), 0);
            if (defend && incoming > (g.player.shield || 0) && g.player.currentHp <= incoming + 9) {
                return drag(g, defend, g.player, 'shield');
            }
            return tap('end-turn', '#btn-end-turn');
        }
        return { step: 'waiting-' + screen };
    }
    async function sample() {
        try {
            if (fault) throw Error(fault);
            const action = await next();
            post({ ...action, turn: window.Game?.turnCount || 0, hp: window.Game?.enemy?.currentHp || 0 });
            setTimeout(sample, 160);
        } catch (err) { post({ step: 'error', reason: String(err) }); }
    }
    document.addEventListener('DOMContentLoaded', sample, { once: true });
})();
