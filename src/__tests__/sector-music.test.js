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

describe('boss score playback', () => {
    beforeEach(() => {
        audio.ctx = {
            currentTime: 0, state: 'running', destination: {},
            createGain: () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }),
            createBufferSource: vi.fn(() => ({ start: vi.fn(), stop: vi.fn(), connect: vi.fn(), disconnect: vi.fn() })),
            decodeAudioData: vi.fn(async () => ({ sampleRate: 32000, length: 60 * 32000 }))
        };
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) })));
    });

    it('plays one loop per boss, trims codec padding and restores the latest playlist on victory', async () => {
        audio.setSectorMusic(1);
        audio.startMusic();
        await vi.advanceTimersByTimeAsync(1000);
        for (let id = 1; id <= 7; id++) {
            const previous = audio.bgm;
            audio.setBossMusic(id);
            audio.startMusic();
            await vi.advanceTimersByTimeAsync(1000);
            expect(previous.paused).toBe(true);
            expect(audio.bgm.src).toBe(`./music/boss-${id}.ogg`);
            expect(audio.bgm.node.loop).toBe(true);
            expect(audio.bgm.node.loopEnd).toBeGreaterThanOrEqual(48);
            expect(audio.bgm.node.loopEnd).toBeLessThan(59);
            expect(audio.bgm.node.start).toHaveBeenCalledOnce();
        }
        expect(fetch).toHaveBeenCalledTimes(7);
        const last = audio.bgm;
        audio.setSectorMusic(2);
        audio.setBossMusic(null);
        await vi.advanceTimersByTimeAsync(1000);
        expect(last.paused).toBe(true);
        expect(audio.bgm.src).toBe('./music/synth2.ogg');
    });

    it('resumes at the audio clock offset and applies live volume without starting a second loop', async () => {
        audio.setBossMusic(2);
        await vi.advanceTimersByTimeAsync(1000);
        const first = audio.bgm.node;
        audio.ctx.currentTime = 49.25;
        audio.setSceneSuspended(true);
        await vi.advanceTimersByTimeAsync(300);
        expect(first.stop).toHaveBeenCalledOnce();
        audio.setSceneSuspended(false);
        await vi.advanceTimersByTimeAsync(600);
        expect(audio.bgm.node.start).toHaveBeenCalledWith(0, 1.25);
        expect(fetch).toHaveBeenCalledOnce();
        audio.setMusicVolume(0);
        expect(audio.bgm.gain.gain.value).toBe(0);
        audio.setMusicVolume(.4);
        expect(audio.bgm.gain.gain.value).toBe(.4);
        const last = audio.bgm.node;
        audio.releaseMusicForUpdate();
        expect(last.stop).toHaveBeenCalledOnce();
        expect(audio.bgm).toBeNull();
    });

    it('discards a late decode and keeps the current playlist if an offline theme is unavailable', async () => {
        audio.setTrack('lofi');
        audio.startMusic();
        const original = audio.bgm;
        audio.setBossMusic(6);
        audio.setBossMusic(null);
        await vi.advanceTimersByTimeAsync(1000);
        expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
        expect(audio.ctx.createBufferSource).not.toHaveBeenCalled();
        fetch.mockRejectedValueOnce(new Error('offline'));
        audio.setBossMusic(3);
        await vi.advanceTimersByTimeAsync(1000);
        expect(audio.bgm).toBe(original);
        expect(original.paused).toBe(false);
    });

    it.each(['closed', 'running'])('rebuilds an unresponsive %s device once and retains the boss offset and effects', async state => {
        const old = audio.ctx;
        old.close = vi.fn(async () => {});
        const next = { ...old, currentTime: 0, state: 'running' };
        const create = vi.fn(function () { return next; });
        vi.stubGlobal('AudioContext', create);
        audio.SFX_IDS = new Set();
        audio.setSFXVolume(.45);
        audio.setBossMusic(2);
        await vi.advanceTimersByTimeAsync(800);
        const score = audio.bgm;
        const first = score.node;
        old.currentTime = 55;
        old.state = state;
        audio.recoverAudio();
        if (state === 'running') {
            await vi.advanceTimersByTimeAsync(600);
            expect(create).not.toHaveBeenCalled();
            audio.recoverAudio(true);
        }
        next.currentTime = .25;
        audio.recoverAudio(true);
        expect(create).toHaveBeenCalledOnce();
        expect(first.stop).toHaveBeenCalledOnce();
        expect(audio.ctx).toBe(next);
        expect(audio.bgm.ctx).toBe(next);
        expect(audio.bgm.node.start).toHaveBeenCalledWith(0, 7);
        expect(audio.bgm.buffer).toBe(score.buffer);
        expect(audio._sfxMaster.gain.value).toBe(.45);
        expect(fetch).toHaveBeenCalledOnce();
    });

    it('keeps a delayed interruption from replacing a device whose audio clock subsequently advances', async () => {
        const ctx = audio.ctx;
        audio.recoverAudio();
        await vi.advanceTimersByTimeAsync(600);
        ctx.currentTime = 1.25;
        audio.recoverAudio(true);
        expect(audio.ctx).toBe(ctx);
        expect(audio._clockStalled).toBeNull();
    });

    it('uses the media player for NULL_POINTER when the device refuses Web Audio', async () => {
        audio.ctx.state = 'interrupted';
        audio.ctx.resume = vi.fn(async () => { throw new Error('Blocked'); });
        audio.setBossMusic(2);
        await vi.advanceTimersByTimeAsync(1000);
        expect(audio.bgm).toBe(media[0]);
        expect(audio.bgm).toMatchObject({ src: './music/boss-2.ogg', loop: true, paused: false });
        expect(audio.ctx.createBufferSource).not.toHaveBeenCalled();
        audio.setBossMusic(null);
        await vi.advanceTimersByTimeAsync(1000);
        expect(media[0].paused).toBe(true);
        expect(media[1].paused).toBe(false);
    });
});

describe('ambient and effects mute', () => {
    it('plays the first tap after the device wakes once and drops stale effects after a pause', async () => {
        const samples = vi.spyOn(audio, '_playSfxSample').mockReturnValue(true);
        audio._sfxStatus = { 'ui-confirm': 'loaded', hit: 'loaded' };
        audio._lastSfxAt = {};
        let unlock;
        audio.ctx = { state: 'interrupted', resume: () => new Promise(resolve => {
            unlock = () => { audio.ctx.state = 'running'; resolve(); };
        }) };
        audio.playSound('ui-confirm');
        expect(samples).not.toHaveBeenCalled();
        unlock();
        await Promise.resolve();
        audio.playSound('ui-confirm');
        expect(samples).toHaveBeenCalledOnce();
        audio.ctx.state = 'suspended';
        audio.playSound('hit');
        audio.setSceneSuspended(true);
        unlock();
        await Promise.resolve();
        audio.setSceneSuspended(false);
        expect(samples).toHaveBeenCalledOnce();
        audio.ctx.state = 'suspended';
        audio.playSound('hit');
        await vi.advanceTimersByTimeAsync(300);
        unlock();
        await Promise.resolve();
        expect(samples).toHaveBeenCalledOnce();
    });

    it('plays Sanctuary cues on a fresh profile without adjusting the effects slider', () => {
        const param = { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
        const node = () => ({ gain:param, frequency:param, connect:vi.fn(), start:vi.fn(), stop:vi.fn() });
        audio.ctx = { state:'running', currentTime:0, createGain:node, createOscillator:vi.fn(node) };
        audio.recoveryCue('sanctuary');
        expect(audio.ctx.createOscillator).toHaveBeenCalledTimes(3);
        audio.setSFXVolume(0);
        audio.recoveryCue('sanctuary');
        expect(audio.ctx.createOscillator).toHaveBeenCalledTimes(3);
    });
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
