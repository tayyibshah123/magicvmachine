import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Exercise the real bootstrap and worker listeners without starting the game.
vi.mock('../game.js', () => ({ Game: { init: vi.fn(), currentState: 1 } }));
vi.mock('../services/perf.js', () => ({
    Perf: { detect: vi.fn(), particleQuality: vi.fn(() => 1) }
}));
vi.mock('../effects/particles.js', () => ({ ParticleSys: {} }));
vi.mock('../services/hints.js', () => ({ Hints: { init: vi.fn() } }));
vi.mock('../services/unlocks.js', () => ({ Unlocks: { init: vi.fn() } }));
vi.mock('../services/gesture.js', () => ({ Gesture: { init: vi.fn() } }));
vi.mock('../services/native-back.js', () => ({ NativeBack: { init: vi.fn() } }));
vi.mock('../services/native-splash.js', () => ({ NativeSplash: { hide: vi.fn() } }));

let browserWindow;
let workers;
let registration;
let reload;

beforeEach(async () => {
    vi.resetModules();
    const { Game } = await import('../game.js');
    Game.currentState = 1;
    vi.useFakeTimers();
    document.body.innerHTML = `
        <div id="sw-update-banner" class="hidden">
            <button id="btn-sw-refresh">Refresh</button>
            <button id="btn-sw-dismiss">Dismiss</button>
        </div>
    `;
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('mvm_analytics_consent', 'granted');
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete');

    registration = Object.assign(new EventTarget(), {
        installing: null,
        waiting: null,
        update: vi.fn()
    });
    vi.spyOn(registration, 'addEventListener');
    workers = Object.assign(new EventTarget(), {
        controller: null,
        register: vi.fn().mockResolvedValue(registration)
    });
    reload = vi.fn();
    browserWindow = Object.assign(new EventTarget(), {
        location: { href: 'http://localhost/', reload }
    });
    vi.stubGlobal('window', browserWindow);
    vi.stubGlobal('navigator', { serviceWorker: workers });
    vi.stubGlobal('requestAnimationFrame', vi.fn(callback => {
        callback(0);
        return 1;
    }));
});

afterEach(() => {
    browserWindow.MVMConsent?.write(false);
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
});

async function loadBootstrap(controller = null) {
    workers.controller = controller;
    await import('../../main.js');
    browserWindow.dispatchEvent(new Event('load'));
    // The registration promise installs updatefound listeners asynchronously.
    await vi.advanceTimersByTimeAsync(0);
    expect(workers.register).toHaveBeenCalledWith('./service-worker.js');
    expect(registration.addEventListener).toHaveBeenCalledWith('updatefound', expect.any(Function));
}

function takeControl(controller) {
    if (!(controller instanceof EventTarget)) {
        controller = Object.assign(new EventTarget(), { state: 'activated' }, controller);
    }
    workers.controller = controller;
    workers.dispatchEvent(new Event('controllerchange'));
}

function finishInstallingWorker() {
    const installing = Object.assign(new EventTarget(), { state: 'installing' });
    registration.installing = installing;
    registration.dispatchEvent(new Event('updatefound'));
    installing.state = 'installed';
    installing.dispatchEvent(new Event('statechange'));
}

describe('browser service-worker lifecycle', () => {
    it('blocks a new document until its older controller releases the previous save format', async () => {
        const { Game } = await import('../game.js');
        Game.init.mockClear();
        const prompts = [];
        Game._showSaveProblem = vi.fn((message, retry, label) => { prompts.push({ message, retry, label }); return false; });
        registration.waiting = { postMessage: vi.fn() };
        workers.getRegistration = vi.fn().mockResolvedValue(registration);
        try {
            await loadBootstrap({ scriptURL: new URL('../../service-worker.js', import.meta.url).href, postMessage() {} });
            await vi.advanceTimersByTimeAsync(2100);
            expect(Game.init).not.toHaveBeenCalled();
            expect(prompts[0].label).toBe('Finish update');
            prompts[0].retry();
            expect(registration.waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
            expect(Game.init).not.toHaveBeenCalled();
            takeControl({ state: 'activated' });
            expect(reload).toHaveBeenCalledOnce();
        } finally { delete Game._showSaveProblem; }
    });

    it('treats a parent worker handing control to a nested edition as a first installation', async () => {
        const childWorker = new URL('../../service-worker.js', import.meta.url).href;
        await loadBootstrap({ scriptURL: 'https://game.example/service-worker.js' });
        finishInstallingWorker();
        expect(document.getElementById('sw-update-banner').classList.contains('hidden')).toBe(true);
        takeControl({ scriptURL: childWorker, version: 'first' });
        expect(reload).not.toHaveBeenCalled();
        takeControl({ scriptURL: childWorker, version: 'second' });
        expect(reload).toHaveBeenCalledTimes(1);
    });
    it('reloads once when the controller of an already controlled page is replaced', async () => {
        await loadBootstrap({ version: 'previous build' });

        takeControl({ version: 'new build' });
        workers.dispatchEvent(new Event('controllerchange'));

        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('ignores notifications that leave the same worker in control', async () => {
        const controller = Object.assign(new EventTarget(), { state: 'activated' });
        await loadBootstrap(controller);

        takeControl(controller);

        expect(reload).not.toHaveBeenCalled();
    });

    it('still reloads for an update after the first claim in the same session', async () => {
        await loadBootstrap();
        takeControl({ version: 'first install' });
        expect(reload).not.toHaveBeenCalled();

        takeControl({ version: 'later update' });
        workers.dispatchEvent(new Event('controllerchange'));

        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('does not offer an update banner during a fresh installation', async () => {
        await loadBootstrap();

        finishInstallingWorker();

        expect(document.getElementById('sw-update-banner').classList.contains('hidden')).toBe(true);
    });

    it('keeps the banner hidden if first control arrives before the installed event', async () => {
        await loadBootstrap();
        const worker = Object.assign(new EventTarget(), { state: 'installing' });
        registration.installing = worker;
        registration.dispatchEvent(new Event('updatefound'));
        takeControl(worker);
        worker.state = 'installed';
        worker.dispatchEvent(new Event('statechange'));
        const banner = document.getElementById('sw-update-banner');
        expect(banner.classList.contains('hidden')).toBe(true);
        expect(reload).not.toHaveBeenCalled();

        registration.waiting = { postMessage: vi.fn() };
        finishInstallingWorker();
        expect(banner.classList.contains('hidden')).toBe(false);
    });

    it('offers refresh for an update and asks the waiting worker to activate', async () => {
        await loadBootstrap({ version: 'previous build' });
        registration.waiting = { postMessage: vi.fn() };

        finishInstallingWorker();
        expect(document.getElementById('sw-update-banner').classList.contains('hidden')).toBe(false);
        document.getElementById('btn-sw-refresh').click();

        expect(registration.waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
        expect(reload).not.toHaveBeenCalled();
        takeControl({ version: 'new build' });
        expect(reload).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1000);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('waits for activation before reloading and leaves refresh retryable', async () => {
        await loadBootstrap({ version: 'previous build' });
        registration.waiting = { postMessage: vi.fn() };
        finishInstallingWorker();

        document.getElementById('btn-sw-refresh').click();
        expect(registration.waiting.postMessage).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1000);
        expect(reload).not.toHaveBeenCalled();
        expect(registration.waiting.postMessage).toHaveBeenCalledTimes(2);

        const replacement = Object.assign(new EventTarget(), { state: 'activating' });
        takeControl(replacement);
        expect(reload).not.toHaveBeenCalled();
        replacement.state = 'activated';
        replacement.dispatchEvent(new Event('statechange'));
        replacement.dispatchEvent(new Event('statechange'));

        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('offers an already waiting worker on an existing controlled launch', async () => {
        registration.waiting = { postMessage: vi.fn() };
        await loadBootstrap({ version: 'previous build' });
        expect(document.getElementById('sw-update-banner').classList.contains('hidden')).toBe(false);
        document.getElementById('btn-sw-refresh').click();
        expect(registration.waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
        expect(reload).not.toHaveBeenCalled();
    });

    it('dismisses an update without activating or reloading it', async () => {
        await loadBootstrap({ version: 'previous build' });
        registration.waiting = { postMessage: vi.fn() };
        finishInstallingWorker();
        document.getElementById('btn-sw-dismiss').click();
        await vi.advanceTimersByTimeAsync(240);
        expect(document.getElementById('sw-update-banner').classList.contains('hidden')).toBe(true);
        expect(registration.waiting.postMessage).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
    });

    it('keeps playing and retries when a background update fetch fails', async () => {
        await loadBootstrap({ version: 'current build' });
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
        registration.update.mockRejectedValueOnce(new TypeError('Worker script fetch failed'));

        await vi.advanceTimersByTimeAsync(60000);
        expect(registration.update).toHaveBeenCalledTimes(1);
        expect(document.getElementById('sw-update-banner').classList.contains('hidden')).toBe(true);
        expect(reload).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(60000);
        expect(registration.update).toHaveBeenCalledTimes(2);
        expect(reload).not.toHaveBeenCalled();
    });

    it('checks for updates only while the document is visible', async () => {
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        await loadBootstrap({ version: 'previous build' });
        await vi.advanceTimersByTimeAsync(60000);
        expect(registration.update).not.toHaveBeenCalled();
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
        await vi.advanceTimersByTimeAsync(60000);
        expect(registration.update).toHaveBeenCalledTimes(1);
    });
});

describe('real local diagnostics bootstrap', () => {
    it('records a local session on first launch without a prompt or a navigation', async () => {
        localStorage.removeItem('mvm_analytics_consent');
        await loadBootstrap();
        await vi.advanceTimersByTimeAsync(2000);
        const { Analytics } = await import('../services/analytics.js');
        expect(browserWindow.MVMConsent.read()).toBe(true);
        expect(document.getElementById('analytics-consent-banner')).toBeNull();
        expect(localStorage.getItem('mvm_analytics_consent')).toBeNull();
        expect(localStorage.getItem('mvm_analytics_install')).toMatch(/^inst_/);
        expect(sessionStorage.getItem('mvm_analytics_session')).toMatch(/^sess_/);
        expect(Analytics.recent().map(event => event.name)).toEqual(['session_start']);
        expect(reload).not.toHaveBeenCalled();
    });

    it('respects a decline recorded before launch and starts recording only after changing Settings', async () => {
        localStorage.setItem('mvm_analytics_consent', 'denied');
        await loadBootstrap();
        const { Analytics } = await import('../services/analytics.js');
        expect(browserWindow.MVMConsent.read()).toBe(false);
        expect(Analytics.recent()).toEqual([]);
        expect(localStorage.getItem('mvm_analytics_install')).toBeNull();
        expect(sessionStorage.getItem('mvm_analytics_session')).toBeNull();

        browserWindow.MVMConsent.write(true);
        Analytics.emit('run_start', { class: 'tactician' });
        expect(Analytics.recent(1)[0].name).toBe('run_start');
        expect(localStorage.getItem('mvm_analytics_consent')).toBe('granted');
        const before = Analytics.recent().length;
        browserWindow.MVMConsent.write(false);
        Analytics.emit('combat_start');
        expect(Analytics.recent()).toHaveLength(before);
        expect(localStorage.getItem('mvm_analytics_consent')).toBe('denied');
    });

    it('starts one analytics session across repeated Settings toggles', async () => {
        localStorage.removeItem('mvm_analytics_consent');
        await loadBootstrap();
        const { Analytics } = await import('../services/analytics.js');
        const session = sessionStorage.getItem('mvm_analytics_session');
        browserWindow.MVMConsent.write(false);
        browserWindow.MVMConsent.write(true);
        expect(sessionStorage.getItem('mvm_analytics_session')).toBe(session);
        expect(Analytics.recent().filter(event => event.name === 'session_start')).toHaveLength(1);
    });
});
