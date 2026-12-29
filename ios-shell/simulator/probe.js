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

    // This separate, disposable profile tests update recovery without claiming
    // to have cleared a boss through play. Use the real generator and writer.
    async function fixture(g) {
        const { Progress } = await import(new URL('src/services/class-progress.js', location.href).href);
        const boss = g.map.nodes.find(node => node.type === 'boss');
        check(boss && g.map.currentIdx === 'start', 'Missing initial boss node');
        g.map.currentIdx = boss.id;
        g._opening = null;
        g.bossDefeated = true;
        g._lastClassAward = Progress.plan(g, 'boss');
        g._rewardContext = { encounterType: 'boss', killName: 'THE COMPILER' };
        g.generateRewards({ prepareOnly: true });
        check(g.saveGame() !== false, 'Boss fixture write failed');
        await window.__MVM_IOS_STORAGE__.flush();
        g.showCombatWin();
    }

    let seeded = false, testedWrongDrop = false;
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
            return tap('map', '.map-node-abs.available[data-type="combat"]');
        }
        if (screen === STATE.REWARD) {
            if (!centre('#screen-reward .reward-card')) return { step: 'waiting-reward' };
            const xp = goal === 'opening' || goal === 'reopened' ? 100 : 200;
            const offer = g.pendingReward;
            check(offer?.status === 'offered' && offer.payoutState === 'settled', 'Payout missing');
            check(offer.options.length && offer.encounterType === (xp === 100 ? 'combat' : 'boss'), 'Wrong offer');
            check(g.player.classId === requested && g._lastClassAward?.after === xp, 'XP receipt mismatch');
            check(query('.xp-caption b')?.textContent.includes(xp + ' XP'), 'XP label missing');
            await window.__MVM_IOS_STORAGE__.flush();
            const { values } = await window.Capacitor.Plugins.SaveBridge.load();
            const key = 'mvm-edition:progression:';
            const profile = JSON.parse(values[key + 'mvm_class_progress_v1']);
            const saved = JSON.parse(values[key + g._saveKey()]);
            check(saved.pendingReward.id === offer.id && profile.xp[requested] === xp && profile.wins.length === 1,
                'Native save does not match the reward');
            if (goal === 'claim') return tap('claim', '#screen-reward .reward-card');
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
            checkWidth('#btn-end-turn');
            checkWidth('#btn-reroll');
            check(g.enemy.name === 'Sentry Drone', 'Wrong opening encounter');
            const attack = nextDie('attack'), defend = nextDie('defend');
            if (attack) return drag(g, attack, g.enemy, 'attack');
            if (defend) return drag(g, defend, g.player, 'shield');
            return tap('end-turn', '#btn-end-turn');
        }
        return { step: 'waiting-' + screen };
    }
    async function sample() {
        try {
            if (fault) throw Error(fault);
            post(await next());
            setTimeout(sample, 160);
        } catch (err) { post({ step: 'error', reason: String(err) }); }
    }
    document.addEventListener('DOMContentLoaded', sample, { once: true });
})();
