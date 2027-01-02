import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { Game } from '../game.js';
import { STATE } from '../constants.js';
import { SaveSync } from '../services/save-sync.js';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';

const markup = readFileSync('index.html', 'utf8');
beforeEach(() => {
    setupCombatFixture({ profiles: ['cosmetics', 'ui'] });
    document.documentElement.innerHTML = markup;
    document.getElementById('intro-overlay')?.remove();
    Object.assign(Game, { currentState: STATE.INTEL, encryptedFiles: 2, sparks: 100, unlockedLore: [], _customDisableLore: false });
    vi.spyOn(Game, 'sleep').mockResolvedValue();
    localStorage.setItem('mvm_sparks', '100');
    vi.spyOn(Game, 'grantSparks');
    localStorage.setItem('mvm_encrypted', '2');
    Game._loadIntelProfile();
    vi.spyOn(Game, '_readIntelFile').mockReturnValue(true);
    vi.spyOn(Game, '_checkHiddenLoreTriggers').mockImplementation(() => {});
});
afterEach(teardownCombatFixture);

describe('Cipher informed choice and free practice', () => {
    it('replays the interrupted sequence on a deliberate resume without adding a move or mistake', async () => {
        Game.startHexBreach({ practice: true });
        await vi.advanceTimersByTimeAsync(1000);
        const sequence = [...Game.hex.sequence];
        expect(sequence.length).toBeGreaterThan(0);
        const lives = Game.hex.lives;
        Game._suspendScene();
        Game._showPauseOverlay();
        Game.handleHexInput((sequence[0] + 1) % 4);
        expect(Game.hex.acceptingInput).toBe(false);
        document.querySelector('#pause-overlay button').click();
        await vi.advanceTimersByTimeAsync(1000);
        expect(Game.hex.sequence).toEqual(sequence);
        expect(Game.hex.lives).toBe(lives);
        expect(Game.hex.acceptingInput).toBe(true);
        expect(Game.sleep).toHaveBeenCalledWith(expect.any(Number), { unscaled: true });
    });
    it('opens the story first and explains the optional puzzle without risking the file', () => {
        Game._openIntelFile();
        expect(Game._readIntelFile).toHaveBeenCalledWith(1);
        Game.startHexBreach({fileId:1});
        expect(Game.currentState).toBe(STATE.INTEL);
        const intro = document.getElementById('cipher-intro');
        expect(intro.textContent).toContain('8 Sparks');
        expect(intro.textContent).toContain('Two mistakes');
        expect(intro.textContent).toContain('Your story stays open');
        document.getElementById('btn-cipher-cancel').click();
        expect(document.getElementById('cipher-intro')).toBeNull();
        expect(Game.encryptedFiles).toBe(1);
        expect(Game._readIntelFile).toHaveBeenCalledTimes(2);
        expect(Game.sparks).toBe(100);
    });

    it('completes all real practice rounds without spending a file or awarding currency or lore', async () => {
        localStorage.removeItem('mvm_encrypted');
        Game._loadIntelProfile();
        Game.startHexBreach({ practice: true });
        for (let round = 0; round < 3; round++) {
            await vi.advanceTimersByTimeAsync(1000);
            expect(Game.hex.acceptingInput).toBe(true);
            expect(Game.hex.nodes).toHaveLength(4);
            expect(Game.hex.sequence).toHaveLength(round + 3);
            for (const id of [...Game.hex.sequence]) Game.handleHexInput(id);
        }
        expect(document.getElementById('hex-result-title').textContent).toBe('PRACTICE COMPLETE');
        expect(Game.encryptedFiles).toBe(0);
        expect(Game.sparks).toBe(100);
        expect(Game.unlockedLore).toEqual([]);
        expect(Game.grantSparks).not.toHaveBeenCalled();
        expect(localStorage.getItem('mvm_encrypted')).toBeNull();
    });

    it('two real wrong practice inputs give feedback without consuming the inventory', async () => {
        Game.startHexBreach({ practice: true });
        await vi.advanceTimersByTimeAsync(1000);
        Game.handleHexInput((Game.hex.sequence[0] + 1) % 4);
        await vi.advanceTimersByTimeAsync(1500);
        Game.handleHexInput((Game.hex.sequence[0] + 1) % 4);
        expect(document.getElementById('hex-result-title').textContent).toBe('PRACTICE ENDED');
        expect(Game.encryptedFiles).toBe(2);
        expect(Game.sparks).toBe(100);
    });

    it('keeps both the story and retry after failure, then pays once even after a reload', () => {
        Game._openIntelFile();
        Game.startHexBreach({ confirmed: true, fileId:1 });
        Game.failHexBreach();
        Game.winHexBreach();
        expect(Game.encryptedFiles).toBe(1);
        expect(Game.sparks).toBe(100);
        Game._exitHex();
        Game._loadIntelProfile();
        expect(Game._canBreachFile(1)).toBe(true);
        Game.startHexBreach({ confirmed: true, fileId:1 });
        Game.winHexBreach();
        Game.winHexBreach();
        expect(Game.sparks).toBe(108);
        expect(Game.grantSparks).toHaveBeenCalledTimes(1);
        Game._exitHex();
        Game._loadIntelProfile();
        expect(Game._canBreachFile(1)).toBe(false);
        Game.startHexBreach({ confirmed:true, fileId:1 });
        expect(Game.currentState).toBe(STATE.INTEL);
        Game._openIntelFile();
        expect(Game.unlockedLore).toEqual([0,1]);
        expect(Game._canBreachFile(2)).toBe(true);
        expect(localStorage.getItem('mvm_encrypted')).toBe('0');
    });

    it('retries the same file opening and Spark payment before revealing each result', () => {
        const write = vi.spyOn(SaveSync, 'writeWallet').mockReturnValueOnce(false);
        Game._openIntelFile();
        expect(Game._readIntelFile).not.toHaveBeenCalled();
        expect(Game._retrySave()).toBe(true);
        expect(Game._readIntelFile).toHaveBeenCalledOnce();
        expect(write.mock.calls[0]).toEqual(write.mock.calls[1]);
        Game.startHexBreach({ confirmed:true, fileId:1 });
        write.mockReturnValueOnce(false);
        Game.winHexBreach();
        expect(document.getElementById('hex-result').classList.contains('hidden')).toBe(true);
        expect(localStorage.getItem('mvm_sparks')).toBe('100');
        expect(Game._retrySave()).toBe(true);
        expect(document.getElementById('hex-result').classList.contains('hidden')).toBe(false);
        expect(write.mock.calls.at(-2)).toEqual(write.mock.calls.at(-1));
        expect(localStorage.getItem('mvm_sparks')).toBe('108');
        expect(localStorage.getItem('mvm_encrypted')).toBe('1');
        expect(JSON.parse(localStorage.getItem('mvm_lore'))).toEqual([0]);
        expect(localStorage.getItem('mvm_intel_rewards_v1')).toBe('[]');
    });

    it('honours existing paid stories and uses spare files only on successful bonus attempts', () => {
        localStorage.setItem('mvm_lore', JSON.stringify(Array.from({length:33}, (_,i)=>i)));
        Game._loadIntelProfile();
        expect(Game._canBreachFile(1)).toBe(false);
        expect(Game._finaleTransmission()).toBeTruthy();
        expect(Game._intelHalo).toBe(true);
        Game._openIntelFile();
        document.getElementById('btn-cipher-start').click();
        Game.failHexBreach();
        expect(Game.encryptedFiles).toBe(2);
        Game._exitHex();
        Game.startHexBreach({confirmed:true});
        Game.winHexBreach();
        expect(localStorage.getItem('mvm_encrypted')).toBe('1');
        expect(Game.sparks).toBe(108);
    });

    it('restores the earned appearance for each completed chapter and every secret', () => {
        for (const [number, style] of [[8,'dawn'],[16,'prism'],[24,'starlight'],[32,'halo']]) {
            const list = Array.from({length:number},(_,i)=>i);
            const earned = () => style === 'halo' ? Game._intelHalo : document.body.classList.contains('intel-' + style);
            localStorage.setItem('mvm_lore', JSON.stringify(list.slice(1)));
            Game._loadIntelProfile();
            expect(earned()).toBe(false);
            localStorage.setItem('mvm_lore', JSON.stringify(list));
            Game._loadIntelProfile();
            expect(earned()).toBe(true);
        }
        expect(Game._finaleTransmission()).toBe('');
        localStorage.setItem('mvm_hidden_lore', '[34,35,36,37,38,39,40]');
        Game._loadIntelProfile();
        expect(document.body.classList.contains('intel-midnight')).toBe(true);
    });

    it('credits each encounter once across reloads, honours Silent Chronicle and refuses stale writes', () => {
        Game.runStartedAt = 42;
        Game._customDisableLore = true;
        expect(Game._awardIntelFiles(1,'encounter')).toBe(0);
        Game._customDisableLore = false;
        expect(Game._awardIntelFiles(1,'encounter')).toBe(1);
        Game._loadIntelProfile();
        expect(Game._awardIntelFiles(1,'encounter')).toBe(0);
        expect(Game.encryptedFiles).toBe(3);
        localStorage.setItem('mvm_encrypted', '7');
        Game._openIntelFile();
        expect(Game._readIntelFile).not.toHaveBeenCalled();
        expect(localStorage.getItem('mvm_encrypted')).toBe('7');
    });

    it('does not let an old memorisation continuation change a replacement practice', async () => {
        let release;
        Game.sleep.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
        Game.startHexBreach({ practice: true });
        await vi.advanceTimersByTimeAsync(1000);
        const oldHex = Game.hex;
        Game.changeState(STATE.INTEL);
        Game.startHexBreach({ practice: true });
        release();
        await Promise.resolve();
        expect(Game.hex).not.toBe(oldHex);
        expect(Game.hex.acceptingInput).toBe(false);
        expect(Game.hex.sequence).toEqual([]);
    });

    it('native back restores the same Sanctuary tab after reviewing Intel', () => {
        Game.changeState(STATE.META);
        Game.setSanctuaryView(true);
        Game._visitIntel(STATE.META);
        expect(Game.handleBackPress()).toBe(true);
        expect(Game.currentState).toBe(STATE.META);
        expect(document.getElementById('btn-view-sanctuary').getAttribute('aria-pressed')).toBe('true');
    });

    it('native back dismisses only the Cipher briefing before touching the underlying screen', () => {
        Game._openIntelFile();
        Game.startHexBreach({fileId:1});
        expect(Game.dismissOpenOverlay()).toBe(true);
        expect(document.getElementById('cipher-intro')).toBeNull();
        expect(Game.currentState).toBe(STATE.INTEL);
        expect(Game.encryptedFiles).toBe(1);
    });
});
