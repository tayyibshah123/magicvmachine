// Imported only by the packaged iOS entry, before edition-storage and main.
// The edition view still owns key names and overlays for tutorial practice.
import { Progress } from './class-progress.js';
import { SaveSync, CAMPAIGN_SCHEMA_VERSION } from './save-sync.js';

const prefix = 'mvm-edition:progression:';
const campaign = prefix + 'mvm_save_v1__A';
const state = prefix + 'mvm_campaign_state_v1';
const resetKey = prefix + 'mvm_ios_reset_v1';
const volatile = new Set(['analytics_lastbuffer', 'analytics_session', 'analytics_install']
    .map(key => prefix + 'mvm_' + key));
const issue = code => Object.assign(new Error(code), { code });

function memory(values, changed) {
    return {
        get length() { return values.size; },
        key(index) { return Array.from(values.keys())[index] ?? null; },
        getItem(key) { return values.get(String(key)) ?? null; },
        setItem(key, value) {
            key = String(key);
            value = String(value);
            if (values.get(key) === value) return;
            values.set(key, value);
            changed?.(key);
        },
        removeItem(key) {
            key = String(key);
            if (values.delete(key)) changed?.(key);
        }
    };
}

function prompt(win, message, label = 'Retry') {
    const doc = win.document;
    const dialog = doc.createElement('dialog');
    dialog.id = 'ios-save-recovery';
    dialog.className = 'checkpoint-dialog';
    dialog.setAttribute('aria-labelledby', 'ios-save-title');
    dialog.innerHTML = '<h2 id="ios-save-title">Progress paused</h2><p role="status"></p>'
        + '<button type="button" id="ios-save-retry" class="btn primary"></button>';
    dialog.querySelector('p').textContent = message;
    dialog.oncancel = event => event.preventDefault();
    const button = dialog.querySelector('button');
    button.textContent = label;
    doc.body.appendChild(dialog);
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open', '');
    button.focus();
    return new Promise(resolve => {
        button.onclick = event => {
            event.stopPropagation();
            button.disabled = true;
            dialog.close?.();
            dialog.remove();
            resolve();
        };
    });
}

async function retry(win, action) {
    while (true) {
        try { return await action(); }
        catch (error) {
            if (error.code === 'STALE') {
                await prompt(win, 'A newer save is available. Reload to keep the latest progress.', 'Reload');
                win.location.reload();
                // Never replay a stale transaction against a different revision.
                return new Promise(() => {});
            }
            const message = error.code === 'NEWER'
                ? 'This progress needs a newer version of the game. Update the app to continue.'
                : error.code === 'DAMAGED'
                    ? 'The game could not open your progress. Your save is still on this phone. Please try again.'
                    : 'Keep the game open. Unlock your phone or free up some space, then try again.';
            await prompt(win, message);
        }
    }
}

function decode(raw) {
    try { return JSON.parse(raw); } catch { return null; }
}

async function openProfile(win, snapshot) {
    if (snapshot?.schema > 1) throw issue('NEWER');
    if (snapshot?.schema !== 1 || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0
        || !snapshot.values || typeof snapshot.values !== 'object' || Array.isArray(snapshot.values)) throw issue('DAMAGED');
    const values = new Map(Object.entries(snapshot.values));
    if ((snapshot.revision === 0) !== (values.size === 0)) throw issue('DAMAGED');
    for (const [key, value] of values) {
        if (!key.startsWith(prefix) || typeof value !== 'string') throw issue('DAMAGED');
    }
    if (values.has(resetKey)) {
        if (values.size !== 1 || values.get(resetKey) !== '1') throw issue('DAMAGED');
        return { values: new Map(), repaired: false };
    }
    const career = values.get(prefix + 'mvm_class_progress_v1');
    if (decode(career)?.v > 1) throw issue('NEWER');
    if (career !== undefined ? !Progress.parse(career)
        : values.has(prefix + 'mvm_profile_ready') || values.has(campaign)) throw issue('DAMAGED');
    const raw = values.get(campaign);
    const save = decode(raw);
    if (save?.v > CAMPAIGN_SCHEMA_VERSION) throw issue('NEWER');
    if (snapshot.recovered) {
        await prompt(win, 'The newest save could not be read. Continue from the previous safe save.', 'Use previous save');
    }
    // Keep the profile and wallet even if just the campaign was damaged.
    // Earlier campaign schemas are migrated by Game.loadGame.
    if (values.get(state) === 'adopted' && !(save?.v < CAMPAIGN_SCHEMA_VERSION) && !SaveSync.isValidSave(save)) {
        const backup = decode(values.get(prefix + 'mvm_campaign_recovery_v1'));
        if (backup?.v > CAMPAIGN_SCHEMA_VERSION) throw issue('NEWER');
        const node = SaveSync.validCompletedNode(save);
        if (!node && !SaveSync.isValidSave(backup)) throw issue('DAMAGED');
        await prompt(win, node ? 'Continue from your last completed map node. Your profile will be kept.'
            : 'Continue from your last safe checkpoint. Your profile will be kept.', 'Recover progress');
        if (raw !== undefined) values.set(prefix + 'mvm_campaign_legacy_A_v1', raw);
        values.set(campaign, JSON.stringify(node ? save.completedNode : backup));
        return { values, repaired: true };
    }
    return { values, repaired: false };
}

async function install(win) {
    const { bridge, snapshot, values, repaired } = await retry(win, async () => {
        const bridge = win.Capacitor?.Plugins?.SaveBridge;
        if (!bridge?.load || !bridge.commit) throw issue('UNAVAILABLE');
        const snapshot = await bridge.load();
        return { bridge, snapshot, ...await openProfile(win, snapshot) };
    });
    let revision = snapshot.revision;
    let dirty = false;
    let pending = null;
    let waiting = 0;
    let resetting = false;
    // Capture synchronous writes together, including a campaign receipt and
    // its class XP, a shop debit and its purchase, or the whole wallet journal.
    async function drain() {
        while (dirty) {
            dirty = false;
            const next = revision + 1;
            const data = resetting ? { [resetKey]: '1' }
                : Object.fromEntries([...values].filter(([key]) => !volatile.has(key)));
            if (!revision && !Object.keys(data).length) continue;
            const snapshot = JSON.stringify({ schema: 1, revision: next, values: data });
            await retry(win, async () => {
                const ack = await bridge.commit({ snapshot });
                if (ack?.revision !== next) throw issue('STALE');
            });
            revision = next;
        }
        pending = null;
    }
    const changed = key => {
        if (volatile.has(key) || (resetting && key !== resetKey)) return;
        dirty = true;
        pending ??= Promise.resolve().then(drain);
    };
    // Controls that lead out of a checkpoint remain inert until all revisions
    // are on disk. A failed write holds the same transition through Retry.
    const block = event => {
        if ((!waiting && !win.document.getElementById('ios-save-recovery'))
            || event.target?.closest?.('#ios-save-recovery')) return;
        if (event.cancelable) event.preventDefault();
        event.stopImmediatePropagation();
    };
    for (const type of ['pointerdown', 'touchstart', 'mousedown', 'click', 'keydown']) {
        win.addEventListener(type, block, { capture: true, passive: false });
    }
    async function flush() {
        waiting++;
        try { while (pending) await pending; }
        finally { waiting--; }
    }
    const control = {
        get revision() { return revision; },
        flush,
        reset() {
            // Called only after the player confirms Settings > Reset. Keep
            // late pagehide callbacks from writing the old campaign back.
            resetting = true;
            values.clear();
            changed(resetKey);
            return flush();
        },
        defer(next) {
            if (!pending) return false;
            flush().then(next);
            return true;
        }
    };
    if (repaired) {
        changed(campaign);
        await flush();
    }
    // Never read, migrate, or write the WKWebView's browser storage.
    Object.defineProperty(win, '__MVM_NATIVE_STORAGE__', {
        configurable: true, value: { local: memory(values, changed), session: memory(new Map()) }
    });
    Object.defineProperty(win, '__MVM_IOS_STORAGE__', { configurable: true, value: control });
    return control;
}

const installations = new WeakMap();
export function installIOSStorage(win = window) {
    if (!installations.has(win)) installations.set(win, install(win));
    return installations.get(win);
}
export async function flushIOSStorage(win = window) {
    const installed = await installations.get(win);
    await installed?.flush();
}
