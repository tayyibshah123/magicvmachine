import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abandonSession, freshSession, warmSession } from './helpers/session-fixture.js';
import { LEGACY_V1_SAVE, V2_SAVE, saveFixture } from './helpers/save-fixtures.js';

let active;
let sessions;
beforeEach(async () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    localStorage.clear();
    active = await warmSession();
    sessions = [active];
});
afterEach(() => {
    for (const session of sessions) abandonSession(session);
    vi.clearAllTimers();
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
});

describe('legacy save import durability', () => {
    it('keeps the legacy checkpoint readable when promotion writes are blocked', () => {
        const raw = JSON.stringify(LEGACY_V1_SAVE);
        localStorage.setItem('mvm_save_v1', raw);
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
        expect(active.Game._readSaveRaw()).toBe(raw);
        expect(active.Game._readSaveRaw()).toBe(raw);
        expect(localStorage.getItem('mvm_save_v1')).toBe(raw);
    });

    it('adopts the last active useful checkpoint and retains every historical save', () => {
        const { Game } = active;
        const originalA = JSON.stringify(LEGACY_V1_SAVE);
        const chosenB = JSON.stringify(saveFixture(V2_SAVE, { fragments: 91 }));
        localStorage.setItem('mvm_save_v1__A', originalA);
        localStorage.setItem('mvm_save_v1__B', chosenB);
        localStorage.setItem('mvm_active_slot', 'B');
        expect(Game._readSaveRaw()).toBe(chosenB);
        expect(Game._readSaveRaw()).toBe(chosenB);
        expect(localStorage.getItem('mvm_campaign_legacy_A_v1')).toBe(originalA);
        expect(localStorage.getItem('mvm_save_v1__B')).toBe(chosenB);
        localStorage.setItem('mvm_active_slot', 'C');
        expect(Game._readSaveRaw()).toBe(chosenB);
    });

    it('keeps the original unslotted checkpoint after durable adoption', () => {
        const raw = JSON.stringify(LEGACY_V1_SAVE);
        localStorage.setItem('mvm_save_v1', raw);
        expect(active.Game._readSaveRaw()).toBe(raw);
        expect(active.Game._readSaveRaw()).toBe(raw);
        expect(localStorage.getItem('mvm_save_v1__A')).toBe(raw);
        expect(localStorage.getItem('mvm_save_v1')).toBe(raw);
    });

    it('loads an imported legacy save after the next cold startup', async () => {
        localStorage.setItem('mvm_save_v1', JSON.stringify(LEGACY_V1_SAVE));
        // The menu probes for a resumable run before the player taps Resume.
        expect(active.Game._readSaveRaw()).toBeTruthy();
        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        fresh.Game.loadGame();
        expect(fresh.Game.currentState).toBe(fresh.STATE.MAP);
        expect(fresh.Game.player.currentHp).toBe(17);
        expect(fresh.Game.sector).toBe(2);
    });
});

describe('final campaign result recovery', () => {
    function prepare(sector = 5) {
        const { Game, Enemy, BOSS_DATA } = active;
        Game.sector = sector;
        Game.archiveMode = sector === 6;
        Game.enemy = new Enemy(BOSS_DATA[sector], 0);
        Game.enemy.currentHp = 0;
        Game.techFragments = 120;
        Game.runStats = { ...Game.runStats, turns: 49, highestHit: 100, synergies: ['Shield Engine'] };
        vi.spyOn(Game, '_runBossDeathDissolve').mockResolvedValue();
        vi.spyOn(Game, 'playSectorIntro').mockImplementation(() => {});
        return Game;
    }

    async function reload(session) {
        abandonSession(session);
        const fresh = await freshSession(session);
        sessions.push(fresh);
        expect(fresh.Game.loadGame()).toBe(true);
        return fresh;
    }

    it('records Sector 5 before the crash animation and reopens the recap without awarding it again', async () => {
        const { STATE } = active;
        const original = prepare();
        let finish;
        const crash = vi.spyOn(original, 'triggerSystemCrash').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
        const won = original.winCombat();
        await vi.advanceTimersByTimeAsync(1000);
        expect(crash).toHaveBeenCalledTimes(1);
        expect(original.currentState).toBe(STATE.COMBAT);
        expect(JSON.parse(original._readSaveRaw())).toMatchObject({ checkpoint: null, encrypted: 3,
            finale: { stage: 'ending', killName: 'TESSERACT PRIME', fragments: 120, files: 3, challenge: false } });
        const sparks = localStorage.getItem('mvm_sparks');
        const awardedSparks = Number(sparks);
        const history = localStorage.getItem('mvm_run_history');
        const firstReload = await reload(active);
        finish();
        await won;
        expect(firstReload.Game.currentState).toBe(STATE.ENDING);
        expect(document.getElementById('ending-content').textContent).toContain('proxy');
        expect(document.getElementById('btn-finish-ending').classList.contains('hidden')).toBe(false);
        expect(firstReload.Game._resultShareSummary).toMatchObject({ win: true, turns: 49, fragments: 120,
            killName: 'TESSERACT PRIME', highestHit: 100, synergies: ['Shield Engine'] });
        firstReload.Game._setCampaignFinaleStage('victory');
        const secondReload = await reload(firstReload);
        expect(secondReload.Game.currentState).toBe(STATE.VICTORY);
        expect(document.querySelectorAll('#restoration-lights button')).toHaveLength(5);
        expect(document.querySelector('#restore-rewards div:last-child strong').textContent).toBe('+3');
        expect(document.getElementById('btn-victory-endless').classList.contains('hidden')).toBe(true);
        expect(document.getElementById('victory-stats').textContent).toContain('120');
        secondReload.Game.sparks = 0;
        secondReload.Game.sparksLifetime += 200;
        secondReload.Game._renderVictoryCard();
        expect([...document.querySelectorAll('.victory-stat')].at(-1).textContent).toContain(String(awardedSparks));
        expect(localStorage.getItem('mvm_sparks')).toBe(sparks);
        expect(localStorage.getItem('mvm_encrypted')).toBe('3');
        expect(localStorage.getItem('mvm_run_history')).toBe(history);
        expect(secondReload.Game._clearSave()).toBe(true);
        expect(secondReload.Game._readSaveRaw()).toBeNull();
    });

    it('reopens the paid Archivist decision and carries exactly the saved payout to Endless', async () => {
        const { STATE } = active;
        const original = prepare(6);
        vi.spyOn(original, 'hasMetaUpgrade').mockImplementation(id => id === 's_endless');
        const won = original.winCombat();
        await vi.advanceTimersByTimeAsync(3500);
        await won;
        expect(JSON.parse(original._readSaveRaw())).toMatchObject({ finale: { stage: 'archive-choice', endless: true, fragments: 620 } });
        expect(localStorage.getItem('mvm_encrypted')).toBe('1');
        const firstReload = await reload(active);
        expect(firstReload.Game.techFragments).toBe(0);
        expect(firstReload.Game._resultShareSummary).toMatchObject({ sectorLabel: 'X', fragments: 620 });
        expect(document.querySelectorAll('#restoration-lights button')).toHaveLength(6);
        document.querySelector('#restoration-lights button:last-child').click();
        expect(document.querySelector('#restore-signal').textContent).toContain('Sector X');
        const continueButton = document.querySelector('#btn-victory-endless');
        expect(continueButton.classList.contains('hidden')).toBe(false);
        document.getElementById('btn-victory-details').click();
        expect(document.getElementById('restore-results').classList.contains('hidden')).toBe(false);
        document.getElementById('btn-close-results').click();
        expect(document.getElementById('restoration').classList.contains('hidden')).toBe(false);
        expect(firstReload.Game._campaignFinale.endless).toBe(true);
        vi.spyOn(firstReload.Game, 'playSectorIntro').mockImplementation(() => {});
        continueButton.click();
        continueButton.click();
        expect(firstReload.Game.currentState).toBe(STATE.MAP);
        expect(firstReload.Game.techFragments).toBe(620);
        expect(firstReload.Game.sector).toBe(6);
        expect(firstReload.Game._endlessActive).toBe(true);
        expect(firstReload.Game.archiveMode).toBe(false);
        const secondReload = await reload(firstReload);
        expect(secondReload.Game.currentState).toBe(STATE.MAP);
        expect(secondReload.Game._campaignFinale).toBeNull();
        expect(secondReload.Game.sector).toBe(6);
        expect(secondReload.Game._endlessActive).toBe(true);
        expect(secondReload.Game.techFragments).toBe(620);
        expect(localStorage.getItem('mvm_encrypted')).toBe('1');
        expect(JSON.parse(localStorage.getItem('mvm_archive_history'))).toHaveLength(1);
    });

    it('keeps the saved boss XP and file receipt, never substituting a later wallet or old award', () => {
        const game = prepare();
        game._lastClassAward = { classId: game.player.classId, amount: 200 };
        vi.spyOn(game, 'saveGame').mockReturnValue(true);
        game._settleCampaignFinale({ stage: 'victory', endless: true, killName: 'TESSERACT PRIME', files: 3, promoted: 2 });
        game._lastClassAward = null;
        game.encryptedFiles = 27;
        game._showCampaignFinale();
        expect([...document.querySelectorAll('#restore-rewards strong')].slice(1).map(el => el.textContent)).toEqual(['+200', '+3']);
        expect(document.querySelector('#restore-milestone').textContent).toContain('Ascension 2 unlocked');
        delete game._campaignFinale.files;
        delete game._campaignFinale.xp;
        game._renderVictoryCard();
        expect(document.querySelectorAll('#restore-rewards strong')).toHaveLength(1);
        expect(document.querySelector('#btn-victory-endless').classList.contains('hidden')).toBe(false);
    });

    it('retries an interrupted Endless save with the same Fragments after viewing the results', () => {
        const game = prepare(6);
        game._campaignFinale = { stage: 'archive-choice', endless: true, fragments: 620, killName: 'THE ARCHIVIST' };
        game.archiveMode = false;
        game._showCampaignFinale();
        vi.spyOn(game, 'saveGame')
            .mockImplementationOnce(() => game._saveFailure(() => false))
            .mockReturnValue(true);
        expect(game._continueFinaleEndless()).toBe(false);
        expect(game.techFragments).toBe(0);
        expect(game._campaignFinale.fragments).toBe(620);
        expect(game._retrySave()).toBe(true);
        expect(game.techFragments).toBe(620);
        expect(game.currentState).toBe(active.STATE.MAP);
    });

    it('waits for a blocked result write before starting the last boss presentation', async () => {
        const game = prepare();
        const presentation = vi.spyOn(game, 'triggerSystemCrash').mockResolvedValue();
        const retry = vi.fn(() => true);
        game._saveFailure(retry);
        const done = game._presentFinalWin(game.enemy, 5);
        expect(presentation).not.toHaveBeenCalled();
        expect(game._retrySave()).toBe(true);
        await done;
        expect(retry).toHaveBeenCalledOnce();
        expect(presentation).toHaveBeenCalledOnce();
    });

    it('returns from file review to the paid Archive without losing Endless or consuming a file', () => {
        const game = prepare(6);
        game._campaignFinale = { stage: 'archive-choice', endless: true, fragments: 620, killName: 'THE ARCHIVIST', files: 1 };
        game.archiveMode = false;
        game.encryptedFiles = 4;
        game.unlockedLore = Array.from({ length: 33 }, (_, i) => i);
        game._showCampaignFinale();
        const transmission = document.getElementById('restore-transmission');
        expect(transmission.hidden).toBe(false);
        expect(transmission.textContent).toContain(game._finaleTransmission());
        game._reviewFinaleFiles();
        expect(game.currentState).toBe(active.STATE.INTEL);
        game._leaveIntel();
        expect(game.currentState).toBe(active.STATE.VICTORY);
        expect(game.encryptedFiles).toBe(4);
        expect(game._campaignFinale).toMatchObject({ endless: true, files: 1, fragments: 620 });
    });
});

describe('one campaign checkpoint and recoverable failures', () => {
    it('keeps a future primary untouched even with a playable older recovery copy', () => {
        const { Game } = active;
        const future = JSON.stringify(saveFixture(V2_SAVE, { v: Game.SAVE_SCHEMA_VERSION + 1, fragments: 201 }));
        const backup = JSON.stringify(V2_SAVE);
        localStorage.setItem(Game._saveKey(), future);
        localStorage.setItem(Game.CAMPAIGN_STATE_KEY, 'adopted');
        localStorage.setItem(Game.CAMPAIGN_RECOVERY_KEY, backup);
        expect(Game.loadGame()).toBe(false);
        expect(Game.saveGame()).toBe(false);
        expect(localStorage.getItem(Game._saveKey())).toBe(future);
        expect(localStorage.getItem(Game.CAMPAIGN_RECOVERY_KEY)).toBe(backup);
    });

    it('prevents an older tab from overwriting newer progress after reading it in a menu', () => {
        const { Game } = active;
        localStorage.setItem(Game._saveKey(), JSON.stringify(V2_SAVE));
        expect(Game.loadGame()).toBe(true);
        const newer = JSON.stringify({ ...JSON.parse(Game._readSaveRaw()), fragments: 211 });
        localStorage.setItem(Game._saveKey(), newer);
        Game.hasCampaignSave();
        Game.techFragments = 23;
        expect(Game.saveGame()).toBe(false);
        expect(localStorage.getItem(Game._saveKey())).toBe(newer);
    });

    it.each(['win', 'loss'])('rejects a stale boss %s after migration before paying or logging it', async result => {
        const { Game } = active;
        localStorage.setItem(Game._saveKey(), JSON.stringify(V2_SAVE));
        expect(Game.loadGame()).toBe(true);
        Game.map.nodes[1].type = 'boss';
        Game.runStartedAt = 4567;
        Game.startCombat('boss');
        await vi.advanceTimersByTimeAsync(2200);
        const migrated = JSON.parse(Game._readSaveRaw());
        expect(migrated.v).toBe(Game.SAVE_SCHEMA_VERSION);
        const newer = JSON.stringify({ ...migrated, fragments: 211 });
        const advanceOtherTab = () => localStorage.setItem(Game._saveKey(), newer);
        const history = vi.spyOn(Game, '_logRunHistory');
        const payout = vi.spyOn(Game, 'grantSparks');
        if (result === 'win') {
            Game.enemy.currentHp = 0;
            vi.spyOn(Game, '_runBossDeathDissolve').mockResolvedValue();
            const won = Game.winCombat();
            await vi.advanceTimersByTimeAsync(100);
            advanceOtherTab();
            await vi.advanceTimersByTimeAsync(1100);
            await won;
        } else {
            advanceOtherTab();
            Game.player.currentHp = 0;
            Game.gameOver();
        }
        expect(document.querySelector('#save-recovery[open] p')?.textContent).toContain('Another tab');
        expect(localStorage.getItem(Game._saveKey())).toBe(newer);
        expect(localStorage.getItem('mvm_encrypted')).toBeNull();
        expect(payout).not.toHaveBeenCalled();
        expect(history).not.toHaveBeenCalled();
        expect(Game.pendingReward).toBeNull();
    });

    it.each(['same run', 'other run', 'dead player'])('only salvages a valid completed map from a damaged encounter (%s)', kind => {
        const { Game, STATE } = active;
        Game.currentState = STATE.MAP;
        Game.runStartedAt = 12345;
        Game.map.currentIdx = 'start';
        Game.map.nodes[1].type = 'rest';
        Game.visitNode(Game.map.nodes[1]);
        const payload = JSON.parse(Game._readSaveRaw());
        payload.checkpoint.nodeId = 'missing';
        if (kind === 'other run') payload.completedNode.runStartedAt = 54321;
        if (kind === 'dead player') payload.completedNode.player.hp = 0;
        const damaged = JSON.stringify(payload);
        localStorage.setItem(Game._saveKey(), damaged);
        localStorage.setItem(Game.CAMPAIGN_RECOVERY_KEY, '{');
        if (kind !== 'same run') {
            expect(Game.loadGame()).toBe(false);
            expect(localStorage.getItem(Game._saveKey())).toBe(damaged);
            return;
        }
        expect(Game.loadGame()).toBe(true);
        expect(Game.currentState).toBe(STATE.MAP);
        expect(Game.map.currentIdx).toBe('start');
        expect(Game.map.nodes[1].status).toBe('available');
        expect(JSON.parse(Game._readSaveRaw())).toMatchObject({ checkpoint: null, currentIdx: 'start' });
    });

    it.each(['A', 'B', 'C'])('adopts useful historical slot %s once and never resurrects it after clearing', slot => {
        const { Game } = active;
        const key = 'mvm_save_v1__' + slot;
        const raw = JSON.stringify(V2_SAVE);
        localStorage.setItem(key, raw);
        localStorage.setItem('mvm_active_slot', slot);
        expect(Game.loadGame()).toBe(true);
        expect(Game.techFragments).toBe(37);
        expect(Game._clearSave()).toBe(true);
        expect(Game._readSaveRaw()).toBeNull();
        expect(Game.shouldAutoResumeCampaign()).toBe(false);
        if (slot !== 'A') expect(localStorage.getItem(key)).toBe(raw);
    });

    it('skips an unusable active legacy slot while preserving its bytes', () => {
        const raw = JSON.stringify(V2_SAVE);
        localStorage.setItem('mvm_active_slot', 'B');
        localStorage.setItem('mvm_save_v1__B', '{');
        localStorage.setItem('mvm_save_v1__C', raw);
        expect(active.Game._readSaveRaw()).toBe(raw);
        expect(localStorage.getItem('mvm_save_v1__B')).toBe('{');
        expect(localStorage.getItem('mvm_save_v1__C')).toBe(raw);
    });

    it('returns no save rather than throwing when storage reads are blocked', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new DOMException('Blocked', 'SecurityError');
        });
        expect(() => active.Game._readSaveRaw()).not.toThrow();
        expect(active.Game._readSaveRaw()).toBeNull();
        expect(active.Game.loadGame()).toBe(false);
    });

    it('preserves the last checkpoint and warns once when writes are blocked', () => {
        const { Game, ParticleSys } = active;
        const raw = JSON.stringify(V2_SAVE);
        localStorage.setItem(Game._saveKey(), raw);
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('Blocked', 'SecurityError');
        });
        expect(Game.saveGame()).toBe(false);
        expect(Game.saveGame()).toBe(false);
        expect(Game._readSaveRaw()).toBe(raw);
        expect(ParticleSys.createFloatingText).toHaveBeenCalledTimes(1);
    });

    it('keeps useful legacy checkpoints readable when quota blocks adoption', () => {
        const { Game } = active;
        const originalA = JSON.stringify(V2_SAVE);
        const selected = JSON.stringify(saveFixture(V2_SAVE, { fragments: 91 }));
        localStorage.setItem('mvm_active_slot', 'B');
        localStorage.setItem(Game._saveKey(), originalA);
        localStorage.setItem('mvm_save_v1__B', selected);
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
        const remove = vi.spyOn(Storage.prototype, 'removeItem');
        expect(Game._readSaveRaw()).toBe(selected);
        expect(Game._readSaveRaw()).toBe(selected);
        expect(Game.saveGame()).toBe(false);
        expect(localStorage.getItem(Game._saveKey())).toBe(originalA);
        expect(localStorage.getItem('mvm_save_v1__B')).toBe(selected);
        expect(remove).not.toHaveBeenCalled();
    });

    it('recovers a corrupt primary from the previous valid campaign checkpoint', () => {
        const { Game } = active;
        Game.currentState = active.STATE.MAP;
        Game.player.currentHp = 17;
        expect(Game.saveGame()).toBe(true);
        const earlier = Game._readSaveRaw();
        Game.player.currentHp = 12;
        expect(Game.saveGame()).toBe(true);
        expect(localStorage.getItem(Game.CAMPAIGN_RECOVERY_KEY)).toBe(earlier);
        localStorage.setItem(Game._saveKey(), '{');
        expect(Game.loadGame()).toBe(true);
        expect(Game.player.currentHp).toBe(17);
        expect(JSON.parse(Game._readSaveRaw()).player.hp).toBe(17);
    });

    it('does not replace the current valid save when reserving its recovery copy fails', () => {
        const { Game } = active;
        Game.saveGame();
        const original = Game._readSaveRaw();
        const set = Storage.prototype.setItem;
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
            if (key === Game.CAMPAIGN_RECOVERY_KEY) throw new DOMException('Full', 'QuotaExceededError');
            return set.call(this, key, value);
        });
        Game.player.currentHp = 1;
        expect(Game.saveGame()).toBe(false);
        expect(Game._readSaveRaw()).toBe(original);
    });

    it('cannot resurrect an abandoned legacy save if deletion and the next checkpoint write are blocked', () => {
        const { Game } = active;
        localStorage.setItem(Game._saveKey(), JSON.stringify(V2_SAVE));
        vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new DOMException('Blocked', 'SecurityError'); });
        expect(Game._clearSave()).toBe(true);
        const set = Storage.prototype.setItem;
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
            if (key === Game._saveKey()) throw new DOMException('Full', 'QuotaExceededError');
            return set.call(this, key, value);
        });
        expect(Game.saveGame()).toBe(false);
        expect(Game._readSaveRaw()).toBeNull();
        expect(localStorage.getItem(Game.CAMPAIGN_STATE_KEY)).toBe('cleared');
    });

    it.each(['{', 'null', '[]', '{"v":3,"player":{"relics":{}}}'])('retains unrecoverable snapshot %s for export and reports a failed load', raw => {
        const { Game } = active;
        localStorage.setItem(Game._saveKey(), raw);
        localStorage.setItem(Game.CAMPAIGN_STATE_KEY, 'adopted');
        const select = vi.spyOn(Game, 'goToCharSelect');
        expect(Game.loadGame()).toBe(false);
        expect(Game._readSaveRaw()).toBeNull();
        expect(select).not.toHaveBeenCalled();
        expect(localStorage.getItem(Game._saveKey())).toBe(raw);
    });
});

describe('current save round trip', () => {
    it('waits for a successful travel save and keeps a single pre-travel map even after a reload', async () => {
        const { Game, STATE } = active;
        Game.currentState = STATE.MAP;
        Game.map.currentIdx = 'start';
        const rest = Game.map.nodes[1];
        Object.assign(rest, { type: 'rest', restKind: 'split', watched: true, connections: ['shop'] });
        Game.map.nodes.push({ id: 'shop', type: 'shop', status: 'locked', x: 50, y: 50, connections: [] });
        const before = Game.techFragments;
        expect(Game.saveGame()).toBe(true);
        const baseline = Game._readSaveRaw();
        const enter = vi.spyOn(Game, '_enterNodeInstance');
        const set = Storage.prototype.setItem;
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const fault = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
            if (key === Game._saveKey()) throw new DOMException('Full', 'QuotaExceededError');
            return set.call(this, key, value);
        });
        Game.visitNode(rest);
        Game.visitNode(rest);
        expect(enter).not.toHaveBeenCalled();
        expect(Game._readSaveRaw()).toBe(baseline);
        fault.mockRestore();
        Game._retrySave();
        Game._retrySave();
        expect(enter).toHaveBeenCalledTimes(1);
        const saved = JSON.parse(Game._readSaveRaw());
        expect(saved).toMatchObject({ currentIdx: 'fight', fragments: before + 5,
            checkpoint: { type: 'rest' }, completedNode: { currentIdx: 'start', fragments: before, checkpoint: null } });
        expect(saved.completedNode.map.nodes[1].watched).toBe(true);
        expect(saved.map.nodes[1].watched).toBe(false);

        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        const resumed = fresh.Game;
        expect(resumed.loadGame()).toBe(true);
        expect(resumed.saveGame()).toBe(true);
        expect(JSON.parse(resumed._readSaveRaw()).completedNode).toEqual(saved.completedNode);
        expect(document.querySelector('#screen-rest.active')).not.toBeNull();
        resumed.handleRest('split', 2);
        expect(resumed.techFragments).toBe(before + 45);
        expect(resumed.map.nodes[2].status).toBe('available');
        expect(resumed.currentState).toBe(STATE.MAP);
        expect(resumed._campaignCheckpoint).toBeNull();
        resumed.visitNode(resumed.map.nodes[2]);
        const next = JSON.parse(resumed._readSaveRaw());
        expect(next).toMatchObject({ currentIdx: 'shop', checkpoint: { type: 'shop' },
            completedNode: { currentIdx: 'fight', fragments: before + 45, checkpoint: null } });
        expect(next.completedNode.map.nodes[1].status).toBe('completed');
        expect(next.completedNode.completedNode ?? null).toBeNull();
    });

    it('suppresses same-document automatic resume only after an explicit Save and Return', async () => {
        const { Game } = active;
        expect(Game.saveAndReturn()).toBe(true);
        expect(Game.hasCampaignSave()).toBe(true);
        expect(Game.shouldAutoResumeCampaign()).toBe(false);
        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        expect(fresh.Game.shouldAutoResumeCampaign()).toBe(true);
        expect(fresh.Game.loadGame()).toBe(true);
    });

    it('saves a first-launch lesson through its own persistence path without replacing an existing campaign', () => {
        const { Game } = active;
        Game.saveGame();
        const original = Game._readSaveRaw();
        Game._firstLaunchSession = true;
        Game._practiceSession = true;
        Game._saveFirstLaunchLesson = vi.fn(() => true);
        expect(Game.saveGame()).toBe(true);
        expect(Game._saveFirstLaunchLesson).toHaveBeenCalledTimes(1);
        expect(Game._readSaveRaw()).toBe(original);
    });

    it('leaves teaching through its wrapper after saving the lesson on explicit return', () => {
        const { Game } = active;
        Game._firstLaunchSession = true;
        Game._practiceSession = true;
        const calls = [];
        Game._saveFirstLaunchLesson = vi.fn(() => { calls.push('save'); return true; });
        Game._exitFirstLaunchTutorial = vi.fn(() => calls.push('exit'));
        expect(Game.saveAndReturn()).toBe(true);
        expect(calls).toEqual(['save', 'exit']);
        expect(Game._readSaveRaw()).toBeNull();
    });

    it.each(['combat', 'elite', 'boss'])('cold-resumes an active %s from its entry HP and the same enemy at turn one', async type => {
        const { Game, STATE } = active;
        Game.currentState = STATE.MAP;
        Game.map.nodes[1].type = type;
        Game.player.currentHp = 17;
        const entering = Game.startCombat(type);
        await vi.advanceTimersByTimeAsync(3500);
        await entering;
        const enemyName = Game.enemy.name;
        const saved = JSON.parse(Game._readSaveRaw());
        expect(saved.checkpoint).toMatchObject({ kind: 'combat', type, enemyName });
        expect(saved.player.hp).toBe(17);
        Game.player.currentHp = 1;
        Game.techFragments = 999;
        Game.turnCount = 8;
        Game.runStats.totalDamage = 999;
        Game.saveGame();
        expect(JSON.parse(Game._readSaveRaw()).player.hp).toBe(17);
        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        expect(fresh.Game.loadGame()).toBe(true);
        await vi.advanceTimersByTimeAsync(3500);
        expect(fresh.Game.currentState).toBe(STATE.COMBAT);
        expect(fresh.Game.enemy.name).toBe(enemyName);
        expect(fresh.Game.enemy.currentHp).toBe(fresh.Game.enemy.maxHp);
        expect(fresh.Game.player.currentHp).toBe(17);
        expect(fresh.Game.turnCount).toBe(1);
        expect(fresh.Game.techFragments).toBe(saved.fragments);
        expect(fresh.Game.runStats.totalDamage || 0).toBe(saved.runStats.totalDamage || 0);
        expect(fresh.Game.inputLocked).toBe(false);
    });

    it('restarts an infested Sector 4 encounter with the same enemy and bonus maximum HP', async () => {
        const { Game, STATE } = active;
        Game.sector = 4;
        Game.currentState = STATE.MAP;
        Game.map.currentIdx = 'start';
        const node = Game.map.nodes[1];
        node.infested = true;
        Game.visitNode(node);
        await vi.advanceTimersByTimeAsync(3500);
        expect(Game.enemy.infested).toBe(true);
        const name = Game.enemy.name;
        const maxHp = Game.enemy.maxHp;
        expect(JSON.parse(Game._readSaveRaw()).map.nodes[1].infested).toBe(true);
        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        expect(fresh.Game.loadGame()).toBe(true);
        await vi.advanceTimersByTimeAsync(3500);
        expect(fresh.Game.enemy).toMatchObject({ name, maxHp, currentHp: maxHp, infested: true });
    });

    it.each(['shop', 'rest'])('restores a %s shop with the same offers, purchases and currency', async nodeType => {
        const { Game, STATE } = active;
        Game.currentState = STATE.MAP;
        Game.map.nodes[1].type = nodeType;
        Game.techFragments = 1000;
        if (nodeType === 'rest') {
            // A pre-update Tinker fallback can still have an open shop.
            Game._campaignCheckpoint = { kind: 'instance', nodeId: 'fight', type: 'shop' };
            Game._enterNodeInstance(Game.map.nodes[1], Game._campaignCheckpoint);
        } else Game.visitNode(Game.map.nodes[1]);
        Game.renderShop();
        const item = Game.shopInventory.find(item => item.type === 'item');
        const fragments = Game.techFragments;
        const card = document.querySelectorAll('#shop-grid .shop-item')[Game.shopInventory.indexOf(item)];
        card.click();
        expect(item.purchased).toBeFalsy();
        expect(Game.techFragments).toBe(fragments);
        document.querySelector('#shop-purchase-confirm').click();
        expect(item.purchased).toBe(true);
        expect(Game.techFragments).toBe(fragments - item.cost);
        const checkpoint = JSON.parse(Game._readSaveRaw());
        const offers = Game.shopInventory.map(item => [item.id || item.key, item.cost, !!item.purchased]);
        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        const traverse = vi.spyOn(fresh.Game, '_consumeSectorMapSpecials');
        expect(fresh.Game.loadGame()).toBe(true);
        expect(fresh.Game.currentState).toBe(STATE.SHOP);
        expect(fresh.Game.techFragments).toBe(checkpoint.fragments);
        expect(fresh.Game.shopInventory.map(item => [item.id || item.key, item.cost, !!item.purchased])).toEqual(offers);
        expect(fresh.Game.shopInventory.filter(item => item.type === 'item').every(item => typeof item.action === 'function')).toBe(true);
        expect(traverse).not.toHaveBeenCalled();
    });

    it('never charges an abandoned or outdated workshop quote', () => {
        const { Game, STATE } = active;
        Game.currentState = STATE.MAP;
        Game.map.nodes[1].type = 'shop';
        Game.techFragments = 500;
        Game.visitNode(Game.map.nodes[1]);
        const item = Game.shopInventory[0];
        const card = document.querySelector('#shop-grid .shop-item');
        card.click();
        expect(Game.handleBackPress()).toBe(true);
        expect(document.querySelector('#shop-purchase')).toBeNull();
        card.click();
        item.cost *= 2;
        document.querySelector('#shop-purchase-confirm').click();
        expect(item.purchased).toBeFalsy();
        expect(Game.techFragments).toBe(500);
        Game.renderShop();
        document.querySelector('#shop-grid .shop-item').click();
        Game.renderShop();
        document.querySelector('#shop-purchase-confirm').click();
        expect(item.purchased).toBeFalsy();
        expect(Game.techFragments).toBe(500);
    });

    it('saves a Rare exchange atomically and restores its consumed receipt', async () => {
        const { Game, STATE, UPGRADES_POOL } = active;
        const pick = id => ({ ...UPGRADES_POOL.find(module => module.id === id) });
        const sourceIds = ['static_capacitor', 'hologram', 'reckless_drive'];
        const targetId = 'static_field';
        Game.player.relics = sourceIds.map(pick);
        Game.invalidateStackCache();
        Game.currentState = STATE.MAP;
        Game.map.nodes[1].type = 'shop';
        Game.techFragments = 600;
        Game.visitNode(Game.map.nodes[1]);
        Game.generateShop({ stock: [{ type: 'upgrade', key: 'RECKLESS_CHARGE', cost: 500 }] });
        Game.renderShop();
        const upgradeButton = () => document.querySelector('#shop-grid .shop-item');
        expect(upgradeButton().disabled).toBe(false);
        Game._shopExchange = { used: null, rare: [targetId] };
        expect(Game.saveGame()).toBe(true);
        const before = Game._readSaveRaw();
        expect(Game._openModuleExchange('rare')).toBe(true);
        const originalRelics = Game.player.relics;
        const confirm = (indices, id) => Game._commitModuleExchange('rare', indices, id, originalRelics, before);
        const choices = [...document.querySelectorAll('#shop-exchange-targets input')];
        expect(choices.map(choice => choice.value)).toEqual([targetId]);
        expect(confirm([0, 0, 2], targetId)).toBe(false);
        expect(confirm([0, 1, 2], 'instant')).toBe(false);

        const setItem = Storage.prototype.setItem;
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const block = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
            if (key === Game._saveKey()) throw new DOMException('Full', 'QuotaExceededError');
            return setItem.call(this, key, value);
        });
        expect(confirm([0, 1, 2], targetId)).toBe(false);
        expect(Game._readSaveRaw()).toBe(before);
        expect(Game.player.relics.map(module => module.id)).toEqual(sourceIds);
        expect(Game._shopExchange.used).toBeNull();
        expect(Game.stackCount(targetId)).toBe(0);
        block.mockRestore();

        document.querySelector('#save-recovery[open] #retry-save').click();
        expect(Game._readSaveRaw()).toBe(before);
        expect(Game.player.relics.map(module => module.id)).toEqual(sourceIds);
        expect(confirm([0, 1, 2], targetId)).toBe(true);
        expect(confirm([0, 1, 2], targetId)).toBe(false);
        expect(Game.stackCount(targetId)).toBe(1);
        const after = JSON.parse(Game._readSaveRaw());
        expect(after.checkpoint.shop.exchange).toEqual({ used: targetId, rare: [targetId] });
        expect(after.player.relics.map(module => module.id)).toEqual([targetId]);
        expect(upgradeButton().disabled).toBe(true);
        expect(upgradeButton().textContent).toContain('No longer available');
        upgradeButton().onclick();
        expect(Game.player.hasDiceUpgrade('RECKLESS_CHARGE')).toBe(false);
        expect(Game.techFragments).toBe(600);
        expect(after.fragments).toBe(600);

        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        expect(fresh.Game.loadGame()).toBe(true);
        expect(fresh.Game.currentState).toBe(STATE.SHOP);
        expect(fresh.Game.player.relics.map(module => module.id)).toEqual([targetId]);
        expect(fresh.Game._openModuleExchange('rare')).toBe(false);
        expect(upgradeButton().disabled).toBe(true);
        expect(fresh.Game.shopInventory).toEqual([expect.objectContaining({ key: 'RECKLESS_CHARGE', cost: 500 })]);
        fresh.Game.player.addRelic(pick('reckless_drive'));
        fresh.Game.renderShop();
        expect(upgradeButton().disabled).toBe(false);
    });

    it('rechecks the cap on saved Fabricator stock after a Common exchange', () => {
        const { Game, STATE, UPGRADES_POOL } = active;
        const pick = id => ({ ...UPGRADES_POOL.find(module => module.id === id) });
        const targetId = 'minion_core';
        Game.player.relics = ['nano_shield', 'solar_battery', 'loot_bot', targetId].map(pick);
        Game.invalidateStackCache();
        Game.currentState = STATE.MAP;
        Game.map.nodes[1].type = 'shop';
        Game.techFragments = 100;
        Game.visitNode(Game.map.nodes[1]);
        Game.generateShop({ stock: [{ type: 'item', id: targetId, cost: 60 }] });
        Game.renderShop();
        const moduleButton = () => document.querySelector('#shop-grid .shop-item');
        expect(moduleButton().disabled).toBe(false);
        Game._shopExchange = { used: null, common: [targetId] };
        expect(Game.saveGame()).toBe(true);
        const baseline = Game._readSaveRaw();
        expect(Game._commitModuleExchange('common', [0, 1, 2], targetId, Game.player.relics, baseline)).toBe(true);
        expect(moduleButton().disabled).toBe(true);
        moduleButton().onclick();
        expect(Game.stackCount(targetId)).toBe(2);
        expect(Game.techFragments).toBe(100);
        expect(Game.shopInventory[0].purchased).toBeFalsy();
    });

    it('keeps the selected event on refresh before a choice has been made', async () => {
        const { Game, STATE } = active;
        Game.currentState = STATE.MAP;
        Game.map.nodes[1].type = 'event';
        Game.visitNode(Game.map.nodes[1]);
        const title = document.getElementById('event-title').innerText;
        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        expect(fresh.Game.loadGame()).toBe(true);
        expect(fresh.Game.currentState).toBe(STATE.EVENT);
        expect(document.getElementById('event-title').innerText).toBe(title);
    });

    it('generates traversable Sector 2 paths and restores the precise ice after refresh', async () => {
        const { Game, STATE } = active;
        Game.currentState = STATE.MAP;
        Game.sector = 2;
        const random = vi.spyOn(Math, 'random').mockReturnValue(0.25);
        Game.generateMap();
        random.mockRestore();
        const iced = [...Game.map.icedEdges];
        expect(iced.length).toBeGreaterThan(0);
        for (const node of Game.map.nodes.filter(candidate => candidate.connections.length)) {
            expect(node.connections.some(id => !Game.map.icedEdges.has(`${node.id}|${id}`))).toBe(true);
        }
        const [previous, frozen] = iced[0].split('|');
        Game.map.currentIdx = previous;
        const frozenNode = Game.map.nodes.find(node => node.id === frozen);
        frozenNode.status = 'available';
        Game.map.nodes.find(node => node.id === previous).status = 'completed';
        Game.visitNode(frozenNode);
        expect(Game.map.currentIdx).toBe(previous);
        expect(Game.saveGame()).toBe(true);
        expect(JSON.parse(Game._readSaveRaw()).map.icedEdges).toEqual(iced);

        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        expect(fresh.Game.loadGame()).toBe(true);
        expect(fresh.Game.map.icedEdges).toEqual(new Set(iced));
        expect(document.querySelector('.map-path-iced')).not.toBeNull();
        fresh.Game.visitNode(fresh.Game.map.nodes.find(node => node.id === frozen));
        expect(fresh.Game.map.currentIdx).toBe(previous);
    });

    it('keeps the Market stock during a cold reload and accepts one of its real upgrades once', async () => {
        const { Game, STATE } = active;
        Game.currentState = STATE.MAP;
        Game.map.currentIdx = 'start';
        const rest = Game.map.nodes[1];
        Object.assign(rest, { type: 'rest', restKind: 'market' });
        Game.visitNode(rest);
        const stock = JSON.parse(Game._readSaveRaw()).checkpoint.market;
        expect(stock).toHaveLength(2);
        const before = [...Game.player.diceUpgrades];
        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        const resumed = fresh.Game;
        expect(resumed.loadGame()).toBe(true);
        expect(resumed._campaignCheckpoint.market).toEqual(stock);
        resumed.handleRest('market', 'not-in-stock');
        expect(resumed._campaignCheckpoint.market).toEqual(stock);
        resumed.handleRest('market', stock[0]);
        resumed.handleRest('market', stock[0]);
        expect(resumed.player.diceUpgrades).toEqual([...before, stock[0]]);
        expect(JSON.parse(resumed._readSaveRaw()).checkpoint).toBeNull();
    });

    it('banks a kit through a Forge visit, saves the tune and only consumes the kit once', () => {
        const { Game, STATE } = active;
        Game.currentState = STATE.MAP;
        Game.map.currentIdx = 'start';
        Object.assign(Game.player, { maxHp: 40, currentHp: 10 });
        Object.assign(Game.map.nodes[1], { type: 'rest', restKind: 'shrine', connections: ['forge'] });
        Game.map.nodes.push({ id: 'forge', type: 'rest', restKind: 'forge', connections: [], status: 'locked' });
        Game.visitNode(Game.map.nodes[1]);
        const old = Game._campaignCheckpoint;
        Game.handleRest('kit');
        expect(Game.repairKit).toBe(true);
        Game.visitNode(Game.map.nodes[2]);
        Game.handleRest('forge', 'attack', old);
        expect(Game.forgeBoost).toBeNull();
        Game.handleRest('forge', 'attack');
        expect(Game.player.currentHp).toBe(30);
        expect(JSON.parse(Game._readSaveRaw())).toMatchObject({ repairKit: true, forgeBoost: 'attack' });
        Game.useRepairKit();
        document.getElementById('kit-confirm-confirm').click();
        expect(Game.player.currentHp).toBe(40);
        expect(JSON.parse(Game._readSaveRaw())).toMatchObject({ repairKit: false, forgeBoost: 'attack' });
        Game.useRepairKit();
        expect(document.getElementById('kit-confirm')).toBeNull();
    });

    it('ignores rapid inputs on stale map nodes after a rest starts', () => {
        const { Game, STATE } = active;
        Game.currentState = STATE.MAP;
        Game.map.currentIdx = 'start';
        const rest = Game.map.nodes[1];
        rest.type = 'rest';
        rest.restKind = 'split';
        const sibling = { ...rest, id: 'sibling', type: 'event' };
        Game.map.nodes.push(sibling);
        const open = vi.spyOn(Game, '_enterNodeInstance');
        Game.visitNode(rest);
        Game.visitNode(rest);
        Game.visitNode(sibling);
        expect(open).toHaveBeenCalledTimes(1);
        expect(Game.map.currentIdx).toBe(rest.id);
        expect(Game._campaignCheckpoint).toEqual({ kind: 'instance', nodeId: rest.id, type: 'rest' });
        expect(document.querySelector('#screen-rest').classList.contains('active')).toBe(true);
        const before = Game.techFragments;
        Game.handleRest('split', 2);
        Game.handleRest('split', 2);
        expect(Game.techFragments).toBe(before + 40);
    });

    it('settles one event option despite repeat input and restores its completed node', async () => {
        const { Game, STATE } = active;
        Game.currentState = STATE.MAP;
        Game.map.nodes[1].type = 'event';
        Game.visitNode(Game.map.nodes[1]);
        Game.startEvent('ABANDONED CACHE');
        const buttons = [...document.querySelectorAll('#event-options button')];
        const open = buttons.find(button => button.querySelector('.event-option-headline').textContent === 'Open');
        const before = Game.techFragments;
        open.onclick();
        const after = Game.techFragments;
        expect(after).toBeGreaterThan(before);
        for (const button of buttons) {
            expect(button.disabled).toBe(true);
            button.onclick();
        }
        expect(Game.techFragments).toBe(after);
        expect(Game.currentState).toBe(STATE.EVENT);

        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        expect(fresh.Game.loadGame()).toBe(true);
        expect(fresh.Game.currentState).toBe(STATE.MAP);
        expect(fresh.Game.techFragments).toBe(after);
        expect(fresh.Game.map.nodes[1].status).toBe('completed');
    });

    it('restores current run fields in a genuinely fresh module graph', async () => {
        const { Game, STATE } = active;
        Game.currentState = STATE.MAP;
        Game.sector = 6;
        Game._endlessActive = true;
        Game.archiveMode = true;
        Game._archivistFacedThisRun = true;
        Game.techFragments = 77;
        Game.customRunModifiers = new Set(['extra_reroll', 'no_rest']);
        Game.activePacts = new Set(['test_pact']);
        Game.runStats = { turns: 9, totalDamage: 34, highestHit: 21, kills: 3, rerollsUsed: 2,
            criticalHits: 1, perfectBlocks: 2, damageTaken: 13, synergies: ['test'], deaths: 0, bossFightMinionLosses: 0 };
        Game.player.currentHp = 17;
        Game.player.baseMana = 5;
        Game.player.diceUpgrades = ['ATTACK'];
        Game.player.signatureTier = 2;
        Game.saveGame();
        const saved = JSON.parse(Game._readSaveRaw());
        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        fresh.Game.loadGame();
        const actual = fresh.Game;
        expect(actual.currentState).toBe(STATE.MAP);
        expect(actual.player).toMatchObject({ classId: 'tactician', currentHp: 17, maxHp: 30,
            baseMana: 5, diceUpgrades: ['ATTACK'], signatureTier: 2 });
        expect(actual.sector).toBe(6);
        expect(actual.techFragments).toBe(77);
        expect(actual._endlessActive).toBe(true);
        expect(actual.archiveMode).toBe(true);
        expect(actual._archivistFacedThisRun).toBe(true);
        expect([...actual.customRunModifiers]).toEqual(saved.customRunModifiers);
        expect([...actual.activePacts]).toEqual(saved.activePacts);
        expect(actual.runStats).toEqual(saved.runStats);
        expect(actual.map.currentIdx).toBe(saved.currentIdx);
        expect(actual.map.nodes).toMatchObject(saved.map.nodes);
    });
});
