import { describe, it, expect, vi } from 'vitest';
import { createFramePacing, bindForeground } from '../services/frame-pacing.js';
import { PerfTrace } from '../services/perf-trace.js';
import { Game } from '../game.js';

describe('iPhone frame pacing', () => {
    it('keeps the original title glow on the idle clock and resumes it on wake', () => {
        const title = document.createElement('h2');
        const screen = document.createElement('section');
        screen.id = 'screen-reward';
        screen.className = 'active';
        title.className = 'neon-text-gold';
        const glow = { animationName:'rewardSectorClearedPulse', currentTime:400, playState:'running',
            pause() { this.playState = 'paused'; }, play() { this.playState = 'running'; } };
        const entry = {...glow, animationName:'awardEnter'};
        title.getAnimations = () => [glow, entry];
        screen.appendChild(title);
        document.body.prepend(screen);
        try {
            const pacing = createFramePacing({}, { resetWindow:vi.fn() }, () => 0);
            pacing.configure('adaptive');
            pacing.interval(1500);
            expect(glow.playState).toBe('paused');
            expect(entry.playState).toBe('running');
            pacing.paintTitles(1533);
            expect(glow.currentTime).toBe(433);
            pacing.wake(1540);
            expect(glow.playState).toBe('running');
            pacing.paintTitles(1600);
            expect(glow.currentTime).toBe(433);
        } finally { screen.remove(); }
    });
    it('starts at 60, waits for quiet, and acknowledges a tap before its click', () => {
        let clock = 0;
        const game = {}, trace = { resetWindow: vi.fn() };
        const pacing = createFramePacing(game, trace, () => clock);
        expect(pacing.interval(5000)).toBe(1000 / 60);
        pacing.configure('adaptive');
        expect(pacing.interval(1499)).toBe(1000 / 60);
        expect(pacing.interval(1500)).toBe(1000 / 30);
        const events = new EventTarget();
        const unlisten = pacing.listen(events);
        clock = 1510;
        events.dispatchEvent(new Event('pointerdown'));
        expect(pacing.idle).toBe(false);
        expect(pacing.interval(5000)).toBe(1000 / 60);
        clock = 5100;
        events.dispatchEvent(new Event('pointercancel'));
        expect(pacing.interval(6599)).toBe(1000 / 60);
        expect(pacing.interval(6600)).toBe(1000 / 30);
        for (const type of ['keydown', 'scroll', 'click', 'wheel']) {
            clock += 2000;
            events.dispatchEvent(new Event(type));
            expect(pacing.interval(clock)).toBe(1000 / 60);
            expect(pacing.interval(clock + 1500)).toBe(1000 / 30);
        }
        pacing.resume();
        expect(pacing.idle).toBe(false);
        unlisten();
    });
    it.each(['_combatActionDepth','_endTurnRunning','_winCombatRunning','_turnStartOwner','_shopMaze',
        '_timedInteraction','inputLocked','effects','_combatPresentations'])('keeps full rate through %s', field => {
        const game = { _inCombatScreen: true };
        const pacing = createFramePacing(game, { resetWindow: vi.fn() }, () => 0);
        pacing.configure('adaptive');
        expect(pacing.interval(2000)).toBe(1000 / 30);
        game[field] = field === 'effects' ? [{}] : field === '_combatPresentations' ? new Set([{}]) : 1;
        expect(pacing.interval(2010)).toBe(1000 / 60);
        expect(pacing.interval(5010)).toBe(1000 / 60);
        game[field] = null;
        expect(pacing.interval(6509)).toBe(1000 / 60);
        expect(pacing.interval(6510)).toBe(1000 / 30);
    });
    it('keeps raw long gaps in the local report but excludes the background interval', () => {
        const now = vi.spyOn(performance, 'now');
        try {
            PerfTrace.resetWindow();
            PerfTrace.startSample();
            for (const ms of [0, 16, 32, 700]) {
                now.mockReturnValue(ms);
                PerfTrace.beginFrame();
                PerfTrace.endFrame();
            }
            PerfTrace.resetWindow(true);
            for (const ms of [5000, 5033, 5066]) {
                now.mockReturnValue(ms);
                PerfTrace.beginFrame();
                PerfTrace.endFrame();
            }
            expect(PerfTrace.sampleStats()).toMatchObject({
                active: { frames:3, stalls:1, max:668 }, idle: { frames:2, stalls:0, max:33 }
            });
        } finally { now.mockRestore(); PerfTrace.sample = null; PerfTrace.resetWindow(); }
    });
    it('coalesces foreground events from the OS and WebKit in both orders', () => {
        const doc = new EventTarget(), notify = vi.fn();
        let native;
        bindForeground(doc, {addListener: (event, fn) => { expect(event).toBe('appStateChange'); native = fn; }}, notify);
        const web = hidden => { doc.hidden = hidden; doc.dispatchEvent(new Event('visibilitychange')); };
        web(true); native({isActive:false}); web(false);
        expect(notify.mock.calls).toEqual([[true]]);
        native({isActive:true}); native({isActive:false}); web(true); native({isActive:true}); web(false);
        expect(notify.mock.calls).toEqual([[true],[false],[true],[false]]);
    });
    it('rejects late save confirmations for other battles, players and screens', () => {
        let finish;
        const next = vi.fn();
        window.__MVM_IOS_STORAGE__ = { defer: fn => { finish = fn; return true; } };
        const game = { currentState: 1, _combatGen: 1, player:{}, enemy:{}, _screenTransitionGen:1 };
        try {
            for (const key of Object.keys(game)) {
                expect(Game._afterIOSWrite.call(game, next)).toBe(true);
                game[key] = {};
                finish();
            }
            expect(next).not.toHaveBeenCalled();
            Game._afterIOSWrite.call(game, next);
            finish();
            expect(next).toHaveBeenCalledOnce();
        } finally { delete window.__MVM_IOS_STORAGE__; }
    });
});
