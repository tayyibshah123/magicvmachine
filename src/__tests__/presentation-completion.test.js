import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { Enemy } from '../entities/enemy.js';
import { Minion } from '../entities/minion.js';
import { STATE } from '../constants.js';
import { Hints } from '../services/hints.js';
import { Perf } from '../services/perf.js';
import { ClassAbility } from '../ui/class-ability.js';
import { ParticleSys } from '../effects/particles.js';
import { setupCombatFixture, teardownCombatFixture, stubClassEvents, stubCombatUI,
    stubTerminalServices } from './helpers/combat-fixture.js';
import { renderFor, renderFrames } from './helpers/combat-renderer.js';
import { trackBrowserListeners } from './helpers/browser-events.js';

beforeEach(() => {
    setupCombatFixture({ classId: 'tactician',
        enemyTemplate: { name: 'Presentation target', hp: 100, dmg: 10 },
        game: { turnCount: 1 }, profiles: ['cosmetics', 'renderer', 'terminal-observers'] });
    vi.spyOn(Hints, 'trigger').mockImplementation(() => {});
    Perf.tier = 'low';
});

it('staggered labels stop with presentation time, clear between encounters and never delay a hit', () => {
    for (const key of ['createFloatingText', 'clear', '_acquire']) ParticleSys[key].mockRestore();
    const visible = () => ParticleSys.pool.filter(p => p.active && p.text).map(p => p.text);
    ParticleSys.clear();
    try {
        ParticleSys.createFloatingText(540, 440, 'AEGIS +20 SHIELD', '#fff');
        ParticleSys.createFloatingText(820, 450, 'CAPACITOR', '#fff');
        ParticleSys.createFloatingText(820, 450, '-15', '#fff', { immediate: true });
        expect(visible()).toEqual(['AEGIS +20 SHIELD', '-15']);
        ParticleSys.update(0);
        expect(visible()).not.toContain('CAPACITOR');
        for (let frame = 0; frame < 28; frame++) ParticleSys.update(1 / 60);
        expect(visible()).toContain('CAPACITOR');
        ParticleSys.createFloatingText(540, 450, 'BOLSTER', '#fff');
        ParticleSys.clear();
        for (let frame = 0; frame < 60; frame++) ParticleSys.update(1 / 60);
        expect(visible()).toEqual([]);
    } finally {
        ParticleSys.clear();
    }
});

it('clears idle label bounds and wakes the particle pool for a delayed status', () => {
    for (const key of ['createFloatingText', 'clear', '_acquire']) ParticleSys[key].mockRestore();
    ParticleSys.clear();
    try {
        ParticleSys.createFloatingText(540, 440, 'AEGIS +20 SHIELD', '#fff');
        ParticleSys.createFloatingText(820, 450, 'CAPACITOR', '#fff');
        for (const particle of ParticleSys.particles) ParticleSys._release(particle);
        expect(ParticleSys.activeCount).toBe(0);
        ParticleSys.reserveLabelSpace(540, 440, 80, 24);
        ParticleSys.draw(null);
        expect(ParticleSys._boxCount).toBe(0);
        for (let frame = 0; frame < 28; frame++) ParticleSys.update(1 / 60);
        expect(ParticleSys.particles.map(p => p.text)).toEqual(['CAPACITOR']);
    } finally {
        ParticleSys.clear();
    }
});

it.each([1, .91])('keeps impact particles on the same arc across frame rates with drag %s', drag => {
    for (const key of ['clear', '_acquire']) ParticleSys[key].mockRestore();
    const fly = intervals => {
        ParticleSys.clear();
        const p = Object.assign(ParticleSys._acquire(), { x: 4, y: 2, vx: 5, vy: -4,
            life: 1, maxLife: 1, spin: 0, gravity: .25, drag });
        for (const dt of intervals) ParticleSys.update(dt);
        return [p.x, p.y, p.vx, p.vy];
    };
    try {
        expect(fly([0])).toEqual([4, 2, 5, -4]);
        const first = fly([1 / 60]);
        expect(first[0]).toBeCloseTo(4 + 5 * drag);
        expect(first[1]).toBeCloseTo(2 - 3.75 * drag);
        const reference = fly(Array(12).fill(1 / 60));
        for (const frames of [Array(6).fill(1 / 30), [.07, .003, .027, .1]]) {
            fly(frames).forEach((value, index) => expect(value).toBeCloseTo(reference[index], 6));
        }
    } finally {
        ParticleSys.clear();
    }
});

it.each([15, 30, 60, 120])('keeps overlapping labels off health and each other at %i fps', fps => {
    for (const key of ['createFloatingText', 'clear', '_acquire']) ParticleSys[key].mockRestore();
    ParticleSys.clear();
    try {
        const labels = [];
        Game.ctx.measureText = () => ({ width: 240 });
        Game.ctx.fillText = (text, x, y) => labels.push({text, x, y});
        ParticleSys.createFloatingText(540, 490, 'BLOCKED', '#fff');
        ParticleSys.createFloatingText(540, 450, 'VOLLEY', '#fff');
        ParticleSys.createFloatingText(540, 490, '-15', '#fff', { immediate: true });
        for (let frame = 0; frame < fps; frame++) {
            labels.length = 0;
            ParticleSys.update(1 / fps);
            ParticleSys.reserveLabelSpace(540, 395, 190, 42);
            ParticleSys.draw(Game.ctx);
            expect(labels).toHaveLength((frame + 1) / fps >= 0.42 ? 3 : 2);
            const rows = labels.map(l => l.y).sort((a,b) => a-b);
            expect(rows[0]).toBeGreaterThan(467);
            for (let i = 1; i < rows.length; i++) expect(rows[i] - rows[i-1]).toBeGreaterThan(62);
        }
    } finally {
        ParticleSys.clear();
    }
});

afterEach(teardownCombatFixture);

describe('frame pacing', () => {
    beforeEach(() => {
        vi.stubGlobal('requestAnimationFrame', vi.fn());
        Object.assign(Game, { currentState: STATE.MENU, paused: false, lastTime: 0,
            _lastRenderTime: 0, _statusFrameId: 0, _targetFrameInterval: 1000 / 30 });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('paints the Sanctuary on entry and in View World, and refreshes changed trophies without polling', () => {
        const stop = trackBrowserListeners();
        const screen = document.createElement('section');
        screen.id = 'screen-meta';
        screen.className = 'screen hidden';
        screen.innerHTML = '<span id="fragment-count"></span><div id="upgrade-list"></div>';
        document.body.append(screen);
        const render = vi.spyOn(Game, 'renderMeta').mockImplementation(() => {});
        const wall = vi.spyOn(Game, '_readTrophyWall');
        const scene = vi.spyOn(Game, 'drawSanctuary');
        const error = vi.spyOn(console, 'error');
        try {
            Game.bindTabVisibility();
            Game.changeState(STATE.META);
            Game.loop(34);
            expect(scene).toHaveBeenCalledOnce();
            screen.classList.add('active');
            Game.loop(67);
            expect(scene).toHaveBeenCalledOnce();
            screen.classList.add('viewing-mode');
            Game.loop(100);
            Game.loop(134);
            expect(scene).toHaveBeenCalledTimes(3);
            expect(wall).toHaveBeenCalledOnce();
            localStorage.setItem('mvm_trophy_s3', 'data:image/jpeg;base64,AQ==');
            window.dispatchEvent(new StorageEvent('storage', { key: 'mvm_trophy_s3' }));
            Game.loop(167);
            expect(wall).toHaveBeenCalledTimes(2);
            expect(Game._trophySectors).toEqual([3]);
            Game.changeState(STATE.COMBAT_WIN);
            vi.advanceTimersByTime(600);
            expect(render).not.toHaveBeenCalled();
            expect(screen.classList.contains('hidden')).toBe(true);
            expect(document.getElementById('screen-combat-win').classList.contains('active')).toBe(true);
            expect(error).not.toHaveBeenCalled();
        } finally {
            stop();
            Game._trophySectors = Game._trophyImgCache = Game._sanctuaryCache = null;
        }
    });

    it.each([30, 60])('keeps %i paints per second with rounded browser timestamps', target => {
        Game._targetFrameInterval = 1000 / target;
        for (const hz of [60, 90, 120, 144]) {
            const start = Game.lastTime;
            const before = Game._statusFrameId;
            for (let i = 1; i <= hz * 4; i++) Game.loop(start + Math.round(i * 10000 / hz) / 10);
            expect(Game._statusFrameId - before, `${hz} Hz`).toBe(target * 4);
        }
    });

    it('advances the clock for early frames and skips missed paints after stalls or pauses', () => {
        for (const now of [33.3, 33.3, 50, 66.7, 216.7, 216.8]) Game.loop(now);
        expect(Game._statusFrameId).toBe(3);
        Game.paused = true;
        Game.loop(10000);
        Game.paused = false;
        Game.loop(10016.7);
        expect(Game._statusFrameId).toBe(3);
        Game.loop(10033.3);
        expect(Game._statusFrameId).toBe(4);
    });
});

describe('rendered combat presentation completion', () => {
    it.each(['micro_laser', 'nature_dart'])('finishes one %s at 10 FPS without skipping its flight', async type => {
        const target = Game.enemy;
        const before = target.currentHp;
        const action = Game._runCombatAction(() => target.takeDamage(5, Game.player),
            current => Game._presentCombatHits(type, { x: 250, y: 1080 }, target, 1, current, { settledDamage: true }));
        await vi.advanceTimersByTimeAsync(0);
        await renderFor(800, 10);
        expect(Game.inputLocked).toBe(true);
        expect(target.currentHp).toBe(before - 5);
        const shot = Game.effects.find(e => e.type === type);
        expect(shot.y).toBeLessThan(1080);
        expect(shot.y).toBeGreaterThan(target.y);
        await renderFor(1000, 10);
        expect(Game.effects.some(e => e.type === type)).toBe(false);
        await action;
        expect(target.currentHp).toBe(before - 5);
    });

    it.each([0.6, 1, 2])('finishes a lethal dart at 30 FPS with pace %s before victory', async pace => {
        Game.combatPaceMult = pace;
        const enemy = Game.enemy;
        const source = { x: 260, y: 1080 };
        const damage = vi.spyOn(enemy, 'takeDamage');
        const action = Game._runCombatAction(() => enemy.takeDamage(200, Game.player),
            current => Game._presentCombatHits('nature_dart', source, enemy, 1, current, { settledDamage: true }));
        await vi.advanceTimersByTimeAsync(0);
        // The old 30 Hz renderer stretched a 980 ms flight to 1.55 s
        // regardless of the selected pace. Inspect the last pre-contact frame.
        const contact = Math.ceil(981 / pace);
        await renderFor(contact - 2);

        expect(enemy.currentHp).toBe(0);
        expect(damage).toHaveBeenCalledTimes(1);
        expect(Game.effects.find(effect => effect.type === 'nature_dart').progress).toBeGreaterThan(0);
        expect(Game.effects.find(effect => effect.type === 'nature_dart').progress).toBeLessThan(1);
        expect(Game.winCombat).not.toHaveBeenCalled();
        expect(Game.inputLocked).toBe(true);
        await renderFrames([2]);
        expect(Game.effects.some(effect => effect.type === 'nature_dart')).toBe(false);
        await renderFor(100);
        await action;

        expect(Game.effects.some(effect => effect.type === 'nature_dart')).toBe(false);
        expect(Game.winCombat).toHaveBeenCalledTimes(1);
        expect(damage).toHaveBeenCalledTimes(1);
    });

    it.each([false, true])('keeps the final shield wall after laser contact with reduced motion %s', async reduced => {
        vi.spyOn(Game, '_isReducedMotion').mockReturnValue(reduced);
        const laser = new Minion(260, 550, 1, false);
        laser.dmg = 10;
        Game.player.shield = 5;
        const wall = vi.spyOn(Game, '_presentShieldWall');
        const action = Game._resolveEnemyMinionStrike(laser, Game.player);
        expect(Game.player.currentHp).toBe(99);
        await renderFor(500, 30);
        expect(wall).not.toHaveBeenCalled();
        for (let i = 0; i < 80 && !wall.mock.calls.length; i++) await renderFor(34, 30);
        expect(wall).toHaveBeenCalledOnce();
        expect(Game.effects.some(effect => effect.type === 'micro_laser')).toBe(false);
        expect(Game.effects.some(effect => effect.type === 'shield_wall')).toBe(true);
        expect(Game.inputLocked).toBe(true);
        await renderFor(500, 30);
        await action;
        expect(Game.effects.some(effect => effect.type === 'shield_wall')).toBe(false);
        expect(Game.inputLocked).toBe(false);
        expect(Game.player.currentHp).toBe(99);
    });

    it('holds a lethal enemy laser until it reaches the player at 30 FPS', async () => {
        const enemy = Game.enemy;
        const player = Game.player;
        player.currentHp = 10;
        const action = Game._runCombatAction(() => player.takeDamage(200, enemy),
            current => Game._presentCombatHits('micro_laser', { x: 260, y: 550 }, player, 1,
                current, { settledDamage: true }));
        await vi.advanceTimersByTimeAsync(0);
        await renderFor(800);

        expect(Game.effects.some(effect => effect.type === 'micro_laser')).toBe(true);
        expect(Game.gameOver).not.toHaveBeenCalled();
        await renderFor(100);
        expect(Game.effects.some(effect => effect.type === 'micro_laser')).toBe(false);
        await renderFor(600);
        await action;

        expect(Game.effects.some(effect => effect.type === 'micro_laser')).toBe(false);
        expect(Game.gameOver).toHaveBeenCalledTimes(1);
    });

    it('renders all three Tesseract strikes and their delayed tails before a lethal outcome', async () => {
        const enemy = Game.enemy;
        const player = Game.player;
        player.currentHp = 10;
        const visual = vi.spyOn(Game, 'triggerVFX');
        const action = Game._runCombatAction(() => player.takeDamage(300, enemy),
            current => Game._presentCombatHits('reality_shift_strike', enemy, player, 3, current));
        await vi.advanceTimersByTimeAsync(0);
        expect(player.currentHp).toBe(0);
        // Final slash starts at 1200 ms and lasts 22/60 seconds.
        await renderFor(1500);

        expect(visual).toHaveBeenCalledTimes(3);
        expect(visual.mock.calls.every(call => call[3] === null)).toBe(true);
        expect(Game.effects.some(effect => effect.type === 'slash')).toBe(true);
        expect(Game.gameOver).not.toHaveBeenCalled();
        await renderFor(100);
        expect(Game.effects.some(effect => effect.type === 'slash')).toBe(false);
        await renderFor(1300);
        await action;

        expect(Game.effects).toHaveLength(0);
        expect(Game.gameOver).toHaveBeenCalledTimes(1);
    });

    it('does not spend a paused interval or discard a partly rendered dart on resume', async () => {
        const enemy = Game.enemy;
        const action = Game._runCombatAction(() => enemy.takeDamage(200, Game.player),
            current => Game._presentCombatHits('nature_dart', Game.player, enemy, 1, current));
        await vi.advanceTimersByTimeAsync(0);
        await renderFor(100, 60);
        const progress = Game.effects[0].progress;
        Game.paused = true;
        await vi.advanceTimersByTimeAsync(60000);
        expect(Game.winCombat).not.toHaveBeenCalled();
        expect(Game.effects[0].progress).toBe(progress);
        Game.paused = false;
        await vi.advanceTimersByTimeAsync(200);
        expect(Game.winCombat).not.toHaveBeenCalled();
        await renderFor(1500, 60);
        await action;

        expect(Game.winCombat).toHaveBeenCalledTimes(1);
        expect(Game.effects.some(effect => effect.type === 'nature_dart')).toBe(false);
    });

    it('freezes delayed child spawns and wall-clock travel while paused', async () => {
        const current = () => Game.currentState === STATE.COMBAT;
        const presentation = Game._presentCombatHits('compiler_smash', Game.enemy, Game.player, 1, current);
        await renderFor(600);
        const smash = Game.effects.find(effect => effect.type === 'compiler_smash');
        expect(smash).toBeDefined();
        const travelBeforePause = performance.now() - smash.startMs;
        Game.paused = true;
        await vi.advanceTimersByTimeAsync(30000);
        Game.paused = false;
        await vi.advanceTimersByTimeAsync(20);

        expect(performance.now() - smash.startMs).toBe(travelBeforePause);
        expect(Game.effects.some(effect => effect.type === 'compiler_crack')).toBe(false);
        await renderFor(2200);
        await presentation;
        expect(Game.effects.some(effect => effect.type === 'compiler_crack')).toBe(false);
    });

    it('keeps a rendered lethal action paused across real visibility events without background timer delivery', async () => {
        let hidden = false;
        vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
        vi.spyOn(Game, 'saveGame').mockImplementation(() => {});
        const presentationVisibilityWasBound = Game._presentationVisibilityBound;
        const cleanup = trackBrowserListeners();
        try {
            Game.bindTabVisibility();
            const enemy = Game.enemy;
            const action = Game._runCombatAction(() => enemy.takeDamage(200, Game.player),
                current => Game._presentCombatHits('compiler_smash', Game.player, enemy, 1, current));
            await renderFor(600);
            const smash = Game.effects.find(effect => effect.type === 'compiler_smash');
            const travel = performance.now() - smash.startMs;
            hidden = true;
            document.dispatchEvent(new Event('visibilitychange'));
            vi.setSystemTime(Date.now() + 60000);
            hidden = false;
            document.dispatchEvent(new Event('visibilitychange'));
            expect(Game.paused).toBe(true);
            expect(Game.winCombat).not.toHaveBeenCalled();
            expect(performance.now() - smash.startMs).toBe(travel);
            document.getElementById('pause-overlay').dispatchEvent(new Event('touchstart', { bubbles: true }));
            expect(Game.paused).toBe(true);
            document.querySelector('#pause-overlay button').click();
            expect(Game.paused).toBe(false);
            await renderFor(2500);
            await action;
            expect(Game.effects).toHaveLength(0);
            expect(Game.winCombat).toHaveBeenCalledTimes(1);
        } finally {
            cleanup();
            Game._audioResumeArmed = false;
            if (!presentationVisibilityWasBound) Game._presentationVisibilityBound = false;
        }
    });

    it('cancels old groups and pending child spawns when the combat generation changes', async () => {
        const gen = Game._combatGen;
        const visual = Game._presentCombatHits('reality_shift_strike', Game.enemy, Game.player, 3,
            () => Game._combatGen === gen);
        await vi.advanceTimersByTimeAsync(100);
        Game._combatGen++;
        Game.effects = [];
        await vi.advanceTimersByTimeAsync(2000);
        await visual;

        expect(Game.effects).toHaveLength(0);
        expect(Game._combatPresentations.size).toBe(0);
    });

    it('finishes every committed strike under dropped and uneven frames before victory', async () => {
        const enemy = Game.enemy;
        const visual = vi.spyOn(Game, 'triggerVFX');
        const action = Game._runCombatAction(() => enemy.takeDamage(200, Game.player),
            current => Game._presentCombatHits('reality_shift_strike', Game.player, enemy, 3, current));
        await vi.advanceTimersByTimeAsync(0);
        await renderFrames(Array.from({ length: 8 }, () => [33, 33, 100, 16]).flat());
        expect(visual).toHaveBeenCalledTimes(3);
        expect(Game.effects.length).toBeGreaterThan(0);
        expect(Game.winCombat).not.toHaveBeenCalled();
        expect(Game.inputLocked).toBe(true);
        await renderFrames(Array.from({ length: 30 }, () => [16, 50, 33, 100]).flat());
        await action;
        expect(Game.effects).toHaveLength(0);
        expect(Game.winCombat).toHaveBeenCalledTimes(1);
    });

    it('keeps nested presentation ownership through a pause and releases the outer action once', async () => {
        const enemy = Game.enemy;
        const action = Game._runCombatAction(() => Game._runCombatAction(
            () => enemy.takeDamage(200, Game.player),
            current => Game._presentCombatHits('compiler_smash', Game.player, enemy, 1, current)));
        await renderFor(600);
        const smash = Game.effects.find(effect => effect.type === 'compiler_smash');
        expect(smash).toBeDefined();
        expect(Game._combatActionDepth).toBe(2);
        const travel = performance.now() - smash.startMs;
        Game.paused = true;
        await vi.advanceTimersByTimeAsync(30000);
        Game.paused = false;
        await vi.advanceTimersByTimeAsync(20);
        expect(performance.now() - smash.startMs).toBe(travel);
        expect(Game.winCombat).not.toHaveBeenCalled();
        expect(Game.inputLocked).toBe(true);
        await renderFor(2500);
        await action;
        expect(Game.effects).toHaveLength(0);
        expect(Game._combatActionDepth).toBe(0);
        expect(Game.winCombat).toHaveBeenCalledTimes(1);
        expect(Game.inputLocked).toBe(false);
    });

    it('does not let an earlier surviving support visual release a later lethal action', async () => {
        stubCombatUI();
        const defence = { id: 1, type: 'TAC_DEFEND', used: false };
        Game.dicePool = [defence];
        Game.useDie(defence, document.createElement('div'), Game.player);
        await vi.advanceTimersByTimeAsync(0);
        expect(Game.inputLocked).toBe(false);
        expect(Game.effects.some(effect => effect.type === 'hex_barrier')).toBe(true);
        const enemy = Game.enemy;
        const damage = vi.spyOn(enemy, 'takeDamage');
        const attack = Game._runCombatAction(() => enemy.takeDamage(200, Game.player),
            current => Game._presentCombatHits('reality_shift_strike', Game.player, enemy, 3, current));
        await renderFor(1500);
        expect(Game.winCombat).not.toHaveBeenCalled();
        expect(Game.effects.some(effect => effect.type === 'hex_barrier')).toBe(false);
        expect(Game.effects.length).toBeGreaterThan(0);
        expect(Game.inputLocked).toBe(true);
        expect(Game.winCombat).not.toHaveBeenCalled();
        expect(damage).toHaveBeenCalledTimes(1);
        await renderFor(1000);
        await attack;
        expect(Game.effects).toHaveLength(0);
        expect(Game.winCombat).toHaveBeenCalledTimes(1);
        expect(damage).toHaveBeenCalledTimes(1);
    });

    it('finishes an earlier real defence barrier before a following lethal attack exits combat', async () => {
        stubCombatUI();
        stubTerminalServices();
        stubClassEvents();
        Game.winCombat.mockRestore();
        Game.enemy.currentHp = 1;
        const defence = { id: 1, type: 'TAC_DEFEND', used: false };
        const attack = { id: 2, type: 'TAC_ATTACK', used: false };
        Game.dicePool = [defence, attack];
        Game.useDie(defence, document.createElement('div'), Game.player);
        await vi.advanceTimersByTimeAsync(0);
        expect(Game.inputLocked).toBe(false);
        Game.useDie(attack, document.createElement('div'), Game.enemy);
        // A real 54-tick barrier remains visible for 900 ms at either cap.
        await renderFor(800);
        expect(Game.enemy.currentHp).toBe(0);
        expect(Game.effects.some(effect => effect.type === 'hex_barrier')).toBe(true);
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(ClassAbility.endCombat).not.toHaveBeenCalled();
        await renderFor(100);
        expect(Game.effects.some(effect => effect.type === 'hex_barrier')).toBe(false);
        expect(ClassAbility.endCombat).not.toHaveBeenCalled();
        await renderFor(1300);
        expect(Game.effects).toHaveLength(0);
        expect(ClassAbility.endCombat).toHaveBeenCalledTimes(1);
    });

    it('releases an action after a bounded active-time fallback if its renderer is broken', async () => {
        const action = Game._runCombatAction(() => {},
            current => Game._presentCombatHits('nature_dart', Game.player, Game.enemy, 1, current));
        await vi.advanceTimersByTimeAsync(10100);
        await action;

        expect(Game.inputLocked).toBe(false);
        expect(Game._combatActionDepth).toBe(0);
        expect(Game._combatPresentations.size).toBe(0);
    });

    it('cancels a terminal wait on an older support group without unlocking its replacement encounter', async () => {
        stubCombatUI();
        const defence = { id: 1, type: 'TAC_DEFEND', used: false };
        Game.dicePool = [defence];
        Game.useDie(defence, document.createElement('div'), Game.player);
        await vi.advanceTimersByTimeAsync(0);
        expect(Game.effects.some(effect => effect.type === 'hex_barrier')).toBe(true);
        const oldEnemy = Game.enemy;
        const action = Game._runCombatAction(() => oldEnemy.takeDamage(200, Game.player), () => {});
        await vi.advanceTimersByTimeAsync(0);
        expect(Game.inputLocked).toBe(true);
        expect(Game.winCombat).not.toHaveBeenCalled();

        Game._combatGen++;
        Game.enemy = new Enemy({ name: 'Replacement', hp: 100, dmg: 5 }, 0);
        Game.effects = [];
        Game._combatActionDepth = 1;
        Game.inputLocked = true;
        await vi.advanceTimersByTimeAsync(40);
        await action;
        expect(Game.enemy.currentHp).toBe(100);
        expect(Game.inputLocked).toBe(true);
        expect(Game._combatActionDepth).toBe(1);
        expect(Game.winCombat).not.toHaveBeenCalled();
        expect(Game._combatPresentations.size).toBe(0);
    });
});

describe('single mobile attack presentations', () => {
    it('launches one settled dart before the victory screen', async () => {
        const minion = new Minion(0, 0, 1, true);
        minion.x = 280;
        minion.y = 1070;
        Game.player.minions = [minion];
        const enemy = Game.enemy;
        enemy.currentHp = 1;

        const action = Game._resolvePlayerMinionStrike(minion, enemy);
        expect(enemy.currentHp).toBe(0);
        expect(Game.effects.filter(effect => effect.type === 'nature_dart')).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(0);
        expect(Game.effects.filter(effect => effect.type === 'nature_dart')).toHaveLength(1);
        expect(enemy.currentHp).toBe(0);
        expect(Game.winCombat).not.toHaveBeenCalled();
        await renderFor(2200);
        await action;
        expect(Game.winCombat).toHaveBeenCalledTimes(1);
    });

    it('launches one Meteor after damage settles', async () => {
        stubCombatUI();
        stubTerminalServices();
        stubClassEvents();
        Game.winCombat.mockRestore();
        const enemy = Game.enemy;
        enemy.currentHp = 1;
        Game.player.mana = 99;
        const die = { id: 0, type: 'METEOR', used: false, selected: false };
        Game.dicePool = [die];
        const spawned = vi.spyOn(Game.effects, 'push');
        const damage = vi.spyOn(enemy, 'takeDamage');
        const flights = () => Game.effects.filter(effect => effect.type === 'orbital_strike');

        Game.useDie(die, document.createElement('div'), enemy);
        expect(die.used).toBe(true);
        expect(flights()).toHaveLength(0);
        expect(damage).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(0);
        const [flight] = flights();
        expect(flights()).toHaveLength(1);
        expect(flight.y).toBeLessThan(flight.targetY);
        expect(enemy.currentHp).toBe(0);
        expect(ClassAbility.endCombat).not.toHaveBeenCalled();
        await renderFor(1500);
        expect(flight.y).toBeGreaterThanOrEqual(flight.targetY);
        expect(flights()).toHaveLength(0);
        expect(spawned.mock.calls.flat().filter(effect => effect.type === 'orbital_strike')).toEqual([flight]);
        expect(damage).toHaveBeenCalledTimes(1);
        expect(ClassAbility.endCombat).toHaveBeenCalledTimes(1);
    });

    it.each([15, 30, 60])('waits for every staggered ally before a lethal result at %i FPS', async fps => {
        const allies = [900, 540, 180].map(x => {
            const ally = new Minion(x, 1050, 1, true);
            ally.dmg = 5;
            return ally;
        });
        Game.player.minions = allies;
        Game.enemy.currentHp = 17;
        const launches = vi.spyOn(Game, 'triggerVFX');
        const damage = vi.spyOn(Game.enemy, 'takeDamage');
        const action = Game._resolveAlliedVolley(allies);
        expect(damage).toHaveBeenCalledTimes(3);
        expect(Game.enemy.currentHp).toBe(0);
        expect(launches).not.toHaveBeenCalled();
        await renderFor(100, fps);
        expect(launches).toHaveBeenCalledTimes(1);
        expect(Game.winCombat).not.toHaveBeenCalled();
        await renderFor(3000, fps);
        await action;
        expect(launches.mock.calls.filter(call => call[0] === 'nature_dart').map(call => call[1])).toEqual(allies);
        expect(Game.effects.filter(effect => effect.type === 'nature_dart')).toHaveLength(0);
        expect(Game.winCombat).toHaveBeenCalledTimes(1);
        expect(damage).toHaveBeenCalledTimes(3);
    });
});
