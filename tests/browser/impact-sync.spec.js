import { test, expect } from './fixtures.js';
import { openGame, configureEncounter, dragDie, tap } from './game-driver.js';

// Watch the canvas calls made by the real renderer. Reading the game's
// presentation state alone would miss a number or bar using settled HP early.
async function watchHealthLabels(page) {
    // Install before the encounter can paint its first reusable label. Record
    // only the pixels' source operations, never infer displayed HP from state.
    await page.evaluate(() => {
        const tiles = window.__labelTiles = new WeakMap();
        const paint = Game._drawHealthLabel;
        Game._drawHealthLabel = function (ctx, ...args) {
            const { drawImage, fillText, fillRect } = ctx;
            let width;
            const label = { shield: 0 };
            ctx.fillRect = function (x, y, w, h) {
                width ??= w;
                if (label.hp === undefined) label.fraction = w / width;
                return fillRect.call(this, x, y, w, h);
            };
            ctx.drawImage = function (...call) {
                for (const [key, sprite] of Game._hpTextCache) {
                    if (call[0] === sprite) label.hp = Number(key.split('|')[1]);
                }
                return drawImage.apply(this, call);
            };
            ctx.fillText = function (...call) {
                if (this.textAlign === 'left' && Number.isFinite(+call[0])) label.shield = +call[0];
                return fillText.apply(this, call);
            };
            try {
                paint.call(this, ctx, ...args);
                if (ctx !== this.ctx) tiles.set(ctx.canvas, label);
                else if (window.__liveBar) window.__liveBar.label = label;
            } finally {
                Object.assign(ctx, { drawImage, fillText, fillRect });
            }
        };
    });
}

async function watchImpacts(page, scenario) {
    await page.evaluate(async ({ side, flight, shield, pause, double }) => {
        const { ParticleSys } = await import('/src/effects/particles.js');
        const { AudioMgr } = await import('/src/audio.js');
        Game.enemy.nextIntents = [];
        Game.player.traits = { ...Game.player.traits, critChance: 0 };
        Game.comboDoubleStrike = !!double;
        const target = Game[side];
        target.shield = shield[0];
        const trace = window.__impacts = { frames: [], labels: [], sounds: 0 };
        const damageText = ParticleSys._spawnFloatingText;
        ParticleSys._spawnFloatingText = function (...args) {
            if (/^-\d+$/.test(args[2])) trace.labels.push(-Number(args[2]));
            return damageText.apply(this, args);
        };
        const playHit = AudioMgr.playHit;
        AudioMgr.playHit = function (...args) {
            trace.sounds++;
            return playHit.apply(this, args);
        };

        const seen = new Set();
        const drawEffects = Game.drawEffects;
        Game.drawEffects = function (dt) {
            for (const e of this.effects) if (e.type === flight) seen.add(e);
            return drawEffects.call(this, dt);
        };
        const drawBar = Game.drawHealthBar;
        Game.drawHealthBar = function (entity, dt) {
            if (entity !== target) return drawBar.call(this, entity, dt);
            const ctx = this.ctx;
            const { drawImage } = ctx;
            const active = this.effects.filter(e => e.type === flight);
            const frame = { active: active.length, contacts: seen.size - active.length,
                settled: target.currentHp, settledShield: target.shield, shield: 0,
                labels: trace.labels.length, sounds: trace.sounds,
                wall: this.effects.some(e => e.type === 'shield_wall'), locked: this.inputLocked };
            window.__liveBar = frame;
            ctx.drawImage = function (...args) {
                // A reused tile counts only if actually drawn on this frame.
                const tile = window.__labelTiles.get(args[0]);
                if (tile) frame.label = tile;
                return drawImage.apply(this, args);
            };
            try {
                drawBar.call(this, entity, dt);
            } finally {
                ctx.drawImage = drawImage;
                window.__liveBar = null;
            }
            frame.hp = frame.label?.hp;
            frame.shield = frame.label?.shield;
            frame.fill = Math.round(target.maxHp * frame.label?.fraction);
            trace.frames.push(frame);
            if (pause && active.length === 2 && !trace.paused) {
                trace.paused = true;
                Game._showPauseOverlay();
            }
        };
    }, scenario);
}

for (const scenario of [
    { title: 'a blade strikes a shielded enemy', flight: 'attack_blade', side: 'enemy',
        shield: [2, 0], hp: [100, 97], encounter: { minions: [] } },
    { title: 'Shield absorbs the first blade of Double Strike', flight: 'attack_blade', side: 'enemy',
        double: true, shield: [7, 2, 0], hp: [100, 100, 97], encounter: { minions: [] } },
    { title: 'each Starfall meteor lands', flight: 'orbital_strike', side: 'enemy',
        shield: [0, 0, 0, 0], hp: [200, 166, 132, 98], encounter: { classId: 'arcanist', enemyHp: 200,
            dice: ['METEOR', 'TAC_DEFEND'], upgrades: ['METEOR'], minions: [] } },
    { title: 'a staggered allied volley resumes after a resize', flight: 'nature_dart', side: 'enemy',
        endTurn: true, pause: true, shield: [0, 0, 0], hp: [100, 89, 78], encounter: { performance: 'low',
            minions: [{ dmg: 10 }, { dmg: 10 }] } },
    { title: 'a hostile laser breaks Shield', flight: 'micro_laser', side: 'player',
        endTurn: true, shield: [5, 0], hp: [100, 99], encounter: { minions: [{ playerSide: false, dmg: 10 }] } }
]) {
    test('HP, damage text and hit audio change on contact when ' + scenario.title, async ({ page }, testInfo) => {
        await openGame(page, { returning: true });
        await watchHealthLabels(page);
        await configureEncounter(page, { enemyHp: 100, ...scenario.encounter });
        await watchImpacts(page, scenario);
        if (scenario.endTurn) {
            await page.locator('#btn-end-turn').tap();
            if (scenario.pause) {
                await page.waitForFunction(() => Game.paused, null, { timeout: 10000 });
                await page.setViewportSize({ width: 360, height: 800 });
                await tap(page, '#pause-overlay button');
            }
            await page.waitForFunction(() => Game.turnCount === 4 && !Game.inputLocked, null, { timeout: 15000 });
        } else {
            await dragDie(page, 0, 'enemy');
            await page.waitForFunction(() => Game.dicePool[0].used && !Game.inputLocked, null, { timeout: 10000 });
        }
        const trace = await page.evaluate(() => window.__impacts);
        await testInfo.attach('impact-frames', { body: JSON.stringify(trace), contentType: 'application/json' });
        const { hp, shield } = scenario;
        const damage = hp.slice(1).map((value, i) => hp[i] - value);
        const hits = damage.filter(Boolean);
        expect(trace.labels).toEqual(hits);
        expect(trace.sounds).toBe(hits.length);
        const flights = trace.frames.filter(f => f.active);
        expect(flights.length).toBeGreaterThan(0);
        expect(flights.find(f => f.settled !== hp.at(-1) || f.settledShield || !f.locked)).toBeUndefined();
        expect(trace.frames.at(-1).contacts).toBe(hp.length - 1);
        // Check every frame, including the exact one where each shot disappears.
        expect(trace.frames.find(f => f.hp !== hp[f.contacts] || f.fill !== f.hp
            || f.shield !== shield[f.contacts] || f.labels !== damage.slice(0, f.contacts).filter(Boolean).length
            || f.sounds !== f.labels)).toBeUndefined();
        if (scenario.flight === 'micro_laser') {
            expect(trace.frames.find(f => f.wall && !f.contacts)).toBeUndefined();
            expect(trace.frames.find(f => f.contacts).wall).toBe(true);
        }
    });
}

test('a surviving drone stays under the second dart after the first destroys its neighbour', async ({ page }, testInfo) => {
    await openGame(page, { returning: true });
    await configureEncounter(page, { minions: [
        { dmg: 10 }, { dmg: 10 }, { playerSide: false, hp: 5 }, { playerSide: false, hp: 30 }
    ] });
    await page.evaluate(async () => {
        const { startGauntletRolls } = await import('/src/services/gauntlet-preset.js');
        const { ParticleSys } = await import('/src/effects/particles.js');
        // Reproducibly target the left drone, then the right survivor.
        startGauntletRolls({ seed: 269 });
        Game.enemy.nextIntents = [];
        const [, right] = Game.enemy.minions;
        const trace = window.__swarm = { shots: [], positions: [], labels: [] };
        const seen = new Set();
        const draw = Game.drawEffects;
        Game.drawEffects = function (dt) {
            for (const dart of this.effects) {
                if (dart.type === 'nature_dart' && !seen.has(dart)) {
                    seen.add(dart);
                    trace.shots.push([dart.tx, dart.ty]);
                }
            }
            if (seen.size === 2 && this.effects.some(e => e.type === 'nature_dart')) {
                trace.positions.push([right.x, right.y]);
            }
            return draw.call(this, dt);
        };
        const spawn = ParticleSys._spawnFloatingText;
        ParticleSys._spawnFloatingText = function (...args) {
            // Observe every damage label in the enemy half. The surviving
            // drone can fire back at the player before the next turn.
            if (args[1] < (Game.enemy.y + Game.player.y) / 2 && /^-\d+$/.test(args[2])) {
                trace.labels.push([args[0], args[2]]);
            }
            return spawn.apply(this, args);
        };
    });
    await tap(page, '#btn-end-turn');
    await page.waitForFunction(() => Game.turnCount === 4 && !Game.inputLocked, null, { timeout: 15000 });
    const trace = await page.evaluate(() => ({ ...window.__swarm,
        survivors: Game.enemy.minions.map(m => m.currentHp) }));
    await testInfo.attach('drone-positions', { body: JSON.stringify(trace), contentType: 'application/json' });
    expect(trace.shots).toHaveLength(2);
    expect(trace.survivors).toEqual([19]);
    expect(trace.shots[0][0]).toBeLessThan(trace.shots[1][0]);
    expect(trace.positions.length).toBeGreaterThan(0);
    for (const position of trace.positions) expect(position).toEqual(trace.shots[1]);
    // The left drone only had 5 HP. Its label must cap overkill while
    // the right drone still shows the full loss of 11 at its own position.
    expect(trace.labels).toEqual([[trace.shots[0][0], '-5'], [trace.shots[1][0], '-11']]);
});
