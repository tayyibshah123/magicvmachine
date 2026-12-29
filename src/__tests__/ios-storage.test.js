import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushIOSStorage, installIOSStorage } from '../services/ios-storage.js';
import { installEditionStorage, editionPrefix } from '../services/edition-storage.js';
import { Progress } from '../services/class-progress.js';
import { SaveSync, CAMPAIGN_SCHEMA_VERSION } from '../services/save-sync.js';
import { V2_SAVE, saveFixture } from './helpers/save-fixtures.js';

const key = name => editionPrefix('progression') + 'mvm_' + name;
const fresh = () => ({ schema: 1, revision: 0, values: {} });
const campaign = key('save_v1__A');
const profile = key('class_progress_v1');
const frames = [];

// A separate WebView per launch. Never substitute the page's browser store
// for the native data, even when a native method is temporarily unavailable.
function createPhone(snapshot = fresh()) {
    const iframe = document.createElement('iframe');
    document.body.appendChild(iframe);
    const win = iframe.contentWindow;
    frames.push(iframe);
    let disk = snapshot;
    const bridge = {
        load: vi.fn(async () => structuredClone(disk)),
        commit: vi.fn(async ({ snapshot }) => {
            const next = JSON.parse(snapshot);
            if (next.revision !== disk.revision + 1) throw Object.assign(new Error(), { code: 'STALE' });
            disk = next;
            return { revision: next.revision };
        })
    };
    win.Capacitor = { Plugins: { SaveBridge: bridge } };
    async function open() {
        const control = await installIOSStorage(win);
        installEditionStorage(win, 'progression');
        vi.stubGlobal('localStorage', win.localStorage);
        return control;
    }
    return { win, bridge, open, read: () => structuredClone(disk) };
}
async function recovery(win) {
    const find = () => win.document.querySelector('#ios-save-recovery[open] #ios-save-retry');
    await vi.waitFor(() => expect(find()).toBeTruthy(), { interval: 5 });
    return find();
}

afterEach(() => {
    vi.unstubAllGlobals();
    for (const frame of frames.splice(0)) frame.remove();
    vi.restoreAllMocks();
});

describe('iOS durable progress', () => {
    it('installs once, ignores browser storage and isolates practice, session and diagnostics', async () => {
        const phone = createPhone();
        const browser = phone.win.localStorage;
        browser.setItem(key('sparks'), '999');
        try {
            const control = await phone.open();
            expect(await installIOSStorage(phone.win)).toBe(control);
            expect(phone.bridge.load).toHaveBeenCalledTimes(1);
            expect(localStorage.length).toBe(0);
            expect(Progress.open()).toBe(true);
            expect(Progress.xp('tactician')).toBe(0);
            localStorage.setItem('mvm_sparks', '9');
            localStorage.setItem('mvm_analytics_install', 'diagnostic');
            localStorage.setItem('mvm_analytics_lastbuffer', 'trace');
            phone.win.sessionStorage.setItem('session', 'temporary');
            const leave = phone.win.__MVM_PROFILE_SCOPE__.beginPractice();
            localStorage.clear();
            localStorage.setItem('mvm_sparks', '42');
            expect(localStorage.getItem('mvm_sparks')).toBe('42');
            await flushIOSStorage(phone.win);
            leave();
            expect(localStorage.getItem('mvm_sparks')).toBe('9');
            expect(browser.getItem(key('sparks'))).toBe('999');
            expect(phone.read().values).toEqual({
                [key('sparks')]: '9', [key('profile_ready')]: '1',
                [profile]: localStorage.getItem('mvm_class_progress_v1')
            });
            expect(control.revision).toBe(1);
        } finally { browser.removeItem(key('sparks')); }
    });

    it('waits for ordered native acknowledgements before allowing the next action', async () => {
        const phone = createPhone();
        const control = await phone.open();
        const first = Promise.withResolvers();
        const commit = phone.bridge.commit.getMockImplementation();
        phone.bridge.commit.mockImplementationOnce(async data => {
            await first.promise;
            return commit(data);
        });
        localStorage.setItem('mvm_first_launch_v1', 'lesson-one');
        await Promise.resolve();
        localStorage.setItem('mvm_first_launch_v1', 'class-choice');
        const go = vi.fn();
        expect(control.defer(go)).toBe(true);
        expect(phone.bridge.commit).toHaveBeenCalledTimes(1);
        expect(phone.read()).toEqual(fresh());
        const tap = vi.fn();
        phone.win.document.body.onclick = tap;
        phone.win.document.body.click();
        expect(tap).not.toHaveBeenCalled();
        expect(go).not.toHaveBeenCalled();
        first.resolve();
        await control.flush();
        expect(phone.bridge.commit).toHaveBeenCalledTimes(2);
        expect(phone.read().values[key('first_launch_v1')]).toBe('class-choice');
        expect(go).toHaveBeenCalledTimes(1);
        expect(control.defer(go)).toBe(false);
        phone.win.document.body.click();
        expect(tap).toHaveBeenCalledTimes(1);
    });

    it('requires an explicit reset marker and excludes late saves while reloading', async () => {
        const phone = createPhone();
        const control = await phone.open();
        Progress.open();
        localStorage.setItem('mvm_sparks', '30');
        await control.flush();
        for (const name of Object.keys(localStorage)) {
            if (name.startsWith('mvm_')) localStorage.removeItem(name);
        }
        const reset = control.reset();
        localStorage.setItem('mvm_sparks', '30');
        await reset;
        expect(phone.read()).toEqual({ schema: 1, revision: 2, values: { [key('ios_reset_v1')]: '1' } });
        const next = createPhone(phone.read());
        const installed = await next.open();
        expect(localStorage.length).toBe(0);
        expect(Progress.open()).toBe(true);
        await installed.flush();
        expect(next.read().values[key('ios_reset_v1')]).toBeUndefined();
        expect(next.read().values[key('sparks')]).toBeUndefined();
        expect(Progress.xp('tactician')).toBe(0);
        expect(installed.revision).toBe(3);
    });

    it('keeps diagnostics and repeated identical writes out of the native queue', async () => {
        const phone = createPhone();
        const control = await phone.open();
        localStorage.setItem('mvm_perf_tier', 'high');
        await control.flush();
        for (let frame = 1; frame <= 180; frame++) {
            localStorage.setItem('mvm_analytics_lastbuffer', String(frame));
            localStorage.setItem('mvm_perf_tier', 'high');
            await control.flush();
        }
        expect(phone.bridge.commit).toHaveBeenCalledTimes(1);
        expect(phone.read().values).toEqual({ [key('perf_tier')]: 'high' });
    });

    it('retains a failed wallet debit and retries it once along with the owned upgrade', async () => {
        const phone = createPhone();
        const control = await phone.open();
        Progress.open();
        localStorage.setItem('mvm_sparks', '9');
        await control.flush();
        phone.bridge.commit.mockRejectedValueOnce(new Error('disk full'));
        expect(SaveSync.writeWallet({ sparks: '4', upgrades: '["m_life"]' }, 9)).toBe(true);
        const resume = vi.fn();
        expect(control.defer(resume)).toBe(true);
        const retry = await recovery(phone.win);
        expect(phone.read().values[key('sparks')]).toBe('9');
        expect(phone.read().values[key('upgrades')]).toBeUndefined();
        expect(resume).not.toHaveBeenCalled();
        retry.click();
        retry.click();
        await control.flush();
        expect(resume).toHaveBeenCalledTimes(1);
        expect(phone.read().values).toMatchObject({ [key('sparks')]: '4', [key('upgrades')]: '["m_life"]' });
        expect(phone.read().values[key('wallet_pending_v1')]).toBeUndefined();
        expect(phone.bridge.commit.mock.calls[1]).toEqual(phone.bridge.commit.mock.calls[2]);
        expect(control.revision).toBe(2);
    });

    it.each([['combat',100], ['elite',150], ['boss',200]])('keeps the %s offer and one XP receipt across updates', async (type, xp) => {
        const phone = createPhone();
        const control = await phone.open();
        Progress.open();
        const run = { ...V2_SAVE, runStartedAt: 77 };
        const receipt = Progress.plan(run, type);
        const offer = { v: 1, nodeId: 'fight', sector: 1, encounterType: type, status: 'offered',
            payoutState: 'settled', options: ['nano_shield'] };
        const saved = saveFixture(run, { v: CAMPAIGN_SCHEMA_VERSION, pendingReward: offer, lastClassAward: receipt });
        expect(SaveSync.isValidSave(saved)).toBe(true);
        localStorage.setItem('mvm_campaign_state_v1', 'adopted');
        localStorage.setItem('mvm_save_v1__A', JSON.stringify(saved));
        Progress.commit(receipt);
        await control.flush();
        expect(phone.bridge.commit).toHaveBeenCalledTimes(1);
        const again = createPhone(phone.read());
        await again.open();
        expect(Progress.open()).toBe(true);
        const loaded = SaveSync.readJSON('save_v1__A');
        expect(loaded.pendingReward).toEqual(offer);
        Progress.commit(loaded.lastClassAward);
        expect(Progress.xp('tactician')).toBe(xp);
        expect(Progress.plan(run, type)).toBeNull();
        expect(again.bridge.commit).not.toHaveBeenCalled();
    });

    it('reconciles a campaign saved before career credit and a pending wallet', async () => {
        const first = createPhone();
        const control = await first.open();
        Progress.open();
        const award = Progress.plan({ ...V2_SAVE, runStartedAt: 8 }, 'boss');
        localStorage.setItem('mvm_save_v1__A', JSON.stringify({ ...V2_SAVE, lastClassAward: award }));
        localStorage.setItem('mvm_wallet_pending_v1', JSON.stringify({ sparks: '77' }));
        await control.flush();
        const again = createPhone(first.read());
        const restored = await again.open();
        expect(SaveSync.recoverWallet()).toBe(true);
        expect(Progress.open()).toBe(true);
        Progress.commit(SaveSync.readJSON('save_v1__A').lastClassAward);
        Progress.commit(award);
        await restored.flush();
        expect(JSON.parse(again.read().values[profile]).xp.tactician).toBe(200);
        expect(again.read().values[key('sparks')]).toBe('77');
        expect(again.read().values[key('wallet_pending_v1')]).toBeUndefined();
    });

    it('fails closed on read errors, newer schemas, missing careers and malformed profiles', async () => {
        const phone = createPhone();
        phone.bridge.load.mockRejectedValueOnce(new Error('protected data unavailable'))
            .mockResolvedValueOnce({ ...fresh(), schema: 2 })
            .mockResolvedValueOnce({ ...fresh(), revision: 1 })
            .mockResolvedValueOnce({ ...fresh(), revision: 1, values: { [key('profile_ready')]: '1' } })
            .mockResolvedValueOnce({ ...fresh(), revision: 1, values: { [profile]: 'bad' } });
        const opening = phone.open();
        for (const copy of ['Unlock', 'newer version', 'could not open', 'could not open', 'could not open']) {
            const retry = await recovery(phone.win);
            expect(retry.parentElement.textContent).toContain(copy);
            expect(phone.win.__MVM_NATIVE_STORAGE__).toBeUndefined();
            expect(phone.bridge.commit).not.toHaveBeenCalled();
            retry.click();
        }
        await opening;
        expect(phone.bridge.load).toHaveBeenCalledTimes(6);
    });

    it('reloads on a stale write instead of retrying against another profile', async () => {
        const phone = createPhone();
        const control = await phone.open();
        phone.bridge.commit.mockResolvedValueOnce({ revision: 999 });
        localStorage.setItem('mvm_sparks', '2');
        const finish = vi.fn();
        control.defer(finish);
        expect((await recovery(phone.win)).textContent).toBe('Reload');
        expect(finish).not.toHaveBeenCalled();
        expect(control.revision).toBe(0);
        expect(phone.read()).toEqual(fresh());
    });

    it('keeps the last good completed node, wallet, profile and damaged campaign bytes', async () => {
        const first = createPhone();
        const control = await first.open();
        Progress.open();
        localStorage.setItem('mvm_sparks', '11');
        await control.flush();
        const data = first.read();
        const completedNode = saveFixture(V2_SAVE, { runStartedAt: 42, currentIdx: 'start' });
        const bad = JSON.stringify({ v: CAMPAIGN_SCHEMA_VERSION, runStartedAt: 42,
            player: V2_SAVE.player, map: null, completedNode });
        data.values[campaign] = bad;
        data.values[key('campaign_state_v1')] = 'adopted';
        const phone = createPhone(data);
        const opening = phone.open();
        const recover = await recovery(phone.win);
        expect(recover.parentElement.textContent).toContain('last completed map node');
        expect(phone.bridge.commit).not.toHaveBeenCalled();
        recover.click();
        await opening;
        expect(phone.read().values[campaign]).toBe(JSON.stringify(completedNode));
        expect(phone.read().values[key('campaign_legacy_A_v1')]).toBe(bad);
        expect(phone.read().values[key('sparks')]).toBe('11');
        expect(phone.read().values[profile]).toEqual(data.values[profile]);
    });
});
