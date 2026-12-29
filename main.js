// Install the edition's storage view before any game module reads its profile.
import './src/services/edition-storage.js';
import { Game } from './src/game.js';
import { APP_CACHE_KEY, APP_CACHE_PREFIX } from './src/version.js';
import { AudioMgr } from './src/audio.js';
import { Analytics } from './src/services/analytics.js';
import { Perf } from './src/services/perf.js';
import { ParticleSys } from './src/effects/particles.js';
import { Hints } from './src/services/hints.js';
import { Unlocks } from './src/services/unlocks.js';
import { Gesture } from './src/services/gesture.js';
import { NativeBack } from './src/services/native-back.js';
import { NativeSplash } from './src/services/native-splash.js';
import { OfflineAudio } from './src/services/offline-audio.js';
import { createLocalDiagnosticsPreference } from './src/services/consent.js';

// Detect device perf tier BEFORE Game.init so the game can read `Perf.tier`.
const iosApp = !!window.__MVM_IOS_STORAGE__;
Perf.detect();
ParticleSys.quality = Perf.particleQuality();

// Set the diagnostics preference before the game can record any events.
window.MVMConsent = createLocalDiagnosticsPreference();
if (!iosApp) window.MVMOfflineAudio = OfflineAudio;

Hints.init();
Unlocks.init();

// Add client-side crashes to the local troubleshooting log.
// Skip known browser-extension / cross-origin noise so the log
// isn't dominated by Brave/Firefox iOS reader-mode, Grammarly, or ResizeObserver
// notifications we can't fix.
const EXT_NOISE_RE = /__firefox__|__gCrWeb|__gBleyer|webkit\.messageHandlers|Grammarly|__REACT_DEVTOOLS_|__REDUX_DEVTOOLS_|ResizeObserver loop/i;
const isNoiseMessage = (msg) => {
    const s = String(msg || '');
    if (s === 'Script error.' || s === 'Script error') return true;
    return EXT_NOISE_RE.test(s);
};
window.addEventListener('error', (e) => {
    const msg = e && (e.message || (e.error && e.error.message));
    if (isNoiseMessage(msg)) return;
    const src = String((e && e.filename) || '');
    if (/^(chrome|moz|safari-web|brave|webkit-masked)-extension:/i.test(src)) return;
    Analytics.emit('error_client', {
        where: 'window.onerror',
        message: String(msg),
        stack: String(e && e.error && e.error.stack).slice(0, 500)
    });
});
window.addEventListener('unhandledrejection', (e) => {
    const msg = e && e.reason && (e.reason.message || e.reason);
    if (isNoiseMessage(msg)) return;
    Analytics.emit('error_client', {
        where: 'unhandledrejection',
        message: String(msg),
        stack: String(e && e.reason && e.reason.stack).slice(0, 500)
    });
});

// Landscape-hint dismiss handler — moved here from an inline onclick= attribute
// so we stay CSP-clean for App Store / Capacitor wrapping.
function wireLandscapeHint() {
    const hint = document.getElementById('landscape-hint');
    if (!hint) return;
    const dismiss = () => hint.classList.add('dismissed');
    hint.addEventListener('click', dismiss);
    hint.addEventListener('touchstart', dismiss, { passive: true });
}

function bootGame() {
  Game.init();
  if (!iosApp) OfflineAudio.init();
  wireLandscapeHint();
  Gesture.init();
  if (!iosApp) NativeBack.init();
}

// Network-first navigation can deliver a new game to a tab still owned by
// the previous worker. That older game saves on pagehide, so let the player
// activate the update across tabs before opening a newer save format.
async function bootCompatibleGame() {
    if (iosApp) return bootGame();
    const workers = navigator.serviceWorker;
    const active = workers?.controller;
    if (!active?.scriptURL || active.scriptURL !== new URL('./service-worker.js', import.meta.url).href
        || !workers.getRegistration || typeof MessageChannel === 'undefined') return bootGame();
    const matches = await new Promise(resolve => {
        const channel = new MessageChannel();
        const finish = ok => {
            clearTimeout(timer);
            channel.port1.close();
            resolve(ok);
        };
        const timer = setTimeout(() => finish(null), 2000);
        channel.port1.onmessage = e => finish(e.data?.cache === APP_CACHE_KEY);
        try { active.postMessage({ type: 'SHELL_VERSION' }, [channel.port2]); }
        catch (_) { finish(null); }
    });
    if (matches && workers.controller === active) return bootGame();
    if (workers.controller !== active) return reloadForServiceWorkerUpdate();
    let reg;
    try { reg = await workers.getRegistration(); } catch (_) {}
    if (!reg) return bootGame();
    // A cold, offline worker may take longer to wake up. The only installed
    // cache for this scope can confirm its version without a network call.
    if (matches === null && !reg.waiting && !reg.installing && reg.active === active) {
        try {
            const scope = new URL(reg.scope).pathname + '|';
            const shells = (await caches.keys()).filter(key => key.startsWith(scope + APP_CACHE_PREFIX));
            if (shells.length === 1 && shells[0] === scope + APP_CACHE_KEY) return bootGame();
        } catch (_) {}
    }
    const message = 'Another tab may still be running the previous version. Finish the update in all tabs before playing to keep your progress safe.';
    const activate = () => {
        if (workers.controller !== active) return reloadForServiceWorkerUpdate();
        if (!reg.waiting) {
            bootCompatibleGame();
            return false;
        }
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        // Keep the page inert until the new worker has finished taking over.
        return Game._showSaveProblem('Finishing the update. This page will reopen when it is ready.', activate, 'Check again');
    };
    Game._showSaveProblem(message, activate, reg.waiting ? 'Finish update' : 'Check again');
    const ready = () => {
        const button = document.getElementById('retry-save');
        if (button && reg.waiting) button.textContent = 'Finish update';
    };
    reg.installing?.addEventListener('statechange', ready);
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', ready));
    ready();
}
// Hide the native splash on the first paint after DOMContentLoaded —
// the intro overlay is part of the document, so by the time the
// browser has painted once it's already on-screen and the splash can
// fade out without exposing a blank canvas. Decoupled from Game.init()
// so an init throw / slow path doesn't strand the splash.
function dismissNativeSplashOnFirstPaint() {
  requestAnimationFrame(() => NativeSplash.hide());
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    dismissNativeSplashOnFirstPaint();
    bootCompatibleGame();
  });
} else {
  dismissNativeSplashOnFirstPaint();
  bootCompatibleGame();
}

// Register the service worker for offline play (PWA) + handle updates.
// Without an update-aware handler, the SW activates new versions
// silently and the running tab keeps serving stale cached code until
// the player manually refreshes. The new flow:
//   1. Register the SW on window 'load'
//   2. Watch for `updatefound` on the registration
//   3. When the installing worker reaches `installed` AND there's an
//      existing controller (i.e., this is an UPDATE, not a fresh
//      install), show the #sw-update-banner
//   4. Refresh button asks the waiting worker to activate
//   5. controllerchange ignores the first worker claiming this page,
//      then reloads when an existing worker is replaced (including
//      updates triggered by another tab) to keep code in sync
let reloadingForServiceWorkerUpdate = false;
let updateBannerTimeout;
const ownWorkerUrl = new URL('./service-worker.js', import.meta.url).href;
function isOwnController(controller) {
    // A first visit to /guided/ can initially be controlled by Stable's
    // parent-scope worker. Its replacement is the child's first install,
    // not an update that should refresh onboarding.
    return !!controller && (!controller.scriptURL || controller.scriptURL === ownWorkerUrl);
}
function reloadForServiceWorkerUpdate() {
    if (reloadingForServiceWorkerUpdate) return;
    reloadingForServiceWorkerUpdate = true;
    clearTimeout(updateBannerTimeout);
    window.location.reload();
}

if (!iosApp && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./service-worker.js').then(reg => {
            // A browser can disable registration while exposing the API.
            if (!reg) return;
            OfflineAudio.start(reg);
            if (reg.waiting && isOwnController(navigator.serviceWorker.controller)) showUpdateBanner(reg);
            // An existing Guided installation needs its own retirement update.
            const retiredScope = new URL('guided/', import.meta.url).href;
            navigator.serviceWorker.getRegistration?.(retiredScope).then(retired => {
                if (retired?.scope === retiredScope) return retired.update();
            }).catch(() => {});

            // updatefound fires when a new SW is being installed.
            reg.addEventListener('updatefound', () => {
                const newWorker = reg.installing;
                if (!newWorker) return;
                newWorker.addEventListener('statechange', () => {
                    // Only show the banner when the new worker is
                    // INSTALLED and there's already an active
                    // controller (so this is an update, not first
                    // install). On first install navigator.serviceWorker
                    // .controller is null — we don't want to show
                    // "REFRESH" before the player has even loaded once.
                    if (newWorker.state === 'installed'
                        && isOwnController(navigator.serviceWorker.controller)) {
                        showUpdateBanner(reg);
                    }
                });
            });
            // Periodic background check (every 60s) for new builds
            // beyond the initial registration check. Important for
            // installed PWAs that stay open across multiple sessions
            // — without this, players on long sessions never see
            // updates until the next cold launch. Skipped while the
            // tab is hidden so a backgrounded PWA doesn't keep
            // pinging the server (mobile battery / data usage).
            setInterval(async () => {
                if (document.visibilityState !== 'visible') return;
                // A failed network check leaves the installed game playable.
                try { await reg.update(); } catch (_) {}
            }, 60000);
        }).catch(err => {
            console.warn('Service worker registration failed:', err);
        });

        // clients.claim() also fires controllerchange on a FIRST install.
        // Reloading then interrupts onboarding as soon as the
        // offline download finishes. Only reload when a worker that was
        // already controlling this page is replaced by a different one.
        // Track the first claim so later updates in this session still
        // reload, and guard against duplicate update notifications.
        let currentController = navigator.serviceWorker.controller;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            const previousController = currentController;
            currentController = navigator.serviceWorker.controller;
            if (!isOwnController(previousController) || !isOwnController(currentController)
                || previousController === currentController) return;
            const replacement = currentController;
            const finishTakeover = () => {
                if (replacement.state === 'activated') {
                    replacement.removeEventListener('statechange', finishTakeover);
                    if (navigator.serviceWorker.controller === replacement) reloadForServiceWorkerUpdate();
                } else if (replacement.state === 'redundant') {
                    replacement.removeEventListener('statechange', finishTakeover);
                }
            };
            replacement.addEventListener('statechange', finishTakeover);
            finishTakeover();
        });
    });
}

function showUpdateBanner(reg) {
    const banner = document.getElementById('sw-update-banner');
    if (!banner) return;
    banner.classList.remove('hidden');
    requestAnimationFrame(() => banner.classList.add('active'));
    const refreshBtn = document.getElementById('btn-sw-refresh');
    const dismissBtn = document.getElementById('btn-sw-dismiss');
    const onDismiss = () => {
        banner.classList.remove('active');
        clearTimeout(updateBannerTimeout);
        updateBannerTimeout = setTimeout(() => banner.classList.add('hidden'), 240);
    };
    clearTimeout(updateBannerTimeout);
    if (refreshBtn) refreshBtn.onclick = async () => {
        // The registration's waiting slot can lag the installing worker's
        // statechange. Read it again if Refresh arrived during that handoff.
        const getWaiting = async () => {
            try { return (await navigator.serviceWorker.getRegistration())?.waiting; } catch (_) { return null; }
        };
        const waiting = reg.waiting || await getWaiting();
        if (!waiting) return;
        AudioMgr.releaseMusicForUpdate();
        const requestActivation = () => {
            try { waiting.postMessage({ type: 'SKIP_WAITING' }); } catch (_) {}
        };
        requestActivation();
        // An installed worker can have been stopped by the browser. Retry
        // its activation message instead of reloading the still-old shell.
        setTimeout(async () => {
            if (reg.waiting === waiting || await getWaiting() === waiting) requestActivation();
        }, 600);
    };
    if (dismissBtn) dismissBtn.onclick = onDismiss;
}

