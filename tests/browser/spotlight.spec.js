import { createRequire } from 'node:module';
import { test, expect, storagePrefix } from './fixtures.js';
import { configureEncounter, dragDie, openGame } from './game-driver.js';
import { readPaint } from '../helpers/paint.js';

const darkReader = createRequire(import.meta.url).resolve('darkreader');

async function nightMode(page) {
  await page.addScriptTag({ path: darkReader });
  await page.evaluate(() => DarkReader.enable());
  await expect(page.locator('html')).toHaveAttribute('data-darkreader-mode', 'dynamic');
  await expect(page.locator('style.darkreader--sync').first()).toBeAttached();
}

// The spotlight can hide a fully tappable control. Measure the composited screen
// before touching it, separately from the duplicate die that floats above it.
async function inspect(page, info, control, name, ghost = false) {
  const { boxes, clip } = await control.evaluate((target, ghost) => {
    const rect = el => el.getBoundingClientRect().toJSON();
    const label = target.querySelector('.first-launch-die-label')
      || document.querySelector('#first-launch-coach .first-launch-action strong');
    const boxes = { icon: rect(target.querySelector('svg')), label: rect(label) };
    const focus = rect(ghost ? target : document.getElementById('tutorial-spotlight'));
    const top = Math.floor(focus.top);
    const bottom = Math.ceil(Math.max(focus.bottom, boxes.label.bottom));
    const clip = { x: 0, y: top, width: innerWidth, height: bottom - top };
    if (!ghost) {
      for (const [index, x] of [focus.left, focus.right - 12].entries()) {
        boxes['top' + index] = { x, y: focus.top, width: 12, height: 12 };
        boxes['bottom' + index] = { x, y: focus.bottom - 12, width: 12, height: 12 };
      }
    }
    return { boxes, clip };
  }, ghost);
  const png = await page.screenshot({ clip });
  const paint = await readPaint(page, png, boxes, clip);
  await info.attach(name, { body: png, contentType: 'image/png' });
  await info.attach(name + '-pixels', { body: JSON.stringify({ boxes, paint }), contentType: 'application/json' });
  for (const part of ['icon', 'label']) {
    expect.soft(paint[part].light, name + ' ' + part + ' has visible strokes').toBeGreaterThan(.04);
    expect.soft(paint[part].dark, name + ' ' + part + ' has contrast').toBeGreaterThan(.1);
  }
  if (!ghost) {
    for (const corner of ['top0', 'top1', 'bottom0', 'bottom1']) {
      expect.soft(paint[corner].gold, name + ' spotlight ' + corner).toBeGreaterThan(.2);
    }
  }
  return paint;
}

async function cancelDrag(page, info, die) {
  // Playwright has no cross-engine touchcancel gesture. Use the same pointer ID
  // throughout the interruption to exercise the real drag and cleanup handlers.
  const { x, y, width, height } = await die.boundingBox();
  const touch = { pointerId: 19, isPrimary: true, pointerType: 'touch', buttons: 1,
    clientX: x + width / 2, clientY: y + height / 2 };
  await die.dispatchEvent('pointerdown', touch);
  await die.dispatchEvent('pointermove', { ...touch, clientY: y - 100 });
  const ghost = page.locator('body > .die');
  await expect.poll(async () => (await ghost.boundingBox())?.y ?? Infinity).toBeLessThan(y - 50);
  await inspect(page, info, ghost, 'attack-drag', true);
  await die.dispatchEvent('pointercancel', { ...touch, buttons: 0 });
  await expect(ghost).toHaveCount(0);
}

async function play(page, die, target) {
  if (page.context().browser().browserType().name() === 'chromium') {
    return dragDie(page, await die.getAttribute('data-die-id'), target);
  }
  // WebKit has no CDP touch stream. Drag using its native pointer implementation.
  const point = await page.evaluate(target => {
    const { width, height } = Game.canvas.getBoundingClientRect();
    return { x: Game[target].x * width / 1080, y: Game[target].y * height / 1920 };
  }, target);
  await die.dragTo(page.locator('#gameCanvas'), { targetPosition: point });
}

test.use({ serviceWorkers: 'block', deviceScaleFactor: 3 });

test('Night Mode keeps enemy warnings and damage readable @quick', async ({ page }, info) => {
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId: 'arcanist', minions: [] });
  const host = page.locator('#intent-preview');
  await page.evaluate(() => {
    Game.enemy.nextIntents = [{ type: 'summon' }, { type: 'attack', val: 4 }, { type: 'attack', val: 2 }];
    Game._syncIntentPreview();
  });
  await expect(host.locator('.intent-note')).toHaveText('Summon an ally');
  await expect(host.locator('.intent-hit')).toHaveText('2 + 1');

  async function check(name) {
    await expect(host.locator('svg')).toHaveCSS('opacity', '1');
    await page.evaluate(() => document.fonts.ready);
    // Sample inside the text boxes. A bright border or arrow must not count as readable text.
    const boxes = await host.locator('text').evaluateAll(items => Object.fromEntries(
      items.map(item => [item.textContent, item.getBoundingClientRect().toJSON()])));
    const png = await page.screenshot();
    const paint = await readPaint(page, png, boxes, undefined, { high: 190, low: 80 });
    await info.attach(name, { body: png, contentType: 'image/png' });
    await info.attach(name + '-pixels', { body: JSON.stringify({ boxes, paint }), contentType: 'application/json' });
    for (const [text, sample] of Object.entries(paint)) {
      expect.soft(sample.dark, name + ' dark backing behind ' + text).toBeGreaterThan(.45);
      expect.soft(sample.light, name + ' visible strokes in ' + text).toBeGreaterThan(.05);
    }
  }

  await check('intent-original-390');
  await nightMode(page);
  await check('intent-night-390');
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => {
    Game.enemy.nextIntents = [{ type: 'shield', val: 8 }, { type: 'attack', val: 9 }];
    Game._syncIntentPreview();
  });
  await expect(host.locator('.intent-support')).toHaveText('+8');
  await expect(host.locator('.intent-hit')).toHaveText('5');
  await check('intent-night-360');
  await page.evaluate(() => document.body.classList.add('high-contrast'));
  await check('intent-night-contrast-360');
});

for (const { width, height, reducedMotion, night } of [
  { width: 428, height: 749, reducedMotion: false, night: true },
  { width: 360, height: 800, reducedMotion: true, night: true },
  { width: 390, height: 844, reducedMotion: false, night: true },
  { width: 390, height: 844, reducedMotion: true, night: false }
]) {
  const mode = night ? 'Night Mode' : 'Original colours';
  const quick = night && width === 428 ? ' @quick' : '';
  test(mode + ' tutorial controls stay readable at ' + width + 'px' + quick, async ({ page }, info) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height });
    await page.addInitScript(({ prefix, reducedMotion }) => {
      localStorage.setItem(prefix + 'mvm_settings_v1', JSON.stringify({ reducedMotion }));
    }, { prefix: storagePrefix, reducedMotion });
    const die = page.locator('#dice-container .die:not(.used)');
    const end = page.locator('#btn-end-turn');
    const coach = page.locator('#first-launch-coach');
    const check = async (text, name) => {
      const control = text === 'END TURN' ? end : die;
      await expect(coach.locator('.first-launch-action:visible strong')).toHaveText(text, { timeout: 20000 });
      await expect(coach).toHaveCSS('opacity', '1');
      await expect(control).toHaveCSS('opacity', '1');
      if (control === die) await expect(die.locator('.first-launch-die-label')).toHaveText(text);
      await expect(page.locator('#tutorial-spotlight:not(.hidden)')).toBeVisible();
      const original = await inspect(page, info, control, name);
      if (name === 'attack' || name === 'defend') {
        const toggle = value => page.evaluate(value => {
          Game._userReducedMotion = value;
          Game._syncReducedMotion();
        }, value);
        await toggle(!reducedMotion);
        try {
          const other = await inspect(page, info, control, name + '-motion-toggle');
          for (const part of ['icon','label']) {
            expect(Math.abs(original[part].light - other[part].light), part + ' resting strokes').toBeLessThan(.04);
          }
        } finally { await toggle(reducedMotion); }
      }
    };

    await page.goto('/');
    if (night) await nightMode(page);
    await page.locator('#btn-intro-continue').tap();
    await check('ATTACK', 'attack');
    expect(await page.locator('body').evaluate(el => el.classList.contains('reduced-motion'))).toBe(reducedMotion);
    await cancelDrag(page, info, die);
    await check('ATTACK', 'attack-cancelled');
    await play(page, die, 'enemy');
    await check('DEFEND', 'defend');
    await page.reload();
    if (night) await nightMode(page);
    await check('DEFEND', 'defend-resumed');
    await play(page, die, 'player');
    await check('END TURN', 'end-turn');
    await end.tap();
    await check('ATTACK', 'counter');
    await play(page, die, 'enemy');
    await expect(page.locator('#screen-char-select')).toHaveClass(/active/, { timeout: 20000 });
    await expect(page.locator('#tutorial-spotlight:not(.hidden)')).toHaveCount(0);
  });
}
