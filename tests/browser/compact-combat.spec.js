import { readFile } from 'node:fs/promises';
import { test, expect, storagePrefix } from './fixtures.js';
import { dragDie, readState } from './game-driver.js';
import { CAMPAIGN_SCHEMA_VERSION } from '../../src/services/save-sync.js';

const compactPhone = { width: 320, height: 568 };
const tutorialLessons = ['first-attack','shield-and-turn'];
test.use({ serviceWorkers: 'block' });

// Inspect the actual screen coordinates, including letterboxing. The preview is
// informational. A touch over it must still reach the field underneath.
async function readPreview(page) {
  const preview = page.locator('#intent-preview');
  await expect(preview).toHaveAttribute('aria-label', /\S/);
  await expect(preview.locator('.intent-hit, .intent-note, .intent-support').first()).toBeVisible();
  await expect(page.locator('#btn-inspect-enemy-move, #enemy-move-dialog, #btn-combat-log')).toHaveCount(0);
  const layout = await preview.evaluate(element => {
    const rect = el => el.getBoundingClientRect().toJSON();
    const canvas = rect(Game.canvas), sx = canvas.width / 1080, sy = canvas.height / 1920;
    const point = (x, y) => ({ x: canvas.left + sx * x, y: canvas.top + sy * y });
    const moves = [...element.querySelectorAll('.intent-hit, .intent-note, .intent-support')].map(move => {
      const box = rect(move);
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      return { box, x, y, label: move.textContent, through: document.elementFromPoint(x, y) === Game.canvas };
    });
    const buttons = ['#btn-loadout', '#btn-settings'].map(selector => {
      const button = document.querySelector(selector);
      const box = rect(button);
      return { selector, box, nativeHit: button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) };
    });
    const bar = rect(document.querySelector('.sector-turn-group'));
    const bottom = Math.max(bar.bottom, ...buttons.map(b => b.box.bottom));
    const original = [Game.mouseX, Game.mouseY];
    const drones = Game.enemy.minions.map(m => {
      const { x, y } = point(m.x, m.y);
      const hp = point(m.x, m.y - m.radius - 46);
      Game.mouseX = m.x;
      Game.mouseY = m.y;
      return { x, y, hp, gap: hp.y - bottom,
        visible: document.elementFromPoint(x, y) === Game.canvas && Game.getDropTarget() === m,
        clearOfMoves: moves.every(({box}) => x + 48*sx < box.left || x - 48*sx > box.right
          || hp.y > box.bottom || y + m.radius*sy < box.top) };
    });
    [Game.mouseX, Game.mouseY] = original;
    return { shell: rect(document.querySelector('#game-container')), canvas, bottom, moves, drones, buttons };
  });
  expect(layout.moves.length).toBeGreaterThan(0);
  for (const { box, label, through } of layout.moves) {
    expect(through, JSON.stringify({ label, box })).toBe(true);
    expect(box.left, label).toBeGreaterThan(layout.shell.left);
    expect(box.right, label).toBeLessThan(layout.shell.right);
    expect(box.bottom, label).toBeLessThan(layout.shell.bottom);
    expect(box.top - layout.bottom, label).toBeGreaterThan(4);
  }
  return layout;
}

for (const [name, sector, type] of [['HIVE PROTOCOL', 4, 'boss'], ['Silent Observer', 5, 'combat']]) {
  test(name + ' shows its opening rule and leaves the field reachable', async ({ page }, testInfo) => {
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
        textScale: 140, highContrast: true, colorblind: 'deuteranopia'
      }));
      localStorage.setItem(prefix + 'mvm_save_v1__A', JSON.stringify(save));
    }, { save, prefix: storagePrefix });
    await page.goto('/');
    await expect(page.locator('#intro-overlay')).toHaveCount(0, { timeout: 20000 });
    await expect(page.locator('.class-briefing-overlay')).toHaveCount(0);
    await page.waitForFunction(name => Game.enemy?.name === name && Game.turnCount === 1
      && !Game.inputLocked && !document.querySelector('.die-entering'), name, { timeout: 20000 });
    const status = page.locator('#boss-combat-status');
    await expect(status).toContainText(type === 'boss' ? 'Marked drone' : 'Watching your first die');
    if (type === 'boss') {
      const marks = await page.evaluate(() => Game.enemy.minions.map(m => m.getEffectiveDamage()));
      expect(marks).toEqual([10, 7, 7, 7, 7]);
      await expect(status).toContainText('6 damage');
    } else {
      expect(await page.evaluate(() => Game.enemy.nextIntents.map(i => i.type))).toEqual(['observer_wait']);
    }
    for (const [width, height] of [[320, 568], [360, 800], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const bounds = await readPreview(page);
      const filename = 'sector-' + sector + '-warning-' + width;
      const path = testInfo.outputPath(filename + '.png');
      await page.screenshot({ path });
      await testInfo.attach(filename, { path, contentType: 'image/png' });
      await testInfo.attach(filename + '-bounds', { body: JSON.stringify(bounds), contentType: 'application/json' });
      if (type === 'boss') expect(bounds.drones).toHaveLength(5);
      for (const drone of bounds.drones) {
        expect(drone.gap, JSON.stringify(drone)).toBeGreaterThan(2);
        expect(drone.visible && drone.clearOfMoves, JSON.stringify(drone)).toBe(true);
      }
    }
    const preview = page.locator('#intent-preview');
    if (type === 'boss') await expect(preview.locator('.intent-hit[data-target="player"]')).toBeVisible();
    else await expect(preview.locator('.intent-note')).toContainText(/first die/i);
  });
}

test('both lessons show the action without scrolling on a compact enlarged-text phone', async ({ context }, testInfo) => {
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
      await expect(coach).toContainText(`LESSON ${roomIndex + 1} OF 2`, { timeout: 20000 });
      await expect(coach).toHaveCSS('opacity', '1');
      await expect(page.locator('#btn-settings')).toBeHidden();
      await expect(page.locator('#intro-overlay')).toHaveCount(0);
      const incoming = page.locator('#intent-preview .intent-hit');
      if (roomIndex === 0) {
        await expect(incoming).toHaveCount(0);
      } else {
        await expect(incoming).toBeVisible();
        await expect(incoming).toHaveText('4');
        await expect(incoming).toHaveAttribute('data-target', 'player');
        const gap = await incoming.evaluate(mark => {
          const bounds = mark.getBoundingClientRect();
          const canvas = Game.canvas.getBoundingClientRect();
          const edge = (entity, side) => canvas.top + (entity.y + side * entity.radius) * canvas.height / 1920;
          return Math.min(bounds.top - edge(Game.enemy, 1), edge(Game.player, -1) - bounds.bottom);
        });
        expect(gap).toBeGreaterThan(4);
      }
      const bounds = await coach.evaluate(coach => {
        const rect = element => element.getBoundingClientRect().toJSON();
        const action = coach.querySelector('.first-launch-action');
        const detail = coach.querySelector('.first-launch-instructions');
        const header = coach.querySelector('h2');
        const range = document.createRange();
        range.selectNodeContents(action);
        const lineBoxes = Array.from(range.getClientRects(), line => line.toJSON());
        const shell = document.getElementById('game-container');
        const canvas = rect(Game.canvas);
        const shipBottom = canvas.top + (Game.player.y + Game.player.radius) * canvas.height / 1920;
        return { shell: rect(shell), card: rect(coach), action: rect(action), header: rect(header), detail: rect(detail),
          hand: rect(document.getElementById('dice-container')), shipBottom,
          detailHeight: detail.scrollHeight, lineBoxes, initialScroll: detail.scrollTop };
      });
      expect(bounds.card.bottom).toBeLessThanOrEqual(bounds.shell.bottom);
      expect(bounds.hand.top - bounds.shipBottom).toBeGreaterThanOrEqual(8);
      expect(bounds.card.top - bounds.hand.bottom).toBeGreaterThanOrEqual(12);
      expect(bounds.initialScroll).toBe(0);
      expect(bounds.header.bottom).toBeLessThan(bounds.action.top);
      expect(bounds.action.height).toBeGreaterThan(0);
      expect(bounds.detailHeight, roomId + ' explanation fits').toBeLessThanOrEqual(Math.ceil(bounds.detail.height) + 1);
      await expect(page.locator('.die-entering')).toHaveCount(0);
      const labels = await page.locator('.first-launch-die-label').evaluateAll(els => els.map(el => {
        const chip = el.parentElement.querySelector('.die-cost');
        return { text: el.textContent, overflow: el.scrollWidth - el.clientWidth,
          gap: chip ? el.getBoundingClientRect().top - chip.getBoundingClientRect().bottom : null };
      }));
      expect(labels.length).toBeGreaterThan(0);
      expect(labels.map(label => label.text)).toEqual([roomIndex === 0 ? 'ATTACK' : 'DEFEND']);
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

for (const width of [360, 390]) {
  test('the drone lesson keeps its cue on the live hand and clears wrong drops at ' + width + 'px', async ({ page }, info) => {
    test.setTimeout(90000);
    const selectAndApply = width === 390;
    await page.setViewportSize({ width, height: width === 360 ? 800 : 844 });
    await page.addInitScript(({ prefix, selectAndApply }) => {
      localStorage.setItem(prefix + 'mvm_first_launch_v1', JSON.stringify({ v: 1, roomIndex: 1, roomId: 'shield-and-turn' }));
      localStorage.setItem(prefix + 'mvm_settings_v1', JSON.stringify({
        selectAndApply, handedness: selectAndApply ? 'left' : 'right'
      }));
    }, { prefix: storagePrefix, selectAndApply });
    await page.goto('/');
    const coach = page.locator('#first-launch-coach');
    const cue = coach.locator('.first-launch-action:visible');
    const target = slot => page.locator('#dice-container .die[data-slot="' + slot + '"]:not(.used)');
    const check = async (slot, name) => {
      const end = slot === 'end';
      await expect(cue).toContainText(end ? 'END TURN' : slot.toUpperCase());
      await expect(coach).toHaveCSS('opacity', '1');
      await expect(page.locator('.die-entering')).toHaveCount(0);
      await expect(page.locator('#tutorial-spotlight')).toBeVisible();
      const button = end ? page.locator('#btn-end-turn') : target(slot);
      const measure = () => button.evaluate(button => {
        const rect = element => element.getBoundingClientRect().toJSON();
        const focus = rect(button);
        const x = focus.left + focus.width / 2, y = focus.top + focus.height / 2;
        const ring = rect(document.getElementById('tutorial-spotlight'));
        const canvas = rect(Game.canvas);
        const ship = unit => canvas.top + (unit.y + unit.radius) * canvas.height / 1920;
        return { focus, ring, shell: rect(document.getElementById('game-container')),
          hand: rect(document.getElementById('dice-container')), card: rect(document.getElementById('first-launch-coach')),
          fleetBottom: Math.max(...[Game.player, Game.enemy, ...Game.player.minions].map(ship)),
          reachable: button.contains(document.elementFromPoint(x, y)),
          alignment: Math.max(Math.abs(x - ring.x - ring.width / 2), Math.abs(y - ring.y - ring.height / 2)) };
      });
      await expect.poll(async () => (await measure()).alignment).toBeLessThanOrEqual(3);
      const bounds = await measure();
      expect(bounds.reachable).toBe(true);
      expect(bounds.alignment).toBeLessThanOrEqual(3);
      expect(Math.min(bounds.focus.width, bounds.focus.height)).toBeGreaterThanOrEqual(44);
      expect(bounds.card.top - bounds.hand.bottom).toBeGreaterThanOrEqual(12);
      expect(bounds.card.top - bounds.ring.bottom).toBeGreaterThanOrEqual(4);
      expect(bounds.card.bottom).toBeLessThanOrEqual(bounds.shell.bottom);
      expect(bounds.hand.top - bounds.fleetBottom).toBeGreaterThanOrEqual(8);
      if (name) {
        const id = 'lesson-2-' + name + '-' + width;
        const path = info.outputPath(id + '.png');
        await page.screenshot({ path });
        await info.attach(id, { path, contentType: 'image/png' });
        await info.attach(id + '-bounds', { body: JSON.stringify(bounds), contentType: 'application/json' });
      }
    };
    const play = async slot => {
      await check(slot);
      if (selectAndApply) {
        await target(slot).tap();
        await expect(page.locator('#die-action-description')).not.toContainText(/reroll/i);
        await page.locator('#die-action-dialog [data-apply]').tap();
      } else {
        const die = (await readState(page)).dice.find(die => die.slot === slot);
        await dragDie(page, die.id, slot === 'minion' ? { x: 540, y: 950 } : slot === 'attack' ? 'enemy' : 'player');
      }
    };
    const incoming = page.locator('#intent-preview .intent-hit[data-target="player"]');
    await check('defend','drone');
    await expect(incoming).toHaveText('4');
    if (!selectAndApply) {
      await dragDie(page,0,'enemy');
      await expect(coach.locator('.first-launch-feedback')).toContainText(/cyan|yourself/i);
      await expect(cue).toHaveCount(0);
    }
    if (selectAndApply) await play('defend');
    else await dragDie(page,0,'player');
    await check('end','shield');
    await expect(incoming).toHaveText('4');
    const shieldGap = await incoming.evaluate(mark => {
      const canvas = Game.canvas.getBoundingClientRect();
      // The prison's Shield readout is drawn on the canvas at y - 200 in 46px type.
      const shieldTop = canvas.top + (Game.player.y - 246) * canvas.height / 1920;
      return shieldTop - mark.getBoundingClientRect().bottom;
    });
    expect(shieldGap).toBeGreaterThan(1);
    await expect(coach.locator('.first-launch-feedback')).toHaveCount(0);
    await page.locator('#btn-end-turn').tap();
    await expect(page.locator('#phase-banner')).toHaveClass(/active/);
    await expect(cue).toHaveCount(0);
    await expect(page.locator('#tutorial-spotlight')).toBeHidden();
    await expect(target('attack')).toBeVisible({ timeout: 20000 });
    await expect(coach).not.toHaveClass(/coach-resolving/);
    await expect(page.locator('.die-entering')).toHaveCount(0);
    await check('attack','counter');
    await expect(incoming).toBeHidden();
    if (!selectAndApply) {
      await expect(page.locator('#btn-settings')).toBeHidden();
      await page.keyboard.press('Escape');
      await page.locator('#btn-all-settings').tap();
      await page.locator('#settings-tab-display').tap();
      await page.locator('#sld-text-scale').press('End');
      await expect(page.locator('#sld-text-scale')).toHaveValue('140');
      await page.locator('#btn-resume').tap();
      await expect(page.locator('#modal-settings')).toBeHidden();
    }
    await page.setViewportSize(compactPhone);
    await check('attack', 'resized');
    await play('attack');
    await expect(page.locator('#screen-char-select.active')).toBeVisible();
    await expect(coach).toHaveCount(0);
    await expect(page.locator('#intent-preview')).toBeHidden();
  });
}

test('compact combat toolbar keeps Settings, Quick Rules and the field reachable through intent markers', async ({ page }, testInfo) => {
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
    localStorage.setItem(prefix + 'mvm_settings_v1', JSON.stringify({ textScale: 140 }));
    localStorage.setItem(prefix + 'mvm_save_v1__A', JSON.stringify(snapshot));
  }, { prefix: storagePrefix, snapshot });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#intro-overlay')).toHaveCount(0, { timeout: 25000 });
  await expect.poll(() => page.evaluate(() => Game.enemy?.name), { timeout: 20000 }).toBe('THE COMPILER');
  await expect(page.locator('.class-briefing-overlay')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => Game.turnCount > 0 && !Game.inputLocked), { timeout: 20000 }).toBe(true);
  for (const profile of [compactPhone, { width: 360, height: 640 }, { width: 390, height: 664 }]) {
    await page.setViewportSize(profile);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const layout = await readPreview(page);
    for (const { box, nativeHit } of layout.buttons) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.right).toBeLessThanOrEqual(layout.canvas.right);
      expect(nativeHit).toBe(true);
    }
    await expect(page.locator('#boss-combat-status')).toContainText('Recompile');
    const { x, y } = layout.moves[0];
    await page.touchscreen.tap(x, y);
    await expect(page.locator('#tooltip')).toBeHidden();
    expect(await page.evaluate(() => Game.enemy.showIntent)).toBe(true);
    const file = testInfo.outputPath(`compiler-${profile.width}-compact.png`);
    await page.screenshot({ path: file, timeout: 15000 });
    await testInfo.attach(`compiler-${profile.width}-compact`, { path: file, contentType: 'image/png' });
    await testInfo.attach(`compiler-${profile.width}-bounds`, { body: JSON.stringify(layout), contentType: 'application/json' });
    await page.locator('#btn-settings').tap();
    await expect(page.locator('#modal-settings')).toBeVisible();
    await page.locator('#btn-glossary').tap();
    await expect(page.getByRole('dialog', { name: 'QUICK RULES' })).toBeVisible();
    await page.getByRole('button', { name: 'Close glossary' }).tap();
    await expect(page.locator('#btn-glossary')).toBeFocused();
    await page.locator('#btn-resume').tap();
    await expect(page.locator('#modal-settings')).toBeHidden();
    await expect(page.locator('#intent-preview')).toBeVisible();
  }
});
