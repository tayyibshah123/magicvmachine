// Install the edition's storage view before any game module reads its profile.
import './src/services/edition-storage.js';
import { Game } from './src/game.js';
import { AudioMgr } from './src/audio.js';
import { STATE } from './src/constants.js';
import { Analytics } from './src/services/analytics.js';
import { Perf } from './src/services/perf.js';
import { ParticleSys } from './src/effects/particles.js';
import { Hints } from './src/services/hints.js';
import { Unlocks } from './src/services/unlocks.js';
import { Gesture } from './src/services/gesture.js';
import { NativeBack } from './src/services/native-back.js';
import { NativeSplash } from './src/services/native-splash.js';
import { OfflineAudio } from './src/services/offline-audio.js';
import { readGauntletPreset } from './src/services/gauntlet-preset.js';
import { readEncounterRoute } from './src/services/encounter-preset.js';
import { createConsentController } from './src/services/consent.js';

// Detect device perf tier BEFORE Game.init so the game can read `Perf.tier`.
Perf.detect();
ParticleSys.quality = Perf.particleQuality();

// Optional local diagnostics. Respect the stored choice and record nothing
// before an explicit opt-in. There is no network transport. Settings can
// change the choice later.
const CONSENT_KEY = 'mvm_analytics_consent';
let analyticsInitialized = false;
let consentController = null;
function applyAnalyticsConsent(granted) {
    Analytics.setEnabled(granted);
    if (granted && !analyticsInitialized) {
        analyticsInitialized = true;
        Analytics.init();
    }
}
function readConsent() {
    try {
        const v = localStorage.getItem(CONSENT_KEY);
        if (v === 'granted') return true;
        if (v === 'denied')  return false;
    } catch (e) {}
    return null; // unknown → show banner
}
function writeConsent(granted) {
    try { localStorage.setItem(CONSENT_KEY, granted ? 'granted' : 'denied'); } catch (e) {}
    applyAnalyticsConsent(granted);
    consentController?.settle();
    const banner = document.getElementById('analytics-consent-banner');
    if (banner) banner.remove();
    const setting = document.getElementById('chk-local-diagnostics');
    if (setting) setting.checked = granted;
}

// Apply consent before initialization can record a session or install ID.
const consent = readConsent();
applyAnalyticsConsent(consent === true);

function showConsentBanner(onChoice) {
    if (readConsent() !== null) return;                        // already settled
    if (document.getElementById('analytics-consent-banner')) return; // dedupe
    const el = document.createElement('div');
    el.id = 'analytics-consent-banner';
    el.className = 'analytics-consent';
    el.innerHTML = `
        <div class="analytics-consent-inner">
            <p class="analytics-consent-text">
                Enable <b>optional local diagnostics</b>? Gameplay and error events are kept on this device for troubleshooting, with recent events saved when you leave. Nothing is sent automatically. You can change this in Settings.
            </p>
            <div class="analytics-consent-actions">
                <button class="btn secondary" data-consent="denied">Decline</button>
                <button class="btn primary" data-consent="granted">Allow</button>
            </div>
        </div>`;
    const menuFooter = document.querySelector('#screen-start .db-footer');
    if (menuFooter) menuFooter.before(el);
    else document.body.appendChild(el);
    el.querySelectorAll('[data-consent]').forEach(btn => {
        btn.addEventListener('click', () => onChoice(btn.dataset.consent === 'granted', btn));
    });
    return el;
}

// Ask in the title menu after onboarding, never over a map or
// a teaching overlay. Diagnostics stay off throughout the wait.
function showConsentWhenReady() {
    if (readConsent() !== null) return;
    const start = () => {
        consentController = createConsentController({ read: readConsent, write: writeConsent,
            render: showConsentBanner,
            getState: () => Game.hasFirstLaunchCheckpoint?.() ? STATE.BOOT : Game.currentState });
        consentController.start();
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start, { once: true });
    } else start();
}

if (consent === null && !readGauntletPreset(window.location.href) && !readEncounterRoute(window.location.href)?.preset) {
    showConsentWhenReady();
}

// Expose for the Settings panel (Privacy section will wire a toggle to these).
window.MVMConsent = { read: readConsent, write: writeConsent,
    refresh: options => consentController?.refresh(options) };
window.MVMOfflineAudio = OfflineAudio;

Hints.init();
Unlocks.init();

// Global error hook — surface client-side crashes into the analytics stream.
// Skip known browser-extension / cross-origin noise so the crash dashboard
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
  OfflineAudio.init();
  wireLandscapeHint();
  Gesture.init();
  NativeBack.init();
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
    bootGame();
  });
} else {
  dismissNativeSplashOnFirstPaint();
  bootGame();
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

if ('serviceWorker' in navigator) {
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
        // Reloading then interrupts consent/onboarding as soon as the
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

