// Source lengths in stereo frames, before AAC/Vorbis encoding (32 kHz).
// Some decoders expose the final AAC padding. Keep it outside the loop.
const samples = [1791989, 1536000, 1706660, 1638400, 1861800, 1800000, 1675640];
export const BOSS_THEME_URLS = samples.map((_, index) => `./music/boss-${index + 1}.ogg`);

// One decoded score per encounter. The audio clock repeats the buffer exactly
// at the splice, even if a slow frame or a background tab delays JS timers.
export class BossScore {
    static async load(ctx, src, boss, signal) {
        const response = await fetch(src, { signal });
        if (!response.ok) throw new Error(`Unavailable boss theme ${boss}`);
        const bytes = await response.arrayBuffer();
        const buffer = await ctx.decodeAudioData(bytes);
        return new BossScore(ctx, src, buffer, boss);
    }

    constructor(ctx, src, buffer, boss) {
        this.ctx = ctx;
        this.boss = boss;
        this.src = src;
        this.buffer = buffer;
        this.duration = Math.min(buffer.length, Math.round(samples[boss - 1] * buffer.sampleRate / 32000)) / buffer.sampleRate;
        this.offset = 0;
        this.node = null;
        this.gain = ctx.createGain();
    }

    get volume() { return this.gain.gain.value; }
    set volume(value) { this.gain.gain.value = value; }
    get paused() { return !this.node; }
    get currentTime() {
        return this.paused ? this.offset : (this.ctx.currentTime - this.startedAt) % this.duration;
    }

    async play() {
        if (this.node) return;
        const node = this.ctx.createBufferSource();
        node.buffer = this.buffer;
        node.loop = true;
        node.loopEnd = this.duration;
        node.connect(this.gain);
        this.gain.connect(this.ctx.destination);
        this.startedAt = this.ctx.currentTime - this.offset;
        node.start(0, this.offset);
        this.node = node;
    }

    pause() {
        if (!this.node) return;
        this.offset = this.currentTime;
        this.node.stop();
        this.node.disconnect();
        this.gain.disconnect();
        this.node = null;
    }
}
