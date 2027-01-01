import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { Game } from '../game.js';
import { Onboarding } from '../services/onboarding.js';
import { Hints } from '../services/hints.js';
import { Unlocks } from '../services/unlocks.js';
import { Breakout } from '../services/breakout.js';
import { Analytics } from '../services/analytics.js';
import { Perf } from '../services/perf.js';
import { STATE } from '../constants.js';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';

const markup = readFileSync('index.html', 'utf8');

beforeEach(() => {
    setupCombatFixture({ profiles: ['cosmetics', 'ui'] });
    document.documentElement.innerHTML = markup;
    document.getElementById('intro-overlay')?.remove();
    Game.currentState = STATE.MENU;
    Game.tutorialHintsEnabled = true;
    window.Game = Game;
    Object.assign(Hints, { _seen: null, _queue: [], _active: false, _activeId: null,
        _closing: false, _root: null, _dismissTimer: null });
    Object.assign(Unlocks, { _state: null, _pending: [], _announcing: null });
    Object.assign(Breakout, { _active: false, _room: null });
    vi.spyOn(Analytics, 'emit').mockImplementation(() => {});
    vi.stubGlobal('requestAnimationFrame', fn => setTimeout(fn, 0));
});

afterEach(() => {
    if (Breakout._tapHandler) document.removeEventListener('pointerdown', Breakout._tapHandler, true);
    Breakout._tapHandler = null;
    Breakout._active = false;
    if (Hints._visibilityHandler) document.removeEventListener('visibilitychange', Hints._visibilityHandler);
    Hints._visibilityHandler = null;
    delete window.Game;
    vi.unstubAllGlobals();
    teardownCombatFixture();
});

describe('player-controlled graphics quality', () => {
    afterEach(() => {
        Perf.stopMonitor();
        for (const key of ['mvm_perf_override', 'mvm_perf_auto', 'mvm_perf_tier', 'mvm_settings_v1']) localStorage.removeItem(key);
        Perf.detect();
    });

    it('starts on High despite an old automatic estimate and ignores brief or interrupted drops', () => {
        localStorage.setItem('mvm_perf_tier', 'low');
        localStorage.setItem('mvm_settings_v1', JSON.stringify({ perfTier: 'auto' }));
        Perf.detect();
        Perf.startMonitor();
        Game.loadSettings();
        expect(Perf.tier).toBe('high');
        expect(Perf.pinned).toBe(true);
        expect(Perf._monitor).toBeNull();
        expect(document.getElementById('sel-perf-tier').value).toBe('high');
        let now = 0;
        Perf.sampleHighFrame(now);
        const sample = (dt, frames) => {
            for (let i = 0; i < frames; i++) Perf.sampleHighFrame(now += dt);
        };
        sample(25, 240);
        sample(16, 375);
        sample(25, 240);
        sample(5000, 1);
        sample(25, 241);
        expect(Perf.suggestQuality).toBe(false);
        sample(25, 240);
        expect(Perf.suggestQuality).toBe(true);
        expect(Perf.tier).toBe('high');
        expect(localStorage.getItem('mvm_perf_tier')).toBe('low');
    });

    it.each(['high', 'mid', 'low', 'auto'])('keeps an explicit %s choice and never recommends again', choice => {
        localStorage.setItem('mvm_perf_tier', 'mid');
        Perf.detect();
        Game._chooseGraphics(choice);
        Perf.detect();
        Game.loadSettings();
        for (let i = 0; i < 500; i++) Perf.sampleHighFrame(i * 30);
        expect(Perf.suggestQuality).toBe(false);
        expect(Perf.pinned).toBe(choice !== 'auto');
        expect(Perf.tier).toBe(choice === 'auto' ? 'mid' : choice);
        expect(document.getElementById('sel-perf-tier').value).toBe(choice);
    });
});

describe('deliberate optional callsign entry', () => {
    it('does not advance a reader or an active typist after the former timeout', async () => {
        const start = vi.fn();
        Onboarding.run({ onStartTutorial: start });
        document.getElementById('onb-name').value = 'Still typing';
        await vi.advanceTimersByTimeAsync(90000);
        expect(start).not.toHaveBeenCalled();
        expect(Onboarding.isComplete()).toBe(false);
        expect(document.getElementById('onb-name').value).toBe('Still typing');
        document.getElementById('onb-next-1').click();
        expect(start).toHaveBeenCalledTimes(1);
        expect(Onboarding.getName()).toBe('Still typing');
    });

    it('allows a blank callsign and safely displays a saved name as input text', () => {
        localStorage.setItem('mvm_operator_name', '<b>operator</b>');
        Onboarding.run();
        expect(document.querySelector('#onb-name').value).toBe('<b>operator</b>');
        expect(document.querySelector('#onboarding-overlay b')).toBeNull();
        document.getElementById('onb-name').value = '';
        document.getElementById('onb-name').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        expect(Onboarding.getName()).toBe('OPERATOR');
        expect(Onboarding.isComplete()).toBe(true);
    });
});

describe('learning eligibility and queued reading', () => {
    it('keeps rest healing off the next fight and only teaches healing after a real gain', async () => {
        Game.currentState = STATE.MAP;
        Game.player.currentHp = Game.player.maxHp - 5;
        Game.player.heal(5);
        Game.currentState = STATE.COMBAT;
        Hints.resume();
        Game.player.heal(5);
        await vi.advanceTimersByTimeAsync(10);
        expect(document.querySelector('.hint-toast.open')).toBeNull();
        expect(Hints._queue).not.toContain('first_heal');
        Game.player.currentHp -= 2;
        Game.player.heal(3);
        await vi.advanceTimersByTimeAsync(10);
        expect(document.querySelector('.hint-toast.open .hint-toast-title').textContent).toBe('HEAL');
    });

    it('replaces opening Intel with the first incoming hit, without an extra control', async () => {
        Game.currentState = STATE.COMBAT;
        Game.turnCount = 0;
        Game.enemy.name = 'Echo Phantom';
        Game.enemy.nextIntents = [{ type: 'attack', val: 4, target: Game.player }];
        Game._showCombatBriefing(Game.enemy);
        Game._updateBossCombatStatus();
        await vi.advanceTimersByTimeAsync(10);
        expect(document.querySelector('#combat-briefing.active .intel-crawl-line').textContent)
            .toBe(Game._getIntelLine(Game.enemy));
        expect(document.querySelector('#btn-inspect-enemy-move, #enemy-move-dialog')).toBeNull();
        Game.turnCount = 1;
        Game._updateBossCombatStatus();
        expect(document.getElementById('combat-briefing')).toBeNull();
        const preview = document.getElementById('intent-preview');
        expect(preview.querySelector('.intent-hit[data-target="player"]').textContent).toBe('2');
        expect(preview.getAttribute('aria-label')).toContain('2');
    });

    it('drops retired timing hints from old saves and keeps relevant hints', () => {
        localStorage.setItem('mvm_hints_pending_v1', '["first_qte","first_chain","first_crit"]');
        Hints.init();
        expect(Hints._queue).toEqual(['first_crit']);
    });

    it('leaves suppressed and disabled hints eligible for the next relevant action', () => {
        Game.currentState = STATE.COMBAT;
        document.body.classList.add('breakout-active');
        Hints.trigger('first_shield');
        expect(Hints._seen.has('first_shield')).toBe(false);
        expect(document.querySelector('.hint-toast')).toBeNull();
        document.body.classList.remove('breakout-active');
        Game.tutorialHintsEnabled = false;
        Hints.trigger('first_shield');
        expect(Hints._seen.has('first_shield')).toBe(false);
        Game.tutorialHintsEnabled = true;
        Hints.trigger('first_shield');
        expect(document.querySelector('.hint-toast-body').textContent).toContain('Absorbs damage');
        document.querySelector('.hint-toast-dismiss').click();
        expect(Hints._seen.has('first_shield')).toBe(true);
    });

    it('persists an unread active hint and later queued hints across a cold service import', async () => {
        Game.currentState = STATE.SHOP;
        Hints.trigger('first_shop');
        Hints.trigger('first_sparks');
        expect(JSON.parse(localStorage.getItem('mvm_hints_pending_v1'))).toEqual(['first_shop', 'first_sparks']);
        expect(JSON.parse(localStorage.getItem('mvm_hints_seen') || '[]')).toEqual([]);
        vi.clearAllTimers();
        document.removeEventListener('visibilitychange', Hints._visibilityHandler);
        document.querySelector('.hint-toast').remove();
        vi.resetModules();
        const { Hints: reloaded } = await import('../services/hints.js');
        reloaded.init();
        reloaded.resume();
        expect(document.querySelector('.hint-toast-title').textContent).toBe('SHOP');
        document.querySelector('.hint-toast-dismiss').click();
        await vi.advanceTimersByTimeAsync(180);
        expect(document.querySelector('.hint-toast-title').textContent).toContain('SPARKS');
        expect(JSON.parse(localStorage.getItem('mvm_hints_seen'))).toEqual(['first_shop']);
        document.removeEventListener('visibilitychange', reloaded._visibilityHandler);
    });

    it.each([true, false])('clears the Sparks tip on entering combat, including during dismissal (%s)', async dismissed => {
        Game.currentState = STATE.MAP;
        Hints.trigger('first_sparks');
        await vi.advanceTimersByTimeAsync(10);
        expect(document.querySelector('.hint-toast.open .hint-toast-title').textContent).toContain('SPARKS');
        if (dismissed) document.querySelector('.hint-toast-dismiss').click();
        Game.currentState = STATE.COMBAT;
        Hints.resume();
        expect(document.querySelector('.hint-toast:not(.hidden)')).toBeNull();
        Hints.trigger('learn_keep');
        await vi.advanceTimersByTimeAsync(200);
        expect(document.querySelector('.hint-toast.open .hint-toast-title').textContent).toBe('Keep a die');
    });

    it('defers newly earned Sparks until the map without blocking an active combat lesson', async () => {
        Game.currentState = STATE.COMBAT;
        Hints.trigger('first_sparks');
        Hints.trigger('first_shield');
        expect(Hints._activeId).toBe('first_shield');
        Game.currentState = STATE.REWARD;
        Hints.resume();
        await vi.advanceTimersByTimeAsync(200);
        expect(Hints._activeId).toBeNull();
        Game.currentState = STATE.MAP;
        Hints.resume();
        expect(Hints._activeId).toBe('first_sparks');
    });

    it('drops a deferred event hint before combat and lets it return at the next event', async () => {
        const event = document.querySelector('#screen-event');
        Game.currentState = STATE.EVENT;
        event.dataset.eventRisk = 'ambush';
        event.classList.remove('hidden');
        Hints.trigger('first_event');
        expect(Hints._queue).toEqual(['first_event']);
        event.classList.add('hidden');
        Game.currentState = STATE.COMBAT;
        Hints.resume();
        expect(JSON.parse(localStorage.getItem('mvm_hints_pending_v1'))).toEqual([]);
        expect(Hints._seen.has('first_event')).toBe(false);
        expect(document.querySelector('.hint-toast')).toBeNull();
        delete event.dataset.eventRisk;
        event.classList.remove('hidden');
        Game.currentState = STATE.EVENT;
        Hints.trigger('first_event');
        await vi.advanceTimersByTimeAsync(10);
        expect(document.querySelector('.hint-toast.open .hint-toast-title').textContent).toBe('EVENT');
    });

    it('preserves an unread combat hint across boot and the temporary checkpoint map', async () => {
        localStorage.setItem('mvm_hints_pending_v1', '["first_shield"]');
        Hints.init();
        Game.currentState = STATE.BOOT;
        Hints.resume();
        const state = { _campaignCheckpoint: Game._campaignCheckpoint, _mapAlreadySaved: Game._mapAlreadySaved };
        try {
            Game.currentState = STATE.MAP;
            Game._campaignCheckpoint = { kind: 'combat', nodeId: 'fight' };
            Game._mapAlreadySaved = true;
            Hints.resume();
            expect(Hints._queue).toEqual(['first_shield']);
            expect(Hints._activeId).toBeNull();
        } finally { Object.assign(Game, state); }
        Game.currentState = STATE.COMBAT;
        Hints.resume();
        await vi.advanceTimersByTimeAsync(10);
        expect(document.querySelector('.hint-toast.open .hint-toast-body').textContent).toContain('Absorbs damage');
    });

    it('removes a closing combat hint before a pending animation frame can reopen it on rewards', async () => {
        Game.currentState = STATE.COMBAT;
        Hints.trigger('first_crit');
        Hints.trigger('first_mana_spent');
        Game.currentState = STATE.REWARD;
        Hints.resume();
        Hints.trigger('first_reward');
        await vi.advanceTimersByTimeAsync(10);
        expect(document.querySelector('.hint-toast.open')).toBeNull();
        expect(JSON.parse(localStorage.getItem('mvm_hints_pending_v1'))).toEqual(['first_reward']);
        await vi.advanceTimersByTimeAsync(200);
        expect(document.querySelector('.hint-toast.open')).toBeNull();
        expect(Hints._seen.has('first_reward')).toBe(false);
        expect(Hints._seen.has('first_crit')).toBe(false);
    });

    it('keeps cold results and full-screen transitions clear of unread play tips', async () => {
        const tips = ['first_synergy', 'first_relic', 'first_heal', 'low_refresh', 'sector_rule_5', 'first_sparks'];
        Game.sector = 5;
        for (const state of [STATE.ENDING, STATE.VICTORY, STATE.COMBAT_WIN, STATE.GAMEOVER,
            STATE.STORY, STATE.CHAR_SELECT, STATE.ACHIEVEMENTS, STATE.INTEL, STATE.CODEX, STATE.HEX]) {
            Game.currentState = state;
            localStorage.setItem('mvm_hints_pending_v1', JSON.stringify(tips));
            Hints.init();
            Hints.resume();
            await vi.advanceTimersByTimeAsync(5000);
            expect(Hints._activeId).toBeNull();
            expect(Hints._seen.size).toBe(0);
            expect(document.querySelector('.hint-toast.open')).toBeNull();
        }
        Game.currentState = STATE.MAP;
        Hints.trigger('first_synergy');
        await vi.advanceTimersByTimeAsync(10);
        expect(document.querySelector('.hint-toast.open .hint-toast-title').textContent).toBe('SYNERGY');
        Game.currentState = STATE.VICTORY;
        Hints.resume();
        expect(document.querySelector('.hint-toast:not(.hidden)')).toBeNull();
        await vi.advanceTimersByTimeAsync(5000);
        expect(Hints._seen.has('first_synergy')).toBe(false);
        expect(Hints._queue).not.toContain('first_synergy');
    });

    it('keeps Guard reachable alongside a persistent enemy warning and defers ordinary hints', async () => {
        Game.currentState = STATE.COMBAT;
        Game.player.classId = 'tactician';
        document.getElementById('class-ability-widget').className = 'class-ability ready';
        const preview = document.getElementById('intent-preview');
        preview.hidden = false;
        // A lesson can already be visible when the new intent arrives.
        Hints.trigger('first_crit');
        await vi.advanceTimersByTimeAsync(10);
        expect(Hints._activeId).toBe('first_crit');
        preview.innerHTML = '<span class="intent-note">Reflects your last hit</span>';
        Hints.trigger('first_tactic_ready');
        await vi.advanceTimersByTimeAsync(200);
        expect(document.querySelector('.bottom-controls .hint-toast.open .hint-toast-title').textContent).toBe('COMMAND TRACK READY');
        Hints.acknowledge('first_tactic_ready');
        await vi.advanceTimersByTimeAsync(200);
        expect(Hints._activeId).toBeNull();
        expect(Hints._queue).toEqual(['first_crit']);
        preview.replaceChildren();
        Hints.resume();
        await vi.advanceTimersByTimeAsync(10);
        expect(document.querySelector('#game-container > .hint-toast.open .hint-toast-title').textContent).toBe('CRITICAL');
    });

    it('resumes a tip only after the last blocking combat announcement closes', async () => {
        Game.currentState = STATE.COMBAT;
        const boss = document.createElement('div');
        boss.id = 'boss-intro';
        const briefing = document.createElement('div');
        briefing.className = 'class-briefing-overlay';
        const warning = document.createElement('div');
        warning.className = 'dramatic-banner warning-banner';
        document.body.append(boss, briefing, warning);
        Hints.trigger('first_crit');
        for (const overlay of [briefing, boss, warning]) {
            Hints.resume();
            await vi.advanceTimersByTimeAsync(4500);
            expect(Hints._activeId).toBeNull();
            expect(Hints._seen.has('first_crit')).toBe(false);
            overlay.remove();
        }
        Hints.resume();
        await vi.advanceTimersByTimeAsync(10);
        expect(document.querySelector('.hint-toast.open .hint-toast-title').textContent).toBe('CRITICAL');
        Hints.acknowledge('first_crit');
        Game.currentState = STATE.ENDING;
        Hints.resume();
        expect(document.querySelector('.hint-toast:not(.hidden)')).toBeNull();
    });

    it('does not count hidden time as a reading window', async () => {
        Game.currentState = STATE.COMBAT;
        let hidden = false;
        vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
        Hints.trigger('first_crit');
        hidden = true;
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(5000);
        expect(Hints._seen.has('first_crit')).toBe(false);
        hidden = false;
        document.dispatchEvent(new Event('visibilitychange'));
        expect(document.querySelector('.hint-toast-body').textContent).toContain('extra damage automatically');
        await vi.advanceTimersByTimeAsync(4000);
        expect(Hints._seen.has('first_crit')).toBe(true);
    });

    it('announces multiple newly earned menu features in order without overwriting them', async () => {
        Unlocks.init();
        Unlocks.grant('intel');
        Unlocks.grant('sanctuary');
        Unlocks.applyMenuVisibility();
        expect(document.getElementById('btn-intel').classList.contains('just-unlocked')).toBe(true);
        expect(document.getElementById('btn-upgrades').classList.contains('just-unlocked')).toBe(false);
        await vi.advanceTimersByTimeAsync(5000);
        expect(document.getElementById('btn-upgrades').classList.contains('just-unlocked')).toBe(true);
        expect(JSON.parse(localStorage.getItem('mvm_unlock_announcements_v1'))).toEqual(['sanctuary']);
        await vi.advanceTimersByTimeAsync(5000);
        expect(JSON.parse(localStorage.getItem('mvm_unlock_announcements_v1'))).toEqual([]);
    });
});

function openDrill(classId = 'tactician', room = 0) {
    Game.player.classId = classId;
    vi.spyOn(Game, '_buildBreakoutCombat').mockImplementation(() => {});
    vi.spyOn(Breakout, '_setSpotlight').mockImplementation(() => {});
    vi.spyOn(Breakout, '_showStoryboard').mockImplementation((slate, done) => done());
    Breakout.start(Game);
    if (room) { Breakout._roomIdx = room; Breakout._enterRoom(); }
}

describe('outcome-aware Breakout instructions', () => {
    it.each([['combat', 'COMBAT WON'], ['elite', 'ELITE DEFEATED'], ['boss', 'SECTOR CLEARED']])('labels a %s reward by its actual encounter', (type, title) => {
        Game.map = { currentIdx: 'fight', nodes: [{ id: 'fight', type, status: 'available', connections: [] }] };
        vi.spyOn(Game, 'generateRewards').mockImplementation(() => {});
        Game.changeState(STATE.REWARD);
        expect(document.getElementById('reward-title').textContent).toBe(title);
    });

    it('advances the replay when the enemy turn finishes without a follow-up tap', () => {
        openDrill();
        Breakout._runBeat(5);
        Breakout.notify('enemy_turn');
        expect(Breakout._beatIdx).toBe(6);
        expect(document.getElementById('tutorial-narration-story').textContent).not.toMatch(/timing|parr(y|ied)/i);
    });

    it('keeps the attack instruction until its presentation has settled', async () => {
        openDrill();
        Breakout._runBeat(2);
        Game.inputLocked = true;
        Game._combatActionDepth = 1;
        Breakout.notify('die_used', { slot: 'attack' });
        await vi.advanceTimersByTimeAsync(3000);
        expect(Breakout._beatIdx).toBe(2);
        Game.inputLocked = false;
        await vi.advanceTimersByTimeAsync(500);
        expect(Breakout._beatIdx).toBe(2);
        Game._combatActionDepth = 0;
        Game.inputLocked = false;
        await vi.advanceTimersByTimeAsync(30);
        expect(Breakout._beatIdx).toBe(3);
    });

    it.each([['bloodstalker', 'heals HP instead'], ['annihilator', 'reduces incoming damage']])('teaches the actual %s defensive die', (classId, text) => {
        openDrill(classId);
        Breakout._runBeat(3);
        expect(document.getElementById('tutorial-narration-story').textContent).toContain(text);
    });

    it('waits for the actual Execute phase after using the second defensive die', async () => {
        openDrill('tactician', 2);
        Breakout._runBeat(3);
        Breakout.notify('die_used', { slot: 'defend' });
        await vi.advanceTimersByTimeAsync(30);
        expect(Breakout._room.sequence[Breakout._beatIdx].wait).toBe('enemy_turn');
        expect(document.getElementById('tutorial-narration-story').textContent).not.toContain('Good defensive');
        const previous = Breakout._beatIdx;
        Breakout.notify('enemy_turn');
        expect(Breakout._beatIdx).toBeGreaterThan(previous);
        expect(document.getElementById('tutorial-narration-story').textContent).not.toMatch(/timing|parry/i);
    });
});
