import { test, expect, storagePrefix } from './fixtures.js';
import { configureEncounter, tap } from './game-driver.js';
import { CAMPAIGN_SCHEMA_VERSION } from '../../src/services/save-sync.js';

test.setTimeout(90000);

const run = {
    v: 3, combatRecovery: null, sector: 2, fragments: 37, encrypted: 2,
    currentIdx: 'fight', bossDefeated: false, challengeMode: false, archiveMode: false,
    endlessActive: false, customRunModifiers: [], activePacts: [],
    map: { currentIdx: 'fight', nodes: [
        { id: 'start', type: 'start', status: 'completed', x: 50, y: 92, connections: ['fight'] },
        { id: 'fight', type: 'combat', status: 'available', x: 50, y: 70, connections: [] }
    ] },
    runStats: { turns: 4, totalDamage: 19, highestHit: 12, kills: 1 },
    player: { classId: 'tactician', hp: 17, maxHp: 30, mana: 3,
        relics: [], upgrades: [], signatureTier: 1 }
};
const profile = {
    mvm_onboarding_done: '1', mvm_first_run_done: '1',
    mvm_analytics_consent: 'denied', mvm_operator_name: 'PWA OPERATOR',
    mvm_active_slot: 'A', mvm_save_v1__A: JSON.stringify(run),
    mvm_sparks: '47', mvm_sparks_lifetime: '47', mvm_encrypted: '2',
    mvm_lore: '[1,2]', mvm_frag_to_spark_migrated: '1'
};

async function setRevision(page, revision, activationDelayMs = 0) {
    const response = await page.request.post('/.__qa__/revision', { data: { revision, activationDelayMs } });
    expect(response.ok(), `test deployment revision ${revision || 'original'} accepted`).toBe(true);
}

async function seedOnce(context) {
    await context.addInitScript(({ values, prefix }) => {
        if (location.origin === 'null') return;
        // This marker survives reloads and new documents. Never reinsert a
        // checkpoint after the application has had a chance to alter it.
        if (!localStorage.getItem(prefix + 'mvm_qa_pwa_seeded')) {
            for (const [key, value] of Object.entries(values)) localStorage.setItem(prefix + key, value);
            localStorage.setItem(prefix + 'mvm_qa_pwa_seeded', '1');
            localStorage.setItem(prefix + 'mvm_qa_pwa_seed_count', String(Number(localStorage.getItem(prefix + 'mvm_qa_pwa_seed_count') || 0) + 1));
        }
        window.__mvmQaDocument = `${Date.now()}-${Math.random()}`;
    }, { values: profile, prefix: storagePrefix });
}

async function waitForGame(page) {
    await expect.poll(() => page.evaluate(() => Boolean(window.Game?.init)), {
        message: 'the actual game module graph boots in this document', timeout: 20000
    }).toBe(true);
}

async function waitForInstalledWorker(page) {
    await expect.poll(() => page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        return registration?.active?.state === 'activated';
    }), { message: 'the actual service worker finishes installation and activation', timeout: 45000 }).toBe(true);
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), {
        message: 'the installed worker claims the page without reloading it', timeout: 45000
    }).toBe(true);
}

async function cacheSnapshot(page) {
    return page.evaluate(async () => {
        const names = await caches.keys();
        return Promise.all(names.map(async name => ({
            name, urls: (await (await caches.open(name)).keys()).map(request => new URL(request.url).pathname).sort()
        })));
    });
}

async function readProfile(page) {
    return page.evaluate(keys => Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])), Object.keys(profile));
}

function expectMigratedProfile(current) {
    const { mvm_save_v1__A: checkpoint, ...profileFields } = current;
    const { mvm_save_v1__A: legacyCheckpoint, ...originalFields } = profile;
    expect(profileFields).toEqual(originalFields);
    const saved = JSON.parse(checkpoint);
    const legacy = JSON.parse(legacyCheckpoint);
    expect(saved).toMatchObject({ v: CAMPAIGN_SCHEMA_VERSION, sector: legacy.sector, fragments: legacy.fragments,
        currentIdx: legacy.currentIdx, player: legacy.player, checkpoint: null });
}

async function openReturningCampaign(page, path = '/') {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await waitForGame(page);
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    await expect(page.locator('#screen-map')).toBeVisible();
}

test('first installation starts training without an automatic refresh or diagnostics prompt', async ({ page }) => {
    await setRevision(page, '');
    const navigations = [];
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations.push(frame.url()); });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForGame(page);
    await waitForInstalledWorker(page);
    await page.locator('#btn-intro-continue').tap();
    await expect.poll(() => page.evaluate(async () => {
        const { Breakout } = await import('/src/services/breakout.js');
        return { active: Breakout.isActive(), room: Breakout._roomIdx, classId: Game.player?.classId };
    })).toEqual({ active: true, room: 0, classId: 'tactician' });
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    await expect(page.locator('#analytics-consent-banner')).toBeHidden();
    await expect(page.locator('#screen-char-select')).toBeHidden();
    await expect(page.locator('#sw-update-banner')).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('mvm_analytics_consent'))).toBeNull();
    expect(navigations).toHaveLength(1);
});

test('installed game cold-opens offline with HTTP cache cleared and resumes its saved run', async ({ page, context }, testInfo) => {
    await setRevision(page, '');
    await seedOnce(context);
    let offline = false;
    const moduleResponses = [];
    const onlineStartupPaths = new Set();
    const origin = new URL(testInfo.project.use.baseURL).origin;
    page.on('response', response => {
        const url = new URL(response.url());
        const path = url.pathname;
        if (url.origin !== origin || !/\.(?:js|css)$/.test(path)) return;
        if (offline) moduleResponses.push({ path, status: response.status(), worker: response.fromServiceWorker() });
        else onlineStartupPaths.add(path);
    });
    try {
        await openReturningCampaign(page);
        await waitForInstalledWorker(page);
        await expect.poll(() => page.evaluate(() => window.MVMOfflineAudio?.status.state)).toBe('available');
        const manifestStart = await page.evaluate(async () => {
            const manifest = await (await fetch('./manifest.json')).json();
            return new URL(manifest.start_url, document.baseURI).href;
        });
        const onlineProfile = await readProfile(page);
        expectMigratedProfile(onlineProfile);
        const before = await cacheSnapshot(page);
        expect(before.some(cache => cache.urls.includes('/index.html'))).toBe(true);
        await testInfo.attach('pwa-cache-before-offline', { body: JSON.stringify(before, null, 2), contentType: 'application/json' });
        const documentId = await page.evaluate(() => window.__mvmQaDocument);
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.clearBrowserCache');
        await cdp.detach();
        const afterClear = await cacheSnapshot(page);
        for (const baseline of before) {
            const preserved = afterClear.find(cache => cache.name === baseline.name);
            expect(preserved, `HTTP-cache clearing preserves worker cache ${baseline.name}`).toBeDefined();
            // Background music may add entries between snapshots. Every
            // previously cached entry must still survive the HTTP clear.
            expect(preserved.urls).toEqual(expect.arrayContaining(baseline.urls));
        }
        // Leave the application document so its module graph cannot survive
        // this launch. The browser profile and installed worker remain intact.
        await page.goto('about:blank');
        await context.setOffline(true);
        offline = true;
        await openReturningCampaign(page, manifestStart);
        await expect.poll(() => page.evaluate(() => window.MVMOfflineAudio?.status.state)).toBe('available');
        // Version metadata is consumed by the update check rather than the
        // startup module graph. Load it explicitly while still offline.
        await page.evaluate(async () => { await import('/src/version.js'); });
        expect([...onlineStartupPaths].some(path => path.endsWith('.css')), 'the baseline includes real startup stylesheets').toBe(true);
        for (const path of new Set([...onlineStartupPaths, '/main.js', '/src/game.js', '/src/version.js', '/src/services/onboarding.js'])) {
            expect(moduleResponses, `offline startup resource ${path} is supplied by the installed worker`).toContainEqual({ path, status: 200, worker: true });
        }
        expect(await page.evaluate(() => window.__mvmQaDocument)).not.toBe(documentId);
        expect(await page.evaluate(() => localStorage.getItem('mvm_qa_pwa_seed_count'))).toBe('1');
        expect(await readProfile(page)).toEqual(onlineProfile);
        await expect(page.locator('#screen-map')).toBeVisible();
        expect(await page.evaluate(() => ({ hp: window.Game.player.currentHp, sector: window.Game.sector,
            fragments: window.Game.techFragments }))).toEqual({ hp: 17, sector: 2, fragments: 37 });
    } finally {
        await testInfo.attach('offline-module-responses', { body: JSON.stringify(moduleResponses, null, 2), contentType: 'application/json' });
        await context.setOffline(false);
    }
});

test('a real worker update refreshes once and preserves a representative saved run and profile', async ({ page, context }, testInfo) => {
    await setRevision(page, '');
    await seedOnce(context);
    const navigations = [];
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations.push(frame.url()); });
    let updateTrace;
    await context.addInitScript(() => {
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            const replacement = navigator.serviceWorker.controller;
            const record = () => sessionStorage.setItem('mvm_qa_update_state', replacement.state);
            replacement?.addEventListener('statechange', record);
            if (replacement) record();
        });
    });
    try {
        await openReturningCampaign(page);
        await waitForInstalledWorker(page);
        updateTrace = await context.newCDPSession(page);
        const workerVersions = [];
        updateTrace.on('ServiceWorker.workerVersionUpdated', event => workerVersions.push(event.versions));
        await updateTrace.send('ServiceWorker.enable');
        const before = await readProfile(page);
        expectMigratedProfile(before);
        await setRevision(page, 'qa-update', 2400);
        await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); });
        await expect(page.locator('#sw-update-banner')).toBeVisible({ timeout: 45000 });
        await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration()).waiting))).toBe(true);
        expect(navigations).toHaveLength(1);
        const navigation = page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.locator('#btn-sw-refresh').tap();
        await page.waitForTimeout(1000);
        expect(navigations, 'refresh waits for the replacement worker to activate').toHaveLength(1);
        try { await navigation; }
        finally { await testInfo.attach('worker-state-transitions', { body: JSON.stringify(workerVersions), contentType: 'application/json' }); }
        await waitForGame(page);
        expect(await page.evaluate(() => sessionStorage.getItem('mvm_qa_update_state'))).toBe('activated');
        expect(await page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated');
        await expect.poll(() => page.evaluate(async () => (await import('/src/version.js')).APP_VERSION)).toMatch(/-qa-update$/);
        await expect.poll(async () => (await cacheSnapshot(page)).some(cache => cache.name.endsWith('-qa-update'))).toBe(true);
        await page.waitForTimeout(1200);
        expect(navigations, 'worker takeover must refresh only once').toHaveLength(2);
        expect(await page.evaluate(() => localStorage.getItem('mvm_qa_pwa_seed_count'))).toBe('1');
        expect(await readProfile(page)).toEqual(before);
        await testInfo.attach('pwa-cache-after-update', { body: JSON.stringify(await cacheSnapshot(page), null, 2), contentType: 'application/json' });
        await expect(page.locator('#screen-map')).toBeVisible();
        await expect(page.locator('#game-container')).toHaveCSS('position', 'relative');
        expect(await page.evaluate(() => [...document.querySelectorAll('link[rel="stylesheet"]')]
            .filter(link => new URL(link.href).origin === location.origin && !link.sheet).map(link => link.href))).toEqual([]);
        expect(await page.evaluate(() => window.Game.player.currentHp)).toBe(17);
    } finally {
        await updateTrace?.detach().catch(() => {});
        await setRevision(page, '');
    }
});

test('automatic consent cannot survive combat or accept queued gameplay taps and returns safely to the menu', async ({ page }) => {
    await page.addInitScript(prefix => {
        if (location.origin === 'null' || localStorage.getItem(prefix + 'mvm_qa_consent_seeded')) return;
        localStorage.setItem(prefix + 'mvm_onboarding_done', '1');
        localStorage.setItem(prefix + 'mvm_first_run_done', '1');
        localStorage.setItem(prefix + 'mvm_qa_consent_seeded', '1');
    }, storagePrefix);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForGame(page);
    await tap(page, '#intro-overlay');
    await expect(page.locator('#analytics-consent-banner')).toBeVisible();
    const previous = await page.locator('[data-consent="granted"]').boundingBox();
    expect(previous).not.toBeNull();
    await page.evaluate(() => { window.__qaStaleAllow = document.querySelector('[data-consent="granted"]'); });
    await configureEncounter(page, { classId: 'tactician', hp: 100 });
    await expect(page.locator('#analytics-consent-banner')).toHaveCount(0);
    await page.evaluate(() => window.__qaStaleAllow.click());
    await page.touchscreen.tap(previous.x + previous.width / 2, previous.y + previous.height / 2);
    expect(await page.evaluate(() => window.MVMConsent.read())).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('mvm_analytics_install'))).toBeNull();
    await page.evaluate(() => Game.saveAndReturn());
    await expect(page.locator('#analytics-consent-banner')).toBeVisible();
    await tap(page, '[data-consent="denied"]');
    await expect(page.locator('#analytics-consent-banner')).toHaveCount(0);
    expect(await page.evaluate(() => window.MVMConsent.read())).toBe(false);
});

test('the first map remains playable with diagnostics unset and the menu offer never covers an action', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.addInitScript(({ profile, prefix }) => {
        if (sessionStorage.getItem('mvm_qa_optional_diagnostics')) return;
        sessionStorage.setItem('mvm_qa_optional_diagnostics', '1');
        const save = JSON.parse(profile.mvm_save_v1__A);
        save.sector = 1;
        save.currentIdx = save.map.currentIdx = 'start';
        save.map.nodes[1].x = 25;
        save.map.nodes[1].y = 92;
        for (const [key, value] of Object.entries(profile)) {
            if (key !== 'mvm_analytics_consent') localStorage.setItem(prefix + key, value);
        }
        localStorage.setItem(prefix + 'mvm_save_v1__A', JSON.stringify(save));
    }, { profile, prefix: storagePrefix });
    await page.goto('/');
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    await expect(page.locator('#screen-map.active')).toBeVisible();
    await page.waitForTimeout(1400);
    await expect(page.locator('#analytics-consent-banner')).toBeHidden();
    const node = page.locator('#map-nodes button.available');
    const position = await node.boundingBox();
    expect(await node.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2));
    })).toBe(true);
    await testInfo.attach('map-without-consent-overlay', { body: await page.screenshot(), contentType: 'image/png' });
    await page.touchscreen.tap(position.x + position.width / 2, position.y + position.height / 2);
    await expect(page.locator('#hud')).toBeVisible();
    await page.locator('#cb-dismiss').tap();
    expect(await page.evaluate(() => [window.MVMConsent.read(), localStorage.getItem('mvm_analytics_install')])).toEqual([null, null]);

    await page.evaluate(() => Game.saveAndReturn());
    const banner = page.locator('.db-bottom-block > #analytics-consent-banner');
    await expect(banner).toBeVisible();
    await page.evaluate(async () => {
        const { Hints } = await import('/src/services/hints.js');
        Hints.trigger('low_refresh');
    });
    await expect(page.locator('.db-bottom-block > .hint-toast.open')).toBeVisible();
    for (const id of ['btn-load-save', 'btn-start', 'btn-menu-tutorial']) {
        const action = page.locator(`#${id}`);
        await action.scrollIntoViewIfNeeded();
        expect(await action.evaluate((el, bannerId) => {
            const rect = el.getBoundingClientRect();
            const choice = document.getElementById(bannerId).getBoundingClientRect();
            return choice.top >= rect.bottom && el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
        }, 'analytics-consent-banner')).toBe(true);
    }
    await banner.scrollIntoViewIfNeeded();
    await testInfo.attach('inline-menu-consent', { body: await page.screenshot(), contentType: 'image/png' });
    await page.locator('#btn-load-save').tap();
    await expect(page.locator('#hud')).toBeVisible();
    await expect(banner).toBeHidden();
    expect(await page.evaluate(() => window.MVMConsent.read())).toBeNull();
});


test('the retired Guided link opens the campaign and clears only its old worker cache', async ({ page, context }, info) => {
    await page.goto('/');
    await waitForGame(page);
    await waitForInstalledWorker(page);
    const base = info.project.use.baseURL;
    const guided = new URL('/guided/', base).href;
    const retained = await page.evaluate(async url => {
        const legacyCache = '/guided/|mvm-guided-shell-v1-11-0';
        const stableCache = '/|mvm-stable-shell-vqa-retirement';
        await caches.open(legacyCache);
        await caches.open(stableCache);
        localStorage.setItem('mvm_sparks', '73');
        const registration = await navigator.serviceWorker.register(url + 'service-worker.js', { scope: url });
        const worker = registration.installing || registration.waiting || registration.active;
        if (worker.state !== 'activated') {
            await new Promise((resolve, reject) => worker.addEventListener('statechange', () => {
                if (worker.state === 'activated') resolve();
                if (worker.state === 'redundant') reject(new Error('Retirement worker failed to activate'));
            }));
        }
        const keys = await caches.keys();
        return { legacy: keys.includes(legacyCache), stable: keys.includes(stableCache), sparks: localStorage.getItem('mvm_sparks') };
    }, guided);
    expect(retained).toEqual({ legacy: false, stable: true, sparks: '73' });
    await page.goto(guided + '?fight=tactician-v1');
    await expect(page).toHaveURL(new URL('/', base).href);
    await expect(page.locator('#intro-overlay')).toBeVisible();
    expect((await context.request.get(guided + 'main.js')).status()).toBe(404);
    expect(await (await context.request.get(guided)).text()).toContain('content="0; url=../"');
});
