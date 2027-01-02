import { deferImpact } from './effects/impact.js';
import { BOSS_THEME_URLS, BossScore } from './services/boss-score.js';
/* =========================================
   2. AUDIO MANAGER
   ========================================= */
const AudioMgr = {
    ctx: null,
    bgm: null,
    musicEnabled: true,
    sfxEnabled: true,
    sfxVolume: .8,
    bossSilence: false,

    init() {
        this._audioRequested = true;
        if (!this.ctx) this._openContext();
        this.resumeContext({ gesture: true });
    },

    _openContext() {
        const old = this.ctx;
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (typeof AudioContext !== 'function') return;
        // Media playback should remain available if Web Audio is unavailable.
        let ctx;
        try { ctx = new AudioContext(); } catch { return; }
        if (old) {
            // Samples can be reused, but every connected node belongs to the
            // old device, including the current boss loop.
            this.stopVictoryMusic();
            this._stopAmbientNodes(true);
            this._sfxMaster?.disconnect();
            this._resuming = this._pendingCue = null;
            clearTimeout(this._clockCheck);
            this._clockCheck = this._clockStalled = null;
            if (this.bgm instanceof BossScore) {
                const score = this.bgm;
                score.pause();
                this.bgm = new BossScore(ctx, score.src, score.buffer, score.boss);
                this.bgm.offset = score.offset;
            }
            if (old.state !== 'closed') old.close().catch(() => {});
        }
        this.ctx = ctx;
        ctx.addEventListener?.('statechange', () => {
            if (ctx !== this.ctx || this._sceneSuspended || document.hidden) return;
            if (ctx.state === 'running') this._onContextRunning();
            else if (ctx.state !== 'closed') this.resumeContext({ verify: true });
        });
        // Samples and synths share one master, independent of music volume.
        try {
            this._sfxMaster = ctx.createGain();
            this._syncSfxMaster();
            this._sfxMaster.connect(ctx.destination);
        } catch { this._sfxMaster = null; }
        // Keep first-tap sample loading off the input thread on Android.
        setTimeout(() => { if (ctx === this.ctx) this.preloadSfx(); }, 0);
        if (old && this._musicBoss) {
            this._cancelMusicSwap();
            this._syncMusic({ allowCreate: true, swapDelay: 0 });
        }
        this._syncAmbient();
    },

    // Write bgm volume straight to the audio element. We deliberately do
    // NOT pipe bgm through WebAudio's createMediaElementSource on mobile —
    // iOS Safari / Brave-iOS refuse to play a MediaElement-sourced graph
    // until a separate gesture unlocks the ctx, which meant the first
    // intro tap was silent. HTMLAudioElement.play() from a gesture is
    // allowed on iOS and works first-tap; the volume slider then stays
    // effective on every platform except iOS (where device volume rules).
    _setBgmVolume(v) {
        const clamped = Math.max(0, Math.min(1, v));
        if (!this.bgm) return;
        try { this.bgm.volume = clamped; } catch (e) {}
    },

    toggleMusic(enabled) {
        this.musicEnabled = enabled;
        if (!enabled) this.stopVictoryMusic();
        this._syncAmbient();
        if (enabled) this.startMusic();
        else this.fadeMusicOut();
    },

    setSceneSuspended(suspended, { immediate = document.hidden } = {}) {
        if (this._sceneSuspended === suspended) {
            if (suspended && immediate) this.finishSceneFade();
            return;
        }
        this._sceneSuspended = suspended;
        if (suspended) this.stopVictoryMusic();
        this._syncSfxMaster();
        this._syncAmbient();
        if (suspended) {
            clearTimeout(this._clockCheck);
            this._clockCheck = null;
            this._resuming = this._pendingCue = null;
            this._lastSfxAt = {};
            this.fadeMusicOut(250);
            // A hidden tab may never get a single fade timer tick.
            if (immediate) this.finishSceneFade();
        } else {
            this.resumeContext({ verify: true, gesture: true });
            if (this.bgm) this._syncMusic({ swapDelay: 0, fadeInMs: 500 });
            else if (this._musicBoss) this.startMusic();
        }
    },

    releaseMusicForUpdate() {
        this._cancelMusicSwap();
        this._clearMusicDuck();
        this._cancelFade();
        if (!this.bgm) return;
        this.bgm.pause();
        this.bgm.removeAttribute?.('src');
        this.bgm.load?.();
        this.bgm = null;
        this._bgmSceneSource = null;
    },

    // A visible page can still have an interrupted audio device. Retry from
    // real input too, including taps whose target stops event propagation.
    recoverAudio(gesture = false) {
        if (this._sceneSuspended || document.hidden) return;
        if (gesture && !this.ctx && this._audioRequested) this._openContext();
        if (this.ctx?.state !== 'running' || !gesture || this._clockStalled != null) {
            this.resumeContext({ gesture, verify: true });
        }
        if (this.bgm?.paused && !this._fadingOut && !this._musicSwap && this._musicMayPlay()) {
            this.fadeMusicIn(300);
        }
    },

    resumeContext({ gesture = false, verify = false } = {}) {
        if (!this.ctx || this._sceneSuspended || document.hidden) return;
        if (this._clockStalled != null && this.ctx.currentTime !== this._clockStalled) {
            this._clockStalled = null;
        }
        if (this.ctx.state === 'closed' || (gesture && this._clockStalled != null)) this._openContext();
        const ctx = this.ctx;
        if (ctx.state === 'closed') return;
        // WebKit can report running while currentTime remains frozen. Only
        // check at a lifecycle boundary, never poll continuously during play.
        if (verify && !this._clockCheck && Number.isFinite(ctx.currentTime)) {
            const before = ctx.currentTime;
            this._clockCheck = setTimeout(() => {
                this._clockCheck = null;
                if (ctx !== this.ctx || this._sceneSuspended || document.hidden) return;
                if (ctx.currentTime === before) this._clockStalled = before;
            }, 550);
        }
        if (ctx.state === 'running') return;
        if (gesture) {
            // Start a silent sample synchronously in the activation handler.
            try {
                const source = ctx.createBufferSource();
                source.buffer = ctx.createBuffer(1, 1, 22050);
                source.connect(this._sfxMaster || ctx.destination);
                source.start();
            } catch {}
        } else if (this._resuming) return;
        // An autoplay-blocked promise can stay pending until a later gesture.
        // Ignore completions from a superseded request or a hidden scene.
        try {
            const request = this._resuming = ctx.resume();
            request.then(() => {
                if (this._resuming !== request || this.ctx !== ctx) return;
                this._resuming = null;
                if (ctx.state !== 'running' || this._sceneSuspended || document.hidden) return;
                this._onContextRunning();
            }, () => { if (this._resuming === request) this._resuming = null; });
        } catch { this._resuming = null; }
    },

    _onContextRunning() {
        this._resuming = null;
        this._syncSfxMaster();
        this._syncAmbient();
        const cue = this._pendingCue;
        this._pendingCue = null;
        if (cue && performance.now() - cue.at < 180 && cue.scene === window.Game?.currentState) cue.play();
    },

    // A gesture can request a sound just before resume() resolves. Keep only
    // the latest short-lived cue, never a backlog of hits from an old screen.
    _waitForAudio(play) {
        if (this.ctx.state === 'running') return false;
        this.resumeContext({ verify: true });
        if (this.ctx.state === 'running') return false;
        this._pendingCue = { play, at: performance.now(), scene: window.Game?.currentState };
        return true;
    },

    setBossSilence(enabled, { resume = true } = {}) {
        if (this.bossSilence === enabled) return;
        this.bossSilence = enabled;
        this._syncAmbient();
        if (enabled) this.fadeMusicOut(600);
        else if (resume) this.startMusic();
    },

    setBossMusic(boss, { resume = true } = {}) {
        const next = Number.isInteger(boss) && BOSS_THEME_URLS[boss - 1] ? boss : null;
        if (next === this._musicBoss) {
            if (next && resume) this.startMusic();
            return;
        }
        this._musicBoss = next;
        this._syncAmbient();
        if (next) this.startMusic();
        else if (resume) this._syncMusic({ allowCreate: true });
        else this.fadeMusicOut();
    },

    // Soft music transitions — used for combat start/end, boss silence, and
    // the music toggle. Targets this._baseVol on fade-in and 0 on fade-out.
    // Mutually cancels prior fades so repeated calls don't stack.
    //
    // Quick-wins pass: route fade intervals through Game.setLoop /
    // Game.clearLoop so the id is tracked in Game._intervals and gets
    // drained automatically by Game.clearTrackedTimers() on state
    // transitions. Without this, a fade started by one screen kept
    // ticking volume after the state moved on, which manifested as
    // "music stacks on rapid quit-then-resume". Feature-detected
    // fallback to raw setInterval covers boot-order races where Game
    // hasn't been registered on window yet.
    _setFadeInterval(fn, ms) {
        const g = (typeof window !== 'undefined') ? window.Game : null;
        if (g && typeof g.setLoop === 'function') {
            this._fadeIsTracked = true;
            return g.setLoop(fn, ms);
        }
        this._fadeIsTracked = false;
        return setInterval(fn, ms);
    },
    _clearFadeInterval(id) {
        if (id == null) return;
        const g = (typeof window !== 'undefined') ? window.Game : null;
        if (this._fadeIsTracked && g && typeof g.clearLoop === 'function') {
            g.clearLoop(id);
        } else {
            clearInterval(id);
        }
    },
    _cancelFade() {
        if (this._fadeInterval != null) {
            this._clearFadeInterval(this._fadeInterval);
            this._fadeInterval = null;
        }
    },
    finishSceneFade() {
        const wasFading = this._fadeInterval != null;
        this._cancelFade();
        if (!wasFading || !this.bgm) return;
        if (this._fadingOut) {
            this._setBgmVolume(0);
            this.bgm.pause();
        } else {
            this._setBgmVolume(this._musicTargetVolume());
        }
    },
    _cancelMusicSwap() {
        clearTimeout(this._musicSwap?.timer);
        this._musicSwap?.controller?.abort();
        this._musicSwap = null;
    },
    _clearMusicDuck() {
        clearTimeout(this._duckTimeout);
        this._duckTimeout = null;
        this._duckVolume = null;
    },
    _musicTargetVolume() {
        return Math.min(this._baseVol ?? 0.3, this._duckVolume ?? 1);
    },
    _musicMayPlay() {
        return this.musicEnabled && !this.bossSilence && !this._sceneSuspended;
    },
    fadeMusicOut(durationMs = 450) {
        this._cancelMusicSwap();
        this._clearMusicDuck();
        this._cancelFade();
        const bgm = this.bgm;
        if (!bgm || bgm.paused) return;
        this._fadingOut = true;
        const startVol = bgm.volume;
        const start = performance.now();
        this._fadeInterval = this._setFadeInterval(() => {
            const t = Math.min(1, (performance.now() - start) / durationMs);
            this._setBgmVolume(Math.min(startVol * (1 - t), this._baseVol ?? 0.3));
            if (t >= 1) {
                this._cancelFade();
                bgm.pause();
            }
        }, 30);
    },
    fadeMusicIn(durationMs = 600) {
        const bgm = this.bgm;
        if (!bgm || !this._musicMayPlay()) return;
        this._cancelFade();
        this._fadingOut = false;
        const startVol = bgm.paused ? 0 : bgm.volume;
        this._setBgmVolume(startVol);
        // Some embedded media implementations return void from play().
        if (bgm.paused) bgm.play()?.catch(() => {});
        const start = performance.now();
        this._fadeInterval = this._setFadeInterval(() => {
            const t = Math.min(1, (performance.now() - start) / durationMs);
            const target = this._musicTargetVolume();
            this._setBgmVolume(Math.min(target, startVol + (target - startVol) * t));
            if (t >= 1) this._cancelFade();
        }, 30);
    },

    toggleSFX(enabled) {
        this.sfxEnabled = enabled;
        if (!enabled) this._pendingCue = null;
        this._syncSfxMaster();
    },
    _sfxMayPlay() {
        return this.sfxEnabled && !this._sceneSuspended;
    },
    _syncSfxMaster() {
        if (this._sfxMaster) this._sfxMaster.gain.value = this._sfxMayPlay() ? (this.sfxVolume ?? 0.8) : 0;
    },

    // The soundtrack inventory is shared by scene playback and the optional
    // offline download. An explicit Lofi preference applies in every scene.
    TRACKS: {
        synth: {
            src: './music/loaben-menu.ogg',
            sources: [
                './music/synth1.ogg',
                './music/synth2.ogg',
                './music/synth3.ogg',
                './music/synth4.ogg',
                './music/pondering-sector-5.ogg'
            ],
            label: 'Synth (default)'
        },
        lofi: { src: './music/downtown-afterglow.ogg', label: 'Lofi (Downtown Afterglow)' }
    },
    currentTrack: 'synth',
    _musicSector: null,
    _musicBoss: null,
    _sceneSuspended: false,
    _musicSwap: null,

    musicSources() {
        return [...BOSS_THEME_URLS, ...Object.values(this.TRACKS).flatMap(track => [track.src, ...(track.sources || [])])];
    },

    // Pick an alternate file extension for environments that can't play OGG
    // Vorbis (older iOS/WKWebView). Probe the browser once with an <audio>
    // element's canPlayType; cache the result. Returns the candidate URL if
    // the browser reports better support, else returns the original.
    _preferredFmt: null,
    _resolveTrackSrc(oggUrl) {
        if (!oggUrl || typeof oggUrl !== 'string') return oggUrl;
        if (this._preferredFmt === null) {
            let best = 'ogg';
            try {
                const probe = document.createElement('audio');
                const oggOk = probe.canPlayType && probe.canPlayType('audio/ogg; codecs="vorbis"');
                const m4aOk = probe.canPlayType && probe.canPlayType('audio/mp4; codecs="mp4a.40.2"');
                // Capacitor APK ships M4A only (build-www drops the OGG
                // copies to save ~50% size when the .m4a sibling exists).
                // Force M4A there regardless of canPlayType reporting both
                // codecs as 'probably' — otherwise the URL resolves to
                // .ogg, which doesn't exist in the APK and 404s.
                const inNativeApk = typeof window !== 'undefined'
                    && window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function'
                    && window.Capacitor.isNativePlatform();
                if (inNativeApk && m4aOk) {
                    best = 'm4a';
                } else if (m4aOk === 'probably' && oggOk !== 'probably') {
                    // iOS Safari / WKWebView path — m4a is the more reliable
                    // codec, ogg may not be supported at all.
                    best = 'm4a';
                }
            } catch (e) { /* keep ogg */ }
            this._preferredFmt = best;
        }
        if (this._preferredFmt === 'm4a') return oggUrl.replace(/\.ogg$/i, '.m4a');
        return oggUrl;
    },

    _loadTrackPreference() {
        try {
            const saved = localStorage.getItem('mvm_music_track');
            if (saved && Object.hasOwn(this.TRACKS, saved)) this.currentTrack = saved;
        } catch (_) {}
    },

    _sceneMusicSource() {
        const track = this.TRACKS[this.currentTrack] || this.TRACKS.synth;
        if (!track.sources || this._musicSector == null) return track.src;
        return track.sources[Math.min(track.sources.length, this._musicSector) - 1];
    },

    _syncMusic({ allowCreate = false, swapDelay = 360, fadeInMs = 600 } = {}) {
        if (!this._musicMayPlay() || typeof Audio !== 'function') return;
        const bgm = this.bgm;
        if (!bgm && !allowCreate) return;
        const boss = this._musicBoss;
        const src = this._resolveTrackSrc(boss ? BOSS_THEME_URLS[boss - 1] : this._sceneMusicSource());
        if (this._musicSwap?.src === src) return;
        this._cancelMusicSwap();
        if (bgm && this._bgmSceneSource === src) {
            if (this._fadingOut || bgm.paused) this.fadeMusicIn(fadeInMs);
            return;
        }

        const swap = track => {
            // The device can be interrupted between decode and the end of
            // the outgoing fade. Use the same recording via HTML media then.
            if (!track || track.ctx !== this.ctx || track.ctx.state !== 'running'
                || this._clockStalled === track.ctx.currentTime) track = new Audio(src);
            this._cancelFade();
            bgm?.pause();
            this.bgm = track;
            this._bgmSceneSource = src;
            this.bgm.loop = true;
            this.bgm.muted = this._baseVol === 0;
            this._setBgmVolume(0);
            this.fadeMusicIn(fadeInMs);
        };
        const begin = track => {
            if (!bgm || bgm.paused || !swapDelay) {
                swap(track);
                return;
            }
            // Only the latest scene may install its score after the fade.
            this.fadeMusicOut(swapDelay - 30);
            const request = { src, timer: null };
            this._musicSwap = request;
            request.timer = setTimeout(() => {
                if (this._musicSwap !== request) return;
                this._musicSwap = null;
                if (this._musicMayPlay()) swap(track);
            }, swapDelay);
        };
        if (!boss || !this.ctx?.decodeAudioData || typeof fetch !== 'function') {
            begin();
            return;
        }

        // Keep the previous score audible during slow downloads. The scene
        // may change during either fetch or decode, including on a retry.
        const request = { src, controller: new AbortController() };
        this._musicSwap = request;
        BossScore.load(this.ctx, src, boss, request.controller.signal).then(score => {
            if (this._musicSwap !== request) return;
            this._musicSwap = null;
            if (this._musicMayPlay()) begin(score);
        }, () => {
            if (this._musicSwap !== request) return;
            this._musicSwap = null;
            // An incomplete offline download can lack this particular score.
            // Restore the regular playlist rather than silencing the battle.
            this.setBossMusic(null);
        });
    },

    startMusic() {
        if (!this._trackPrefLoaded) {
            this._loadTrackPreference();
            this._trackPrefLoaded = true;
        }
        this.resumeContext();
        this._syncMusic({ allowCreate: true, fadeInMs: this.bgm ? 600 : 900 });
    },

    setSectorMusic(sector) {
        if (!Number.isInteger(sector) || sector < 1 || sector === this._musicSector) return;
        this._musicSector = sector;
        this._syncMusic();
    },

    clearSectorMusic() {
        if (this._musicSector == null) return;
        this._musicSector = null;
        this._syncMusic();
    },

    // Beat-phase helper for visual rhythm sync (e.g. menu title pulse).
    // Anchors to the bgm element's currentTime so a tab-resumed track or
    // a cross-faded swap stays in step with the beat. Falls back to
    // performance.now() when bgm is null/paused so the pulse keeps
    // breathing even with music muted.
    //
    // Returns { phase, beatPulse, barPulse, energy }:
    //   phase     — 0..1 within the current beat (linear)
    //   beatPulse — 0..1 attack-decay envelope (sharp 0→1→0 each beat)
    //   barPulse  — 0..1 envelope on every 4th beat (downbeat accent)
    //   energy    — 0..1 ambient drift (1.5s sine) for non-rhythmic glow
    //
    // bpm defaults to 120 (≈ menu/synth tempo). Pass an override per track
    // if you have one. Cheap — math only, no audio analysis.
    getBeatPhase(bpm = 120) {
        const period = 60 / bpm;
        let t;
        // Guard against NaN/Infinity from a transient bgm state (e.g. a
        // freshly-loaded element that hasn't computed currentTime yet) —
        // without isFinite, the modulo cascades NaN through every
        // returned value and silently freezes any CSS animation that
        // reads them.
        if (this.bgm && !this.bgm.paused
            && Number.isFinite(this.bgm.currentTime)
            && this.bgm.currentTime >= 0) {
            t = this.bgm.currentTime;
        } else {
            t = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
        }
        const phase = (t % period) / period;
        // Attack-decay shape: ramps 0→1 in first 12% of the beat, then
        // decays exponentially. Reads as a sharp "kick" each beat.
        let beatPulse;
        if (phase < 0.12) {
            beatPulse = phase / 0.12;
        } else {
            beatPulse = Math.max(0, Math.exp(-(phase - 0.12) * 5.5));
        }
        // Bar pulse — same shape, fires only on downbeats (every 4th).
        const barIdx = Math.floor(t / period) % 4;
        const barPulse = (barIdx === 0) ? beatPulse : 0;
        // Ambient breath — 1.5s sine, never stops.
        const energy = 0.5 + 0.5 * Math.sin(t * (Math.PI * 2 / 1.5));
        return { phase, beatPulse, barPulse, energy };
    },

    setTrack(id) {
        if (!Object.hasOwn(this.TRACKS, id)) return;
        this._trackPrefLoaded = true;
        if (this.currentTrack === id) return;
        this.currentTrack = id;
        try { localStorage.setItem('mvm_music_track', id); } catch (_) {}
        this._syncMusic();
    },

    // Dramatic beats can lower the mix. A duck never raises a muted or quiet
    // slider, and its timeout cannot restore a departing scene's volume.
    duckRelative(ratio, durationMs) {
        const level = this._baseVol ?? .3;
        if (level > 0 && !this._fadeInterval) this.duck(Math.min(this._musicTargetVolume(), level * ratio), durationMs);
    },
    duck(toVolume = 0.12, durationMs = 1500) {
        if (!this.bgm || !this._musicMayPlay() || this._fadingOut) return;
        this._clearMusicDuck();
        this._duckVolume = Math.min(this._musicTargetVolume(), toVolume);
        this._setBgmVolume(this._musicTargetVolume());
        this._duckTimeout = setTimeout(() => {
            this._clearMusicDuck();
            if (this._musicMayPlay() && !this._fadingOut) this._setBgmVolume(this._musicTargetVolume());
        }, durationMs);
    },

    // Original Sound cue, 3.2 seconds. Decoded alongside the local samples,
    // but routed through the music control rather than the effects bus.
    stopVictoryMusic() {
        try { this._victorySource?.stop(); } catch {}
        this._victorySource = this._victoryGain = null;
    },
    playVictoryMusic() {
        this.stopVictoryMusic();
        const buffer = this._sfxBuffers['victory-crown'];
        if (!this.ctx || !buffer || !this._musicMayPlay() || this._baseVol === 0) return;
        if (this._waitForAudio(() => this.playVictoryMusic())) return;
        try {
            const source = this.ctx.createBufferSource(), gain = this.ctx.createGain();
            this._victoryGain = gain;
            this._victorySource = source;
            gain.gain.value = (this._baseVol ?? .3) * .8;
            source.buffer = buffer;
            source.connect(gain);
            gain.connect(this.ctx.destination);
            this.duck(.04, 3150);
            source.onended = () => {
                source.disconnect();
                gain.disconnect();
                if (source === this._victorySource) this._victorySource = this._victoryGain = null;
            };
            source.start();
        } catch { this.stopVictoryMusic(); }
    },
    setMusicVolume(v) {
        this._baseVol = Math.max(0, Math.min(1, v));
        if (this._victoryGain) this._victoryGain.gain.value = this._baseVol * .8;
        if (this.bgm) this.bgm.muted = this._baseVol === 0;
        this._setBgmVolume(this._fadingOut ? Math.min(this.bgm?.volume ?? 0, this._baseVol) : this._musicTargetVolume());
    },
    setSFXVolume(v) {
        this.sfxVolume = Math.max(0, Math.min(1, v));
        this._syncSfxMaster();
    },

    // --- Per-sector ambient loops ---
    // Synthesised drone tone that colors combat with the sector's texture.
    // Will be swapped for sampled loops when sound design lands. No-ops if
    // the audio context isn't available or music is off.
    _ambientNodes: null,
    _requestedAmbientSector: null,
    _currentAmbientSector: null,
    _ambientVolume: 0.6, // 0..1; user-tunable via Settings

    setAmbientVolume(v) {
        this._ambientVolume = Math.max(0, Math.min(1, v));
        this._syncAmbient();
    },

    // Sector → (base freq, waveform, filter freq). Tuned low + soft.
    _AMBIENT_PROFILES: {
        1: { freq: 110,  type: 'sawtooth', filter: 420, gain: 0.018 }, // city hum
        2: { freq: 82,   type: 'sine',     filter: 220, gain: 0.022 }, // ice wind
        3: { freq: 62,   type: 'triangle', filter: 300, gain: 0.024 }, // forge rumble
        4: { freq: 165,  type: 'sawtooth', filter: 520, gain: 0.016 }, // hive buzz
        5: { freq: 98,   type: 'square',   filter: 260, gain: 0.018 }  // source unease
    },

    // Map and shop keep the sector recording at its current position.
    // Only the ambient layer changes level, with a short crossfade on entry.
    startSectorAmbient(sector, mix = 1) {
        this._ambientMix = mix;
        this._requestedAmbientSector = Number.isInteger(sector) && sector > 0 ? Math.min(5, sector) : null;
        this._syncAmbient();
    },

    stopSectorAmbient() {
        this._requestedAmbientSector = null;
        this._syncAmbient();
    },

    _syncAmbient() {
        const sector = this._requestedAmbientSector;
        const profile = this._AMBIENT_PROFILES[sector];
        if (!profile || this._musicBoss || !this._musicMayPlay() || !this._ambientVolume || this.ctx?.state !== 'running') {
            this._stopAmbientNodes();
            return;
        }
        const volume = profile.gain * this._ambientVolume * (this._ambientMix ?? 1);
        const ramp = gain => {
            const now = this.ctx.currentTime;
            if (!gain.linearRampToValueAtTime) { gain.value = volume; return; }
            gain.cancelScheduledValues(now);
            gain.setValueAtTime(gain.value, now);
            gain.linearRampToValueAtTime(volume, now + .24);
        };
        if (this._ambientNodes && this._currentAmbientSector === sector) {
            ramp(this._ambientNodes.gain.gain);
            return;
        }
        this._stopAmbientNodes();
        try {
            const osc = this.ctx.createOscillator();
            const filter = this.ctx.createBiquadFilter();
            const gain = this.ctx.createGain();
            const lfo = this.ctx.createOscillator();
            const lfoGain = this.ctx.createGain();
            this._ambientNodes = { osc, filter, gain, lfo, lfoGain };

            osc.type = profile.type;
            osc.frequency.value = profile.freq;
            filter.type = 'lowpass';
            filter.frequency.value = profile.filter;
            gain.gain.value = 0;
            ramp(gain.gain);
            // Slow LFO on the filter for subtle movement
            lfo.frequency.value = 0.12;
            lfoGain.gain.value = profile.filter * 0.15;
            lfo.connect(lfoGain);
            lfoGain.connect(filter.frequency);

            osc.connect(filter);
            filter.connect(gain);
            gain.connect(this.ctx.destination);

            osc.start();
            lfo.start();
            this._currentAmbientSector = sector;
        } catch (_) {
            this._stopAmbientNodes();
        }
    },

    _stopAmbientNodes(immediate = false) {
        const nodes = this._ambientNodes;
        this._ambientNodes = null;
        this._currentAmbientSector = null;
        if (!nodes) return;
        if (!immediate && nodes.gain.gain.linearRampToValueAtTime && this._musicMayPlay() && this._ambientVolume) {
            const now = this.ctx.currentTime;
            nodes.gain.gain.cancelScheduledValues(now);
            nodes.gain.gain.setValueAtTime(nodes.gain.gain.value, now);
            nodes.gain.gain.linearRampToValueAtTime(0, now + .16);
            nodes.osc.onended = () => Object.values(nodes).forEach(node => node.disconnect());
            nodes.osc.stop(now + .17);
            nodes.lfo.stop(now + .17);
            return;
        }
        try { nodes.osc.stop(); } catch (_) {}
        try { nodes.lfo.stop(); } catch (_) {}
        for (const node of Object.values(nodes)) node.disconnect();
    },

    // ============================================================
    // SAMPLE-BASED SFX (sfx/*.ogg)
    // ============================================================
    // Set of sound-IDs that have a file under /sfx/. If an ID in here is
    // requested, `playSound` attempts the sample first and falls back to
    // the WebAudio synth (`_playSoundSynth`) only if the load failed or
    // the decode is still pending on first request.
    SFX_IDS: new Set([
        'victory-crown', 'ambush', 'attack', 'beam', 'buy', 'chains', 'click', 'dart', 'defend',
        'digital_sever', 'earthquake', 'explosion', 'glitch_attack',
        'grid_fracture', 'guard-break', 'heartbeat', 'hex_barrier', 'hit', 'laser',
        'mana', 'meteor', 'orbital_strike', 'overclock', 'print',
        'recap', 'siren', 'snap', 'ticking', 'ui-confirm', 'upgrade', 'zap'
    ]),
    _sfxBuffers: {},        // id → AudioBuffer (decoded)
    _sfxStatus: {},         // id → 'pending' | 'loaded' | 'missing'

    // Kick off an async fetch + decode for one SFX id. Idempotent — repeat
    // calls while a load is in flight are no-ops. Silent failure (logs, no
    // throw) so a missing/broken file just falls back to the synth forever.
    _loadSfxSample(id) {
        if (!this.ctx) return;
        const status = this._sfxStatus[id];
        if (status === 'loaded' || status === 'pending' || status === 'missing') return;
        this._sfxStatus[id] = 'pending';
        // Try format-preferred first; if the request or decode fails (e.g.
        // m4a not provided yet), retry with the native .ogg. If both fail
        // the synth fallback takes over permanently.
        const primary = this._resolveTrackSrc(`./sfx/${id}.ogg`);
        const attempt = (url, isRetry) => fetch(url)
            .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
            .then(buf => new Promise((resolve, reject) => {
                const ret = this.ctx.decodeAudioData(buf, resolve, reject);
                if (ret && typeof ret.then === 'function') ret.then(resolve, reject);
            }))
            .then(audioBuf => {
                this._sfxBuffers[id] = audioBuf;
                this._sfxStatus[id] = 'loaded';
            })
            .catch(e => {
                if (!isRetry && primary !== `./sfx/${id}.ogg`) {
                    return attempt(`./sfx/${id}.ogg`, true);
                }
                console.warn(`[sfx] load failed for ${id} — falling back to synth:`, e);
                this._sfxStatus[id] = 'missing';
            });
        attempt(primary, false);
    },

    // Play a cached sample via a fresh BufferSource + GainNode. Concurrent
    // plays are allowed (each .start spawns its own node chain). Respects
    // the live `sfxVolume` slider. Returns true on success; false lets
    // `playSound` fall back to the synth version.
    // Per-sound gain trims. Lets us dial back specific samples that ship hot
    // without re-encoding the ogg or editing every call site.
    _sfxGainTrim: {
        mana: .68, siren: .72, 'guard-break': .82, explosion: .85
    },
    _sfxFallback: {
        ambush: 'siren', 'guard-break': 'grid_fracture', recap: 'mana',
        'ui-confirm': 'click'
    },

    _playSfxSample(id, opts = {}) {
        const buf = this._sfxBuffers[id];
        if (!buf || !this.ctx) return false;
        try {
            const src = this.ctx.createBufferSource();
            src.buffer = buf;
            // Optional pitch / speed shift — lets a single sample cover a
            // range of severities (e.g. hit.ogg played at 0.7× for heavy
            // thuds, 1.3× for chip pings). Clamped to a safe band.
            if (typeof opts.playbackRate === 'number') {
                const rate = Math.max(0.25, Math.min(4, opts.playbackRate));
                src.playbackRate.value = rate;
            }
            const gain = this.ctx.createGain();
            const now = this.ctx.currentTime;
            const callScale = (typeof opts.volume === 'number') ? opts.volume : 1;
            const trim = this._sfxGainTrim[id] ?? 1;
            const volScale = callScale * trim;
            // Slight headroom so samples don't clip when played at full volume.
            const baseVol = 0.9 * volScale * (this._sfxMaster ? 1 : (this.sfxVolume ?? 0.8));

            // Effective buffer duration after playbackRate is applied — the
            // sample finishes faster when sped up, slower when slowed.
            const rate = src.playbackRate.value || 1;
            const offset = Math.max(0, Math.min(opts.offset || 0, buf.duration));
            const effectiveBufDur = (buf.duration - offset) / rate;
            const capDur = (typeof opts.duration === 'number')
                ? Math.min(opts.duration, effectiveBufDur)
                : effectiveBufDur;
            const fadeSec = (typeof opts.fadeOut === 'number') ? Math.min(opts.fadeOut, capDur) : 0;

            gain.gain.setValueAtTime(baseVol, now);
            if (fadeSec > 0) {
                const fadeStart = now + Math.max(0, capDur - fadeSec);
                gain.gain.setValueAtTime(baseVol, fadeStart);
                // linearRamp to near-zero; exact 0 can NaN on some engines.
                gain.gain.linearRampToValueAtTime(0.0001, now + capDur);
            }

            src.connect(gain);
            gain.connect(this._sfxMaster || this.ctx.destination);
            src.start(0, offset);
            if (typeof opts.duration === 'number') {
                try { src.stop(now + capDur); } catch (_) {}
            }
            // Disconnect on end to release nodes.
            src.onended = () => {
                try { src.disconnect(); gain.disconnect(); } catch (e) {}
            };
            return true;
        } catch (e) {
            console.warn(`[sfx] play failed for ${id}:`, e);
            return false;
        }
    },

    // Hit-sound dispatcher — maps a damage tier from ParticleSys.createDamageText
    // to a distinct pitch + volume mix of hit.ogg. Keeps chip hits a light
    // ping and catastrophic hits a deep crunch without needing separate files.
    //   chip         → higher-pitched, quieter ping
    //   solid        → neutral (existing default)
    //   heavy        → slower / lower-pitched, a touch louder
    //   catastrophic → deepest / loudest crunch
    playHit(tier, { final = true, secondary = false, followup = false, broken = false } = {}) {
        const t = tier || 'solid';
        const mix = this._HIT_TIER_MIX[t] || this._HIT_TIER_MIX.solid;
        const volume = mix.volume * (secondary ? .16 : broken ? .68 : followup ? .83 : 1);
        const duration = secondary ? .105 : final ? .4 : .155;
        return this.playSound('hit', { playbackRate: mix.playbackRate, volume, duration,
            fadeOut: final && !secondary ? .11 : .045, bypassDedupe: true });
    },

    _HIT_TIER_MIX: {
        chip:         { playbackRate: 1.35, volume: 0.65 },
        solid:        { playbackRate: 1.00, volume: 1.00 },
        heavy:        { playbackRate: 0.85, volume: 1.15 },
        catastrophic: { playbackRate: 0.70, volume: 1.30 },
    },

    // Eager preload — called from AudioMgr.init so the first time each sound
    // fires in combat it's already decoded. The files are small enough to
    // fetch after the first gesture without delaying gameplay.
    preloadSfx() {
        if (!this.ctx) return;
        this.SFX_IDS.forEach(id => this._loadSfxSample(id));
    },

    // opts:
    //   volume  — gain multiplier (0..1). Caller scales a specific SFX down
    //             without touching the global sfxVolume slider.
    //   duration — cap the sample playback length (seconds).
    //   fadeOut  — length of a linear fade-to-silence tail (seconds) applied
    //              at the end of `duration`. Lets long samples (bomb missile
    //              siren) tail off quickly without re-encoding the file.
    // Per-id last-played timestamps for polyphony dedupe. When combat bursts
    // layer 6+ hit cues in the same frame, the output turns to mush on
    // mobile. A short per-id lockout keeps the attack feeling punchy.
    _lastSfxAt: {},
    _POLYPHONY_MS: {
        ambush: 150,
        'guard-break': 75,
        recap: 100,
        'xp-count': 48, unlock: 350, retry: 160, phase: 240, upgrade: 140,
        'ui-confirm': 80,
        hit: 30,        // most frequent offender
        attack: 25,
        dart: 25,
        defend: 25,
        click: 20,
        snap: 40,
    },

    /* Composed-sting registry. Each entry is an array of {id, delay, opts}
     * — playSting fires them in order via setTimeout. Use for moments
     * where a single sound feels flat (critical hit, boss
     * phase transition). Delays are ms from the playSting call.
     *
     * Add entries to STING_REGISTRY rather than inlining if a sting will
     * be used from multiple call sites — keeps the audio "vocabulary"
     * consistent.
     */
    STING_REGISTRY: {
        boss_phase: [
            { id: 'grid_fracture', delay: 0, opts: { playbackRate: 0.65, volume: 0.85, duration: 0.48, fadeOut: 0.14 } },
            { id: 'beam', delay: 90, opts: { playbackRate: 0.8, volume: 0.3, duration: 0.5, fadeOut: 0.22 } }
        ],
        boss_kill: [
            { id: 'explosion', delay: 0, opts: { playbackRate: .88, volume: .96, duration: .96, fadeOut: .24 } },
            { id: 'grid_fracture', delay: 70, opts: { playbackRate: .82, volume: .58, duration: .6, fadeOut: .17 } }
        ],
        execute_telegraph: [
            // Mini wind-up cue when an enemy loads a heavy strike.
            { id: 'siren',      delay: 0,   opts: { playbackRate: 0.85, volume: 0.5, duration: 0.45, fadeOut: 0.2 } },
            { id: 'click',      delay: 220, opts: { playbackRate: 0.6, volume: 0.55 } }
        ]
    },

    playSting(stingId, baseOpts) {
        // A sting belongs to the visible beat, including its delayed layers.
        if (deferImpact(() => this.playSting(stingId, baseOpts))) return;
        if (!this.ctx || !this._sfxMayPlay() || this.sfxVolume === 0) return;
        const seq = this.STING_REGISTRY[stingId];
        if (!seq || !seq.length) return;
        for (let i = 0; i < seq.length; i++) {
            const step = seq[i];
            const opts = Object.assign({}, step.opts || {}, baseOpts || {});
            if (step.delay > 0) {
                const play = () => { try { this.playSound(step.id, opts); } catch (_) {} };
                const game = typeof window !== 'undefined' ? window.Game : null;
                if (game?._activeCombatPresentation) {
                    game._scheduleCombatPresentation(game._activeCombatPresentation, play, game._combatDelay(step.delay));
                } else if (game?.setTimer) game.setTimer(play, step.delay);
                else setTimeout(play, step.delay);
            } else {
                try { this.playSound(step.id, opts); } catch (_) {}
            }
        }
    },

    // Distinct, short edits from the local bank. Longer tails are reserved
    // for a permanent unlock or the boss ending. Every cue has a synth fallback.
    _edits: {
        latch: { sample: 'chains', volume: .83, duration: .48, fadeOut: .1 },
        reroll: { sample: 'print', playbackRate: 1.22, volume: .75, duration: .29, fadeOut: .08 },
        phase: { sample: 'ui-confirm', playbackRate: .75, volume: .49, duration: .2, fadeOut: .055 },
        'xp-count': { sample: 'ticking', volume: .6, playbackRate: 1.24 },
        unlock: { sample: 'upgrade', volume: .93 },
        upgrade: { sample: 'buy', playbackRate: 1.1, volume: .8 },
        victory: { sample: 'recap', volume: .8, duration: .51, fadeOut: .1 },
        defeat: { sample: 'grid_fracture', playbackRate: .75, volume: .55, duration: .64, fadeOut: .26 },
        retry: { sample: 'overclock', playbackRate: 1.22, volume: .65, duration: .39, fadeOut: .2 },
        explosion: { sample: 'explosion', duration: .41, fadeOut: .14 },
        heartbeat: { sample: 'heartbeat', volume: .55 }
    },

    // Short in-engine cues. Scheduling on the audio clock avoids timers surviving a screen.
    recoveryCue(event, classId) {
        if (!this.ctx || !this._sfxMayPlay() || !this.sfxVolume || globalThis.document?.hidden) return;
        if (this._waitForAudio(() => this.recoveryCue(event, classId))) return;
        const c = this.ctx;
        const palette = {
            defeat: [268, 191, 100], sanctuary: [196, 294, 392], sparks: [878, 1318, 1760],
            upgrade: [294, 440, 587, 880], recovery: [159, 318, 635], mastery: [330, 495, 740, 990],
            best: [523, 784], restore: [147, 220, 293, 440, 660]
        };
        const tones = palette[event];
        if (!tones || !c.createOscillator) return;
        const warm = event === 'sanctuary' || event === 'restore';
        const fall = event === 'defeat';
        const pitch = event === 'mastery' ? ({tactician:1, sentinel:.75, arcanist:1.25, bloodstalker:.89,
            annihilator:.66, summoner:1.125}[classId] || 1) : 1;
        if (event === 'recovery') this.playSound('latch', {volume:.34});
        try {
            tones.forEach((frequency, i) => {
                const osc = c.createOscillator(), env = c.createGain();
                const t = c.currentTime + i * (warm ? .16 : fall ? .115 : .076);
                const end = t + (warm ? 1.65 : fall ? .49 : .32);
                osc.type = fall || event === 'recovery' ? 'triangle' : 'sine';
                osc.frequency.setValueAtTime(frequency * pitch, t);
                if (fall) osc.frequency.exponentialRampToValueAtTime(frequency * .34, end);
                env.gain.setValueAtTime(.0001, t);
                env.gain.exponentialRampToValueAtTime((warm ? .045 : .076) / (1 + i * .2), t + (warm ? .26 : .014));
                env.gain.exponentialRampToValueAtTime(.0001, end);
                osc.connect(env);
                env.connect(this._sfxMaster || c.destination);
                osc.onended = () => { osc.disconnect(); env.disconnect(); };
                osc.start(t);
                osc.stop(end);
            });
        } catch (_) { /* Audio can be interrupted during a mobile app switch. */ }
    },

    playSound(type, opts = {}) {
        if (deferImpact(() => this.playSound(...arguments))) return;
        // Check SFX flag specifically (Phase 6: sfxVolume of 0 acts as mute)
        if (!this.ctx || !this._sfxMayPlay()) return;
        if (this.sfxVolume === 0) return;
        if (this._waitForAudio(() => this.playSound(type, opts))) return;

        // Polyphony dedupe — skip if this id fired within its lockout window,
        // UNLESS the caller explicitly bypasses it (e.g. scripted sequences
        // that need back-to-back plays).
        if (!opts.bypassDedupe) {
            const lockout = this._POLYPHONY_MS[type];
            if (lockout) {
                const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
                const last = this._lastSfxAt[type] ?? -Infinity;
                if (now - last < lockout) return;
                this._lastSfxAt[type] = now;
            }
        }

        if (typeof type === 'string' && type.startsWith('reward-')) return this._rewardSound(type.slice(7));
        const edit = this._edits[type];
        if (edit) {
            type = edit.sample;
            opts = { ...edit, ...opts };
        }

        // Sample path: if this id has a file, prefer it. Kick off the load
        // on first request (for IDs that weren't preloaded for some reason)
        // and fall through to the synth fallback until the decode lands.
        if (this.SFX_IDS.has(type)) {
            const status = this._sfxStatus[type];
            if (status === 'loaded') {
                if (this._playSfxSample(type, opts)) return;
            } else if (status === undefined) {
                this._loadSfxSample(type);
                // First-ever play: fall through to synth so the player hears
                // *something* immediately. Subsequent plays use the sample.
            } else if (status === 'pending') {
                // Still loading — synth fallback for this one call.
            } else if (status === 'missing') {
                // Permanent fallback to synth.
            }
        }

        return this._playSoundSynth(this._sfxFallback[type] || type, opts);
    },

    // Short, non-musical effects. Schedule the layers on the audio clock so a
    // slow render cannot spread them out. A skipped reveal can fade its bus.
    _rewardSound(name) {
        const ctx = this.ctx, now = ctx.currentTime;
        const bus = ctx.createGain();
        bus.gain.value = this._sfxMaster ? 1 : (this.sfxVolume ?? .8);
        bus.connect(this._sfxMaster || ctx.destination);
        let active = 0;
        function sweep(delay, length, start, end, level, type = 'sine', rise = .004) {
            const tone = ctx.createOscillator(), envelope = ctx.createGain();
            const t = now + delay;
            tone.type = type;
            tone.frequency.setValueAtTime(start, t);
            tone.frequency.exponentialRampToValueAtTime(end, t + length);
            envelope.gain.setValueAtTime(0, t);
            envelope.gain.linearRampToValueAtTime(level, t + rise);
            envelope.gain.exponentialRampToValueAtTime(.0001, t + length);
            tone.connect(envelope);
            envelope.connect(bus);
            active++;
            tone.onended = () => {
                tone.disconnect();
                envelope.disconnect();
                if (--active === 0) bus.disconnect();
            };
            tone.start(t);
            tone.stop(t + length);
        }
        switch (name) {
            case 'impact':
                sweep(0, .48, 180, 32, .36);
                sweep(0, .13, 650, 64, .14, 'triangle');
                sweep(.004, .07, 2940, 135, .046, 'sawtooth');
                break;
            case 'crown':
            case 'crest':
                sweep(0, .42, 370, 112, .12, 'triangle');
                sweep(.012, .54, 844, 830, .09);
                sweep(.016, .28, 2217, 2190, .038);
                if (name === 'crown') {
                    sweep(.08, .89, 1212, 1190, .072, 'sine', .048);
                    sweep(.12, .74, 3059, 3020, .028, 'sine', .08);
                }
                break;
            case 'xp':
                for (let i = 0; i < 7; i++)
                    sweep(i * .044, .074, 600 + i * 78, 728 + i * 78, .043, 'triangle');
                break;
            case 'corrupted':
                sweep(0, .45, 251, 54, .115, 'triangle');
                for (let i = 0; i < 4; i++)
                    sweep(i * .046, .071, i % 2 ? 1790 : 376, 124, .032, 'sawtooth');
                break;
            case 'fusion':
                sweep(0, .32, 208, 973, .12, 'triangle', .19);
                sweep(0, .32, 1802, 970, .077, 'sine', .19);
                sweep(.21, .52, 291, 60, .24);
                sweep(.21, .48, 1854, 1840, .064);
                break;
            case 'legendary':
                sweep(0, .36, 275, 1640, .082, 'triangle', .17);
                sweep(.16, .69, 238, 81, .17);
                for (const hz of [1004, 1010, 2587, 3451])
                    sweep(.17, .96, hz * 1.03, hz, hz < 2000 ? .055 : .024);
                break;
            case 'rare':
            case 'epic':
            case 'promote':
                sweep(0, .20, 410, 1300, .092, 'triangle', .068);
                sweep(.08, .36, 1435, 1410, .063);
                if (name !== 'rare') sweep(.084, .54, 2087, 2076, .039);
                if (name === 'promote') sweep(.09, .28, 349, 91, .16);
                break;
            case 'pick':
                sweep(0, .11, 960, 291, .10, 'triangle');
                sweep(.023, .17, 1242, 1170, .038);
                break;
            default:
                bus.disconnect();
                return;
        }
        return () => {
            if (active) bus.gain.setTargetAtTime(0, ctx.currentTime, .009);
        };
    },

    // Original WebAudio-synth implementation — kept as a fallback for any
    // sound-id missing from /sfx/ and as a safety net while samples load.
    _playSoundSynth(type, opts = {}) {
        if (!this.ctx || !this._sfxMayPlay()) return;
        if (this.sfxVolume === 0) return;
        if (this.ctx.state !== 'running') return;

        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        // Per-call volume scaler — routed via a trailing gain node so each
        // case's per-step gain ramps stay intact. Only the final amplitude
        // is multiplied by opts.volume * per-sound trim.
        const callScale = (typeof opts.volume === 'number') ? opts.volume : 1;
        const trim = this._sfxGainTrim[type] ?? 1;
        const volScale = callScale * trim;
        const scaleNode = (volScale !== 1) ? this.ctx.createGain() : null;
        if (scaleNode) scaleNode.gain.value = volScale;
        const dest = this._sfxMaster || this.ctx.destination;

        osc.connect(gain);
        if (scaleNode) { gain.connect(scaleNode); scaleNode.connect(dest); }
        else { gain.connect(dest); }

        switch (type) {
            case 'attack': 
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(600, t);
                osc.frequency.exponentialRampToValueAtTime(100, t + 0.15);
                gain.gain.setValueAtTime(0.2, t);
                gain.gain.linearRampToValueAtTime(0, t + 0.15);
                osc.start(t);
                osc.stop(t + 0.15);
                break;
            case 'hit': 
                this.createNoise(0.1, 0.3);
                break;
            case 'meteor': 
                osc.type = 'sine';
                osc.frequency.setValueAtTime(800, t);
                osc.frequency.exponentialRampToValueAtTime(100, t + 0.5);
                gain.gain.setValueAtTime(0.1, t);
                gain.gain.linearRampToValueAtTime(0, t + 0.5);
                osc.start(t);
                osc.stop(t + 0.5);
                
                setTimeout(() => {
                    if (!this.sfxEnabled) return;
                    const osc2 = this.ctx.createOscillator();
                    const g2 = this.ctx.createGain();
                    osc2.connect(g2);
                    g2.connect(this._sfxMaster || this.ctx.destination);

                    osc2.type = 'sawtooth';
                    osc2.frequency.setValueAtTime(100, t + 0.5);
                    osc2.frequency.exponentialRampToValueAtTime(10, t + 1.5);
                    g2.gain.setValueAtTime(1.0, t + 0.5);
                    g2.gain.exponentialRampToValueAtTime(0.01, t + 1.5);
                    osc2.start(t + 0.5);
                    osc2.stop(t + 1.5);
                    
                    this.createNoise(1.0, 0.8); 
                }, 400);
                break;
            case 'earthquake':
                const osc3 = this.ctx.createOscillator();
                const g3 = this.ctx.createGain();
                osc3.connect(g3);
                g3.connect(this._sfxMaster || this.ctx.destination);
                osc3.type = 'square';
                osc3.frequency.setValueAtTime(50, t);
                osc3.frequency.linearRampToValueAtTime(20, t + 2.0);
                g3.gain.setValueAtTime(0.3, t);
                g3.gain.linearRampToValueAtTime(0, t + 2.0);
                osc3.start(t);
                osc3.stop(t + 2.0);
                this.createNoise(2.0, 0.5);
                break;
            case 'heartbeat':
                this.playTone(100, 0.1, 'sine', 0.5);
                setTimeout(() => { if(this.sfxEnabled) this.playTone(80, 0.1, 'sine', 0.4) }, 150);
                break;
            case 'snap':
                this.createNoise(0.05, 0.8);
                break;
            case 'beam': 
                osc.type = 'square';
                osc.frequency.setValueAtTime(800, t);
                osc.frequency.linearRampToValueAtTime(400, t + 0.3);
                gain.gain.setValueAtTime(0.1, t);
                gain.gain.linearRampToValueAtTime(0, t + 0.3);
                osc.start(t);
                osc.stop(t + 0.3);
                break;
            case 'defend':
                osc.type = 'sine';
                osc.frequency.setValueAtTime(200, t);
                osc.frequency.linearRampToValueAtTime(600, t + 0.3);
                gain.gain.setValueAtTime(0.2, t);
                gain.gain.linearRampToValueAtTime(0, t + 0.3);
                osc.start(t);
                osc.stop(t + 0.3);
                break;
            case 'mana':
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(440, t);
                osc.frequency.setValueAtTime(880, t + 0.1);
                gain.gain.setValueAtTime(0.1, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 0.4);
                osc.start(t);
                osc.stop(t + 0.4);
                break;
            case 'buy':
                osc.type = 'square';
                osc.frequency.setValueAtTime(1200, t);
                osc.frequency.setValueAtTime(1600, t + 0.05);
                gain.gain.setValueAtTime(0.1, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 0.2);
                osc.start(t);
                osc.stop(t + 0.2);
                break;
            case 'upgrade':
                osc.type = 'sine';
                osc.frequency.setValueAtTime(100, t);
                osc.frequency.linearRampToValueAtTime(300, t + 1.0);
                gain.gain.setValueAtTime(0.3, t);
                gain.gain.linearRampToValueAtTime(0, t + 1.0);
                osc.start(t);
                osc.stop(t + 1.0);
                break;
            case 'click':
                osc.type = 'sine';
                osc.frequency.setValueAtTime(800, t);
                gain.gain.setValueAtTime(0.05, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 0.05);
                osc.start(t);
                osc.stop(t + 0.05);
                break;
            case 'explosion':
                this.createNoise(0.5, 0.8);
                break;
            case 'digital_sever': 
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(800, t);
                osc.frequency.exponentialRampToValueAtTime(100, t + 0.1);
                gain.gain.setValueAtTime(0.15, t);
                gain.gain.linearRampToValueAtTime(0, t + 0.1);
                osc.start(t);
                osc.stop(t + 0.1);
                break;
            case 'hex_barrier': 
                osc.type = 'sine';
                osc.frequency.setValueAtTime(200, t);
                osc.frequency.linearRampToValueAtTime(600, t + 0.4);
                gain.gain.setValueAtTime(0.2, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 0.4);
                osc.start(t);
                osc.stop(t + 0.4);
                break;
            case 'overclock': 
                osc.type = 'square';
                osc.frequency.setValueAtTime(220, t);
                osc.frequency.linearRampToValueAtTime(880, t + 0.3);
                gain.gain.setValueAtTime(0.05, t);
                gain.gain.linearRampToValueAtTime(0, t + 0.3);
                osc.start(t);
                osc.stop(t + 0.3);
                break;
            case 'print': 
                this.createNoise(0.3, 0.2);
                break;
            case 'orbital_strike': 
                osc.type = 'sine';
                osc.frequency.setValueAtTime(1200, t);
                osc.frequency.exponentialRampToValueAtTime(100, t + 0.4);
                gain.gain.setValueAtTime(0.1, t);
                gain.gain.linearRampToValueAtTime(0, t + 0.4);
                osc.start(t);
                osc.stop(t + 0.4);
                setTimeout(() => { if(this.sfxEnabled) this.createNoise(0.8, 0.8) }, 400); 
                break;
            case 'grid_fracture': 
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(60, t);
                osc.frequency.linearRampToValueAtTime(20, t + 1.5);
                gain.gain.setValueAtTime(0.5, t);
                gain.gain.linearRampToValueAtTime(0, t + 1.5);
                osc.start(t);
                osc.stop(t + 1.5);
                break;
            case 'chains': 
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(1000, t);
                osc.frequency.exponentialRampToValueAtTime(100, t + 0.2);
                gain.gain.setValueAtTime(0.1, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 0.2);
                osc.start(t);
                osc.stop(t + 0.2);
                setTimeout(() => { if(this.sfxEnabled) this.createNoise(0.1, 0.2) }, 100);
                break;
            case 'ticking': 
                osc.type = 'square';
                osc.frequency.setValueAtTime(800, t);
                gain.gain.setValueAtTime(0.05, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 0.05);
                osc.start(t);
                osc.stop(t + 0.05);
                break;
            case 'zap': 
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(500, t);
                osc.frequency.linearRampToValueAtTime(1500, t + 0.1);
                gain.gain.setValueAtTime(0.1, t);
                gain.gain.linearRampToValueAtTime(0, t + 0.1);
                osc.start(t);
                osc.stop(t + 0.1);
                break;
            case 'siren': 
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(400, t);
                osc.frequency.linearRampToValueAtTime(600, t + 0.3);
                gain.gain.setValueAtTime(0.1, t);
                gain.gain.linearRampToValueAtTime(0, t + 0.3);
                osc.start(t);
                osc.stop(t + 0.3);
                break;
            case 'glitch_attack': 
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(150, t);
                osc.frequency.linearRampToValueAtTime(50, t + 0.2);
                gain.gain.setValueAtTime(0.2, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 0.2);
                osc.start(t);
                osc.stop(t + 0.2);
                this.createNoise(0.2, 0.4); 
                break;
            case 'dart':
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(800, t);
                osc.frequency.exponentialRampToValueAtTime(200, t + 0.15);
                gain.gain.setValueAtTime(0.1, t);
                gain.gain.linearRampToValueAtTime(0, t + 0.15);
                osc.start(t);
                osc.stop(t + 0.15);
                break;
            case 'laser':
                osc.type = 'square';
                osc.frequency.setValueAtTime(1500, t);
                osc.frequency.exponentialRampToValueAtTime(500, t + 0.1);
                gain.gain.setValueAtTime(0.05, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 0.1);
                osc.start(t);
                osc.stop(t + 0.1);
                break;
            // ── Class signature SFX. Each is a short, distinctive timbre
            // tied to the class's primary loop so the player builds an
            // audio fingerprint of "this is my class doing its thing."
            case 'tactician_pip':
                // Rising cyan beep — short, crystalline. Fires per pip-fill.
                osc.type = 'sine';
                osc.frequency.setValueAtTime(620, t);
                osc.frequency.linearRampToValueAtTime(1100, t + 0.07);
                gain.gain.setValueAtTime(0.08, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 0.08);
                osc.start(t);
                osc.stop(t + 0.08);
                break;
            case 'annihilator_vent':
                // Heavy whoosh + low rumble. Vent the reactor.
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(140, t);
                osc.frequency.exponentialRampToValueAtTime(40, t + 0.45);
                gain.gain.setValueAtTime(0.18, t);
                gain.gain.linearRampToValueAtTime(0, t + 0.45);
                osc.start(t);
                osc.stop(t + 0.45);
                this.createNoise(0.35, 0.45);
                break;
            case 'bloodstalker_drain':
                // Wet thud — sawtooth slide + brief noise burst.
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(220, t);
                osc.frequency.exponentialRampToValueAtTime(60, t + 0.18);
                gain.gain.setValueAtTime(0.16, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 0.18);
                osc.start(t);
                osc.stop(t + 0.18);
                this.createNoise(0.12, 0.25);
                break;
            case 'sentinel_clank':
                // Metal plate slam — short square + harmonic ring.
                osc.type = 'square';
                osc.frequency.setValueAtTime(280, t);
                osc.frequency.linearRampToValueAtTime(180, t + 0.12);
                gain.gain.setValueAtTime(0.18, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 0.16);
                osc.start(t);
                osc.stop(t + 0.16);
                // Overtone — two-tone ring drives the metallic feel.
                this.playTone(900, 0.18, 'triangle', 0.06);
                break;
            case 'arcanist_chime':
                // Bell-like overtones — root + perfect fifth.
                osc.type = 'sine';
                osc.frequency.setValueAtTime(880, t);
                gain.gain.setValueAtTime(0.10, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 0.45);
                osc.start(t);
                osc.stop(t + 0.45);
                this.playTone(1320, 0.45, 'sine', 0.06);
                this.playTone(1760, 0.30, 'triangle', 0.04);
                break;
            case 'summoner_bloom':
                // Soft chime + airy ramp — a plot opening up.
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(540, t);
                osc.frequency.linearRampToValueAtTime(820, t + 0.30);
                gain.gain.setValueAtTime(0.08, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 0.30);
                osc.start(t);
                osc.stop(t + 0.30);
                this.playTone(1080, 0.32, 'sine', 0.05);
                break;
        }
    },

    playTone(freq, dur, type, vol) {
        if (!this.ctx || !this._sfxMayPlay()) return;
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(vol, t);
        gain.gain.exponentialRampToValueAtTime(0.01, t + dur);
        osc.connect(gain);
        gain.connect(this._sfxMaster || this.ctx.destination);
        osc.start(t);
        osc.stop(t + dur);
    },

    createNoise(duration, volume) {
        if (!this.ctx || !this._sfxMayPlay()) return;
        if (this._waitForAudio(() => this.createNoise(duration, volume))) return;
        const t = this.ctx.currentTime;
        const bSize = this.ctx.sampleRate * duration;
        const buffer = this.ctx.createBuffer(1, bSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bSize; i++) data[i] = Math.random() * 2 - 1;

        const noise = this.ctx.createBufferSource();
        noise.buffer = buffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1000, t);
        filter.frequency.exponentialRampToValueAtTime(100, t + duration);

        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(volume, t);
        nGain.gain.exponentialRampToValueAtTime(0.01, t + duration);

        noise.connect(filter);
        filter.connect(nGain);
        nGain.connect(this._sfxMaster || this.ctx.destination);
        noise.start(t);
    }
};

export { AudioMgr };
