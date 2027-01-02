import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { STATE } from '../constants.js';
import { AudioMgr } from '../audio.js';
import { playVictoryReveal } from '../ui/victory-reveal.js';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';

describe('victory reveal', () => {
    let host, choice, skip, finish, frame, time;
    function advance(count) {
        for (let i = 0; i < count && frame; i++) {
            const draw = frame;
            frame = null;
            draw(time += 100);
        }
    }
    function open(options = {}) {
        const cancel = playVictoryReveal(Game, host, { onFinish: finish, ...options });
        skip = host.querySelector('.victory-reveal-skip');
        return cancel;
    }
    beforeEach(() => {
        setupCombatFixture({ state: STATE.REWARD, profiles: ['cosmetics', 'renderer'] });
        Game.pendingReward = { id: 'reward-1', status: 'offered' };
        time = performance.now();
        frame = null;
        vi.stubGlobal('Path2D', class {});
        vi.stubGlobal('requestAnimationFrame', draw => { frame = draw; return 1; });
        vi.stubGlobal('cancelAnimationFrame', () => { frame = null; });
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
        host = document.createElement('section');
        host.innerHTML = '<button>Choose</button><div inert></div>';
        document.body.append(host);
        choice = host.firstElementChild;
        finish = vi.fn();
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        teardownCombatFixture();
    });

    it('skips without accepting a reward and restores only the inputs it locked', () => {
        const offer = Game.pendingReward;
        const cancel = open();
        expect(choice.hasAttribute('inert')).toBe(true);
        expect(document.activeElement).toBe(skip);
        skip.click();
        cancel();
        advance(40);
        expect(finish).toHaveBeenCalledOnce();
        expect(choice.hasAttribute('inert')).toBe(false);
        expect(host.lastElementChild.hasAttribute('inert')).toBe(true);
        expect(Game.pendingReward).toBe(offer);
        expect(offer.status).toBe('offered');
        expect(AudioMgr.playSound).not.toHaveBeenCalled();
    });

    it('holds the boss reveal while paused and plays each cue once before completion', () => {
        open({ boss: true, enemyName: 'THE PANOPTICON', classId: 'sentinel' });
        Game.paused = true;
        advance(33);
        expect(finish).not.toHaveBeenCalled();
        expect(AudioMgr.playSound).not.toHaveBeenCalled();
        Game.paused = false;
        advance(20);
        expect(AudioMgr.playSound.mock.calls.map(([name]) => name)).toEqual(['reward-impact', 'reward-crown']);
        expect(finish).not.toHaveBeenCalled();
        advance(15);
        expect(finish).toHaveBeenCalledOnce();
        expect(skip.isConnected).toBe(false);
        expect(frame).toBeNull();
    });

    it('does not call back into a replacement offer', () => {
        const stop = vi.fn();
        AudioMgr.playSound.mockReturnValue(stop);
        const cancel = open();
        advance(4);
        Game.pendingReward = { id: 'reward-2', status: 'offered' };
        advance(1);
        cancel();
        expect(stop).toHaveBeenCalledOnce();
        expect(finish).not.toHaveBeenCalled();
        expect(skip.isConnected).toBe(false);
        expect(choice.hasAttribute('inert')).toBe(false);
    });

    it('presents the still crest without the impact when the OS requests less motion', () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        open();
        expect(AudioMgr.playSound.mock.calls).toEqual([['reward-crest']]);
        advance(13);
        expect(finish).toHaveBeenCalledOnce();
        expect(AudioMgr.playSound).toHaveBeenCalledOnce();
    });

    it('also respects the game motion setting after leaving the combat screen', () => {
        Game._userReducedMotion = true;
        try {
            open({ boss:true });
            advance(13);
            expect(finish).toHaveBeenCalledOnce();
            expect(AudioMgr.playSound.mock.calls).toEqual([['reward-crown']]);
        } finally { Game._userReducedMotion = false; }
    });

    it.each([['TESSERACT PRIME',5,false],['THE ARCHIVIST',6,true]])('celebrates %s without creating another reward', async (name,sector,archive) => {
        host=document.getElementById('game-container');
        choice=host.firstElementChild;
        Game.pendingReward=null;
        Game.player.moduleProgress={v:1,drafts:0,rotation:[]};
        vi.spyOn(AudioMgr,'playVictoryMusic').mockImplementation(()=>{});
        const won=Game._presentFinalWin({name},sector,archive);
        expect(host.querySelector('.victory-reveal-skip').textContent).toContain('Continue');
        advance(33);
        await won;
        expect(Game.pendingReward).toBeNull();
        expect(AudioMgr.playVictoryMusic).toHaveBeenCalledOnce();
        expect(host.querySelector('.victory-reveal')).toBeNull();
        expect(choice.inert || choice.hasAttribute('inert')).toBe(false);
        Game._stopWin=null;
    });

    it('immediately exposes the reward if canvas is unavailable', () => {
        vi.stubGlobal('Path2D', undefined);
        open();
        expect(finish).toHaveBeenCalledOnce();
        expect(skip).toBeNull();
        expect(choice.hasAttribute('inert')).toBe(false);
    });
});

it('routes reward effects through the SFX master and respects mute, suspension and zero volume', () => {
    const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
    const node = () => ({ connect: vi.fn(), disconnect: vi.fn(), gain: { ...param }, frequency: param,
        start: vi.fn(), stop: vi.fn() });
    const ctx = { currentTime: 1, state: 'running', createGain: vi.fn(node), createOscillator: vi.fn(node) };
    const audio = { ...AudioMgr, ctx, _sfxMaster: node(), sfxVolume: .6, sfxEnabled: true, _sceneSuspended: false };
    for (const cue of ['impact','crest','crown','xp','rare','epic','legendary','corrupted','fusion','promote','pick']) {
        ctx.createGain.mockClear();
        ctx.createOscillator.mockClear();
        audio.playSound('reward-' + cue);
        expect(ctx.createGain.mock.results[0].value.connect).toHaveBeenCalledWith(audio._sfxMaster);
        expect(ctx.createOscillator).toHaveBeenCalled();
        for (const { value } of ctx.createOscillator.mock.results) {
            expect(value.start).toHaveBeenCalledOnce();
            expect(value.stop).toHaveBeenCalledOnce();
            value.onended();
        }
        expect(ctx.createGain.mock.results[0].value.disconnect).toHaveBeenCalledOnce();
    }
    ctx.createGain.mockClear();
    audio.toggleSFX(false);
    audio.playSound('reward-xp');
    audio.toggleSFX(true);
    audio._sceneSuspended = true;
    audio.playSound('reward-legendary');
    audio._sceneSuspended = false;
    audio.setSFXVolume(0);
    audio.playSound('reward-crown');
    expect(ctx.createGain).not.toHaveBeenCalled();
});

it('respects the music slider for the boss fanfare, even if effects are muted',()=>{
    const source={ connect:vi.fn(),start:vi.fn(),stop:vi.fn(),disconnect:vi.fn() };
    const gain={ gain:{value:1},connect:vi.fn(),disconnect:vi.fn() };
    const audio=Object.assign(Object.create(AudioMgr),{
        ctx:{createBufferSource:()=>source, createGain:()=>gain,destination:{}},
        _sfxBuffers:{'victory-crown':{}}, musicEnabled:true, sfxEnabled:false, bossSilence:false,
        _baseVol:.5, _sceneSuspended:false, duck:vi.fn(), _setBgmVolume:vi.fn()
    });
    audio.playVictoryMusic();
    expect(source.start).toHaveBeenCalledOnce();
    expect(gain.gain.value).toBeCloseTo(.4);
    expect(audio.duck).toHaveBeenCalledOnce();
    audio.setMusicVolume(0);
    expect(gain.gain.value).toBe(0);
    audio.playVictoryMusic();
    expect(source.stop).toHaveBeenCalledOnce();
    expect(source.start).toHaveBeenCalledOnce();
    source.onended();
    expect(gain.disconnect).toHaveBeenCalledOnce();
});

