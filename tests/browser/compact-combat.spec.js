import { readFile } from 'node:fs/promises';
import { test, expect, storagePrefix } from './fixtures.js';
import { CAMPAIGN_SCHEMA_VERSION } from '../../src/services/save-sync.js';

const compactPhone = { width: 320, height: 568 };
const tutorialLessons = ['first-attack', 'shield-and-turn', 'optional-timing', 'keep-and-reroll', 'mana-and-skill', 'ally-and-apply'];
test.use({ serviceWorkers: 'block' });

test('all six lessons show the action without scrolling on a compact enlarged-text phone', async ({ context }, testInfo) => {
  test.setTimeout(90000);
  for (const [roomIndex, roomId] of tutorialLessons.entries()) {
    const page = await context.newPage();
    try {
      await page.setViewportSize(compactPhone);
      await page.addInitScript(({ prefix, roomIndex, roomId }) => {
        localStorage.setItem(prefix + 'mvm_settings_v1', JSON.stringify({ textScale: 140 }));
        localStorage.setItem(prefix + 'mvm_first_launch_v1', JSON.stringify({ v: 1, roomIndex, roomId }));
      }, { prefix: storagePrefix, roomIndex, roomId });
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      const coach = page.locator('#first-launch-coach');
      await expect(coach).toContainText(`LESSON ${roomIndex + 1} OF 6`, { timeout: 20000 });
      await expect(coach).toHaveCSS('opacity', '1');
      await expect(page.locator('#intro-overlay')).toHaveCount(0);
      const bounds = await coach.evaluate(coach => {
        const rect = element => element.getBoundingClientRect().toJSON();
        const action = coach.querySelector('.first-launch-action');
        const detail = coach.querySelector('.first-launch-instructions');
        const header = coach.querySelector('h2');
        const range = document.createRange();
        range.selectNodeContents(action);
        const lineBoxes = Array.from(range.getClientRects(), line => line.toJSON());
        const shell = document.getElementById('game-container');
        return { shell: rect(shell), card: rect(coach), action: rect(action), header: rect(header), detail: rect(detail),
          detailHeight: detail.scrollHeight, lineBoxes, initialScroll: detail.scrollTop };
      });
      expect(bounds.card.bottom).toBeLessThanOrEqual(bounds.shell.bottom);
      expect(bounds.initialScroll).toBe(0);
      expect(bounds.header.bottom).toBeLessThan(bounds.action.top);
      expect(bounds.detail.height).toBeGreaterThan(0);
      for (const line of bounds.lineBoxes) {
        expect(line.bottom).toBeLessThanOrEqual(bounds.card.bottom);
        expect(line.right).toBeLessThanOrEqual(bounds.card.right);
      }
      const shot = testInfo.outputPath(`compact-${roomId}.png`);
      await page.screenshot({ path: shot });
      await testInfo.attach(roomId, { path: shot, contentType: 'image/png' });
      await testInfo.attach(`${roomId}-bounds`, { body: JSON.stringify(bounds), contentType: 'application/json' });
    } finally {
      await page.close();
    }
  }
});

test('compact combat toolbar preserves Settings and boss intent touch targets', async ({ page, context }, testInfo) => {
  test.setTimeout(75000);
  const snapshot = JSON.parse(await readFile(new URL('./returning-save.json', import.meta.url), 'utf8'));
  const node = snapshot.map.nodes[1];
  Object.assign(node, { type: 'boss', enemyName: 'THE COMPILER' });
  Object.assign(snapshot, {
    v: CAMPAIGN_SCHEMA_VERSION, sector: 3, currentIdx: node.id,
    checkpoint: { kind: 'combat', nodeId: node.id, type: 'boss', enemyName: node.enemyName }
  });
  snapshot.map.currentIdx = node.id;
  await page.setViewportSize(compactPhone);
  await page.addInitScript(({ prefix, snapshot }) => {
    localStorage.setItem(prefix + 'mvm_first_run_done', '1');
    localStorage.setItem(prefix + 'mvm_analytics_consent', 'denied');
    localStorage.setItem(prefix + 'mvm_settings_v1', JSON.stringify({ textScale: 140, autoQTE: true }));
    localStorage.setItem(prefix + 'mvm_save_v1__A', JSON.stringify(snapshot));
  }, { prefix: storagePrefix, snapshot });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#intro-overlay')).toHaveCount(0, { timeout: 25000 });
  await expect.poll(() => page.evaluate(() => Game.enemy?.name), { timeout: 20000 }).toBe('THE COMPILER');
  await page.getByRole('button', { name: 'FIGHT', exact: true }).tap({ timeout: 15000 });
  await expect.poll(() => page.evaluate(() => Game.turnCount > 0 && !Game.inputLocked), { timeout: 20000 }).toBe(true);
  const touch = await context.newCDPSession(page);
  try {
    for (const profile of [compactPhone, { width: 360, height: 640 }, { width: 390, height: 664 }]) {
      await page.setViewportSize(profile);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const layout = await page.evaluate(() => {
        const rect = element => element.getBoundingClientRect().toJSON();
        const buttons = ['#btn-relics', '#btn-loadout', '#btn-combat-log', '#btn-settings'];
        const canvas = rect(Game.canvas);
        const enemy = Game.enemy;
        const count = enemy.nextIntents?.length || 0;
        const first = Game._enemyIntentHitRect(enemy, count, 0, enemy.nextIntents?.[0] || enemy.nextIntent);
        const x = canvas.x + first.x * canvas.width / 1080;
        const y = canvas.y + first.y * canvas.height / 1920;
        return { canvas, intent: { x, y, nativeHit: document.elementFromPoint(x, y) === Game.canvas },
          toolbar: rect(document.querySelector('.top-bar')),
          buttons: buttons.map(selector => {
            const button = document.querySelector(selector);
            const box = rect(button);
            return { selector, box, nativeHit: button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) };
          }) };
      });
      expect(layout.intent.nativeHit).toBe(true);
      for (const { box, nativeHit } of layout.buttons) {
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.right).toBeLessThanOrEqual(layout.canvas.right);
        expect(nativeHit).toBe(true);
      }
      const { x, y } = layout.intent;
      const tooltip = page.locator('#tooltip');
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
      const file = testInfo.outputPath(`compiler-${profile.width}-compact.png`);
      try {
        await expect(tooltip).toBeVisible();
        await expect(tooltip).toContainText(/the compiler/i);
        expect(await page.evaluate(() => Game.enemy.showIntent)).toBe(true);
        await page.screenshot({ path: file, timeout: 15000 });
      } finally { await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
      await testInfo.attach(`compiler-${profile.width}-compact`, { path: file, contentType: 'image/png' });
      await testInfo.attach(`compiler-${profile.width}-bounds`, { body: JSON.stringify(layout), contentType: 'application/json' });
      const inspect = page.getByRole('button', { name: 'Inspect move' });
      await inspect.tap();
      const intentDialog = page.getByRole('dialog', { name: 'Enemy intent' });
      await expect(intentDialog).toBeVisible();
      await expect(intentDialog.getByRole('heading', { name: 'THE COMPILER' })).toBeVisible();
      await expect(intentDialog).toContainText('Current status');
      await expect(intentDialog).toContainText('When After you end this turn.');
      await expect(intentDialog.getByRole('button', { name: 'Close enemy intent' })).toBeFocused();
      await expect(intentDialog).toHaveCSS('opacity', '1');
      const intentEvidence = await intentDialog.evaluate(dialog => {
        const rect = element => element.getBoundingClientRect().toJSON();
        const visibleControls = [...dialog.querySelectorAll('button')];
        return { box: rect(dialog), summary: rect(dialog.querySelector('.enemy-move-summary')),
          controls: visibleControls.map(control => {
            const box = rect(control);
            return { box, reachable: control.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) };
          }) };
      });
      expect(intentEvidence.box.left).toBeGreaterThanOrEqual(0);
      expect(intentEvidence.box.right).toBeLessThanOrEqual(profile.width);
      expect(intentEvidence.box.bottom).toBeLessThanOrEqual(profile.height);
      for (const { box, reachable } of intentEvidence.controls) {
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(reachable).toBe(true);
      }
      expect(intentEvidence.controls[0].box.bottom).toBeLessThan(intentEvidence.controls[1].box.top);
      const intentFile = testInfo.outputPath(`enemy-intent-${profile.width}.png`);
      await page.screenshot({ path: intentFile });
      await testInfo.attach(`enemy-intent-${profile.width}`, { path: intentFile, contentType: 'image/png' });
      await testInfo.attach(`enemy-intent-${profile.width}-bounds`, { body: JSON.stringify(intentEvidence), contentType: 'application/json' });
      await intentDialog.getByRole('button', { name: 'Quick Rules' }).tap();
      await expect(intentDialog).toBeHidden();
      await expect(page.getByRole('dialog', { name: 'QUICK RULES' })).toBeVisible();
      await page.getByRole('button', { name: 'Close glossary' }).tap();
      await expect(inspect).toBeFocused();
      await page.locator('#btn-settings').tap();
      await expect(page.locator('#modal-settings')).toBeVisible();
      await page.locator('#btn-resume').tap();
      await expect(page.locator('#modal-settings')).toBeHidden();
    }
  } finally { await touch.detach(); }
});
