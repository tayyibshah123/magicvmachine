import { readFile } from 'node:fs/promises';
import { test, expect, storagePrefix } from './fixtures.js';
import { CAMPAIGN_SCHEMA_VERSION } from '../../src/services/save-sync.js';

const compactPhone = { width: 320, height: 568 };
const tutorialLessons = ['first-attack', 'shield-and-turn', 'optional-timing', 'keep-and-reroll', 'mana-and-skill', 'ally-and-apply'];
test.use({ serviceWorkers: 'block' });

for (const [name, sector, type] of [['HIVE PROTOCOL', 4, 'boss'], ['Silent Observer', 5, 'combat']]) {
  test(name + ' shows its opening rule and responds to an inspected choice', async ({ page }, testInfo) => {
    test.setTimeout(90000);
    const save = JSON.parse(await readFile(new URL('./returning-save.json', import.meta.url), 'utf8'));
    const node = save.map.nodes[1];
    Object.assign(node, { type, enemyName: name });
    Object.assign(save, { v: CAMPAIGN_SCHEMA_VERSION, sector, currentIdx: node.id,
      checkpoint: { kind: 'combat', nodeId: node.id, type, enemyName: name } });
    save.map.currentIdx = node.id;
    await page.addInitScript(({ save, prefix }) => {
      localStorage.setItem(prefix + 'mvm_first_run_done', '1');
      localStorage.setItem(prefix + 'mvm_settings_v1', JSON.stringify({
        textScale: 140, highContrast: true, colorblind: 'deuteranopia', autoQTE: true
      }));
      localStorage.setItem(prefix + 'mvm_save_v1__A', JSON.stringify(save));
    }, { save, prefix: storagePrefix });
    await page.goto('/');
    await expect(page.locator('#intro-overlay')).toHaveCount(0, { timeout: 20000 });
    await page.getByRole('button', { name: 'FIGHT', exact: true }).tap({ timeout: 15000 });
    await page.waitForFunction(name => Game.enemy?.name === name && Game.turnCount === 1
      && !Game.inputLocked && !document.querySelector('.die-entering'), name, { timeout: 20000 });
    const status = page.locator('#boss-combat-status');
    await expect(status).toContainText(type === 'boss' ? 'Marked drone' : 'Watching your first die');
    if (type === 'boss') {
      const marks = await page.evaluate(() => Game.enemy.minions.map(m => m.getEffectiveDamage()));
      expect(marks).toEqual([10, 7, 7, 7, 7]);
      await expect(status).toContainText('10 damage');
    } else {
      expect(await page.evaluate(() => Game.enemy.nextIntents.map(i => i.type))).toEqual(['observer_wait']);
    }
    for (const [width, height] of [[320, 568], [360, 800], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const bounds = await status.evaluate(element => {
        const rect = el => el.getBoundingClientRect().toJSON();
        const canvas = rect(Game.canvas), sx = canvas.width / 1080, sy = canvas.height / 1920;
        const point = (x, y) => ({ x: canvas.left + sx * x, y: canvas.top + sy * y });
        const enemy = Game.enemy;
        const bar = rect(document.querySelector('.sector-turn-group'));
        const inspect = rect(document.querySelector('#btn-inspect-enemy-move'));
        const moves = enemy.nextIntents.map((intent, i) => {
          const box = Game._enemyIntentHitRect(enemy, enemy.nextIntents.length, i, intent);
          const { x, y } = point(box.x, box.y);
          return { ...box, reachable: document.elementFromPoint(x, y) === Game.canvas
            && Game._enemyIntentAt(enemy, box.x, box.y)?.index === i + 1 };
        });
        const original = [Game.mouseX, Game.mouseY];
        const drones = enemy.minions.map(m => {
          const { x, y } = point(m.x, m.y);
          const hp = point(m.x, m.y - m.radius - 46);
          Game.mouseX = m.x;
          Game.mouseY = m.y;
          return { x, y, hp, gap: hp.y - (x < canvas.left + canvas.width / 2 ? bar : inspect).bottom,
            visible: document.elementFromPoint(x, y) === Game.canvas && Game.getDropTarget() === m,
            clearOfMoves: moves.every(b => m.x + 48 < b.left || m.x - 48 > b.right || m.y - m.radius - 46 > b.bottom) };
        });
        [Game.mouseX, Game.mouseY] = original;
        return { status: rect(element), shell: rect(document.querySelector('#game-container')),
          inspect, moves, drones, overflow: element.scrollWidth - element.clientWidth };
      });
      const filename = 'sector-' + sector + '-warning-' + width;
      const path = testInfo.outputPath(filename + '.png');
      await page.screenshot({ path });
      await testInfo.attach(filename, { path, contentType: 'image/png' });
      await testInfo.attach(filename + '-bounds', { body: JSON.stringify(bounds), contentType: 'application/json' });
      expect(bounds.status.left).toBeGreaterThan(bounds.shell.left);
      expect(bounds.status.right).toBeLessThan(bounds.shell.right);
      expect(bounds.overflow).toBeLessThanOrEqual(1);
      expect(bounds.status.top - bounds.inspect.bottom).toBeGreaterThan(4);
      expect(bounds.moves.length).toBeGreaterThan(0);
      expect(bounds.moves.every(move => move.reachable)).toBe(true);
      if (type === 'boss') expect(bounds.drones).toHaveLength(5);
      for (const drone of bounds.drones) {
        expect(drone.gap, JSON.stringify(drone)).toBeGreaterThan(2);
        expect(drone.visible && drone.clearOfMoves, JSON.stringify(drone)).toBe(true);
      }
    }
    await page.getByRole('button', { name: 'Inspect move' }).tap();
    const details = page.locator('#enemy-move-dialog');
    await expect(details).toBeVisible();
    if (type === 'combat') await expect(details).toContainText('first die');
    await details.locator('header button').tap();
    await expect(details).toBeHidden();
    await expect(status).toBeVisible();
  });
}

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
      expect(bounds.detailHeight, roomId + ' explanation fits').toBeLessThanOrEqual(Math.ceil(bounds.detail.height) + 1);
      await expect(page.locator('.die-entering')).toHaveCount(0);
      const labels = await page.locator('.first-launch-die-label').evaluateAll(els => els.map(el => {
        const chip = el.parentElement.querySelector('.die-cost');
        return { text: el.textContent, overflow: el.scrollWidth - el.clientWidth,
          gap: chip ? el.getBoundingClientRect().top - chip.getBoundingClientRect().bottom : null };
      }));
      expect(labels.length).toBeGreaterThan(0);
      if (roomId === 'mana-and-skill') expect(labels.map(label => label.text)).toEqual(['MANA', 'MANA', 'SKILL']);
      for (const label of labels) {
        expect(label.overflow, label.text).toBeLessThanOrEqual(1);
        if (label.gap !== null) expect(label.gap).toBeGreaterThanOrEqual(2);
      }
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
