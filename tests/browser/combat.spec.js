import { test, expect } from './fixtures.js';
import { openGame, configureEncounter, tap, dragDie } from './game-driver.js';
import { PLAYER_CLASSES, STATE } from '../../src/constants.js';

test.setTimeout(45000);

test('all six classes can keep every die and release just one to reroll on touch', async ({ page }) => {
    await openGame(page, { returning: true });
    const button = page.locator('#btn-reroll');
    const badge = page.locator('#reroll-badge');
    const hand = page.locator('#dice-container .die');
    for (const { id, classDice } of PLAYER_CLASSES) {
        await test.step(id, async () => {
            await configureEncounter(page, { classId: id, dice: [classDice.attack, classDice.defend] });
            await page.evaluate(() => { Game.rerolls = 2; Game.renderDiceUI(); });
            await hand.nth(0).tap();
            await expect(badge).toHaveAttribute('data-reroll', '1');
            expect(await hand.evaluateAll(tiles => tiles.some(el => el.classList.contains('die-entering')))).toBe(false);
            await hand.nth(1).evaluate(el => el.dispatchEvent(new PointerEvent('click', { pointerType: 'touch', detail: 0 })));
            await expect(page.locator('#die-action-dialog[open]')).toHaveCount(0);
            await hand.nth(1).tap();
            await expect(button).toBeVisible();
            await expect(button).toBeDisabled();
            await expect(badge).toHaveAttribute('data-reroll', '0');
            await button.tap({ force: true });
            await expect(page.locator('#dice-container .die.selected')).toHaveCount(2);
            expect(await page.evaluate(() => [Game.rerolls, Game._rerollTimeout])).toEqual([2, null]);
            await hand.nth(1).tap();
            await expect(button).toBeEnabled();
            await expect(badge).toHaveAttribute('data-reroll', '1');
            await button.tap();
            await page.waitForFunction(() => Game.rerolls === 1 && Game._rerollTimeout == null);
            expect(await page.evaluate(() => Game.dicePool[0])).toMatchObject({ type: classDice.attack, selected: true });
        });
    }
});

async function observePresentation(page) {
    await page.evaluate(combat => {
        const tracked = new Map();
        const result = window.__qaPresentation = { meteors: 0, flights: [],
            firstDeathMeteors: null, terminal: null, touches: [] };
        window.addEventListener('pointerdown', () => {
            result.touches.push({ at: performance.now(), locked: Game.inputLocked });
        }, { capture: true, passive: true });
        const frame = () => {
            const game = window.Game;
            const live = new Set(game.effects || []);
            for (const effect of game.effects || []) {
                if (effect.type === 'orbital_strike' && !tracked.has(effect)) {
                    const flight = { firstY: effect.y, lastY: effect.y, targetY: effect.targetY,
                        locked: game.inputLocked, enemyHpAtLaunch: game.enemy?.currentHp,
                        retired: false, reachedTarget: false };
                    tracked.set(effect, flight);
                    result.flights.push(flight);
                    result.meteors++;
                }
            }
            // Keep the original descriptor after removal. The real renderer
            // moves its y to targetY before retiring it, so clearing the array
            // early cannot masquerade as a completed impact.
            for (const [effect, flight] of tracked) {
                flight.lastY = effect.y;
                flight.retired = !live.has(effect);
                flight.reachedTarget = effect.y >= effect.targetY;
            }
            if (game.enemy?.currentHp <= 0 && result.firstDeathMeteors === null) {
                result.firstDeathMeteors = result.meteors;
            }
            if (game.currentState !== combat) {
                result.terminal = { state: game.currentState,
                    effects: game.effects.map(effect => effect.type),
                    groups: game._combatPresentations?.size || 0 };
                return;
            }
            requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
    }, STATE.COMBAT);
}

async function combatState(page) {
    return page.evaluate(() => ({ state: Game.currentState, hp: Game.player?.currentHp,
        enemyHp: Game.enemy?.currentHp, turn: Game.turnCount, rerolls: Game.rerolls,
        locked: Game.inputLocked, depth: Game._combatActionDepth, paused: Game.paused,
        effects: Game.effects.map(effect => effect.type) }));
}

test('one Meteor launches after a single drag and fully lands before victory', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openGame(page, { returning: true });
    await configureEncounter(page, { classId: 'arcanist', enemyHp: 1, dice: ['METEOR'],
        performance: 'high' });
    await observePresentation(page);
    await dragDie(page, 0, 'enemy');

    await expect.poll(() => page.evaluate(() => window.__qaPresentation.terminal)).not.toBeNull();
    const result = await page.evaluate(() => window.__qaPresentation);
    expect(result.meteors).toBe(1);
    expect(result.flights).toHaveLength(1);
    expect(result.flights[0]).toMatchObject({ locked: true, enemyHpAtLaunch: 0,
        retired: true, reachedTarget: true });
    expect(result.terminal.state).toBe(STATE.REWARD);
});

test('Unstable Core can fail before Starfall launches and leave the next die playable', async ({ page }, testInfo) => {
    await openGame(page, { returning: true });
    await configureEncounter(page, { dice: ['METEOR', 'TAC_DEFEND'], upgrades: ['METEOR'] });
    await page.evaluate(async () => {
        const { CORRUPTED_RELICS } = await import('/src/constants.js');
        const { startGauntletRolls } = await import('/src/services/gauntlet-preset.js');
        const core = CORRUPTED_RELICS.find(item => item.id === 'c_unstable_core');
        Game.player.addRelic({ ...core });
        Game.player.addRelic({ ...core });
        Game.player.nextAttackMult = 2;
        startGauntletRolls({ seed: 0 });
    });
    await observePresentation(page);
    await dragDie(page, 0, 'enemy');
    await expect.poll(() => page.evaluate(() => Game.dicePool[0].used)).toBe(true);
    expect(await page.evaluate(() => [Game.player.mana, Game.enemy.currentHp, Game._combatActionDepth,
        Game.player.nextAttackMult, Game.inputLocked, window.__qaPresentation.meteors])).toEqual([15, 500, 0, 2, false, 0]);
    await dragDie(page, 1, 'player');
    await expect.poll(() => page.evaluate(() => Game.player.shield)).toBeGreaterThan(0);
    for (const width of [360, 390]) {
        await page.setViewportSize({ width, height: width === 360 ? 800 : 844 });
        const modules = page.locator('#btn-loadout');
        await expect.poll(() => page.evaluate(() => Game.inputCooldown <= 0 && !Game.dragState.active && !Game.inputLocked)).toBe(true);
        await modules.tap();
        await expect(modules).toHaveAttribute('aria-expanded', 'true');
        const panel = page.locator('#loadout-modal');
        await expect(panel).toHaveCSS('opacity', '1');
        const row = panel.locator('[data-module="c_unstable_core"]');
        await expect(row.locator('dt')).toHaveText('Unstable Core ×2');
        await expect(row.locator('dd')).toContainText('+4 Base Mana. Skills have a 25% chance to fail.');
        await row.scrollIntoViewIfNeeded();
        const box = await row.boundingBox();
        const bounds = await panel.locator('#loadout-body').boundingBox();
        const game = await page.locator('#game-container').boundingBox();
        expect(await page.locator('#game-container').evaluate(frame => [frame.scrollLeft, frame.scrollTop])).toEqual([0, 0]);
        expect(Math.min(box.x - bounds.x, box.y - bounds.y, bounds.x + bounds.width - box.x - box.width,
            bounds.y + bounds.height - box.y - box.height)).toBeGreaterThanOrEqual(-1);
        expect(Math.min(box.x - game.x, box.y - game.y, game.x + game.width - box.x - box.width,
            game.y + game.height - box.y - box.height)).toBeGreaterThanOrEqual(4);
        const path = testInfo.outputPath(`unstable-core-${width}.png`);
        await page.screenshot({ path });
        await testInfo.attach(`unstable-core-${width}`, { path, contentType: 'image/png' });
        await testInfo.attach(`unstable-core-bounds-${width}`, { body: JSON.stringify({ box, bounds, game }), contentType: 'application/json' });
        await page.locator('#btn-loadout-close').tap();
        await expect(row).toBeHidden();
        await expect(page.locator('#tooltip')).toBeHidden();
    }
});

test('native touch completes all three early-lethal Starfall impacts from one drag', async ({ page }, testInfo) => {
    await openGame(page, { returning: true });
    await configureEncounter(page, { classId: 'arcanist', enemyHp: 1, hp: 100,
        dice: ['METEOR'], upgrades: ['METEOR'], performance: 'high' });
    await observePresentation(page);
    const die = await page.evaluate(() => Game.dicePool.find(die => die.type === 'METEOR').id);
    await dragDie(page, die, 'enemy');
    await expect.poll(() => page.evaluate(() => window.__qaPresentation.terminal)).not.toBeNull();
    const result = await page.evaluate(() => window.__qaPresentation);
    await testInfo.attach('chain-touch-observations', { body: JSON.stringify(result), contentType: 'application/json' });
    expect(result.touches).toHaveLength(1);
    expect(result.meteors).toBe(3);
    expect(result.flights).toHaveLength(3);
    for (const flight of result.flights) {
        expect(flight.enemyHpAtLaunch).toBe(0);
        expect(flight.locked).toBe(true);
        expect(flight.firstY).toBeLessThan(flight.targetY);
        expect(flight.lastY).toBeGreaterThanOrEqual(flight.targetY);
        expect(flight.retired).toBe(true);
        expect(flight.reachedTarget).toBe(true);
    }
    expect(result.firstDeathMeteors).toBeLessThan(3);
    expect(result.terminal.state).toBe(STATE.REWARD);
    expect(result.terminal.effects).not.toContain('orbital_strike');
    expect(result.terminal.groups).toBe(0);
});

test('a single low-tier ally shot settles before launch and blocks extra turn controls', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openGame(page, { returning: true });
    await configureEncounter(page, { classId: 'summoner', enemyHp: 100, hp: 100,
        dice: ['SUM_DEFEND'], performance: 'low',
        minions: [{ playerSide: true, hp: 10, dmg: 20 }] });
    const controls = await page.evaluate(() => {
        window.__qaControlInputs = [];
        window.__qaLaunches = [];
        const seen = new WeakSet();
        const watch = () => {
            for (const effect of Game.effects) {
                if (effect.type !== 'nature_dart' || seen.has(effect)) continue;
                seen.add(effect);
                window.__qaLaunches.push({ hp: Game.enemy.currentHp, sx: effect.sx, sy: effect.sy,
                    sourceX: Game.player.minions[0].x, sourceY: Game.player.minions[0].y,
                    settled: effect.settledDamage, locked: Game.inputLocked });
            }
            if (Game.turnCount === 3) requestAnimationFrame(watch);
        };
        requestAnimationFrame(watch);
        window.addEventListener('pointerdown', event => {
            const button = event.target.closest?.('#btn-reroll, #btn-end-turn');
            if (button) window.__qaControlInputs.push({ id: button.id,
                locked: Game.inputLocked, dart: Game.effects.some(effect => effect.type === 'nature_dart') });
        }, { capture: true, passive: true });
        return ['btn-reroll', 'btn-end-turn'].map(id => {
            const rect = document.getElementById(id).getBoundingClientRect();
            return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        });
    });
    await tap(page, '#btn-end-turn');
    await page.waitForFunction(() => window.__qaLaunches.length > 0);
    const presenting = await combatState(page);
    expect(presenting.enemyHp).toBe(78);
    expect(presenting.locked).toBe(true);
    await expect(page.locator('#btn-end-turn')).toBeDisabled();
    for (const point of controls) await page.touchscreen.tap(point.x, point.y);
    const blocked = await combatState(page);
    expect(blocked.rerolls).toBe(presenting.rerolls);
    expect(blocked.turn).toBe(presenting.turn);
    expect(blocked.enemyHp).toBe(78);
    expect(await page.evaluate(() => window.__qaControlInputs.filter(input => input.id === 'btn-reroll').at(-1)))
        .toEqual({ id: 'btn-reroll', locked: true, dart: true });
    await page.waitForFunction(() => Game.turnCount === 4 && !Game.inputLocked);
    const shots = await page.evaluate(() => window.__qaLaunches);
    expect(shots).toHaveLength(1);
    expect(shots[0]).toMatchObject({ hp: 78, settled: true, locked: true });
    expect(shots[0].sx).toBe(shots[0].sourceX);
    expect(shots[0].sy).toBe(shots[0].sourceY);
});

test('a simulated lifecycle pause holds a lethal dart until a native resume touch', async ({ page }) => {
    await openGame(page, { returning: true });
    await configureEncounter(page, { classId: 'summoner', enemyHp: 1, hp: 100,
        dice: ['SUM_DEFEND'], performance: 'low',
        minions: [{ playerSide: true, hp: 10, dmg: 20 }] });
    await tap(page, '#btn-end-turn');
    await expect.poll(async () => (await combatState(page)).effects.includes('nature_dart')).toBe(true);
    const progress = await page.evaluate(() => {
        Game._showPauseOverlay();
        return Game.effects.find(effect => effect.type === 'nature_dart').progress;
    });
    await page.waitForTimeout(1500);
    const paused = await page.evaluate(() => ({ paused: Game.paused, state: Game.currentState,
        progress: Game.effects.find(effect => effect.type === 'nature_dart')?.progress }));
    expect(paused).toEqual({ paused: true, state: STATE.COMBAT, progress });
    await tap(page, '#pause-overlay button');
    await expect.poll(async () => (await combatState(page)).state).toBe(STATE.REWARD);
    expect((await combatState(page)).effects).not.toContain('nature_dart');
});

test('each class settles its signature before the first frame and unlocks after the last', async ({ page }, testInfo) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 390, height: 844 });
    await openGame(page, { returning: true });
    const observations = [];
    for (const classId of ['tactician', 'sentinel', 'arcanist', 'bloodstalker', 'annihilator', 'summoner']) {
        await configureEncounter(page, { classId, enemyHp: 500, dice: ['SIGNATURE', 'TAC_DEFEND'] });
        await page.evaluate(() => {
            window.__signatureTrace = null;
            const observe = () => {
                const effect = Game.effects.find(item => item.type === 'signature');
                const trace = window.__signatureTrace;
                if (!trace && effect) {
                    window.__signatureTrace = { classId: effect.classId, duration: effect.duration,
                        start: effect.startMs, hpAtLaunch: Game.enemy.currentHp, locked: Game.inputLocked };
                } else if (trace && !Game.inputLocked) {
                    Object.assign(trace, { elapsed: performance.now() - trace.start,
                        stillDrawing: !!effect, hpAfter: Game.enemy.currentHp });
                    return;
                }
                requestAnimationFrame(observe);
            };
            requestAnimationFrame(observe);
        });
        await dragDie(page, 0, 'enemy');
        await page.waitForFunction(() => window.__signatureTrace?.elapsed > 0);
        const trace = await page.evaluate(() => window.__signatureTrace);
        observations.push(trace);
        expect(trace).toMatchObject({ classId, locked: true, duration: 1500, stillDrawing: false });
        expect(trace.elapsed).toBeGreaterThanOrEqual(1499);
        expect(trace.hpAtLaunch).toBeLessThan(500);
        expect(trace.hpAfter).toBe(trace.hpAtLaunch);
    }
    await testInfo.attach('signature-results', { body: JSON.stringify(observations), contentType: 'application/json' });
});

test('intent shows damage before Shield and the hit consumes Shield before HP', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openGame(page, { returning: true });
    await configureEncounter(page, { dice: ['TAC_ATTACK', 'TAC_DEFEND'] });
    await page.evaluate(() => {
        const intent = { type: 'attack', val: 10, effectiveVal: 10, target: Game.player };
        Game.enemy.nextIntents = [intent];
        Game.enemy.showIntent = true;
        Game.player.traits = { ...Game.player.traits, critChance: 0 };
        Game.player.shield = 5;
        Game.updateHUD();
        const seen = new WeakSet();
        window.__guardEffects = [];
        const sample = () => {
            for (const effect of Game.effects) {
                if (!['attack_blade', 'shield_wall'].includes(effect.type) || seen.has(effect)) continue;
                seen.add(effect);
                window.__guardEffects.push({ type: effect.type, locked: Game.inputLocked,
                    hp: Game.player.currentHp, enemy: Game.enemy.currentHp, shield: Game.player.shield });
            }
            if (Game.turnCount === 3) requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
    });
    const preview = page.locator('#intent-preview');
    const hit = preview.locator('.intent-hit[data-target="player"]');
    await expect(hit).toBeVisible();
    await expect(hit).toHaveText('6');
    await expect(preview.locator('.intent-note, .intent-support')).toHaveCount(0);
    await expect(page.locator('#btn-inspect-enemy-move, #enemy-move-dialog')).toHaveCount(0);
    expect(await page.evaluate(() => {
        const move = Game.enemy.nextIntents[0];
        return Game._intentShieldSplit(move, Game._intentValue(move));
    })).toMatchObject({ bleed: 1, shield: 5 });
    const path = testInfo.outputPath('defence-forecast-360.png');
    await page.screenshot({ path });
    await testInfo.attach('defence-forecast-360', { path, contentType: 'image/png' });
    await page.waitForFunction(() => Game.inputCooldown <= 0 && !Game.inputLocked);
    await dragDie(page, 0, 'enemy');
    await page.waitForFunction(() => window.__guardEffects.length && !Game.inputLocked);
    const afterAttack = await combatState(page);
    expect(afterAttack.enemyHp).toBeLessThan(500);
    await expect(hit).toHaveText('6');
    await tap(page, '#btn-end-turn');
    await page.waitForFunction(() => Game.turnCount === 4 && !Game.inputLocked);
    expect(await page.evaluate(() => window.__guardEffects)).toEqual([
        { type: 'attack_blade', locked: true, hp: 100, enemy: afterAttack.enemyHp, shield: 5 },
        { type: 'shield_wall', locked: true, hp: 99, enemy: afterAttack.enemyHp, shield: 0 }
    ]);
});

test('native touch cancellation abandons a dragged die instead of playing it', async ({ page, context }) => {
    await openGame(page, { returning: true });
    await configureEncounter(page, { classId: 'tactician', enemyHp: 100, hp: 100,
        dice: ['TAC_DEFEND'], performance: 'high' });
    const dieId = await page.evaluate(() => Game.dicePool[0].id);
    const tile = await page.locator(`.die[data-die-id="${dieId}"]`).boundingBox();
    expect(tile).not.toBeNull();
    const target = await page.evaluate(() => {
        const rect = Game.canvas.getBoundingClientRect();
        return { x: rect.left + Game.player.x * rect.width / 1080,
            y: rect.top + Game.player.y * rect.height / 1920 };
    });
    const from = { x: tile.x + tile.width / 2, y: tile.y + tile.height / 2 };
    const cdp = await context.newCDPSession(page);
    try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    for (let step = 1; step <= 12; step++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{
            x: from.x + (target.x - from.x) * step / 12,
            y: from.y + (target.y - from.y) * step / 12 }] });
        await page.waitForTimeout(16);
    }
    expect(await page.evaluate(() => Game.dragState.active)).toBe(true);
    await expect.poll(() => page.evaluate(() => Game.dragState.hoverTarget === Game.player
        && Game.getDropTarget() === Game.player)).toBe(true);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await expect.poll(() => page.evaluate(() => Game.dragState.active)).toBe(false);
    expect(await page.evaluate(id => Game.dicePool.find(die => die.id === id)?.used, dieId)).toBe(false);
    expect(await page.evaluate(() => Game.player.shield)).toBe(0);
    } finally {
        await cdp.detach();
    }
});
