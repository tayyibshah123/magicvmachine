import { test, expect, storagePrefix } from './fixtures.js';
import { readFile } from 'node:fs/promises';
import { CAMPAIGN_SCHEMA_VERSION } from '../../src/services/save-sync.js';
import { makeRunRules } from '../../src/services/run-rules.js';

const campaign = await readFile(new URL('./returning-save.json', import.meta.url), 'utf8');
const savedRun = JSON.stringify({ ...JSON.parse(campaign), v: CAMPAIGN_SCHEMA_VERSION,
  runRules: makeRunRules(), checkpoint: null, runStartedAt: 1760000000000 });

for (const query of ['encounter=guard-line-v1', 'drill=hive-v1', 'drill=archivist-v1']) {
  test('retired ' + query + ' link resumes the original campaign', async ({ page }) => {
    await page.addInitScript(({ savedRun, prefix }) => {
      if (!sessionStorage.getItem('mvm_qa_retired_link_seeded')) {
        sessionStorage.setItem('mvm_qa_retired_link_seeded', '1');
        localStorage.setItem(prefix + 'mvm_campaign_state_v1', 'adopted');
        localStorage.setItem(prefix + 'mvm_save_v1__A', savedRun);
        localStorage.setItem(prefix + 'mvm_sparks', '39');
        localStorage.setItem(prefix + 'mvm_sparks_lifetime', '39');
        localStorage.setItem(prefix + 'mvm_frag_to_spark_migrated', '1');
      }
    }, { savedRun, prefix: storagePrefix });
    const readSave = () => page.evaluate(() => {
      const local = localStorage;
      return { raw: local.getItem('mvm_save_v1__A'), sparks: local.getItem('mvm_sparks'), hp: Game.player.currentHp };
    });
    await page.goto('/');
    await expect(page.locator('#screen-map')).toBeVisible();
    await expect(page.locator('#intro-overlay')).toBeHidden();
    // Normal map entry serialises the save, so compare to that settled checkpoint.
    const baseline = await readSave();
    expect(baseline).toMatchObject({ sparks: '39', hp: 30 });
    expect(JSON.parse(baseline.raw)).toMatchObject({ currentIdx: 'start', fragments: 12, runStartedAt: 1760000000000 });
    await page.goto('/?' + query + '&src=pwa');
    await expect(page).toHaveURL(/\/\?src=pwa$/);
    await expect(page.locator('#screen-map')).toBeVisible();
    await expect(page.locator('#intro-overlay')).toBeHidden();
    expect(await readSave()).toEqual(baseline);
  });
}

for (const width of [360, 390]) {
  test('retired links keep first launch and its menu controls available at ' + width + 'px', async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 360 ? 740 : 844 });
    await page.goto(width === 360 ? '/?encounter=unknown-v99' : '/?drill=hive-v1');
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole('button', { name: 'Learn to play' }).tap();
    await expect(page.locator('#first-launch-coach')).toContainText('LESSON 1 OF 2');
    await page.evaluate(() => Game.saveAndReturn());
    const menu = page.locator('#screen-start');
    await expect(menu).toHaveCSS('opacity', '1');
    const tutorial = menu.getByRole('button', { name: /^Tutorial/ });
    const settings = menu.getByRole('button', { name: 'Settings' });
    await expect(tutorial).toBeVisible();
    await expect(settings).toBeVisible();
    await expect(page.locator('#btn-short-encounter, #btn-encounter-practice, #btn-defeat-drill, #analytics-consent-banner')).toHaveCount(0);
    const measure = locator => locator.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const top = document.elementFromPoint(rect.x + rect.width * 0.5, rect.y + rect.height * 0.5);
      return { bounds: rect.toJSON(), viewport: { width: innerWidth, height: innerHeight }, reachable: element.contains(top) };
    });
    await expect.poll(async () => (await measure(tutorial)).reachable && (await measure(settings)).reachable).toBe(true);
    const bounds = { tutorial: await measure(tutorial), settings: await measure(settings) };
    for (const { bounds: rect, viewport } of Object.values(bounds)) {
      expect(rect.left).toBeGreaterThanOrEqual(0);
      expect(rect.top).toBeGreaterThanOrEqual(0);
      expect(rect.right).toBeLessThanOrEqual(viewport.width);
      expect(rect.bottom).toBeLessThanOrEqual(viewport.height);
    }
    const shot = info.outputPath('retired-modes-menu-' + width + '.png');
    await page.screenshot({ path: shot });
    await info.attach('retired-modes-menu-' + width, { path: shot, contentType: 'image/png' });
    await info.attach('retired-modes-menu-' + width + '-bounds', { body: JSON.stringify(bounds), contentType: 'application/json' });
    await settings.tap();
    await page.getByRole('button', { name: 'Close settings' }).tap();
    await tutorial.tap();
    const picker = page.getByRole('dialog', { name: 'Replay the tutorial' });
    await expect(picker.locator('button:not(.practice-cancel)')).toHaveCount(2);
    const lesson = width === 360 ? 1 : 2;
    await picker.getByRole('button', {name: new RegExp('^' + lesson + '\\s')}).tap();
    await expect(page.locator('#first-launch-coach')).toContainText('LESSON ' + lesson + ' OF 2');
    await expect(page.locator('#btn-settings')).toBeHidden();
    const exit = page.locator('.first-launch-exit');
    await expect(exit).toHaveCSS('opacity', '1');
    const boundsExit = await measure(exit);
    expect(boundsExit.reachable).toBe(true);
    expect(boundsExit.bounds.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: info.outputPath('exit-practice-' + width + '.png') });
    await exit.tap();
    await expect(menu).toHaveCSS('opacity', '1');
    await expect(settings).toBeVisible();
    await expect(exit).toHaveCount(0);
  });
}

test('touch selection in the first lesson keeps every other action gated', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('mvm_settings_v1', JSON.stringify({ selectAndApply: true })));
  await page.goto('/');
  await page.getByRole('button', { name: 'Learn to play' }).tap();
  await expect(page.locator('#first-launch-coach')).toContainText('Tap ATTACK, then Apply.');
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
  await expect(page.locator('#first-launch-coach')).toContainText('LESSON 2 OF 2');
});
