// An iPhone display policy, independent of canvas resolution and particle quality.
// Only the packaged edition opts in. Web and Android retain their existing caps.
export function createFramePacing(game, trace, now = () => performance.now()) {
    const pointers = new Set();
    let activeUntil = now() + 1500;
    let adaptive = false;
    let idle = false;
    let titles = [];

    // These two CSS loops change text layout on every display refresh.
    // While idle, sample their original keyframes on admitted game frames
    // only. Keep their easing, duration and glow unchanged across wakes.
    function releaseTitles() {
        for (const { animation } of titles) {
            if (animation.playState === 'paused') animation.play();
        }
        titles = [];
    }

    function setIdle(value, t, reset = false) {
        if (idle === value && !reset) return;
        releaseTitles();
        idle = value;
        if (idle && typeof document !== 'undefined') {
            const title = document.querySelector('#screen-start.active h1.title, #screen-reward.active h2.neon-text-gold');
            for (const animation of title?.getAnimations?.() || []) {
                if (animation.playState !== 'running' || typeof animation.currentTime !== 'number' ||
                    !['menu-title-glow', 'rewardSectorClearedPulse'].includes(animation.animationName)) continue;
                titles.push({ animation, start: t - animation.currentTime });
                animation.pause();
            }
        }
        trace.resetWindow(idle);
        game._qualityCheckFrame = game._fpsWrite = game._fpsCount = 0;
        // Admit the first paint on wake, even on a 120 Hz display.
        game._lastRenderTime = t - (idle ? 0 : 1000 / 60);
    }

    function wake(t = now()) {
        activeUntil = t + 1500;
        setIdle(false, t);
    }

    return {
        get adaptive() { return adaptive; },
        get idle() { return idle; },
        paintTitles(t) {
            for (const { animation, start } of titles) {
                if (animation.playState === 'paused') animation.currentTime = Math.max(0, t - start);
            }
        },
        wake,
        configure(mode) {
            adaptive = mode === 'adaptive';
            this.resume();
        },
        resume() {
            pointers.clear();
            const t = now();
            activeUntil = t + 1500;
            setIdle(false, t, true);
        },
        interval(t) {
            if (adaptive) {
                if (pointers.size || game.dragState?.active || game._endTurnRunning ||
                    game._turnStartOwner || game._combatActionDepth || game._combatPresentations?.size ||
                    game._winCombatRunning || game._shopMaze || game._timedInteraction ||
                    (game._inCombatScreen && (game.inputLocked || game.effects?.length ||
                        game.hitStopUntil > t || game.slowMoTimer > 0))) wake(t);
                else if (t >= activeUntil) setIdle(true, t);
            }
            return 1000 / (idle ? 30 : 60);
        },
        listen(target) {
            const options = { capture: true, passive: true };
            const handle = event => {
                if (event.type === 'pointerdown') pointers.add(event.pointerId);
                if (event.type === 'pointerup' || event.type === 'pointercancel') pointers.delete(event.pointerId);
                if (event.type === 'blur' && event.target === target) pointers.clear();
                wake();
            };
            const events = ['pointerdown', 'pointerup', 'pointercancel', 'keydown', 'click', 'wheel', 'scroll', 'blur'];
            for (const name of events) target.addEventListener(name, handle, options);
            return () => {
                for (const name of events) target.removeEventListener(name, handle, options);
                pointers.clear();
            };
        }
    };
}

// Both WebKit and Capacitor report one interruption. Wait until both have
// returned to foreground before reactivating sound or allowing a resume.
export function bindForeground(doc, app, change) {
    let inactive = false, hidden = false;
    const sync = () => {
        const next = !!doc.hidden || inactive;
        if (next === hidden) return;
        hidden = next;
        change(hidden);
    };
    doc.addEventListener('visibilitychange', sync);
    if (app) {
        const listener = app.addListener('appStateChange', state => {
            inactive = !state.isActive;
            sync();
        });
        Promise.resolve(listener).catch(() => { inactive = false; sync(); });
    }
    sync();
}
