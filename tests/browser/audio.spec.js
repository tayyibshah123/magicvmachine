import { test, expect, storagePrefix } from './fixtures.js';
import { configureEncounter } from './game-driver.js';

test.setTimeout(180000);

async function prepareProfile(context, forceAAC) {
    await context.addInitScript(({ prefix, forceAAC }) => {
        if (location.origin === 'null') return;
        if (!localStorage.getItem(prefix + 'mvm_qa_audio_seeded')) {
            for (const [key, value] of Object.entries({ mvm_onboarding_done: '1', mvm_first_run_done: '1',
                mvm_analytics_consent: 'denied', mvm_operator_name: 'AUDIO QA', mvm_music_track: 'synth' })) {
                localStorage.setItem(prefix + key, value);
            }
            localStorage.setItem(prefix + 'mvm_qa_audio_seeded', '1');
            localStorage.setItem(prefix + 'mvm_qa_audio_seed_count', '1');
        }
        window.__qaAudioDocument = `${Date.now()}-${Math.random()}`;
        window.__qaMediaErrors = [];
        document.addEventListener('error', event => {
            if (event.target instanceof HTMLMediaElement && event.target.error) {
                window.__qaMediaErrors.push({ src: event.target.currentSrc || event.target.src,
                    code: event.target.error.code, message: event.target.error.message });
            }
        }, true);
        const original = HTMLMediaElement.prototype.canPlayType;
        window.__qaNativeAAC = original.call(document.createElement('audio'), 'audio/mp4; codecs="mp4a.40.2"');
        if (forceAAC) {
            // Exercise the actual AAC resolver/media pipeline on Chromium.
            // This models an AAC-only codec policy, not a physical Safari.
            HTMLMediaElement.prototype.canPlayType = function (mime) {
                return mime.includes('ogg') ? '' : original.call(this, mime);
            };
        }
    }, { prefix: storagePrefix, forceAAC });
}

async function enterMenu(page, path = '/') {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.Game?.canvas && window.Game?.ctx);
    await page.locator('#intro-overlay').tap();
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    await expect(page.locator('#btn-start')).toBeVisible();
}

test('the launch mute is reachable before playback and survives refresh and a silent first lesson', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.Game?.canvas);
    const button = page.locator('#btn-intro-sound');
    const state = () => page.evaluate(async () => {
        const { AudioMgr } = await import('/src/audio.js');
        return [AudioMgr.musicEnabled, AudioMgr.sfxEnabled, !!AudioMgr.bgm, AudioMgr._sfxMaster?.gain.value || 0];
    });
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await button.tap();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(await state()).toEqual([false, false, false, 0]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await page.locator('#btn-intro-continue').tap();
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    expect(await state()).toEqual([false, false, false, 0]);
});

async function inspectActualAudio(page, extension) {
    const tracks = [];
    for (const id of ['loaben-menu', 'synth1', 'synth2', 'synth3', 'synth4', 'pondering-sector-5', 'downtown-afterglow']) {
        await page.evaluate(async id => {
            const { AudioMgr } = await import('/src/audio.js');
            AudioMgr.musicEnabled = true;
            AudioMgr.bossSilence = false;
            if (id === 'downtown-afterglow') AudioMgr.setTrack('lofi');
            else {
                AudioMgr.setTrack('synth');
                if (id === 'loaben-menu') AudioMgr.clearSectorMusic();
                else AudioMgr.setSectorMusic(Number(id.slice(-1)));
            }
            AudioMgr.startMusic();
        }, id);
        await expect.poll(() => page.evaluate(async ({ id, extension }) => {
            const { AudioMgr } = await import('/src/audio.js');
            const bgm = AudioMgr.bgm;
            return !!bgm && new URL(bgm.currentSrc || bgm.src).pathname.endsWith('/' + id + extension)
                && !bgm.error && bgm.readyState >= 2 && bgm.duration > 0
                && bgm.buffered.length > 0 && bgm.buffered.end(bgm.buffered.length - 1) > 0
                && !bgm.paused && bgm.currentTime > 0;
        }, { id, extension }), { timeout: 20000, message: `${id}${extension} loads and actually decodes/plays` }).toBe(true).catch(async error => {
            const actual = await page.evaluate(async () => {
                const { AudioMgr } = await import('/src/audio.js');
                const bgm = AudioMgr.bgm;
                return { src: bgm?.currentSrc || bgm?.src, readyState: bgm?.readyState,
                    duration: bgm?.duration, currentTime: bgm?.currentTime, paused: bgm?.paused,
                    error: bgm?.error?.message, format: AudioMgr._preferredFmt, mediaErrors: window.__qaMediaErrors };
            });
            throw new Error(error.message + '\nActual audio: ' + JSON.stringify(actual));
        });
        tracks.push(await page.evaluate(async () => {
            const { AudioMgr } = await import('/src/audio.js');
            const bgm = AudioMgr.bgm;
            return { src: new URL(bgm.currentSrc || bgm.src).pathname,
                // The QA server has no byte-range/Content-Length support;
                // Vorbis legitimately reports Infinity for that stream.
                duration: Number.isFinite(bgm.duration) ? bgm.duration : 'stream',
                decodedBufferedSeconds: bgm.buffered.end(bgm.buffered.length - 1),
                readyState: bgm.readyState, currentTime: bgm.currentTime, error: bgm.error?.code || null };
        }));
    }
    for (let boss = 1; boss <= 7; boss++) {
        await page.evaluate(async id => (await import('/src/audio.js')).AudioMgr.setBossMusic(id), boss);
        const src = `./music/boss-${boss}${extension}`;
        await expect.poll(() => page.evaluate(async expected => {
            const { bgm } = (await import('/src/audio.js')).AudioMgr;
            return bgm?.src === expected && bgm.node?.loop && bgm.node.buffer === bgm.buffer
                && bgm.duration >= 48 && bgm.node.loopEnd === bgm.duration && bgm.currentTime > 0;
        }, src), { timeout: 20000, message: `${src} plays through the audio clock` }).toBe(true);
        const loop = await page.evaluate(async () => {
            const { bgm } = (await import('/src/audio.js')).AudioMgr;
            const { buffer, loopEnd } = bgm.node;
            // Render across the real, decoded seam without waiting a minute.
            const rate = buffer.sampleRate;
            const offline = new OfflineAudioContext(2, rate * 2, rate);
            const node = offline.createBufferSource();
            node.buffer = buffer;
            node.loop = true;
            node.loopEnd = loopEnd;
            node.connect(offline.destination);
            node.start(0, loopEnd - 1);
            const rendered = await offline.startRendering();
            let error = 0, step = 0;
            for (let ch = 0; ch < 2; ch++) {
                const audio = rendered.getChannelData(ch), start = buffer.getChannelData(ch);
                step = Math.max(step, Math.abs(audio[rate] - audio[rate - 1]));
                for (let i = 0; i < rate; i++) error = Math.max(error, Math.abs(audio[rate + i] - start[i]));
            }
            return { src: new URL(bgm.src, location.href).pathname, duration: bgm.duration,
                currentTime: bgm.currentTime, loopEnd, error, step };
        });
        expect(loop.error, 'first second repeats without any dropped or inserted samples').toBeLessThan(.00001);
        expect(loop.step, 'no abrupt amplitude jump at the join').toBeLessThan(.04);
        tracks.push(loop);
    }
    await page.evaluate(async () => (await import('/src/audio.js')).AudioMgr.setBossMusic(null));
    await expect.poll(() => page.evaluate(async () => {
        const { AudioMgr } = await import('/src/audio.js');
        return [...AudioMgr.SFX_IDS].every(id => AudioMgr._sfxStatus[id] === 'loaded'
            && AudioMgr._sfxBuffers[id]?.duration > 0);
    }), { timeout: 20000, message: 'all registered SFX ids fetch and decode into fresh Web Audio buffers' }).toBe(true);
    const sfx = await page.evaluate(async () => {
        const { AudioMgr } = await import('/src/audio.js');
        return [...AudioMgr.SFX_IDS].map(id => ({ id, src: AudioMgr._resolveTrackSrc('./sfx/' + id + '.ogg'),
            status: AudioMgr._sfxStatus[id], duration: AudioMgr._sfxBuffers[id].duration }));
    });
    expect(sfx).toHaveLength(31);
    expect(sfx.map(clip => clip.id)).toContain('victory-crown');
    expect(sfx.map(clip => clip.id)).not.toContain('timing-success');
    expect(sfx.every(sample => sample.src.endsWith(extension))).toBe(true);
    expect(await page.evaluate(() => window.__qaMediaErrors)).toEqual([]);
    return { tracks, sfx };
}

test('all three zero volume settings survive a cold reload and only the latest music scene plays', async ({ page, context }) => {
    await prepareProfile(context, false);
    await enterMenu(page);
    await page.locator('#btn-settings-main').tap();
    await expect(page.locator('#modal-settings')).toBeVisible();
    await page.locator('#settings-tab-audio').tap();
    const sliders = ['music', 'sfx', 'ambient'];
    for (const id of sliders) {
        const slider = page.locator(`#sld-${id}-vol`);
        await slider.scrollIntoViewIfNeeded();
        await slider.press('Home');
        await expect(slider).toHaveValue('0');
    }
    await page.locator('#btn-resume').tap();
    await enterMenu(page);
    const restored = await page.evaluate(async () => {
        const { AudioMgr } = await import('/src/audio.js');
        return { music: AudioMgr._baseVol, effects: AudioMgr.sfxVolume, ambient: AudioMgr._ambientVolume,
            audioMuted: AudioMgr.bgm?.muted };
    });
    expect(restored).toEqual({ music: 0, effects: 0, ambient: 0, audioMuted: true });

    await page.evaluate(async () => {
        const { AudioMgr } = await import('/src/audio.js');
        AudioMgr.setSectorMusic(2);
        AudioMgr.setSectorMusic(4);
        AudioMgr.setTrack('lofi');
        AudioMgr.clearSectorMusic();
        AudioMgr.setTrack('synth');
        AudioMgr.setSectorMusic(5);
        AudioMgr.startMusic();
    });
    const suffix = await page.evaluate(() => document.createElement('audio').canPlayType('audio/ogg; codecs="vorbis"') === 'probably'
        ? 'ogg' : 'm4a');
    await expect.poll(() => page.evaluate(async () => {
        const { AudioMgr } = await import('/src/audio.js');
        return AudioMgr.bgm.currentSrc && new URL(AudioMgr.bgm.currentSrc).pathname;
    })).toBe('/music/pondering-sector-5.' + suffix);
});

for (const codec of [{ name: 'native Chromium Vorbis', extension: '.ogg', forceAAC: false, width: 390, size: 'About 105 MB in Ogg Vorbis.' },
    { name: 'AAC-only codec policy', extension: '.m4a', forceAAC: true, width: 360, size: 'About 72 MB in AAC.' }]) {
    test(`music plays on demand and an explicit soundtrack download survives an offline cold launch (${codec.name})`, async ({ page, context }, testInfo) => {
        await page.setViewportSize({ width: codec.width, height: 844 });
        await prepareProfile(context, codec.forceAAC);
        const failures = [], responses = [], cancellations = [];
        const musicRequests = new Set();
        context.on('request', request => {
            const url = new URL(request.url());
            if (url.origin === new URL(testInfo.project.use.baseURL).origin && /\/music\//.test(url.pathname)) {
                musicRequests.add(url.pathname);
            }
        });
        const responseStatus = new WeakMap();
        let offline = false;
        page.on('response', response => {
            const path = new URL(response.url()).pathname;
            if (/\/(?:music|sfx)\//.test(path)) {
                responseStatus.set(response.request(), response.status());
                responses.push({ path, status: response.status(), worker: response.fromServiceWorker(), offline });
                if (response.status() >= 400) failures.push(`${response.status()} ${path}`);
            }
        });
        page.on('requestfailed', request => {
            const path = new URL(request.url()).pathname;
            if (/\/(?:music|sfx)\//.test(path)) {
                const error = request.failure()?.errorText;
                const status = responseStatus.get(request);
                // Track changes and leaving the document deliberately retire
                // successful long media streams. Keep the evidence, require
                // that exact track to pass actual playback in both launches,
                // and still fail every HTTP, transport or decode failure.
                if (error === 'net::ERR_ABORTED' && request.resourceType() === 'media' && (status === 200 || status === 206)) {
                    cancellations.push({ path, status, error });
                } else failures.push(`${error} ${path}`);
            }
        });
        try {
            await enterMenu(page);
            expect(await page.evaluate(() => window.__qaNativeAAC), 'Chromium must support the AAC media pipeline exercised by this case').toBeTruthy();
            await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state), { timeout: 30000 }).toBe('activated');
            await expect.poll(() => page.evaluate(() => window.MVMOfflineAudio?.status.state)).toBe('available');
            await page.waitForFunction(async extension => {
                const { AudioMgr } = await import('/src/audio.js');
                return AudioMgr.bgm?.currentTime > 0 && AudioMgr.bgm.currentSrc.endsWith(extension) && !AudioMgr.bgm.error;
            }, codec.extension);
            const beforeDownload = [...musicRequests];
            expect(beforeDownload, 'a fresh session requests only its currently playing track').toHaveLength(1);
            const initial = await page.evaluate(() => window.MVMOfflineAudio.status);
            expect(initial.cached.length).toBeLessThan(5);
            await page.locator('#btn-settings-main').tap();
            await page.locator('#settings-tab-audio').tap();
            const download = page.locator('#btn-offline-audio-download');
            await expect(download).toBeEnabled();
            await expect(page.locator('#offline-audio-size')).toHaveText(codec.size);
            await page.locator('#offline-audio-status').scrollIntoViewIfNeeded();
            const bounds = await page.evaluate(() => Object.fromEntries(
                ['offline-audio-size', 'btn-offline-audio-download', 'offline-audio-status']
                    .map(id => [id, document.getElementById(id).getBoundingClientRect().toJSON()])));
            const size = bounds['offline-audio-size'];
            const button = bounds['btn-offline-audio-download'];
            const status = bounds['offline-audio-status'];
            expect(button.top).toBeGreaterThanOrEqual(size.bottom);
            expect(status.top).toBeGreaterThanOrEqual(button.bottom);
            expect(button.width).toBeGreaterThanOrEqual(44);
            expect(button.height).toBeGreaterThanOrEqual(44);
            expect(button.left).toBeGreaterThanOrEqual(0);
            expect(button.right).toBeLessThanOrEqual(codec.width);
            expect(button.top).toBeGreaterThanOrEqual(0);
            expect(status.bottom).toBeLessThanOrEqual(844);
            const screenshot = testInfo.outputPath(`offline-soundtrack-settings-${codec.width}.png`);
            await page.screenshot({ path: screenshot });
            await testInfo.attach(`offline-soundtrack-settings-${codec.width}`, { path: screenshot, contentType: 'image/png' });
            await download.tap();
            await expect.poll(() => page.evaluate(() => window.MVMOfflineAudio?.status.state), {
                timeout: 90000, message: 'the worker acknowledges the explicit selected-format soundtrack download'
            }).toBe('ready');
            await expect(page.locator('#offline-audio-status')).toHaveText('The full soundtrack is ready to play offline.');
            await expect(download).toBeDisabled();
            const ready = await page.evaluate(() => window.MVMOfflineAudio.status);
            expect(ready.cached).toHaveLength(14);
            expect(ready.cached.every(url => url.endsWith(codec.extension))).toBe(true);
            expect(ready.missing).toEqual([]);
            expect([...musicRequests].sort()).toEqual(ready.cached.map(url => new URL(url).pathname).sort());
            await page.locator('#btn-resume').tap();
            await expect(page.locator('#modal-settings')).toBeHidden();
            const online = await inspectActualAudio(page, codec.extension);
            const documentId = await page.evaluate(() => window.__qaAudioDocument);
            // Music and SFX live in CacheStorage, which this official CDP
            // operation deliberately preserves while clearing HTTP cache.
            const cdp = await context.newCDPSession(page);
            await cdp.send('Network.clearBrowserCache');
            await cdp.detach();
            await page.goto('about:blank');
            await context.setOffline(true);
            offline = true;
            await enterMenu(page);
            expect(await page.evaluate(() => window.__qaAudioDocument)).not.toBe(documentId);
            expect(await page.evaluate(() => localStorage.getItem('mvm_qa_audio_seed_count'))).toBe('1');
            await expect.poll(() => page.evaluate(() => window.MVMOfflineAudio?.status.state)).toBe('ready');
            const cold = await inspectActualAudio(page, codec.extension);
            for (const cancellation of cancellations) {
                expect(online.tracks.some(track => track.src === cancellation.path)
                    && cold.tracks.some(track => track.src === cancellation.path),
                `cancelled stream ${cancellation.path} must still prove real playback in both documents`).toBe(true);
            }
            for (const track of cold.tracks) {
                expect(responses.some(response => response.offline && response.worker && response.status === 200
                    && response.path === track.src), `offline ${track.src} comes from the installed worker`).toBe(true);
            }
            for (const sample of cold.sfx) {
                const path = new URL(sample.src, page.url()).pathname;
                expect(responses.some(response => response.offline && response.worker && response.status === 200
                    && response.path === path), `offline ${path} is fetched and decoded anew`).toBe(true);
            }
            expect(failures, 'all music and SFX responses, including fallback attempts, must succeed').toEqual([]);
            await testInfo.attach('audio-playback-online-and-cold-offline', {
                body: JSON.stringify({ codec, beforeDownload, initial, bounds, ready, online, cold, responses, failures, cancellations }, null, 2), contentType: 'application/json'
            });
        } finally {
            await testInfo.attach('audio-network-evidence', { body: JSON.stringify({ responses, failures, cancellations }, null, 2), contentType: 'application/json' });
            await context.setOffline(false);
        }
    });
}

test('menu effects and NULL_POINTER audio recover after a browser interruption @quick', async ({ page, context }) => {
    await prepareProfile(context, false);
    await enterMenu(page);
    await page.evaluate(async () => {
        const { AudioMgr: audio } = await import('/src/audio.js');
        audio.setMusicVolume(.37);
        audio.setSFXVolume(.61);
        window.__qaMenuTrack = audio.bgm;
    });
    await page.waitForFunction(() => window.__qaMenuTrack?.currentTime > 0);
    // The Windows WebKit port exposes HTML media only. Still verify the
    // actual boss track, playback clock and pause gate on that path.
    const webAudio = await page.evaluate(() => !!(window.AudioContext || window.webkitAudioContext));

    // The OS can freeze timers immediately, then interrupt Web Audio independently
    // of the media element. Check the pause before letting another task run.
    const interrupt = async () => {
        const hidden = await page.evaluate(async webAudio => {
            const { AudioMgr: audio } = await import('/src/audio.js');
            Object.defineProperty(document, 'hidden', { configurable: true, value: true });
            Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
            document.dispatchEvent(new Event('visibilitychange'));
            const state = [audio.bgm.paused, audio._sfxMaster?.gain.value];
            window.__qaPausedAt = audio.bgm.currentTime;
            if (webAudio) await audio.ctx.suspend();
            delete document.hidden;
            delete document.visibilityState;
            document.dispatchEvent(new Event('visibilitychange'));
            return state;
        }, webAudio);
        expect(hidden).toEqual([true, webAudio ? 0 : undefined]);
    };
    // A source can report playing even with a frozen clock. Sample its output.
    const checkSignal = async boss => {
        const peak = await page.evaluate(async boss => {
            const { AudioMgr: audio } = await import('/src/audio.js');
            const output = boss ? audio.bgm.gain : audio._sfxMaster;
            const analyser = audio.ctx.createAnalyser();
            analyser.fftSize = 8192;
            output.connect(analyser);
            if (!boss) audio.playSound('ui-confirm', { bypassDedupe: true });
            const samples = new Float32Array(analyser.fftSize);
            let peak = 0;
            const end = performance.now() + 1500;
            while (performance.now() < end && peak < .0001) {
                await new Promise(requestAnimationFrame);
                analyser.getFloatTimeDomainData(samples);
                for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
            }
            output.disconnect(analyser);
            return peak;
        }, boss);
        expect(peak, boss ? 'NULL_POINTER music' : 'effect after restoring').toBeGreaterThan(.0001);
    };

    await interrupt();
    await page.locator('#btn-settings-main').tap();
    await page.waitForFunction(async webAudio => {
        const { AudioMgr: audio } = await import('/src/audio.js');
        return !Game.paused && !audio.bgm.paused && audio.bgm.currentTime > window.__qaPausedAt
            && (!webAudio || (audio.ctx.state === 'running' && !!audio._sfxBuffers['ui-confirm']));
    }, webAudio);
    if (webAudio) await checkSignal(false);
    await page.locator('#btn-resume').tap();
    await configureEncounter(page, { ranked: true });
    await page.evaluate(async () => {
        Game.sector = 2;
        Game.map.nodes[0].type = 'boss';
        await Game.startCombat('boss');
    });
    await page.waitForFunction(async webAudio => {
        const { AudioMgr: audio } = await import('/src/audio.js');
        return !Game.inputLocked && Game.enemy?.name === 'NULL_POINTER'
            && /boss-2\.(ogg|m4a)$/.test(audio.bgm.src) && (webAudio ? audio.bgm.node?.loop : audio.bgm.loop)
            && !audio.bgm.paused && audio.bgm.currentTime > 0;
    }, webAudio);
    if (webAudio) await checkSignal(true);
    if (webAudio) await page.evaluate(async () => {
        const { AudioMgr: audio } = await import('/src/audio.js');
        audio.bgm.node.addEventListener('ended', () => { window.__qaFirstLoopEnded = true; });
    });
    await interrupt();
    const resume = page.getByRole('button', { name: 'Resume fight', exact: true });
    await expect(resume).toBeVisible();
    expect(await page.evaluate(async () => {
        const { AudioMgr: audio } = await import('/src/audio.js');
        return [Game.paused, audio.bgm.paused, audio._sfxMaster?.gain.value];
    })).toEqual([true, true, webAudio ? 0 : undefined]);
    await resume.tap();
    await page.waitForFunction(async webAudio => {
        const { AudioMgr: audio } = await import('/src/audio.js');
        return !Game.paused && window.__qaMenuTrack.paused && !audio.bgm.paused && audio.bgm.currentTime > window.__qaPausedAt
            && Math.abs(audio.bgm.volume - .37) < .001 && (webAudio
                ? window.__qaFirstLoopEnded && audio.bgm.node?.loop && Math.abs(audio._sfxMaster.gain.value - .61) < .001
                : audio.bgm.loop && /boss-2\.(ogg|m4a)$/.test(audio.bgm.src));
    }, webAudio);
    if (webAudio) {
        await checkSignal(true);
        await checkSignal(false);
    }
});
