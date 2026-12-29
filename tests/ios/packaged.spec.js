// This harness runs packaged assets in a desktop engine with a delayed
// substitute for the device disk. It cannot validate Apple hardware or Swift.
import { test, expect } from '@playwright/test';
import { openGame, playUntil, previewClass, tap, combatPicker, waitForPicker } from '../browser/game-driver.js';

async function harness(page) {
    const errors = [];
    let disk = { schema:1, revision:0, values:{} };
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.hostname === '127.0.0.1') return route.continue();
        errors.push('Unexpected network access: ' + url.origin);
        return route.abort();
    });
    await page.exposeFunction('readDisk', () => disk);
    await page.exposeFunction('writeDisk', async text => {
        await new Promise(resolve => setTimeout(resolve, 30));
        const snap = JSON.parse(text);
        if (snap.revision !== disk.revision + 1) throw Error('Invalid revision');
        disk = snap;
        return {revision:disk.revision};
    });
    await page.addInitScript(() => {
        window.rewardTouches = [];
        for (const name of ['pointerdown','pointerup','touchstart','touchend','click','pointercancel']) {
            window.addEventListener(name, event => {
                const d = document.getElementById('class-award');
                if (d) window.rewardTouches.push([name, event.target.className, getComputedStyle(d).opacity,
                    getComputedStyle(d.parentElement).opacity, d.querySelector('button')?.textContent]);
            },true);
        }
        window.localStorage.setItem('mvm-edition:progression:mvm_sparks','505');
        window.originalStore = window.localStorage;
        window.Capacitor = {
            getPlatform: () => 'ios', isNativePlatform: () => true,
            Plugins: {
                App: {addListener: (event, handler) => { window[event] = handler; }},
                SaveBridge: {load: () => window.readDisk(), commit: ({snapshot}) => {
                    if (window.failWrite) { window.failWrite = false; throw Error('SIMULATED FULL DISK'); }
                    return window.writeDisk(snapshot);
                }}
            }
        };
    });
    return {errors, disk: () => disk};
}

async function capture(page, info, name, selectors) {
    await page.evaluate(() => document.fonts.ready);
    const bounds = await page.evaluate(selectors => selectors.map(selector => {
        const node = document.querySelector(selector);
        const b = node.getBoundingClientRect();
        return { selector, x:b.x,y:b.y,right:b.right,bottom:b.bottom,
            reachable: node.contains(document.elementFromPoint(b.x + b.width / 2,b.y + b.height / 2)) };
    }), selectors);
    await info.attach(name, {body:await page.screenshot(),contentType:'image/png'});
    await info.attach(name + '-bounds', {body:JSON.stringify(bounds),contentType:'application/json'});
    for (const b of bounds) {
        expect(b.reachable, JSON.stringify(b)).toBe(true);
        expect(Math.min(b.x,b.y)).toBeGreaterThanOrEqual(0);
        expect(b.right).toBeLessThanOrEqual(page.viewportSize().width + 1);
        expect(b.bottom).toBeLessThanOrEqual(page.viewportSize().height + 1);
    }
}

for (const width of [360,390]) test('packaged opening and recovery at ' + width, async ({page},info) => {
    await page.setViewportSize({width,height:width === 360 ? 800 : 844});
    const {errors,disk} = await harness(page);
    await openGame(page);
    await playUntil(page, s => !s.breakout && s.state === s.states.CHAR_SELECT);
    await expect(page.locator('#screen-char-select.active .op-actions')).toHaveCSS('opacity','1');
    await capture(page, info, 'carousel-' + width, ['#btn-view-operator']);
    await previewClass(page, 'tactician');
    await tap(page, '#btn-view-operator');
    await expect(page.locator('#screen-map.active')).toHaveCSS('opacity','1');
    await expect(page.locator('#btn-map-settings')).toBeVisible();
    await tap(page,'#btn-map-settings');
    await tap(page,'#settings-tab-display');
    await expect(page.locator('#sel-power-mode')).toHaveValue('premium');
    await expect(page.locator('#sel-perf-tier')).toHaveValue('high');
    await page.selectOption('#sel-power-mode','adaptive');
    await page.waitForFunction(() => Game._framePacing.idle, null, {timeout:5000});
    await capture(page, info, 'display-' + width, ['#btn-resume','#sel-power-mode']);
    await tap(page, '#btn-resume');
    expect(await page.evaluate(() => Game._framePacing.idle)).toBe(false);
    await playUntil(page, s => s.state === s.states.COMBAT && s.dice.length && !s.locked);
    await page.evaluate(() => window.appStateChange({isActive:false}));
    expect(await page.evaluate(() => Game.paused)).toBe(true);
    await page.evaluate(() => window.appStateChange({isActive:true}));
    await tap(page,'#pause-overlay.active button');
    await playUntil(page, s => s.state === s.states.REWARD);
    await tap(page,'#class-award .watch-move');
    await info.attach('reward-touch-' + width, {body: JSON.stringify(await page.evaluate(() => window.rewardTouches)), contentType: 'application/json'});
    const presses = await page.evaluate(() => window.rewardTouches.filter(e => e[0] === 'pointerdown'));
    expect(presses).toHaveLength(1);
    expect(presses[0].slice(2,4).every(value => Number(value) > 0)).toBe(true);
    await expect(page.locator('.xp-move .move-sample')).toBeVisible();
    await waitForPicker(page, combatPicker, 3);
    await capture(page, info, 'reward-' + width, ['.watch-move','.reward-card']);
    await tap(page,'#class-award .watch-move');
    await expect(page.locator('.xp-move .move-sample')).toBeHidden();
    await page.locator('#class-award .watch-move').press('Enter');
    await expect(page.locator('.xp-move .move-sample')).toBeVisible();
    await page.evaluate(() => window.__MVM_IOS_STORAGE__.flush());
    const saved = () => JSON.parse(disk().values['mvm-edition:progression:mvm_class_progress_v1']);
    const xp = saved();
    expect(xp.xp.tactician).toBe(100);
    const cards = page.locator('#reward-options .reward-name');
    const names = await cards.allTextContents();
    for (let i = 0; i < 3; i++) {
        await page.reload();
        await tap(page,'#class-award .watch-move');
        await expect(page.locator('.xp-move .move-sample')).toBeVisible();
        await waitForPicker(page,combatPicker,3);
        await expect(cards).toHaveText(names);
    }
    expect(await page.evaluate(() => Game._framePacing.adaptive)).toBe(true);
    await page.evaluate(() => { window.failWrite = true; });
    await tap(page,'.reward-card');
    await expect(page.locator('#ios-save-recovery')).toBeVisible();
    await capture(page,info,'retry-' + width,['#ios-save-retry']);
    await tap(page,'#ios-save-retry');
    await expect(page.locator('#screen-map.active')).toHaveCSS('opacity','1');
    await page.reload();
    await expect(page.locator('#screen-map.active')).toHaveCSS('opacity','1');
    expect(saved().xp).toEqual(xp.xp);
    expect(saved().wins).toEqual(xp.wins);
    expect(await page.evaluate(() => originalStore.getItem('mvm-edition:progression:mvm_sparks'))).toBe('505');
    expect(errors).toEqual([]);
});
