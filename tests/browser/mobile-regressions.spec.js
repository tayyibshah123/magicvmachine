import { test, expect } from './fixtures.js';
import { openGame, configureEncounter, tap, dragDie } from './game-driver.js';
import { STATE } from '../../src/constants.js';

test('all six class controls leave every die reachable at narrow phone widths', async ({ page }, testInfo) => {
  test.setTimeout(240000);
  await openGame(page, { returning: true });
  const measurements = [];
  for (const { width, accessible = false } of [{ width: 360 }, { width: 390 }, { width: 414 }, { width: 360, accessible: true }]) {
    const height = accessible ? 800 : 844;
    await page.setViewportSize({ width, height });
    if (accessible) await page.evaluate(() => {
      for (const [id, value] of [['chk-large-touch', true], ['sel-handedness', 'left'], ['sld-text-scale', '140']]) {
        const element = document.getElementById(id);
        if (typeof value === 'boolean') element.checked = value;
        else element.value = value;
        element.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    for (const classId of ['tactician', 'sentinel', 'arcanist', 'summoner', 'bloodstalker', 'annihilator']) {
      await configureEncounter(page, { classId, autoQTE: true });
      for (const hand of (accessible ? [6, 8, 9, 10] : [3, 4, 5, 6, 8, 9, 10])) {
        await page.evaluate(hand => {
          Game.dicePool = Array.from({ length: hand }, (_, id) => ({ id,
            type: id % 2 ? 'TAC_DEFEND' : 'TAC_ATTACK', used: false, selected: false }));
          Game.renderDiceUI();
        }, hand);
        await page.waitForFunction(() => [...document.querySelectorAll('#dice-container .die')]
          .every(el => !el.classList.contains('die-entering') && Number(getComputedStyle(el).opacity) > 0.99));
        const result = await page.evaluate(() => {
          const rect = el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
          return {
            dice: [...document.querySelectorAll('#dice-container .die')].map(el => {
              const r = rect(el), top = document.elementFromPoint(r.x + r.w / 2, r.y + r.h / 2);
              return { ...r, reachable: el === top || el.contains(top) };
            }),
            controls: [...document.querySelectorAll('#btn-reroll, #btn-end-turn, #class-ability-widget button')]
              .filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
              .map(el => ({ id: el.id || el.dataset.action, ...rect(el) }))
          };
        });
        measurements.push({ width, height, accessible, classId, hand, ...result });
        expect(result.dice, `${classId} hand ${hand} at ${width}px`).toHaveLength(hand);
        for (const die of result.dice) {
          expect(die.reachable, JSON.stringify({ width, classId, hand, die })).toBe(true);
          expect(die.x).toBeGreaterThanOrEqual(-1);
          expect(die.x + die.w).toBeLessThanOrEqual(width + 1);
          expect(die.y + die.h).toBeLessThanOrEqual(height + 1);
        }
        for (const control of result.controls) {
          expect(control.w, JSON.stringify(control)).toBeGreaterThanOrEqual(43.5);
          expect(control.h, JSON.stringify(control)).toBeGreaterThanOrEqual(43.5);
        }
        if ((width === 390 || accessible) && hand === 6) {
          await testInfo.attach(classId + (accessible ? '-accessible' : '') + '-phone-combat', { body: await page.screenshot(), contentType: 'image/png' });
        }
        if (width === 360 && !accessible && hand === 6) {
          for (const id of [0, 5]) {
            if (classId === 'annihilator') {
              // This class deliberately disables selection without rerolls.
              // Verify the same edge dice through their actual drag action.
              await dragDie(page, id, id === 0 ? 'enemy' : 'player');
              await expect.poll(() => page.evaluate(id => Game.dicePool.find(d => d.id === id).used, id)).toBe(true);
              await expect.poll(() => page.evaluate(() => !Game.qte?.active && !Game.inputLocked
                && !(Game._combatActionDepth || 0) && Game.inputCooldown <= 0)).toBe(true);
            } else {
              const die = result.dice[id];
              await page.touchscreen.tap(die.x + die.w / 2, die.y + die.h / 2);
              await expect.poll(() => page.evaluate(id => Game.dicePool.find(d => d.id === id).selected, id)).toBe(true);
            }
          }
        }
      }
    }
  }
  expect(measurements).toHaveLength(150);
  await testInfo.attach('150-phone-class-hand-layouts', { body: JSON.stringify(measurements, null, 2), contentType: 'application/json' });
});

test('labelled settings and the Intel archive stay reachable at phone widths', async ({ page }, testInfo) => {
  await page.addInitScript(() => localStorage.setItem('mvm_unlocks_v1', JSON.stringify({ intel: true })));
  await openGame(page, { returning: true });
  const settings = page.getByRole('dialog', { name: 'System Settings' });
  const close = settings.getByRole('button', { name: 'Close settings' });
  const open = page.locator('#btn-settings-main');
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await open.tap();
    await expect(settings).toBeVisible();
    await expect(close).toBeFocused();
    await expect(settings.getByRole('tab')).toHaveCount(4);
    await expect(settings.getByRole('tab', { name: 'Dev' })).toHaveCount(0);
    await expect(settings.getByRole('button', { name: 'Save and return' })).toHaveCount(0);
    await expect(settings.getByRole('button', { name: 'Abandon run' })).toHaveCount(0);
    await page.keyboard.press('Tab');
    const active = settings.getByRole('tab', { selected: true });
    await expect(active).toBeFocused();
    await page.keyboard.press('Home');
    await expect(active).toHaveText('Audio');
    await page.keyboard.press('ArrowRight');
    await expect(active).toHaveText('Display');
    await expect(settings.getByRole('tabpanel', { name: 'Display' })).toBeVisible();
    const bounds = await settings.getByRole('tab').evaluateAll(tabs => tabs.map(tab => {
      const rect = tab.getBoundingClientRect();
      const text = tab.querySelector('span').getBoundingClientRect();
      return { left: rect.left, right: rect.right, width: rect.width, height: rect.height,
        labelWidth: text.width, reachable: tab.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) };
    }));
    for (const tab of bounds) {
      expect(tab.left).toBeGreaterThanOrEqual(0);
      expect(tab.right).toBeLessThanOrEqual(width);
      expect(tab.width).toBeGreaterThanOrEqual(44);
      expect(tab.height).toBeGreaterThanOrEqual(44);
      expect(tab.labelWidth).toBeLessThan(tab.width);
      expect(tab.reachable).toBe(true);
    }
    await testInfo.attach(`settings-categories-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
    await testInfo.attach(`settings-hit-targets-${width}`, { body: JSON.stringify(bounds), contentType: 'application/json' });
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    await expect(open).toBeFocused();

    await tap(page, '#btn-intel');
    const archive = page.locator('#screen-intel');
    await expect(archive).toHaveClass(/active/);
    const scroll = archive.locator('.intel-scroll');
    const exit = archive.getByRole('button', { name: /^return$/i });
    await expect(scroll).toBeVisible();
    await expect.poll(() => scroll.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(80);
    const archiveBounds = await archive.evaluate(async el => {
      await Promise.allSettled(el.getAnimations().filter(animation =>
        animation.effect.getTiming().iterations !== Infinity).map(animation => animation.finished));
      const content = el.querySelector('.intel-scroll');
      const back = el.querySelector('#btn-back-intel');
      content.scrollTop = content.scrollHeight;
      const exitBounds = back.getBoundingClientRect();
      return { contentBottom: content.getBoundingClientRect().bottom, exitTop: exitBounds.top,
        exitBottom: exitBounds.bottom, exitHeight: exitBounds.height, scroll: content.scrollTop,
        reachable: back.contains(document.elementFromPoint(exitBounds.x + exitBounds.width / 2,
          exitBounds.y + exitBounds.height / 2)) };
    });
    expect(archiveBounds.contentBottom).toBeLessThan(archiveBounds.exitTop);
    expect(archiveBounds.exitBottom).toBeLessThanOrEqual(800);
    expect(archiveBounds.exitHeight).toBeGreaterThanOrEqual(44);
    expect(archiveBounds.scroll).toBeGreaterThan(0);
    expect(archiveBounds.reachable).toBe(true);
    await testInfo.attach(`intel-archive-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
    await testInfo.attach(`intel-archive-bounds-${width}`, { body: JSON.stringify(archiveBounds), contentType: 'application/json' });
    await tap(page, '.intel-tab[data-intel-tab="dossier"]');
    await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBe(0);
    await tap(page, '.intel-tab[data-intel-tab="cipher"]');
    await exit.tap();
    await expect(page.locator('#screen-start')).toHaveClass(/active/);
  }
});

test('native save and return preserves a combat checkpoint and abandon requires confirmation', async ({ page }) => {
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId: 'sentinel', hp: 57, enemyHp: 100 });
  await page.evaluate(() => { Game.techFragments = 23; Game.saveGame(); });
  await tap(page, '#btn-settings');
  await expect(page.locator('#modal-settings')).toBeVisible();
  await tap(page, '#btn-quit');
  await expect(page.locator('#screen-start')).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(Game._readSaveRaw()).player.hp)).toBe(57);
  await tap(page, '#btn-load-save');
  await expect.poll(() => page.evaluate(() => Game.currentState)).toBe(STATE.MAP);
  expect(await page.evaluate(() => ({ hp: Game.player.currentHp, fragments: Game.techFragments })))
    .toEqual({ hp: 57, fragments: 23 });
  await tap(page, '#btn-map-settings');
  page.once('dialog', dialog => dialog.dismiss());
  await tap(page, '#btn-abandon-run');
  expect(await page.evaluate(() => !!Game._readSaveRaw())).toBe(true);
  await expect(page.locator('#modal-settings')).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await tap(page, '#btn-abandon-run');
  await expect(page.locator('#screen-start')).toBeVisible();
  expect(await page.evaluate(() => Game._readSaveRaw())).toBeNull();
});

test('reset from a live run returns to a clean first launch', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('qa_reset_seeded')) return;
    localStorage.setItem('qa_reset_seeded', '1');
    localStorage.setItem('mvm_onboarding_done', '1');
    localStorage.setItem('mvm_first_run_done', '1');
    localStorage.setItem('mvm_analytics_consent', 'granted');
  });
  await openGame(page);
  await configureEncounter(page, { classId: 'tactician', hp: 28 });
  await page.evaluate(() => {
    Game.saveGame();
    localStorage.setItem('mvm_sparks', '9');
    localStorage.setItem('mvm_save_v1__B', 'old checkpoint');
    localStorage.setItem('mvm_first_launch_v1', JSON.stringify({ v: 1, roomIndex: 0, roomId: 'first-attack' }));
    sessionStorage.setItem('mvm_test_temporary', 'old session');
  });
  await tap(page, '#btn-settings');
  await tap(page, '.settings-tab[data-tab="gameplay"]');
  await tap(page, '#btn-reset-progress');
  await tap(page, '#btn-reset-confirm');
  await page.waitForFunction(() => window.Game?.canvas && document.getElementById('btn-intro-continue')?.textContent === 'Learn to play');
  expect(await page.evaluate(() => ({
    save: Game._readSaveRaw(), legacy: localStorage.getItem('mvm_save_v1__B'),
    lesson: localStorage.getItem('mvm_first_launch_v1'), wallet: localStorage.getItem('mvm_sparks'),
    temporary: sessionStorage.getItem('mvm_test_temporary')
  }))).toEqual({ save: null, legacy: null, lesson: null, wallet: null, temporary: null });
  await tap(page, '#btn-intro-continue');
  await expect(page.locator('#first-launch-coach')).toContainText('ATTACK');
});

test('a pending reward cold-resumes with the same offer and can only be collected once', async ({ page }) => {
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId: 'tactician' });
  const before = await page.evaluate(() => {
    Game._rewardContext = { encounterType: 'combat', killName: 'Browser checkpoint' };
    Game.generateRewards({ prepareOnly: true });
    if (!Game.saveGame() || !Game.hasCampaignSave()) throw new Error('Reward fixture did not produce a valid campaign checkpoint');
    return structuredClone(Game.pendingReward);
  });
  await page.reload();
  await page.waitForFunction(() => window.Game?.canvas);
  await expect(page.locator('#screen-reward')).toBeVisible();
  expect(await page.evaluate(() => Game.pendingReward)).toEqual(before);
  await tap(page, '.reward-card');
  await expect(page.locator('#screen-map')).toBeVisible();
  const after = await page.evaluate(() => ({ receipt: Game.pendingReward,
    relics: Game.player.relics.map(r => r.id), hp: Game.player.currentHp }));
  await page.reload();
  await page.waitForFunction(() => window.Game?.canvas);
  await expect(page.locator('#screen-map')).toBeVisible();
  expect(await page.evaluate(() => ({ receipt: Game.pendingReward,
    relics: Game.player.relics.map(r => r.id), hp: Game.player.currentHp }))).toEqual(after);
});

test('a lethal native class-widget attack settles HP before its full visual and victory', async ({ page }) => {
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId: 'arcanist', enemyHp: 5 });
  const fire = '#class-ability-widget .ca-glyph[data-idx="0"].active';
  const wheel = await page.locator('#class-ability-widget [data-action="arc-tap"]').boundingBox();
  expect(wheel).not.toBeNull();
  // Wait for the start of a full Fire window before sending a native touch.
  await page.waitForFunction(selector => !document.querySelector(selector), fire);
  await page.waitForFunction(selector => !!document.querySelector(selector), fire);
  await page.touchscreen.tap(wheel.x + wheel.width / 2, wheel.y + wheel.height / 2);
  await expect.poll(() => page.evaluate(() => Game.enemy.currentHp)).toBe(0);
  expect(await page.evaluate(() => ({ state: Game.currentState,
    lightning: Game.effects.some(e => e.type === 'lightning') }))).toEqual({ state: STATE.COMBAT, lightning: true });
  await expect.poll(() => page.evaluate(() => Game.currentState)).toBe(STATE.COMBAT_WIN);
  expect(await page.evaluate(() => Game.effects.some(e => e.type === 'lightning'))).toBe(false);
});
