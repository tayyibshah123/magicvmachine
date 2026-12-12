import { test, expect } from './fixtures.js';
import { readFile } from 'node:fs/promises';

const start = '[data-encounter-start]';
const result = '[aria-labelledby="encounter-result-title"]';

async function openEncounter(page, path) {
  await page.goto(path);
  await page.locator(start).tap();
  await page.waitForFunction(() => window.Game?.turnCount === 1 && !Game.inputLocked && Game.dicePool.length);
}

async function apply(page, slot, targetIndex = 0) {
  await page.locator(`#dice-container [data-die-id="${slot}"]`).press('Enter');
  const action = page.locator('#die-action-dialog');
  await expect(action).toBeVisible();
  await action.locator('select').selectOption({ index: targetIndex });
  await action.getByRole('button', { name: 'Apply' }).tap();
  await page.waitForFunction(() => !Game.qte?.active && !Game._combatActionDepth);
}

test('shared short encounter wins with real actions, saves a local best and keeps the campaign isolated', async ({ page }, info) => {
  // This journey includes three combat turns, sharing, and three navigations.
  test.setTimeout(90000);
  await page.setViewportSize({ width: 360, height: 800 });
  const campaign = await readFile(new URL('./returning-save.json', import.meta.url), 'utf8');
  await page.addInitScript(campaign => {
    if (!localStorage.getItem('mvm_encounter_test_seeded')) {
      localStorage.setItem('mvm_encounter_test_seeded', '1');
      localStorage.setItem('mvm_settings_v1', JSON.stringify({ autoQTE: true, selectAndApply: true, reducedMotion: true }));
      localStorage.setItem('mvm_seen', '{"preserved":true}');
      localStorage.setItem('mvm_save_v1__A', campaign);
    }
  }, campaign);
  await page.goto('/?encounter=guard-line-v1');
  await expect(page.getByRole('heading', { name: 'Hold the Line' })).toBeVisible();
  const t = Date.now();
  await page.locator(start).tap();
  await page.waitForFunction(() => window.Game?.turnCount === 1 && !Game.inputLocked && Game.dicePool.length);
  expect(Date.now() - t).toBeLessThan(15000);
  await expect(page.locator('#encounter-coach')).toBeVisible();
  expect(await page.evaluate(() => Game.dicePool.map(die => die.type))).toEqual(['TAC_DEFEND', 'TAC_ATTACK', 'TAC_ATTACK']);

  await page.locator('#dice-container [data-die-id="0"]').tap();
  const action = page.locator('#die-action-dialog');
  await expect(action).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(action).toHaveCount(0);
  expect(await page.evaluate(() => Game.dicePool[0].used)).toBe(false);
  await apply(page, 0);
  await apply(page, 1);
  if (!(await page.locator(result).isVisible())) await apply(page, 2);
  if (!(await page.locator(result).isVisible())) {
    await page.waitForTimeout(500);
    await page.locator('#btn-end-turn').tap();
    await page.waitForFunction(() => Game.turnCount === 2 && !Game._endTurnRunning && !Game.inputLocked);
    await apply(page, 0);
  }
  if (!(await page.locator(result).isVisible())) {
    await apply(page, 1);
    await page.locator('#btn-end-turn').tap();
    await page.waitForFunction(() => Game.turnCount === 3 && !Game._endTurnRunning && !Game.inputLocked);
    await apply(page, 1);
    if (!(await page.locator(result).isVisible())) await apply(page, 2);
  }
  await expect(page.locator(result).getByRole('heading', { name: 'Objective cleared' })).toBeVisible();
  await expect(page.locator(result)).toContainText('Personal best');
  expect(await page.evaluate(() => window.__MVM_NATIVE_STORAGE__.local.getItem('mvm_seen'))).toBe('{"preserved":true}');
  expect(await page.evaluate(() => window.__MVM_NATIVE_STORAGE__.local.getItem('mvm_save_v1__A'))).toBe(campaign);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: () => Promise.reject(new Error('Native share unavailable')) });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('Clipboard permission denied')) } });
  });
  await page.getByRole('button', { name: 'Share result' }).tap();
  const share = page.locator('#run-share-dialog');
  await expect(share.getByRole('textbox', { name: 'Game link' })).toHaveValue(/\?encounter=guard-line-v1$/);
  await share.getByRole('button', { name: 'Copy link' }).tap();
  await expect(share.getByRole('status')).toContainText('Link selected');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const shot = info.outputPath('share-encounter-result-360.png');
  await page.screenshot({ path: shot });
  await info.attach('share-encounter-result-360', { path: shot, contentType: 'image/png' });
  await page.getByRole('button', { name: 'Play again' }).tap();
  await expect(page.getByRole('heading', { name: 'Hold the Line' })).toBeVisible();
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hold the Line' })).toBeVisible();
  await page.context().setOffline(false);
  await page.getByRole('button', { name: 'Return to game' }).tap();
  await expect(page).not.toHaveURL(/encounter=/);
  await expect(page.locator('#intro-overlay')).toBeHidden();
  expect(await page.evaluate(() => Game.hasCampaignSave())).toBe(true);
});

test('boss drills teach real summon and Reality Shift resolution', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('mvm_settings_v1', JSON.stringify({ autoQTE: true, reducedMotion: true })));
  await page.goto('/');
  await openEncounter(page, '/?drill=hive-v1');
  await expect.poll(() => page.evaluate(() => Game.enemy.nextIntents[0].type)).toBe('summon_hive');
  await apply(page, 1, 1);
  expect(await page.evaluate(() => Game._encounterLeadDrone.currentHp)).toBeLessThanOrEqual(0);
  await page.locator('#btn-end-turn').tap();
  await expect(page.locator(result).getByRole('heading', { name: 'Objective cleared' })).toBeVisible({ timeout: 35000 });
  expect(await page.evaluate(() => Game.enemy.minions.filter(m => m.currentHp > 0).length)).toBe(5);
  await openEncounter(page, '/?drill=archivist-v1');
  await expect.poll(() => page.evaluate(() => Game.enemy.nextIntents[0].type)).toBe('reality_overwrite');
  await page.waitForTimeout(500);
  await page.locator('#btn-end-turn').tap();
  await page.waitForFunction(() => Game.turnCount === 2 && !Game._endTurnRunning && !Game.inputLocked);
  expect(await page.evaluate(() => !!Game.player.hasEffect('reality_shift'))).toBe(true);
  await apply(page, 1);
  await page.locator('#btn-end-turn').tap();
  await expect(page.locator(result).getByRole('heading', { name: 'Objective cleared' })).toBeVisible();
});

test('unknown encounter link returns to the original game entry', async ({ page }) => {
  await page.goto('/?encounter=unknown-v99');
  await expect(page.getByRole('heading', { name: 'Encounter unavailable' })).toBeVisible();
  await expect(page.locator(start)).toBeHidden();
  await page.getByRole('button', { name: 'Return to game' }).tap();
  await expect(page.getByRole('button', { name: 'Learn to play' })).toBeVisible();
});

test('touch selection in the first lesson keeps every other action gated', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('mvm_settings_v1', JSON.stringify({ selectAndApply: true })));
  await page.goto('/');
  await page.getByRole('button', { name: 'Learn to play' }).tap();
  await expect(page.locator('#first-launch-coach')).toContainText('You can also tap the die');
  const die = page.locator('#dice-container [data-die-id="0"]');
  await die.tap();
  const action = page.locator('#die-action-dialog');
  await expect(action).toBeVisible();
  await expect(action.getByRole('button', { name: 'Keep for reroll' })).toBeHidden();
  const snapshot = await action.evaluate(dialog => {
    const bounds = dialog.getBoundingClientRect();
    const apply = dialog.querySelector('[data-apply]').getBoundingClientRect();
    return { top: bounds.top, bottom: bounds.bottom, left: bounds.left, right: bounds.right,
      applyHeight: apply.height, viewport: { width: innerWidth, height: innerHeight } };
  });
  expect(snapshot.top).toBeGreaterThanOrEqual(0);
  expect(snapshot.left).toBeGreaterThanOrEqual(0);
  expect(snapshot.bottom).toBeLessThanOrEqual(snapshot.viewport.height);
  expect(snapshot.right).toBeLessThanOrEqual(snapshot.viewport.width);
  expect(snapshot.applyHeight).toBeGreaterThanOrEqual(44);
  const shot = info.outputPath('tutorial-select-apply-390.png');
  await page.screenshot({ path: shot });
  await info.attach('tutorial-select-apply-390', { path: shot, contentType: 'image/png' });
  await info.attach('tutorial-select-apply-390-bounds', { body: JSON.stringify(snapshot), contentType: 'application/json' });
  await action.getByRole('button', { name: 'Cancel' }).tap();
  await expect(action).toHaveCount(0);
  expect(await page.evaluate(() => Game.dicePool[0].used)).toBe(false);
  await die.tap();
  await action.getByRole('button', { name: 'Apply' }).tap();
  await expect(page.locator('#first-launch-coach')).toContainText('LESSON 2 OF 6');
});
