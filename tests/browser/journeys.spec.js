import { readFile } from 'node:fs/promises';
import { test, expect, storagePrefix } from './fixtures.js';
import { dragDie, openGame, playUntil, readState, tap } from './game-driver.js';

test('fresh profile completes the tutorial and a normal combat through touch controls', async ({ page }, testInfo) => {
  test.setTimeout(15 * 60 * 1000);
  const events = [];
  try {
    await openGame(page);
    await playUntil(page, s => s.state === s.states.MAP && !s.breakout, { timeout: 600000, events });
    expect([...new Set(events.filter(s => s.breakout && s.room < 6).map(s => s.room))].sort())
      .toEqual([0, 1, 2, 3, 4, 5]);
    expect(await page.evaluate(() => localStorage.getItem('mvm_breakout_done'))).toBe('1');
    const firstMap = await readState(page);
    expect(firstMap.hp).toBeGreaterThan(0);
    expect(await page.evaluate(() => Game.map.nodes.find(n => n.status === 'available')?.enemyName)).toBe('Sentry Drone');
    let enteredCombat = false;
    let combatNode;
    let reachedReward = false;
    await playUntil(page, s => {
      if (s.state === s.states.COMBAT) { enteredCombat = true; combatNode = s.mapCurrentIdx; }
      if (s.state === s.states.REWARD) reachedReward = true;
      return enteredCombat && s.state === s.states.MAP;
    }, { timeout: 240000, events });
    expect(enteredCombat).toBe(true);
    expect(reachedReward).toBe(true);
    expect(await page.evaluate(id => Game.map.nodes.find(node => node.id === id)?.status, combatNode)).toBe('completed');
    if (!await page.evaluate(() => localStorage.getItem('mvm_analytics_consent'))) {
      await tap(page, '[data-consent="denied"]');
    }
    expect(await page.evaluate(() => localStorage.getItem('mvm_analytics_consent'))).toBe('denied');
  } finally {
    await testInfo.attach('journey-state-changes', { body: JSON.stringify(events, null, 2), contentType: 'application/json' });
  }
});

for (const width of [360, 390]) {
  test('first lesson has one attack and the next lesson survives refresh at ' + width + 'px', async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await page.waitForFunction(() => !!window.Game?.canvas);
    await captureActions(page, testInfo, 'learn-to-play-splash-' + width, ['#btn-intro-continue']);
    await tap(page, '#btn-intro-continue');
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    await expect(page.locator('#first-launch-coach')).toBeVisible();
    await expect(page.locator('#first-launch-coach')).toContainText('ATTACK');
    await expect(page.locator('#btn-end-turn, #btn-reroll').filter({ visible: true })).toHaveCount(0);
    const opening = await readState(page);
    expect(opening.dice.map(die => die.type)).toEqual(['TAC_ATTACK']);
    await expect(page.locator('#dice-container .die')).not.toHaveClass(/die-entering/);
    const geometry = await page.evaluate(() => {
      const card = document.getElementById('first-launch-coach');
      const die = document.querySelector('#dice-container .die');
      const rect = element => element.getBoundingClientRect().toJSON();
      const box = rect(die);
      return { card: rect(card), die: box, hittable: die.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) };
    });
    expect(geometry.hittable).toBe(true);
    expect(geometry.die.height).toBeGreaterThanOrEqual(44);
    expect(geometry.die.top - geometry.card.bottom).toBeGreaterThanOrEqual(4);
    const screenshot = testInfo.outputPath('first-attack-' + width + '.png');
    await page.screenshot({ path: screenshot });
    await testInfo.attach('first-attack-' + width, { path: screenshot, contentType: 'image/png' });
    await testInfo.attach('first-attack-bounds-' + width, { body: JSON.stringify(geometry), contentType: 'application/json' });
    await dragDie(page, opening.dice[0].id, 'player');
    await expect(page.locator('#first-launch-coach')).toContainText(/enemy|lock/i);
    expect(await page.evaluate(() => Game.dicePool[0].used)).toBeFalsy();
    await playUntil(page, s => s.breakout && s.room === 1 && s.dice.length === 2, { timeout: 25000 });
    await page.reload();
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    await expect(page.locator('#first-launch-coach')).toContainText('DEFEND');
    await expect(page.locator('#screen-start')).toBeHidden();
    const resumed = await readState(page);
    expect(resumed.room).toBe(1);
    expect(resumed.dice.map(die => die.type)).toEqual(['TAC_DEFEND', 'TAC_ATTACK']);
    expect(resumed.dice.every(die => !die.used)).toBe(true);

    if (width === 390) {
      await tap(page, '#btn-settings');
      await tap(page, '.settings-tab[data-tab="display"]');
      const autoTiming = page.locator('#chk-auto-qte');
      await expect(autoTiming).not.toBeChecked();
      await autoTiming.check();
      await expect(page.locator('#btn-abandon-run')).toBeHidden();
      await tap(page, '#btn-quit');
      await expect(page.locator('#btn-start-label')).toHaveText('RESUME LESSON');
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mvm_settings_v1'))?.autoQTE)).toBe(true);
      await tap(page, '#btn-start');
      await expect(page.locator('#first-launch-coach')).toContainText('DEFEND');
      expect((await readState(page)).room).toBe(1);
    }
  });
}

test('returning player resumes, uses a fresh hand, refreshes and resumes again', async ({ page }, testInfo) => {
  test.setTimeout(240000);
  const snapshot = JSON.parse(await readFile(new URL('./returning-save.json', import.meta.url), 'utf8'));
  snapshot.map.nodes.find(node => node.id === 'fight').enemyName = 'Sentry Drone';
  await page.addInitScript(({ snapshot, prefix }) => {
    if (!localStorage.getItem(prefix + 'mvm_browser_fixture_seeded')) {
      localStorage.setItem(prefix + 'mvm_save_v1__A', JSON.stringify(snapshot));
      localStorage.setItem(prefix + 'mvm_active_slot', 'A');
      localStorage.setItem(prefix + 'mvm_browser_fixture_seeded', '1');
    }
  }, { snapshot, prefix: storagePrefix });
  await page.addInitScript(() => {
    localStorage.setItem('mvm_onboarding_done', '1');
    localStorage.setItem('mvm_first_run_done', '1');
    localStorage.setItem('mvm_analytics_consent', 'denied');
  });
  const events = [];
  try {
    await page.goto('/');
    await page.waitForFunction(() => window.Game?.currentState === 2);
    await expect(page.locator('#screen-start')).toBeHidden();
    const position = await readState(page);
    expect(position.mapCurrentIdx).toBe('start');
    expect(await page.evaluate(() => Game.techFragments)).toBe(12);
    const opening = await playUntil(page, s => s.state === s.states.COMBAT && s.dice.length > 0
      && !s.locked && !s.depth, { timeout: 35000, events });
    const opponent = await page.evaluate(() => Game.enemy.name);
    await playUntil(page, s => s.state === s.states.COMBAT && s.dice.some(d => d.used)
      && !s.qte && !s.depth, { timeout: 45000, events });
    await page.reload();
    await page.waitForFunction(() => window.Game?.currentState === 3 && Game.dicePool.length > 0 && !Game.inputLocked);
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    await expect(page.locator('#screen-start')).toBeHidden();
    const resumed = await readState(page);
    expect(resumed.mapCurrentIdx).toBe(opening.mapCurrentIdx);
    expect(resumed.turn).toBe(1);
    expect(opening.turn).toBe(1);
    expect(resumed.hp).toBe(opening.hp);
    expect(resumed.enemyHp).toBe(opening.enemyHp);
    expect(resumed.dice.every(die => !die.used)).toBe(true);
    expect(await page.evaluate(() => Game.enemy.name)).toBe(opponent);
    expect(await page.evaluate(() => Game.techFragments)).toBe(12);
    let enteredCombat = false;
    let combatNode;
    let reachedReward = false;
    await playUntil(page, s => {
      if (s.state === s.states.COMBAT) { enteredCombat = true; combatNode = s.mapCurrentIdx; }
      if (s.state === s.states.REWARD) reachedReward = true;
      return enteredCombat && s.state === s.states.MAP;
    }, { timeout: 110000, events });
    expect(reachedReward).toBe(true);
    expect(await page.evaluate(id => Game.map.nodes.find(node => node.id === id)?.status, combatNode)).toBe('completed');
    await page.reload();
    await page.waitForFunction(() => window.Game?.currentState === 2);
    expect((await readState(page)).mapCurrentIdx).toBe(combatNode);
    expect(await page.evaluate(id => Game.map.nodes.find(node => node.id === id)?.status, combatNode)).toBe('completed');
    await expect(page.locator('#screen-start')).toBeHidden();
  } finally {
    await testInfo.attach('journey-state-changes', { body: JSON.stringify(events, null, 2), contentType: 'application/json' });
  }
});


async function captureActions(page, testInfo, name, selectors) {
  const boxes = [];
  for (const selector of selectors) {
    const element = page.locator(selector);
    await expect(element).toBeVisible();
    const box = await element.evaluate(node => {
      const r = node.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height,
        reachable: node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) };
    });
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.reachable).toBe(true);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
    boxes.push({ selector, ...box });
  }
  for (let i = 1; i < boxes.length; i++) {
    const previous = boxes[i - 1], current = boxes[i];
    expect(Math.max(current.x - previous.x - previous.width, current.y - previous.y - previous.height)).toBeGreaterThanOrEqual(6);
  }
  const path = testInfo.outputPath(name + '.png');
  await page.screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
  await testInfo.attach(name + '-tap-bounds', { body: JSON.stringify(boxes), contentType: 'application/json' });
}

for (const width of [360, 390]) {
  test('Gauntlet route and isolated campaign at ' + width + 'px', async ({ page }, testInfo) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: 844 });
    await openGame(page, { returning: true });
    await tap(page, '#btn-start');
    await playUntil(page, s => s.state === s.states.MAP, { timeout: 25000 });
    expect(await page.evaluate(() => localStorage.getItem('mvm_first_run_done'))).toBe('1');
    expect(await page.evaluate(() => Game._sharedGauntletStarted)).toBeFalsy();
    const campaign = await page.evaluate(() => Game._readSaveRaw());
    expect(campaign).toBeTruthy();

    const startGauntlet = async (screenshot) => {
      await page.goto('/?gauntlet=tactician-v1');
      if (screenshot) {
        await captureActions(page, testInfo, 'gauntlet-preview-' + width,
          ['#btn-start-gauntlet-preset', '#btn-copy-gauntlet-preset', '#btn-exit-gauntlet-preset']);
      }
      await expect(page.locator('#onboarding-overlay')).toHaveCount(0);
      expect(await page.evaluate(() => Game._readSaveRaw())).toBeNull();
      await tap(page, '#btn-start-gauntlet-preset');
      await page.waitForFunction(() => Game.currentState === 2);
      const setup = await page.evaluate(() => ({
        classId: Game.player.classId,
        bosses: Game.map.nodes.filter(n => n.type === 'boss').length,
        difficulty: Game._getRunDifficultyTier(), ascension: Game._getRunAscension(),
        twist: Game._challengeTwist.id
      }));
      expect(setup).toEqual({ classId: 'tactician', bosses: 5, difficulty: 'operator', ascension: 0, twist: 'fortified' });
      const route = ['.map-node-abs.current', '.map-node-abs.available[data-type="pact"]'];
      // Measure the targets after their entrance transforms have settled.
      await page.waitForFunction(selectors => selectors.every(selector => {
        const node = document.querySelector(selector);
        return node && !node.classList.contains('node-entering') && !node.getAnimations().some(animation =>
          animation.transitionProperty === 'transform' && animation.playState !== 'finished');
      }), route);
      if (screenshot) {
        await captureActions(page, testInfo, 'gauntlet-route-' + width, route);
      }
      await tap(page, '.map-node-abs.available[data-type="pact"]');
      await tap(page, '#pact-options .pact-card');
      await expect(page.locator('#screen-pact')).toBeHidden();
      await playUntil(page, s => s.state === s.states.COMBAT && !s.locked && s.dice.length > 0, { timeout: 35000 });
      return page.evaluate(() => ({ hand: Game.dicePool.map(die => die.type), intents: Game.enemy.nextIntents.map(({ type, val }) => [type, val]) }));
    };
    const first = await startGauntlet(true);
    const second = await startGauntlet(false);
    expect(second).toEqual(first);
    await page.goto('/');
    await page.waitForFunction(() => window.Game?.currentState === 2);
    expect(await page.evaluate(() => Game._readSaveRaw())).toBe(campaign);
  });
}
