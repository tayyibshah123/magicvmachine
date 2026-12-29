import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioMgr } from '../audio.js';
import { ImpactTimeline } from '../effects/impact.js';

let audio;
let media;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] });
    media = [];
    vi.stubGlobal('Audio', class {
        paused = true;
        volume = 1;

        constructor(src) {
            this.src = src;
            media.push(this);
        }

        play = vi.fn(async () => { this.paused = false; });
        pause = vi.fn(() => { this.paused = true; });
    });
    audio = { ...AudioMgr, _preferredFmt: 'ogg', _trackPrefLoaded: true };
    localStorage.clear();
});

afterEach(() => {
    audio._cancelMusicSwap();
    audio._clearMusicDuck();
    audio._cancelFade();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('scene music', () => {
    it('plays the menu theme and each sector theme, including the authored Sector 5 theme', () => {
        audio.startMusic();
        expect(audio.bgm.src).toBe('./music/loaben-menu.ogg');
        for (const [sector, file] of ['synth1', 'synth2', 'synth3', 'synth4', 'pondering-sector-5'].entries()) {
            audio.setSectorMusic(sector + 1);
            vi.advanceTimersByTime(1000);
            expect(audio.bgm.src).toBe(`./music/${file}.ogg`);
            expect(audio.bgm.loop).toBe(true);
            expect(media.filter(track => !track.paused)).toEqual([audio.bgm]);
        }
        audio.clearSectorMusic();
        vi.advanceTimersByTime(1000);
        expect(audio.bgm.src).toBe('./music/loaben-menu.ogg');
    });

    it('replaces a paused old sector before playing again', () => {
        audio.setSectorMusic(1);
        audio.startMusic();
        const old = audio.bgm;
        old.pause();
        audio.setSectorMusic(3);
        expect(audio.bgm.src).toBe('./music/synth3.ogg');
        expect(old.paused).toBe(true);
        expect(audio.bgm.paused).toBe(false);
    });

    it('gives the newest request exclusive ownership of a scheduled swap', () => {
        audio.startMusic();
        vi.advanceTimersByTime(930);
        audio.setSectorMusic(2);
        vi.advanceTimersByTime(100);
        audio.setSectorMusic(3);
        audio.setTrack('lofi');
        audio.startMusic();
        vi.advanceTimersByTime(1000);
        expect(media.map(track => track.src)).toEqual(['./music/loaben-menu.ogg', './music/downtown-afterglow.ogg']);
        expect(audio.bgm.play).toHaveBeenCalledOnce();
        audio.setSectorMusic(5);
        vi.advanceTimersByTime(1000);
        expect(media).toHaveLength(2);
        audio.setTrack('synth');
        vi.advanceTimersByTime(1000);
        expect(audio.bgm.src).toBe('./music/pondering-sector-5.ogg');
    });

    it('cancels a departing fade when returning to the same scene', () => {
        audio.startMusic();
        vi.advanceTimersByTime(1000);
        const menu = audio.bgm;
        audio.setSectorMusic(2);
        vi.advanceTimersByTime(100);
        audio.clearSectorMusic();
        vi.advanceTimersByTime(1000);
        expect(media).toEqual([menu]);
        expect(menu.paused).toBe(false);
        expect(menu.volume).toBeCloseTo(0.3);
    });

    it('honours silence, suspension and mute while retaining the latest scene', () => {
        audio.startMusic();
        audio.setSectorMusic(2);
        audio.setBossSilence(true);
        audio.setSectorMusic(5);
        vi.advanceTimersByTime(1000);
        expect(media).toHaveLength(1);
        expect(audio.bgm.paused).toBe(true);
        audio.setSceneSuspended(true);
        audio.setBossSilence(false);
        audio.toggleMusic(false);
        audio.setSceneSuspended(false);
        expect(audio.bgm.paused).toBe(true);
        audio.toggleMusic(true);
        expect(audio.bgm.src).toBe('./music/pondering-sector-5.ogg');
        expect(audio.bgm.play).toHaveBeenCalledOnce();
    });

    it('preserves zero volume during ducking, fades, swaps and restoration', () => {
        audio.setMusicVolume(0);
        audio.startMusic();
        audio.duck(0.12, 1000);
        vi.advanceTimersByTime(500);
        expect(audio.bgm).toMatchObject({ muted: true, volume: 0 });
        audio.setSectorMusic(5);
        vi.advanceTimersByTime(1000);
        expect(audio.bgm).toMatchObject({ muted: true, volume: 0 });
        audio.setMusicVolume(0.25);
        expect(audio.bgm).toMatchObject({ muted: false, volume: 0.25 });
    });
});

describe('ambient and effects mute', () => {
    it('waits for the visible beat before starting either part of a phase sting', () => {
        const timeline = new ImpactTimeline({}, {});
        audio.ctx = { state: 'running' };
        const play = vi.spyOn(audio, 'playSound').mockImplementation(() => {});
        const jobs = [];
        const owner = {};
        vi.stubGlobal('Game', { _activeCombatPresentation: owner, _combatDelay: n => n,
            _scheduleCombatPresentation: (group, fn, delay) => jobs.push({ group, fn, delay }) });
        timeline.settle(() => audio.playSting('boss_phase'));
        vi.advanceTimersByTime(600);
        expect(play).not.toHaveBeenCalled();
        expect(jobs).toHaveLength(0);
        timeline.claim()();
        expect(play.mock.calls.map(([id]) => id)).toEqual(['grid_fracture']);
        expect(jobs[0]).toMatchObject({ group: owner, delay: 90 });
        jobs[0].fn();
        expect(play.mock.calls.map(([id]) => id)).toEqual(['grid_fracture', 'beam']);
    });

    it('uses real local effects for every edited cue and keeps the long rise for unlocks', () => {
        const samples = vi.spyOn(audio, '_playSfxSample').mockReturnValue(true);
        audio.ctx = { state: 'running' };
        audio._lastSfxAt = {};
        audio._sfxStatus = Object.fromEntries([...audio.SFX_IDS].map(id => [id, 'loaded']));
        for (const id of Object.keys(audio._edits)) {
            audio.playSound(id);
            expect(samples.mock.calls.at(-1)[0]).toBe(audio._edits[id].sample);
        }
        expect(samples.mock.calls.filter(([id]) => id === 'upgrade')).toHaveLength(1);
        samples.mockClear();
        audio.playHit('solid', { final: false });
        audio.playHit('solid', { secondary: true });
        audio.playHit('solid');
        expect(samples.mock.calls.map(([, opts]) => opts.duration)).toEqual([.155, .105, .4]);
        expect(samples.mock.calls[1][1].volume).toBeLessThan(samples.mock.calls[0][1].volume);
        audio.toggleSFX(false);
        audio.playSound('latch');
        audio.playHit('solid');
        expect(samples).toHaveBeenCalledTimes(3);
    });

    it('stops node graphs during mute, boss silence and suspension, and clears departing scenes', () => {
        const makeNode = () => ({ connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), frequency: {}, gain: {} });
        audio.ctx = { state: 'running', createOscillator: makeNode, createBiquadFilter: makeNode, createGain: makeNode };
        audio.startSectorAmbient(3);
        const first = audio._ambientNodes;
        expect(first.gain.gain.value).toBeGreaterThan(0);
        audio.toggleMusic(false);
        expect(first.osc.stop).toHaveBeenCalledOnce();
        expect(audio._ambientNodes).toBeNull();
        audio.toggleMusic(true);
        expect(audio._ambientNodes).not.toBe(first);
        audio.setBossSilence(true);
        expect(audio._ambientNodes).toBeNull();
        audio.setBossSilence(false);
        expect(audio._ambientNodes).not.toBeNull();
        audio.setSceneSuspended(true);
        expect(audio._ambientNodes).toBeNull();
        audio.setSceneSuspended(false);
        expect(audio._ambientNodes).not.toBeNull();
        audio.setAmbientVolume(0);
        expect(audio._ambientNodes).toBeNull();
        audio.stopSectorAmbient();
        audio.setAmbientVolume(.6);
        expect(audio._ambientNodes).toBeNull();
    });

    it('uses the single SFX master for live mute and preserves slider zero on re-enable', () => {
        audio._sfxMaster = { gain: { value: 1 } };
        audio.toggleSFX(false);
        audio.setSFXVolume(.4);
        expect(audio._sfxMaster.gain.value).toBe(0);
        audio.toggleSFX(true);
        expect(audio._sfxMaster.gain.value).toBe(.4);
        audio.setSceneSuspended(true);
        expect(audio._sfxMaster.gain.value).toBe(0);
        audio.setSceneSuspended(false);
        expect(audio._sfxMaster.gain.value).toBe(.4);
        audio.setSFXVolume(0);
        audio.toggleSFX(false);
        audio.toggleSFX(true);
        expect(audio._sfxMaster.gain.value).toBe(0);
    });
});
