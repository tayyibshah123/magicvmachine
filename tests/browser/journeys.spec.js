import { readFile } from 'node:fs/promises';
import { test, expect, storagePrefix } from './fixtures.js';
import { dragDie, openGame, playUntil, readState, tap } from './game-driver.js';

test('fresh profile learns the first three campaign fights through touch controls and reloads', async ({ page }, testInfo) => {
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
    await expect(page.locator('.map-route-help')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Enter Combat$/i })).toBeVisible();
    await expect(page.getByRole('img', { name: /^You are here, Start$/i })).toBeVisible();
    const options = { timeout: 120000, events };
    const openingHand = s => s.state === s.states.COMBAT && s.dice.length && !s.locked;
    const rewardScreen = s => s.state === s.states.REWARD;
    const mapScreen = s => s.state === s.states.MAP;
    const hint = page.locator('.hint-toast.open .hint-toast-title');
    const labeledDice = page.locator('.die-has-opening-label');
    const captureLesson = async (name, target, { withHint = true } = {}) => {
      const measure = () => target.evaluate(element => {
        const rect = element.getBoundingClientRect();
        const toast = document.querySelector('.hint-toast.open:has(.hint-toast-title)');
        const hintRect = toast?.getBoundingClientRect();
        const body = toast?.querySelector('.hint-toast-body');
        return { target: rect.toJSON(), hint: hintRect?.toJSON() ?? null,
          reachable: element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
          verticalGap: hintRect ? rect.top - hintRect.bottom : null,
          hintReadable: body ? body.scrollHeight <= body.clientHeight + 1 : false };
      });
      await expect.poll(async () => (await measure()).reachable).toBe(true);
      const bounds = await measure();
      expect(Math.min(bounds.target.width, bounds.target.height)).toBeGreaterThanOrEqual(44);
      if (withHint) {
        expect(bounds.verticalGap).toBeGreaterThanOrEqual(8);
        expect(bounds.hintReadable).toBe(true);
      }
      const path = testInfo.outputPath(name + '.png');
      await page.screenshot({ path });
      await testInfo.attach(name, { path, contentType: 'image/png' });
      await testInfo.attach(name + '-bounds', { body: JSON.stringify(bounds), contentType: 'application/json' });
    };
    const opening = await playUntil(page, openingHand, options);
    const combatNode = opening.mapCurrentIdx;
    await expect(labeledDice).toHaveCount(opening.dice.length);
    expect(opening.dice.map(die => die.type).every(type => type.startsWith('TAC_') || type === 'EARTHQUAKE')).toBe(true);
    await playUntil(page, rewardScreen, options);
    const rewardNames = page.locator('#reward-options .reward-name');
    await expect(rewardNames).toHaveCount(3);
    const names = await rewardNames.allTextContents();
    expect([...names].sort()).toEqual(['Hull Plating', 'Nano-Shield', 'Reroll Chip']);
    await expect(page.locator('#reward-instruction')).toHaveText('Choose an upgrade for this run');
    await page.reload();
    await expect(rewardNames).toHaveText(names);
    const nanoShield = page.locator('.reward-card').filter({ hasText: 'Nano-Shield' });
    await expect(nanoShield).toContainText('Start each fight with 5 Shield.');
    await captureLesson('first-module-390', nanoShield, { withHint: false });
    await nanoShield.tap();
    await playUntil(page, mapScreen, options);
    expect(await page.evaluate(id => Game.map.nodes.find(node => node.id === id)?.status, combatNode)).toBe('completed');
    await expect(page.locator('#analytics-consent-banner')).toBeHidden();
    expect(await page.evaluate(() => window.MVMConsent.read())).toBeNull();

    const second = await playUntil(page, openingHand, options);
    expect(second.dice.filter(die => die.type === 'SIGNATURE')).toHaveLength(1);
    await expect(labeledDice).toHaveCount(second.dice.length);
    await expect(page.locator('.die[aria-label="SPECIAL, Volley"]')).toBeVisible();
    expect(await page.evaluate(() => Game.player.shield)).toBe(5);
    await page.reload();
    await playUntil(page, openingHand, options);
    expect((await readState(page)).mapCurrentIdx).toBe(second.mapCurrentIdx);
    await expect(hint).toHaveText('VOLLEY');
    await expect(page.locator('.hint-toast.open .hint-toast-body')).toContainText('+1 reroll next turn');
    const volley = (await readState(page)).dice.find(die => die.type === 'SIGNATURE');
    const volleyTarget = page.locator(`.die[data-die-id="${volley.id}"]`);
    await expect(volleyTarget).not.toHaveClass(/die-entering/);
    await captureLesson('volley-390', volleyTarget);
    await dragDie(page, volley.id, 'enemy');
    expect((await readState(page)).dice.find(die => die.id === volley.id).used).toBe(true);
    await playUntil(page, rewardScreen, options);
    await expect(page.locator('#reward-instruction')).toHaveText('Choose a module');
    await tap(page, '.reward-card');

    const third = await playUntil(page, openingHand, options);
    await expect(labeledDice).toHaveCount(third.dice.length);
    const commandShield = page.locator('#class-ability-widget [data-action="tact-shield"]');
    await playUntil(page, s => s.state === s.states.COMBAT && !s.locked && !s.qte
      && !s.running && !s.depth && !s.paused
      && commandShield.isEnabled(), options);
    await expect(hint).toHaveText('COMMAND TRACK READY');
    await expect(page.locator('.hint-toast.open .hint-toast-body')).toContainText('reroll, Shield or a stronger attack');
    await page.setViewportSize({ width: 360, height: 844 });
    await captureLesson('command-track-360', commandShield);
    const beforeCommand = await page.evaluate(() => Game.player.shield);
    await commandShield.tap();
    await expect.poll(() => page.evaluate(() => Game.player.shield)).toBe(beforeCommand + 8);
    await expect(commandShield).toBeDisabled();
    await playUntil(page, rewardScreen, options);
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
    const attack = '#dice-container .die[data-slot="attack"]';
    await expectTutorialSpotlight(page, testInfo, attack, 'first-attack-' + width);
    if (width === 390) {
      await page.setViewportSize({ width: 360, height: 720 });
      await expectTutorialSpotlight(page, testInfo, attack, 'first-attack-after-resize');
      await page.setViewportSize({ width, height: 844 });
      await expectTutorialSpotlight(page, testInfo, attack);
    }
    await dragDie(page, opening.dice[0].id, 'player');
    await expect(page.locator('#first-launch-coach .first-launch-feedback')).toContainText(/enemy|lock/i);
    const player = { x: opening.rect.x + opening.player.x / 1080 * opening.rect.width,
      y: opening.rect.y + opening.player.y / 1920 * opening.rect.height };
    await page.mouse.move(player.x, player.y);
    await expect(page.locator('#tooltip')).toBeHidden();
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
    const defend = '#dice-container .die[data-slot="defend"]';
    await expectTutorialSpotlight(page, testInfo, defend, 'shield-after-refresh-' + width);

    await tap(page, '#btn-settings');
    await expect.poll(() => page.locator('#modal-settings').evaluate(modal => Number(getComputedStyle(modal).opacity))).toBe(1);
    await captureActions(page, testInfo, 'lesson-settings-' + width,
      ['.settings-tab[data-tab="display"]', '#btn-glossary']);
    await tap(page, '#btn-glossary');
    await expect.poll(() => page.locator('#modal-glossary .modal-glossary').evaluate(panel => Number(getComputedStyle(panel).opacity))).toBe(1);
    await captureActions(page, testInfo, 'lesson-quick-rules-' + width,
      ['#btn-glossary-close', '.glossary-tab[data-tab="status"]', '.glossary-tab[data-tab="combos"]',
        '.glossary-tab[data-tab="sectors"]', '.glossary-tab[data-tab="dice"]', '.glossary-tab[data-tab="qte"]',
        '.glossary-tab[data-tab="classes"]'], { minGap: 4 });
    await tap(page, '.glossary-tab[data-tab="dice"]');
    await expect(page.locator('.glossary-tab[data-tab="dice"]')).toHaveClass(/active/);
    await tap(page, '#btn-glossary-close');
    await expect(page.locator('#modal-glossary')).toBeHidden();
    await expect(page.locator('#btn-glossary')).toBeFocused();
    if (width === 390) {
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
    } else {
      await tap(page, '#btn-resume');
      await expect(page.locator('#modal-settings')).toBeHidden();
    }
    await expectTutorialSpotlight(page, testInfo, defend);
    await dragDie(page, resumed.dice[0].id, 'player');
    await expectTutorialSpotlight(page, testInfo, '#btn-end-turn', 'end-turn-highlight-' + width);
    const coach = page.locator('#first-launch-coach');
    await expect(coach).toContainText('Press END TURN');
    await expect.poll(async () => {
      const turn = await readState(page);
      return turn.canEndTurn && !turn.locked && !turn.paused && !turn.running && !turn.depth && !turn.qte;
    }).toBe(true);
    const endTurn = page.getByRole('button', { name: 'End turn', exact: true });
    await page.evaluate(suppressCompatibilityClick => {
      const original = Game.endTurn;
      window.__endTurnCalls = 0;
      Game.endTurn = function () {
        window.__endTurnCalls++;
        return original.call(this);
      };
      if (suppressCompatibilityClick) {
        // Reproduce a native touch sequence that ends without a click.
        document.addEventListener('click', event => {
          if (event.target.closest?.('#btn-end-turn')) event.stopImmediatePropagation();
        }, true);
      }
    }, width === 390);
    if (width === 390) {
      const bounds = await endTurn.boundingBox();
      const cdp = await page.context().newCDPSession(page);
      const contact = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
      try {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [contact] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      } finally {
        await cdp.detach();
      }
      expect(await page.evaluate(() => window.__endTurnCalls)).toBe(0);
    }
    await endTurn.tap();
    await expect(page.locator('#phase-banner')).toHaveClass(/active/);
    const phasePlacement = await page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
      return { banner: box('#phase-banner'), coach: box('#first-launch-coach'), hand: box('#dice-container'),
        host: box('#game-container') };
    });
    expect(phasePlacement.banner.top - phasePlacement.coach.bottom).toBeGreaterThanOrEqual(4);
    expect(phasePlacement.banner.top - phasePlacement.hand.bottom).toBeGreaterThanOrEqual(4);
    expect(phasePlacement.banner.bottom).toBeLessThanOrEqual(phasePlacement.host.bottom);
    await testInfo.attach('lesson-phase-' + width + '-bounds', { body: JSON.stringify(phasePlacement), contentType: 'application/json' });
    await expect.poll(() => page.locator('#phase-banner').evaluate(banner => Number(getComputedStyle(banner).opacity))).toBeGreaterThan(0.9);
    const phasePath = testInfo.outputPath('lesson-phase-' + width + '.png');
    await page.screenshot({ path: phasePath });
    await testInfo.attach('lesson-phase-' + width, { path: phasePath, contentType: 'image/png' });
    await expect(coach).toContainText('Use ATTACK on the drone');
    expect(await page.evaluate(() => window.__endTurnCalls)).toBe(1);
  });
}

test('the lesson ring follows rerolled dice and the second available Mana die', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.addInitScript(checkpoints => {
    const roomId = new URL(location.href).searchParams.get('qa-lesson');
    if (!Object.hasOwn(checkpoints, roomId)) return;
    localStorage.setItem('mvm_first_launch_v1', JSON.stringify({ v: 1, roomIndex: checkpoints[roomId], roomId }));
  }, { 'keep-and-reroll': 3, 'mana-and-skill': 4 });
  await page.goto('/?qa-lesson=keep-and-reroll');
  await expect(page.locator('#intro-overlay')).toHaveCount(0);
  const attack = '#dice-container .die[data-slot="attack"]:not(.used)';
  await expectTutorialSpotlight(page, testInfo, attack);
  await tap(page, attack);
  await expectTutorialSpotlight(page, testInfo, '#btn-reroll', 'reroll-highlight-360');
  await tap(page, '#btn-reroll');
  await expect(page.locator(attack)).toHaveCount(2);
  await expectTutorialSpotlight(page, testInfo, attack, 'attack-after-reroll-360');

  await page.goto('/?qa-lesson=mana-and-skill');
  await expect(page.locator('#intro-overlay')).toHaveCount(0);
  const mana = '#dice-container .die[data-slot="mana"]:not(.used)';
  await expectTutorialSpotlight(page, testInfo, mana, 'first-mana-highlight-360');
  const first = (await readState(page)).dice.find(die => die.slot === 'mana');
  await dragDie(page, first.id, 'player');
  await expect(page.locator(mana)).toHaveCount(1);
  await expectTutorialSpotlight(page, testInfo, mana, 'second-mana-highlight-360');
});

test('a lethal Lesson 4 attack survives an immediate native reload into the Mana lesson', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  await page.addInitScript(prefix => {
    const seeded = prefix + 'mvm_browser_lesson4_seeded';
    if (sessionStorage.getItem(seeded)) return;
    sessionStorage.setItem(seeded, '1');
    localStorage.setItem(prefix + 'mvm_first_launch_v1',
      JSON.stringify({ v: 1, roomIndex: 3, roomId: 'keep-and-reroll' }));
  }, storagePrefix);
  await page.goto('/');
  await expect(page.locator('#first-launch-coach')).toContainText('Keep and reroll');
  const attack = '#dice-container .die[data-slot="attack"]:not(.used)';
  const defend = '#dice-container .die[data-slot="defend"]:not(.used)';
  await expect(page.locator(defend)).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('2');
  const defendTile = await page.locator(defend).boundingBox();
  await page.touchscreen.tap(defendTile.x + defendTile.width / 2, defendTile.y + defendTile.height / 2);
  await page.keyboard.press('r');
  await page.keyboard.press('Space');
  expect((await readState(page)).dice.every(die => !die.used && !die.selected)).toBe(true);
  await expect(page.locator('#first-launch-coach')).toContainText('Tap ATTACK to keep it');
  await expect(page.locator(attack)).not.toHaveClass(/die-entering/);
  await tap(page, attack);
  await expect(page.locator('#first-launch-coach')).toContainText('Press REROLL');
  await page.keyboard.press('1');
  await page.keyboard.press('Space');
  expect((await readState(page)).dice[0].selected).toBe(true);
  await tap(page, '#btn-reroll');
  await expect(page.locator(attack)).toHaveCount(2);
  await expect(page.locator('#first-launch-coach')).toContainText('Drag both ATTACK');

  // Leave both real timing prompts unanswered so the normal base attacks
  // reduce the lock from ten to five, then deliver the lethal second hit.
  const first = (await readState(page)).dice.find(die => !die.used);
  await dragDie(page, first.id, 'enemy');
  await expect.poll(() => page.evaluate(() => ({
    hp: Game.enemy.currentHp, locked: Game.inputLocked, timing: Game.qte.active
  })), { timeout: 18000 }).toEqual({ hp: 5, locked: false, timing: false });
  const observed = [];
  await page.exposeFunction('__reportLethalLesson', value => observed.push(value));
  await page.evaluate(() => {
    const observe = () => {
      if (Game.enemy?.currentHp <= 0 && Game._combatActionDepth > 0) {
        const toast = document.getElementById('achievement-toast');
        const death = {
          enemy: Game.enemy.name, hp: Game.enemy.currentHp, actionDepth: Game._combatActionDepth,
          effects: Game.effects.map(effect => effect.type),
          checkpoint: JSON.parse(localStorage.getItem('mvm_first_launch_v1')),
          achievementVisible: !!toast && !toast.classList.contains('hidden')
        };
        // Reload from the page immediately after recording the settled kill,
        // while the real action still owns its unfinished presentation.
        window.__reportLethalLesson(death).then(() => location.reload());
        return;
      }
      requestAnimationFrame(observe);
    };
    requestAnimationFrame(observe);
  });
  const loaded = page.waitForEvent('load', { timeout: 20000 });
  const second = (await readState(page)).dice.find(die => !die.used);
  await dragDie(page, second.id, 'enemy');
  await loaded;
  await expect(page.locator('#first-launch-coach')).toContainText('Mana and a paid skill');
  expect(observed).toHaveLength(1);
  expect(observed[0]).toMatchObject({
    enemy: 'JAMMED LOCK', hp: 0, achievementVisible: false,
    checkpoint: { v: 1, roomIndex: 4, roomId: 'mana-and-skill' }
  });
  expect(observed[0].actionDepth).toBeGreaterThan(0);
  expect(observed[0].effects.length).toBeGreaterThan(0);
  await expect(page.locator('#achievement-toast:not(.hidden)')).toHaveCount(0);
  const resumed = await readState(page);
  expect(resumed.room).toBe(4);
  expect(resumed.enemyHp).toBe(5);
  expect(resumed.mana).toBe(0);
  expect(resumed.dice.map(die => die.type)).toEqual(['TAC_MANA', 'TAC_MANA', 'EARTHQUAKE']);
  const mana = resumed.dice.find(die => die.slot === 'mana');
  await expect(page.locator('#dice-container .die[data-die-id="' + mana.id + '"]')).not.toHaveClass(/die-entering/);
  await dragDie(page, mana.id, 'player');
  await expect.poll(() => page.evaluate(id => ({
    used: Game.dicePool.find(die => die.id === id).used, mana: Game.player.mana
  }), mana.id)).toEqual({ used: true, mana: 1 });
  await testInfo.attach('lethal-lesson-reload', { body: JSON.stringify({ observed, resumed }, null, 2),
    contentType: 'application/json' });
});

test('timing lesson keeps Continue reachable with large text on a short phone', async ({ page }, testInfo) => {
  test.setTimeout(75000);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => {
    localStorage.setItem('mvm_first_launch_v1', JSON.stringify({ v: 1, roomIndex: 2, roomId: 'optional-timing' }));
    localStorage.setItem('mvm_settings_v1', JSON.stringify({ v: 1, textScale: 140 }));
  });
  await page.goto('/');
  await expect(page.locator('#intro-overlay')).toHaveCount(0);
  await expect(page.locator('#first-launch-coach h2')).toContainText(/timing/i);
  const timing = await readState(page);
  const enemy = { x: timing.rect.x + timing.enemy.x * timing.rect.width / 1080,
    y: timing.rect.y + timing.enemy.y * timing.rect.height / 1920 };
  await expect.poll(() => page.locator('#tutorial-spotlight').evaluate((ring, enemy) => {
    if (ring.classList.contains('hidden')) return Infinity;
    const r = ring.getBoundingClientRect();
    return Math.hypot(enemy.x - r.x - r.width / 2, enemy.y - r.y - r.height / 2);
  }, enemy), { message: 'The timing lesson ring centres on the sentry' }).toBeLessThanOrEqual(3);
  const geometry = await page.locator('#first-launch-continue').evaluate(button => {
    const coach = button.closest('#first-launch-coach');
    const story = coach.querySelector('.first-launch-story');
    const instructions = coach.querySelector('.first-launch-instructions');
    const target = button.getBoundingClientRect().toJSON();
    const card = coach.getBoundingClientRect().toJSON();
    const reach = document.elementFromPoint(target.x + target.width / 2, target.y + target.height / 2);
    return { target, card, reachable: button === reach || button.contains(reach),
      overflow: instructions.scrollHeight - instructions.clientHeight,
      textRatio: parseFloat(getComputedStyle(story).fontSize) / parseFloat(getComputedStyle(document.documentElement).fontSize) };
  });
  expect(geometry.textRatio).toBeCloseTo(1.4, 2);
  expect(geometry.overflow).toBeLessThanOrEqual(1);
  expect(Math.min(geometry.target.width, geometry.target.height)).toBeGreaterThanOrEqual(44);
  expect(geometry.target.bottom).toBeLessThanOrEqual(Math.min(geometry.card.bottom, 568));
  for (let index = 0; index < 5; index++) await page.touchscreen.tap(enemy.x + index, enemy.y);
  await page.keyboard.press('r');
  await page.keyboard.press('Space');
  await expect(page.locator('#first-launch-coach')).toContainText('Perfect timing adds');
  expect((await readState(page)).dice.every(die => !die.used && !die.selected)).toBe(true);
  const settings = await page.locator('#btn-settings').evaluate(button => {
    const box = button.getBoundingClientRect().toJSON();
    const host = document.getElementById('game-container').getBoundingClientRect().toJSON();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    return { box, host, x, y, reachable: button.contains(document.elementFromPoint(x, y)) };
  });
  expect(Math.min(settings.box.width, settings.box.height)).toBeGreaterThanOrEqual(44);
  expect(settings.box.left).toBeGreaterThanOrEqual(settings.host.left);
  expect(settings.box.right).toBeLessThanOrEqual(settings.host.right);
  expect(settings.reachable).toBe(true);
  const path = testInfo.outputPath('timing-lesson-large-text-320.png');
  await page.screenshot({ path });
  await testInfo.attach('timing-lesson-large-text-320', { path, contentType: 'image/png' });
  await testInfo.attach('timing-lesson-large-text-320-bounds', { body: JSON.stringify({ ...geometry, settings }), contentType: 'application/json' });
  const oldCoach = await page.locator('#first-launch-coach').elementHandle();
  const next = page.locator('#first-launch-continue');
  await expect(next).toBeEnabled();
  await expect.poll(() => next.evaluate(button => {
    const r = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  })).toBe(true);
  await next.focus();
  await page.evaluate(old => {
    window.__qaCoachFadeOverlap = false;
    const expires = performance.now() + 1200;
    const check = () => {
      const current = document.getElementById('first-launch-coach');
      if (current && current !== old && old.isConnected && Number(getComputedStyle(current).opacity) > 0.02
          && Number(getComputedStyle(old).opacity) > 0.02) window.__qaCoachFadeOverlap = true;
      if (performance.now() < expires) requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  }, oldCoach);
  await page.keyboard.press('Space');
  for (let index = 0; index < 4; index++) {
    await page.touchscreen.tap(geometry.target.x + geometry.target.width / 2, geometry.target.y + geometry.target.height / 2);
  }
  await expect(page.locator('#first-launch-coach')).toContainText('Drag ATTACK');
  const afterContinue = await readState(page);
  expect({ wait: afterContinue.wait, turn: afterContinue.turn, hp: afterContinue.enemyHp })
    .toEqual({ wait: 'die_used:attack', turn: 0, hp: 16 });
  expect(await oldCoach.evaluate(old => old.isConnected ? old.matches('[inert][aria-hidden="true"]:not([id])') : true)).toBe(true);
  await expect(page.locator('.first-launch-coach.coach-leaving')).toHaveCount(0);
  expect(await page.evaluate(() => window.__qaCoachFadeOverlap)).toBe(false);
  await expectTutorialSpotlight(page, testInfo, '#dice-container .die[data-slot="attack"]');
  await page.touchscreen.tap(settings.x, settings.y);
  await expect(page.locator('#modal-settings')).toBeVisible();
  await tap(page, '.settings-tab[data-tab="display"]');
  await tap(page, 'label[for="chk-reduced-motion"]');
  await expect(page.locator('#chk-reduced-motion')).toBeChecked();
  await tap(page, '#btn-resume');
  await expect(page.locator('#modal-settings')).toBeHidden();
  await expect(page.locator('#first-launch-coach')).toHaveCSS('animation-name', 'none');
});

async function expectTutorialSpotlight(page, testInfo, selector, screenshot) {
  const measure = () => page.evaluate(selector => {
    const ring = document.getElementById('tutorial-spotlight');
    const card = document.getElementById('first-launch-coach');
    const target = document.querySelector(selector);
    if (!ring || !target || !card || ring.classList.contains('hidden')
        || target.classList.contains('die-entering') || Number(getComputedStyle(target).opacity) < 0.99) return null;
    const rect = element => element.getBoundingClientRect().toJSON();
    const focus = rect(target);
    const spotlight = rect(ring);
    const x = focus.x + focus.width / 2;
    const y = focus.y + focus.height / 2;
    return { target: focus, spotlight, card: rect(card),
      dx: Math.abs(x - spotlight.x - spotlight.width / 2),
      dy: Math.abs(y - spotlight.y - spotlight.height / 2),
      reachable: target.contains(document.elementFromPoint(x, y)) };
  }, selector);
  await expect.poll(async () => {
    const geometry = await measure();
    return geometry ? Math.max(geometry.dx, geometry.dy) : Infinity;
  }, { message: 'The glowing ring centres on ' + selector }).toBeLessThanOrEqual(3);
  const geometry = await measure();
  expect(geometry.reachable).toBe(true);
  expect(Math.min(geometry.target.width, geometry.target.height)).toBeGreaterThanOrEqual(44);
  expect(Math.max(geometry.target.top - geometry.card.bottom, geometry.card.top - geometry.target.bottom,
    geometry.target.left - geometry.card.right, geometry.card.left - geometry.target.right)).toBeGreaterThanOrEqual(4);
  if (screenshot) {
    const path = testInfo.outputPath(screenshot + '.png');
    await page.screenshot({ path });
    await testInfo.attach(screenshot, { path, contentType: 'image/png' });
    await testInfo.attach(screenshot + '-bounds', { body: JSON.stringify(geometry), contentType: 'application/json' });
  }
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


async function captureActions(page, testInfo, name, selectors, { minGap = 6 } = {}) {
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
    expect(Math.max(current.x - previous.x - previous.width, current.y - previous.y - previous.height)).toBeGreaterThanOrEqual(minGap);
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
    await playUntil(page, s => s.state === s.states.CHAR_SELECT, { timeout: 25000 });
    await page.waitForFunction(() => {
      const screen = document.getElementById('screen-char-select');
      return Number(getComputedStyle(screen).opacity) >= 0.99;
    });
    const operators = await page.locator('#screen-char-select .char-card, #difficulty-frames .diff-frame').evaluateAll(cards =>
      cards.map(card => {
        const label = card.querySelector('.char-name, .diff-frame-name');
        const labelBounds = document.createRange();
        labelBounds.selectNodeContents(label);
        const { left, right } = card.getBoundingClientRect();
        const rect = card.getBoundingClientRect();
        return { name: label.textContent, left, right, height: rect.height,
          labelLeft: labelBounds.getBoundingClientRect().left, labelRight: labelBounds.getBoundingClientRect().right,
          reachable: card.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) };
      }));
    expect(operators).toHaveLength(9);
    for (const card of operators) {
      expect(card.left).toBeGreaterThanOrEqual(0);
      expect(card.right).toBeLessThanOrEqual(width);
      expect(card.labelLeft).toBeGreaterThan(card.left);
      expect(card.labelRight).toBeLessThan(card.right);
      expect(card.height).toBeGreaterThanOrEqual(44);
      expect(card.reachable).toBe(true);
    }
    await testInfo.attach('operator-layout-' + width, { body: await page.screenshot(), contentType: 'image/png' });
    await testInfo.attach('operator-bounds-' + width, { body: JSON.stringify(operators), contentType: 'application/json' });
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
