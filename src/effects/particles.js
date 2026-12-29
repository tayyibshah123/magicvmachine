import { deferImpact } from './impact.js';
import { Palette } from '../services/palette.js';

// Particle system with object pool + adaptive quality.
// Pool eliminates per-frame allocations (and the GC pauses they cause on
// mid-tier Android). Quality factor (set externally via ParticleSys.quality)
// trims spawn counts on low-end devices.
//
// Visual quality upgrade:
//  • Particles render as a pre-baked radial-gradient sprite (soft edges,
//    real anti-aliased falloff) instead of a flat arc fill.
//  • Glow-tagged particles use `lighter` composite mode so light stacks
//    additively (like real luminance).
//  • Per-particle drag, gravity, rotation, and spin for natural motion.

// Pool size set by Game.init() via ParticleSys.maxParticles based on Perf tier.
const POOL_SIZE = 384;

// One-time pre-baked radial-gradient sprite. White + alpha falloff — the
// runtime multiplies by `color` via globalCompositeOperation = 'source-in'.
let _softSprite = null;
const SOFT_SPRITE_RES = 64;
const PRESENTATION_CUES = {
    'impact-glint': new URL('./presentation/impact-glint.png', import.meta.url).href,
    'weak-point-flare': new URL('./presentation/weak-point-flare.png', import.meta.url).href,
    'alert-ring': new URL('./presentation/alert-ring.png', import.meta.url).href,
};
const cueImages = new Map();

function cueImage(cue) {
    if (!cueImages.has(cue) && PRESENTATION_CUES[cue] && typeof Image === 'function') {
        const image = new Image();
        image.src = PRESENTATION_CUES[cue];
        cueImages.set(cue, image);
    }
    return cueImages.get(cue);
}

function _buildSoftSprite() {
    const c = (typeof OffscreenCanvas === 'function')
        ? new OffscreenCanvas(SOFT_SPRITE_RES, SOFT_SPRITE_RES)
        : Object.assign(document.createElement('canvas'), { width: SOFT_SPRITE_RES, height: SOFT_SPRITE_RES });
    const sctx = c.getContext('2d');
    const cx = SOFT_SPRITE_RES / 2, cy = SOFT_SPRITE_RES / 2;
    const g = sctx.createRadialGradient(cx, cy, 0, cx, cy, cx);
    g.addColorStop(0,   'rgba(255,255,255,1)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.85,'rgba(255,255,255,0.12)');
    g.addColorStop(1,   'rgba(255,255,255,0)');
    sctx.fillStyle = g;
    sctx.fillRect(0, 0, SOFT_SPRITE_RES, SOFT_SPRITE_RES);
    return c;
}

function _newParticle(idx) {
    return {
        _idx: idx,       // pool index — enables O(1) release
        active: false,
        x: 0, y: 0, vx: 0, vy: 0,
        life: 0, maxLife: 0,
        size: 0, color: '#fff',
        alpha: 0, text: null,
        fontSize: 48,
        // Visual-quality additions
        rotation: 0,
        spin: 0,
        drag: 0.985,
        gravity: 0,
        glow: false      // additive blending when true
    };
}

const ParticleSys = {
    pool: Array.from({ length: POOL_SIZE }, (_, i) => _newParticle(i)),
    // Stack of free pool indices. O(1) acquire = pop; O(1) release = push.
    // Replaces a linear scan that was showing up on burst spawns (shockwaves,
    // class bursts) as 380+ iterations per call on mid-tier mobile.
    _freeList: (function() {
        const a = new Array(POOL_SIZE);
        for (let i = 0; i < POOL_SIZE; i++) a[i] = POOL_SIZE - 1 - i;
        return a;
    })(),
    activeCount: 0,
    quality: 1.0, // 0.4 = low, 0.7 = medium, 1.0 = high; trims spawn counts
    maxParticles: POOL_SIZE,

    // Cached --text-scale-multiplier so createDamageText doesn't force
    // a getComputedStyle reflow per damage hit. Refreshed via
    // refreshTextScaleCache() when the setting slider fires.
    _textScaleCache: undefined,
    _refreshTextScaleCache() {
        let scale = 1;
        try {
            if (typeof document !== 'undefined' && document.documentElement) {
                const raw = getComputedStyle(document.documentElement).getPropertyValue('--text-scale-multiplier');
                const parsed = parseFloat(raw);
                if (!isNaN(parsed) && parsed > 0) scale = Math.max(0.5, Math.min(2.5, parsed));
            }
        } catch (_) { /* canvas-only env — leave scale at 1 */ }
        this._textScaleCache = scale;
    },

    // Flush the per-color tint cache. Called when Palette.setMode flips
    // so stale adapted-color canvases don't linger in memory forever.
    clearTintCache() {
        this._tintCache = {};
    },

    preloadPresentationCues() {
        Object.keys(PRESENTATION_CUES).forEach(cueImage);
    },

    createPresentationCue(cue, x, y, size, reducedMotion) {
        if (deferImpact(() => this.createPresentationCue(...arguments))) return;
        const image = cueImage(cue);
        if (!image?.complete || !image.naturalWidth || this.activeCount >= this.maxParticles) return false;
        const particle = this._acquire();
        particle.cue = image;
        particle.x = x;
        particle.y = y;
        particle.size = size;
        particle.life = particle.maxLife = reducedMotion ? 0.38 : 0.62;
        particle.alpha = 0.9;
        particle.cueStatic = reducedMotion || this.quality < 0.5;
        particle.vx = particle.vy = particle.gravity = particle.spin = 0;
        return true;
    },

    // Backwards-compat: code that iterates `particles` still works (returns active subset).
    // Also supports `ParticleSys.particles = []` (legacy "clear everything") by
    // releasing all pool slots — avoids "property has only a getter" errors.
    get particles() {
        return this.pool.filter(p => p.active);
    },
    set particles(_) {
        // Legacy reset — any assignment to .particles is treated as "clear all"
        this.clear();
    },

    // Release every pool slot — called on combat start / restart
    clear() {
        this._boxCount = 0;
        this._recentFloatingTexts.length = 0;
        this._textTime = 0;
        const fl = this._freeList;
        fl.length = 0;
        for (let i = this.pool.length - 1; i >= 0; i--) {
            this.pool[i].active = false;
            this.pool[i].text = null;
            this.pool[i].cue = null;
            fl.push(i);
        }
        this.activeCount = 0;
    },

    _acquire() {
        const fl = this._freeList;
        if (fl.length > 0) {
            const idx = fl.pop();
            const p = this.pool[idx];
            p.active = true;
            p.text = null;
            p.cue = null;
            this.activeCount++;
            return p;
        }
        // Pool exhausted — round-robin evict instead of linear-scanning
        // for the oldest. Audit 2026-05: under boss-dissolve cascades the
        // O(n) scan was costing ~0.3-0.6ms per spawn for ~200ms while at
        // capacity. Round-robin is O(1) and produces visually identical
        // results (the evicted particle is "old enough" since we cycle
        // through every slot). 15 call sites assume _acquire returns a
        // usable particle, so we never return null — just reuse a slot.
        if (this._evictIdx == null) this._evictIdx = 0;
        this._evictIdx = (this._evictIdx + 1) % this.pool.length;
        const p = this.pool[this._evictIdx];
        p.text = null;
        p.cue = null;
        return p;
    },

    _release(p) {
        if (p.active) {
            p.active = false;
            this.activeCount--;
            this._freeList.push(p._idx);
        }
    },

    update(dt) {
        // The status queue shares presentation time. Pausing or changing
        // encounters cannot release a burst of old messages into a new turn.
        if (this._recentFloatingTexts.length) {
            this._textTime += dt * 1000;
            for (let i = this._recentFloatingTexts.length - 1; i >= 0; i--) {
                const item = this._recentFloatingTexts[i];
                if (!item.shown && item.time <= this._textTime) {
                    this._spawnFloatingText(item.x, item.y, item.text, item.color, item.opts);
                    item.shown = true;
                }
                if (this._textTime - item.time >= this._FT_WINDOW) this._recentFloatingTexts.splice(i, 1);
            }
        }
        // Delayed labels above can wake an otherwise empty pool.
        if (!this.activeCount || dt <= 0) return;
        const ticks = dt * 60;
        for (let i = 0; i < this.pool.length; i++) {
            const p = this.pool[i];
            if (!p.active) continue;
            p.life -= dt;
            // Integrate the authored 60 Hz sequence (gravity, drag, move)
            // over fractional ticks. A 30 Hz frame covers two full steps.
            if (p.drag === 1) {
                p.x += p.vx * ticks;
                p.y += p.vy * ticks + p.gravity * ticks * (ticks + 1) / 2;
                p.vy += p.gravity * ticks;
            } else {
                const retained = Math.pow(p.drag, ticks);
                const travel = p.drag * (1 - retained) / (1 - p.drag);
                p.x += p.vx * travel;
                p.y += p.vy * travel + p.gravity * p.drag * (ticks - travel) / (1 - p.drag);
                p.vx *= retained;
                p.vy = p.vy * retained + p.gravity * travel;
            }
            if (p.spin) p.rotation += p.spin * dt;
            // Cubic ease-out on alpha so particles linger visually then fade fast
            const t = Math.max(0, p.life / p.maxLife);
            p.alpha = t * t * (3 - 2 * t);
            if (p.life <= 0) this._release(p);
        }
    },

    // Reuse collision boxes for the HP ribbons and visible labels. In a burst
    // a delayed tag can catch another tag, even if they started far apart.
    _boxes: [],
    _boxCount: 0,
    reserveLabelSpace(x, y, halfWidth, halfHeight) {
        const i = this._boxCount++;
        const box = this._boxes[i] || (this._boxes[i] = {});
        box.x = x;
        box.y = y;
        box.w = halfWidth;
        box.h = halfHeight;
    },
    _placeLabel(p, x, fs) {
        const w = p.textWidth / 2 + 8, h = fs * 0.55 + 5;
        let y = Math.max(h, p.y);
        // Keep labels below the ribbon they are travelling towards. Advance
        // past every occupied row, including one met after an earlier shift.
        for (let i = 0; i < this._boxCount; i++) {
            const b = this._boxes[i];
            if (Math.abs(b.x - x) < b.w + w && Math.abs(b.y - y) < b.h + h) {
                y = b.y + b.h + h + 1;
                i = -1;
            }
        }
        p.y = y;
        this.reserveLabelSpace(x, y, w, h);
        return y;
    },

    draw(ctx) {
        if (!this.activeCount) {
            this._boxCount = 0;
            return;
        }
        if (!_softSprite) _softSprite = _buildSoftSprite();

        ctx.save();
        // Two-pass render: glow particles first in additive mode (light stacks),
        // then the rest in normal compositing on top. Text particles always last
        // so they stay legible.
        let lastColor = null;

        // Pass 1 — additive glow particles (skipped when quality < 0.5 for FPS)
        if (this.quality >= 0.5) {
            ctx.globalCompositeOperation = 'lighter';
            for (let i = 0; i < this.pool.length; i++) {
                const p = this.pool[i];
                if (!p.active || p.text || p.cue || !p.glow) continue;
                ctx.globalAlpha = p.alpha;
                // Adapt at draw time so CB mode changes mid-combat are
                // respected without having to re-spawn particles.
                const c = Palette.adapt(p.color);
                if (c !== lastColor) {
                    ctx.fillStyle = c;
                    lastColor = c;
                }
                this._drawSoftDot(ctx, p, c);
            }
        }

        // Pass 2 — normal particles (solid dots, sharp pixels — used for
        // ground debris, small rain, etc.)
        ctx.globalCompositeOperation = 'source-over';
        lastColor = null;
        for (let i = 0; i < this.pool.length; i++) {
            const p = this.pool[i];
            if (!p.active || p.text || p.cue || p.glow) continue;
            ctx.globalAlpha = p.alpha;
            const c = Palette.adapt(p.color);
            if (c !== lastColor) {
                ctx.fillStyle = c;
                lastColor = c;
            }
            // Still use the soft sprite — even non-glow particles look better
            // with anti-aliased falloff than a hard arc.
            this._drawSoftDot(ctx, p, c);
        }

        for (const p of this.pool) {
            if (!p.active || !p.cue) continue;
            const progress = 1 - p.life / p.maxLife;
            const size = p.size * (p.cueStatic ? 1 : 0.8 + progress * 0.55);
            ctx.globalAlpha = p.alpha;
            ctx.drawImage(p.cue, p.x - size / 2, p.y - size / 2, size, size);
        }

        // Pass 3 — text particles. Shared state (textAlign, strokeStyle,
        // lineJoin) is set once outside the loop. shadowBlur reset is deferred
        // to a single ctx.restore() after the loop, so we don't churn shadow
        // state when there are no text particles at all.
        ctx.globalCompositeOperation = 'source-over';
        let wroteTextState = false;
        let lastFont = null;
        let lastLineWidth = -1;
        const useShadow = this.quality >= 0.5;
        // Font-string cache: `900 ${fs}px 'Orbitron'` was being allocated
        // per text particle per frame. With 5-10 floaters active, that's
        // 300+ string allocations/sec on top of the GC pressure from
        // damage burst combat. The fontSize space is small (mostly
        // 36/40/48/56/64), so a cache hits ~100% after warmup.
        const fontCache = ParticleSys._fontCache || (ParticleSys._fontCache = {});
        for (let i = 0; i < this.pool.length; i++) {
            const p = this.pool[i];
            if (!p.active || !p.text) continue;
            if (!wroteTextState) {
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.strokeStyle = '#000000';
                ctx.lineJoin = 'round';
                wroteTextState = true;
            }
            ctx.globalAlpha = p.alpha;
            const fs = p.fontSize || 48;
            const font = fontCache[fs] || (fontCache[fs] = `900 ${fs}px 'Orbitron'`);
            if (font !== lastFont) { ctx.font = font; lastFont = font; }
            const lw = Math.max(4, fs / 6);
            if (lw !== lastLineWidth) { ctx.lineWidth = lw; lastLineWidth = lw; }
            if (!p.textWidth) p.textWidth = Math.min(1032, ctx.measureText(p.text).width);
            const inset = p.textWidth / 2 + 16;
            const textX = Math.max(inset, Math.min(1080 - inset, p.x));
            const textY = this._placeLabel(p, textX, fs);
            ctx.strokeText(p.text, textX, textY, 1032);
            const adapted = Palette.adapt(p.color);
            ctx.fillStyle = adapted;
            if (useShadow) {
                ctx.shadowColor = adapted;
                ctx.shadowBlur = fs >= 56 ? 18 : fs >= 40 ? 12 : 8;
            }
            ctx.fillText(p.text, textX, textY, 1032);
        }
        this._boxCount = 0;
        ctx.restore();
    },

    // Soft-edge dot via the pre-baked sprite, tinted to the (possibly
    // CB-adapted) color. Callers may pass the adapted color as the 3rd arg
    // so we don't redo the Palette.adapt lookup per-particle in draw().
    _drawSoftDot(ctx, p, adaptedColor) {
        const tint = this._getTintedSprite(adaptedColor || Palette.adapt(p.color));
        const s = p.size * 4; // sprite is the "soft halo"; size ≈ dot radius
        if (p.rotation) {
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rotation);
            ctx.drawImage(tint, -s / 2, -s / 2, s, s);
            ctx.restore();
        } else {
            ctx.drawImage(tint, p.x - s / 2, p.y - s / 2, s, s);
        }
    },

    _tintCache: {},
    _getTintedSprite(color) {
        if (this._tintCache[color]) return this._tintCache[color];
        if (!_softSprite) _softSprite = _buildSoftSprite();
        const c = document.createElement('canvas');
        c.width = SOFT_SPRITE_RES; c.height = SOFT_SPRITE_RES;
        const cc = c.getContext('2d');
        cc.drawImage(_softSprite, 0, 0);
        cc.globalCompositeOperation = 'source-in';
        cc.fillStyle = color;
        cc.fillRect(0, 0, SOFT_SPRITE_RES, SOFT_SPRITE_RES);
        this._tintCache[color] = c;
        return c;
    },

    createExplosion(x, y, count, color) {
        if (deferImpact(() => this.createExplosion(...arguments))) return;
        // Quality scales spawn count down on low-end devices
        const c = Math.max(2, Math.round(count * this.quality));
        for (let i = 0; i < c; i++) {
            const p = this._acquire();
            p.x = x; p.y = y;
            p.glow = true;
            p.drag = 0.93 + Math.random() * 0.04;
            p.gravity = 0.08;
            p.rotation = Math.random() * Math.PI * 2;
            p.spin = (Math.random() - 0.5) * 8;
            p.vx = (Math.random() - 0.5) * 12;
            p.vy = (Math.random() - 0.5) * 12;
            p.life = 0.6; p.maxLife = 0.6;
            p.size = Math.random() * 5 + 2;
            p.color = color; p.alpha = 1;
        }
    },

    // Nearby recent floating texts get staggered by a longer gap so a burst
    // of simultaneous status labels (OVERFLOW, BLOOD TIER UP, COMBO, …)
    // cascades one at a time instead of piling into an unreadable stack.
    // Only labels landing in the same region (~220 px) and within a short
    // window (~2000 ms) are delayed — labels on opposite sides of the screen
    // still fire instantly. Damage numbers pass `immediate: true` since
    // they must sync with the impact beat; the stagger is for status text.
    // Queued texts also receive a small vertical offset per stack-index so
    // they don't visually overlap while the earlier one is still floating up.
    _recentFloatingTexts: [],
    _textTime: 0,
    _FT_NEAR: 220,
    _FT_STAGGER: 420,     // ms gap between successive nearby texts
    _FT_WINDOW: 2000,     // ms before a recent entry is pruned
    _FT_Y_STEP: 36,       // px downward offset per stack index
    createFloatingText(x, y, text, color, opts) {
        if (deferImpact(() => this.createFloatingText(...arguments))) return;
        if (opts && opts.immediate) {
            this._spawnFloatingText(x, y, text, color, opts);
            return;
        }
        const now = this._textTime;
        const fresh = this._recentFloatingTexts;
        // Estimate the footprint before rendering. Two long status labels
        // can overlap even when their anchors are on different units.
        const half = Math.min(516, String(text).length * (opts?.fontSize || 48) * 0.43);
        x = Math.max(half + 16, Math.min(1064 - half, x));
        let latest = -Infinity;
        let stackIndex = 0;
        for (let i = 0; i < fresh.length; i++) {
            const r = fresh[i];
            if (Math.abs(r.x - x) < Math.max(this._FT_NEAR, half + r.half)
                && Math.abs(r.originY - y) < this._FT_NEAR) {
                if (r.text === text && r.originY === y && r.x === x && r.time >= now) return;
                stackIndex++;
                if (r.time > latest) latest = r.time;
            }
        }
        const time = Math.max(now, latest + this._FT_STAGGER);
        const stackY = y + Math.min(stackIndex, 3) * this._FT_Y_STEP;
        fresh.push({ x, y: stackY, originY: y, time, half, text, color, opts, shown: time === now });
        if (time === now) this._spawnFloatingText(x, stackY, text, color, opts);
    },
    _spawnFloatingText(x, y, text, color, opts) {
        const p = this._acquire();
        p.x = x; p.y = y;
        p.vx = 0; p.vy = (opts && opts.vy != null) ? opts.vy : -1.5;
        p.life = (opts && opts.life) || 1.5;
        p.maxLife = p.life;
        p.size = 0;
        p.color = color;
        p.text = text;
        p.textWidth = 0;
        p.drag = 1;
        p.gravity = 0;
        p.alpha = 1;
        p.fontSize = (opts && opts.fontSize) || 48;
    },

    // Tiered damage text. Picks font size by damage magnitude and color by
    // source attribution. `sourceKind` is one of 'player' | 'minion' | 'enemy'
    // (undefined falls back to the legacy tier palette).
    damageTier(amount) {
        return amount < 10 ? 'chip' : amount < 30 ? 'solid' : amount < 100 ? 'heavy' : 'catastrophic';
    },

    // Returns the tier key so callers can pair it with shake/haptic/sound.
    createDamageText(x, y, amount, isPlayerTarget, sourceKind, isCrit) {
        const tier = this.damageTier(amount);
        let color = '#ff3333';
        let fontSize = 48;
        let vy = -1.5;
        if (amount <= 0) return 'zero';
        if (tier === 'chip') { color = '#e6e6e6'; fontSize = 30; }
        else if (tier === 'solid') { color = '#ff3333'; fontSize = 44; }
        else if (tier === 'heavy') { color = '#ff1100'; fontSize = 64; vy = -2.0; }
        else { color = '#ffdd33'; fontSize = 84; vy = -2.4; }
        if (isPlayerTarget && tier === 'solid') color = '#ff5566';
        // v1.9.38 — crit text gets a noticeable size + speed bump on top
        // of the tier scaling, plus the gold colour, so a crit on a chip
        // hit still reads as a crit. Catastrophic tier already golds out
        // by amount alone; the crit flag layers in for sub-100-dmg
        // crits where the tier check wouldn't otherwise lift them.
        if (isCrit && tier !== 'catastrophic') {
            color = '#ffdd33';
            fontSize = Math.round(fontSize * 1.5);
            vy *= 1.3;
        }

        // Source attribution — legibility in 3-enemy combat. Catastrophic
        // keeps its gold flash because that's a readable "big moment"
        // regardless of source.
        if (!isCrit && sourceKind && tier !== 'catastrophic') {
            if (sourceKind === 'player') color = '#ffffff';        // your hits: neutral white
            else if (sourceKind === 'minion') color = '#6fe8ff';    // ally hits: cyan
            else if (sourceKind === 'enemy') color = tier === 'chip' ? '#ff7777' : '#ff3333';
        }
        // Respect the Accessibility text-scale slider so players with
        // larger-text preference also get larger damage numbers. The
        // multiplier is cached on ParticleSys (refreshed by the setting
        // hook) so burst combat doesn't force a getComputedStyle reflow
        // per hit — that was showing up as 15–50ms hitches on 3-hit multis
        // and Blade Storm AoEs.
        let scale = this._textScaleCache;
        if (scale === undefined) {
            this._refreshTextScaleCache();
            scale = this._textScaleCache;
        }
        // Per-setting damage-text size override (small / medium / large) —
        // lets players tune damage floaters independently of the global UI
        // text scale (e.g. big UI + small damage numbers for cleaner feel).
        if (typeof window !== 'undefined' && window.Game) {
            const size = window.Game.damageNumberSize;
            if (size === 'small')      scale *= 0.72;
            else if (size === 'large') scale *= 1.3;
        }
        fontSize = Math.round(fontSize * scale);
        // Damage numbers must land on the same frame as the hit VFX —
        // bypass the status-text stagger queue so they stay tied to impact.
        this.createFloatingText(x, y - 60, (isCrit ? "CRIT -" : "-") + amount, color, { fontSize, vy, life: 1.6, immediate: true });
        return tier;
    },

    createShockwave(x, y, color, count = 40) {
        if (deferImpact(() => this.createShockwave(...arguments))) return;
        const c = Math.max(8, Math.round(count * this.quality));
        for (let i = 0; i < c; i++) {
            const angle = (Math.PI * 2 / c) * i;
            const speed = 9 + Math.random() * 3;
            const p = this._acquire();
            p.x = x; p.y = y;
            p.vx = Math.cos(angle) * speed;
            p.vy = Math.sin(angle) * speed;
            p.life = 0.8; p.maxLife = 0.8;
            p.size = 3 + Math.random() * 2;
            p.color = color; p.alpha = 1;
            p.glow = true;
            p.drag = 0.92;
            p.gravity = 0;
            p.rotation = angle;
            p.spin = 0;
        }
    },

    createTrail(x, y, color, ttl = 0.35) {
        // Suppressed during isolated preview renders (character-select detail
        // overlay) — drawEntity emits ambient trails using world coordinates,
        // which would otherwise pollute the main combat pool.
        if (this.suppress) return;
        // Trails are skipped under heavy load
        if (this.quality < 0.5 && this.activeCount > POOL_SIZE * 0.7) return;
        const p = this._acquire();
        p.x = x + (Math.random() - 0.5) * 6;
        p.y = y + (Math.random() - 0.5) * 6;
        p.vx = (Math.random() - 0.5) * 0.4;
        p.vy = -0.2 + Math.random() * -0.4;
        p.life = ttl; p.maxLife = ttl;
        p.size = 2 + Math.random() * 2;
        p.color = color; p.alpha = 1;
        p.glow = true;
        p.drag = 0.95;
        p.gravity = 0;
        p.rotation = 0;
        p.spin = 0;
    },

    // Tapered-line SPARK burst — for sword-hit feel. Uses a separate effect
    // type so callers can opt in. Particles streak linearly then fade.
    createSparks(x, y, color, count = 8) {
        if (deferImpact(() => this.createSparks(...arguments))) return;
        const c = Math.max(3, Math.round(count * this.quality));
        for (let i = 0; i < c; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 6 + Math.random() * 6;
            const p = this._acquire();
            p.x = x; p.y = y;
            p.vx = Math.cos(angle) * speed;
            p.vy = Math.sin(angle) * speed;
            p.life = 0.35 + Math.random() * 0.2;
            p.maxLife = p.life;
            p.size = 1.5 + Math.random() * 1.2;
            p.color = color;
            p.alpha = 1;
            p.glow = true;
            p.drag = 0.87;
            p.gravity = 0.12;
            p.rotation = angle;
            p.spin = 0;
        }
    },

    // ─── CLASS-SPECIFIC DICE VFX ─── Each has a distinct visual signature.

    // Tactician: geometric cyan shards radiating in a precise ring
    createTacticianBurst(x, y) {
        if (deferImpact(() => this.createTacticianBurst(x, y))) return;
        const c = Math.max(4, Math.round(12 * this.quality));
        for (let i = 0; i < c; i++) {
            const angle = (Math.PI * 2 / c) * i;
            const p = this._acquire();
            p.x = x; p.y = y;
            p.vx = Math.cos(angle) * 7;
            p.vy = Math.sin(angle) * 7;
            p.life = 0.5; p.maxLife = 0.5;
            p.size = 3; p.color = '#00f3ff'; p.alpha = 1;
            p.glow = true; p.drag = 0.90; p.gravity = 0;
            p.rotation = angle; p.spin = 0;
        }
        // Central data-pulse ring
        for (let i = 0; i < 3; i++) {
            const p = this._acquire();
            p.x = x; p.y = y;
            p.vx = 0; p.vy = 0;
            p.life = 0.35 + i * 0.12; p.maxLife = p.life;
            p.size = 8 + i * 5; p.color = '#00d4e6'; p.alpha = 0.7;
            p.glow = true; p.drag = 1; p.gravity = 0;
            p.rotation = 0; p.spin = 2;
        }
    },

    // Arcanist: purple arcane spirals with sparkle trail
    createArcanistBurst(x, y) {
        if (deferImpact(() => this.createArcanistBurst(x, y))) return;
        const c = Math.max(6, Math.round(16 * this.quality));
        for (let i = 0; i < c; i++) {
            const angle = (Math.PI * 2 / c) * i + Math.sin(i * 0.8) * 0.4;
            const speed = 5 + Math.random() * 4;
            const p = this._acquire();
            p.x = x + Math.cos(angle) * 8; p.y = y + Math.sin(angle) * 8;
            p.vx = Math.cos(angle + 0.6) * speed;
            p.vy = Math.sin(angle + 0.6) * speed;
            p.life = 0.7; p.maxLife = 0.7;
            p.size = 2 + Math.random() * 3;
            p.color = i % 3 === 0 ? '#d070ff' : '#bc13fe'; p.alpha = 1;
            p.glow = true; p.drag = 0.92; p.gravity = -0.03;
            p.rotation = Math.random() * 6; p.spin = (Math.random() - 0.5) * 10;
        }
    },

    // Bloodstalker: red droplets with downward drip + splatter
    createBloodstalkerBurst(x, y) {
        if (deferImpact(() => this.createBloodstalkerBurst(x, y))) return;
        const c = Math.max(5, Math.round(14 * this.quality));
        for (let i = 0; i < c; i++) {
            const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.2;
            const speed = 4 + Math.random() * 6;
            const p = this._acquire();
            p.x = x + (Math.random() - 0.5) * 10; p.y = y;
            p.vx = Math.cos(angle) * speed * 0.5;
            p.vy = Math.sin(angle) * speed;
            p.life = 0.6; p.maxLife = 0.6;
            p.size = 2 + Math.random() * 3;
            p.color = i % 4 === 0 ? '#cc0000' : '#ff0000'; p.alpha = 1;
            p.glow = true; p.drag = 0.94; p.gravity = 0.25;
            p.rotation = 0; p.spin = 0;
        }
    },

    // Annihilator: explosive orange sparks flying outward with heat shimmer
    createAnnihilatorBurst(x, y) {
        if (deferImpact(() => this.createAnnihilatorBurst(x, y))) return;
        const c = Math.max(6, Math.round(18 * this.quality));
        for (let i = 0; i < c; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 8 + Math.random() * 8;
            const p = this._acquire();
            p.x = x; p.y = y;
            p.vx = Math.cos(angle) * speed;
            p.vy = Math.sin(angle) * speed;
            p.life = 0.4 + Math.random() * 0.3; p.maxLife = p.life;
            p.size = 2 + Math.random() * 4;
            p.color = ['#ff8800', '#ff6600', '#ff4400', '#ffcc00'][i % 4]; p.alpha = 1;
            p.glow = true; p.drag = 0.88; p.gravity = 0.15;
            p.rotation = angle; p.spin = (Math.random() - 0.5) * 12;
        }
        // Central flash
        const flash = this._acquire();
        flash.x = x; flash.y = y; flash.vx = 0; flash.vy = 0;
        flash.life = 0.2; flash.maxLife = 0.2;
        flash.size = 14; flash.color = '#ffffff'; flash.alpha = 1;
        flash.glow = true; flash.drag = 1; flash.gravity = 0;
        flash.rotation = 0; flash.spin = 0;
    },

    // Sentinel: white/silver metallic flashes — sharp, angular
    createSentinelBurst(x, y) {
        if (deferImpact(() => this.createSentinelBurst(x, y))) return;
        const c = Math.max(5, Math.round(10 * this.quality));
        for (let i = 0; i < c; i++) {
            const angle = (Math.PI * 2 / c) * i;
            const speed = 5 + Math.random() * 3;
            const p = this._acquire();
            p.x = x; p.y = y;
            p.vx = Math.cos(angle) * speed;
            p.vy = Math.sin(angle) * speed;
            p.life = 0.45; p.maxLife = 0.45;
            p.size = 3 + Math.random() * 2;
            p.color = i % 2 === 0 ? '#ffffff' : '#c0c0c0'; p.alpha = 1;
            p.glow = true; p.drag = 0.91; p.gravity = 0;
            p.rotation = angle; p.spin = 0;
        }
        // Shield shimmer ring
        for (let i = 0; i < 6; i++) {
            const ang = (Math.PI * 2 / 6) * i;
            const p = this._acquire();
            p.x = x + Math.cos(ang) * 20; p.y = y + Math.sin(ang) * 20;
            p.vx = Math.cos(ang) * 2; p.vy = Math.sin(ang) * 2;
            p.life = 0.6; p.maxLife = 0.6;
            p.size = 2; p.color = '#e0e0e0'; p.alpha = 0.8;
            p.glow = true; p.drag = 0.96; p.gravity = 0;
            p.rotation = 0; p.spin = 3;
        }
    },

    // Summoner: green nature leaves spiraling outward + pollen dust
    createSummonerBurst(x, y) {
        if (deferImpact(() => this.createSummonerBurst(x, y))) return;
        const c = Math.max(5, Math.round(12 * this.quality));
        for (let i = 0; i < c; i++) {
            const angle = (Math.PI * 2 / c) * i + Math.random() * 0.3;
            const speed = 3 + Math.random() * 4;
            const p = this._acquire();
            p.x = x; p.y = y;
            p.vx = Math.cos(angle) * speed;
            p.vy = Math.sin(angle) * speed - 1;
            p.life = 0.8; p.maxLife = 0.8;
            p.size = 3 + Math.random() * 3;
            p.color = i % 3 === 0 ? '#00ff66' : '#00ff99'; p.alpha = 1;
            p.glow = true; p.drag = 0.93; p.gravity = -0.05;
            p.rotation = Math.random() * 6; p.spin = (Math.random() - 0.5) * 6;
        }
        // Pollen dust
        for (let i = 0; i < 5; i++) {
            const p = this._acquire();
            p.x = x + (Math.random() - 0.5) * 30; p.y = y + (Math.random() - 0.5) * 20;
            p.vx = (Math.random() - 0.5) * 1; p.vy = -0.5 - Math.random();
            p.life = 1.0; p.maxLife = 1.0;
            p.size = 1.5; p.color = '#ffd700'; p.alpha = 0.6;
            p.glow = true; p.drag = 0.98; p.gravity = -0.02;
            p.rotation = 0; p.spin = 0;
        }
    },

    // Dispatch: call the right class burst by classId
    createClassBurst(x, y, classId) {
        if (deferImpact(() => this.createClassBurst(...arguments))) return;
        const fn = {
            tactician:    'createTacticianBurst',
            arcanist:     'createArcanistBurst',
            bloodstalker: 'createBloodstalkerBurst',
            annihilator:  'createAnnihilatorBurst',
            sentinel:     'createSentinelBurst',
            summoner:     'createSummonerBurst'
        }[classId];
        if (fn && this[fn]) this[fn](x, y);
    }
};

export { ParticleSys };
