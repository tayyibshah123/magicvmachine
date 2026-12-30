// Check the simulator touch script against the packaged game from Windows.
// This mock exercises input and the JS save contract, never Swift or iOS.
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

const base = fileURLToPath(new URL('../www/', import.meta.url));
const script = await readFile(new URL('./probe.js', import.meta.url), 'utf8');
const types = { '.js':'text/javascript', '.html':'text/html', '.css':'text/css',
    '.woff2':'font/woff2', '.svg':'image/svg+xml', '.m4a':'audio/mp4', '.png':'image/png' };
const browser = await chromium.launch();
async function play(classId, goal, profile = { schema: 1, revision: 0, values: {} }) {
    const width = 390, height = 844;
    const page = await browser.newPage({ isMobile:true, hasTouch:true, viewport:{ width, height } });
    const errors = [];
    page.on('pageerror', err => errors.push(String(err)));
    await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        const path = resolve(base, '.' + decodeURIComponent(url.pathname));
        if (url.origin !== 'https://localhost' || !path.startsWith(base) || !types[extname(path)]) {
            errors.push(url.href);
            return route.abort();
        }
        return route.fulfill({ path, contentType:types[extname(path)] });
    });
    await page.addInitScript({ content: `
        window.webkit = { messageHandlers: { mvmStatus:{ postMessage: s => window.step = JSON.parse(s) } } };
        let snapshot = ${JSON.stringify(profile)};
        window.Capacitor = { getPlatform: () => 'ios', isNativePlatform: () => true,
            Plugins:{ App:{ addListener:()=>{} }, SaveBridge:{
                load:async()=>structuredClone(snapshot),
                commit:async ({snapshot:data}) => {
                    const next = JSON.parse(data);
                    if (next.revision !== snapshot.revision + 1) throw Error('stale');
                    window.profile = snapshot = next;
                    return { revision:next.revision };
                }
            } }
        };
        ${script.replace('__CLASS__',classId).replace('__GOAL__',goal)}
    ` });
    const client = await page.context().newCDPSession(page);
    await page.goto('https://localhost/index.html');
    let last;
    for (let i=0; i<280; i++) {
        await page.waitForTimeout(250);
        const state = await page.evaluate(() => window.step || {});
        const {step,from,to} = state;
        if (step !== last) console.log(classId, goal, step);
        last = step;
        assert.deepEqual(errors, []);
        assert.notEqual(step, 'error', state.reason);
        if (step === 'reward' || step === 'complete') {
            assert.equal(state.xp, ['opening','reopened'].includes(goal) ? 100 : 200);
            assert.equal(step, ['claim','restored'].includes(goal) ? 'complete' : 'reward');
            const result = await page.evaluate(() => window.profile) || profile;
            await page.close();
            return result;
        }
        if (!from) continue;
        if (!to) await page.touchscreen.tap(from[0]*width, from[1]*height);
        else {
            for (let n=0; n<=8; n++) {
                const x = (from[0]+(to[0]-from[0])*n/8)*width;
                const y = (from[1]+(to[1]-from[1])*n/8)*height;
                await client.send('Input.dispatchTouchEvent', {type:n ? 'touchMove':'touchStart', touchPoints:[{x,y,id:1}]});
            }
            await client.send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
        }
        await page.waitForTimeout(500);
    }
    throw Error('Stalled on ' + last);
}
try {
    const classes = process.argv.slice(2);
    for (const id of (classes.length ? classes.filter(id => id !== '--update-only') : ['tactician','arcanist','bloodstalker','annihilator','sentinel','summoner'])) {
        const saved = await play(id, 'opening');
        const loaded = await play(id, 'reopened', saved);
        const cards = data => JSON.parse(data.values['mvm-edition:progression:mvm_save_v1__A']).pendingReward;
        assert.deepEqual(cards(loaded), cards(saved));
    }
    const offer = await play('tactician', 'fixture');
    const claimed = await play('tactician', 'claim', offer);
    const restored = await play('tactician', 'restored', claimed);
    await play('tactician', 'restored', restored);
} finally { await browser.close(); }
