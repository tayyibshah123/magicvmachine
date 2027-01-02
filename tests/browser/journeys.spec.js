import { readFile } from 'node:fs/promises';
import { test, expect, storagePrefix } from './fixtures.js';
import { chooseCombatReward, combatPicker, configureEncounter, dragDie, openGame, playUntil, previewClass, readState,
  continueVictory, tap, waitForPicker } from './game-driver.js';

// Reuse the game's seedable rolls on each navigation, including an automatic
// resume. This leaves the campaign mode, presentation clock and VFX untouched.
async function seedJourney(page, seed) {
  await page.addInitScript(seed => {
    document.addEventListener('DOMContentLoaded', async () => {
      // WebKit's injected script has no module base URL of its own.
      const { startGauntletRolls } = await import(new URL('/src/services/gauntlet-preset.js', location.href).href);
      startGauntletRolls({ seed });
    }, { once: true });
  }, seed);
}

async function expectFirstClassChoice(page, testInfo) {
  const screen = page.locator('#screen-char-select.active');
  await expect(screen).toHaveCSS('opacity', '1');
  await expect(screen.locator('.op-actions')).toHaveCSS('opacity', '1');
  await expect(page.locator('#first-launch-coach, #intro-overlay')).toHaveCount(0);
  await expect(page.locator('#difficulty-frames')).toBeHidden();
  const classes = await screen.locator('.char-card').evaluateAll(cards => cards.map(card => card.dataset.classId));
  expect([...classes].sort()).toEqual(['annihilator', 'arcanist', 'bloodstalker', 'sentinel', 'summoner', 'tactician']);
  await captureActions(page, testInfo, 'first-class-choice-' + page.viewportSize().width,
    [...classes.map(id => `#char-grid .char-card[data-class-id="${id}"]`), '#btn-view-operator', '#btn-back-char', '#btn-replay-class', '#btn-class-guide'],
    { minGap: 5 });
  expect(await recoverySave(page)).toBeNull();
  expect(await page.evaluate(() => ({
    lesson: JSON.parse(localStorage.getItem('mvm_first_launch_v1')),
    runs: Number(localStorage.getItem('mvm_runs_started'))
  }))).toMatchObject({ lesson: { roomIndex: 1, complete: true }, runs: 0 });
}

test('fresh profile learns the first four campaign fights through touch controls and reloads', async ({ page }, testInfo) => {
  test.setTimeout(15 * 60 * 1000);
  await seedJourney(page, 0x46524553);
  const events = [];
  try {
    await openGame(page);
    const choice = await playUntil(page, s => !s.breakout && [s.states.CHAR_SELECT, s.states.MAP].includes(s.state),
      { timeout: 600000, events });
    expect(choice.state).toBe(choice.states.CHAR_SELECT);
    expect([...new Set(events.filter(s => s.breakout && s.room < 2).map(s => s.room))].sort())
      .toEqual([0, 1]);
    await expectFirstClassChoice(page, testInfo);
    await previewClass(page, 'tactician');
    await tap(page, '#btn-view-operator');
    await expect(page.locator('#screen-map.active')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('mvm_breakout_done'))).toBe('1');
    const firstMap = await readState(page);
    expect(firstMap.classId).toBe('tactician');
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
    expect(opening.classId).toBe('tactician');
    await expect(page.locator('#btn-settings')).toBeVisible();
    const combatNode = opening.mapCurrentIdx;
    await expect(labeledDice).toHaveCount(opening.dice.length);
    expect(opening.dice).toHaveLength(6);
    expect(opening.dice.every(die => ['TAC_ATTACK','TAC_DEFEND'].includes(die.type))).toBe(true);
    expect(opening.dice.some(die => die.type === 'TAC_ATTACK')).toBe(true);
    await expect(page.locator('#btn-reroll')).toBeHidden();
    await expect(page.locator('.class-briefing-overlay.active')).toHaveCount(0);
    await playUntil(page, rewardScreen, options);
    await expect(page.locator('#screen-reward.ranked-win')).toBeVisible();
    await continueVictory(page);
    await waitForPicker(page, combatPicker, 3);
    const rewardNames = page.locator('#reward-options .reward-name');
    await expect(rewardNames).toHaveCount(3);
    const names = await rewardNames.allTextContents();
    expect([...names].sort()).toEqual(['Hull Plating', 'Nano-Shield', 'Stim Pack']);
    await expect(page.locator('#reward-instruction')).toHaveText('Choose one for this run');
    await expect(page.locator('.earned-loot')).toContainText('+100 XP');
    await expect(page.locator('#class-award')).toContainText('Volley');
    const xpReceipt = await page.locator('.earned-loot').textContent();
    const offerTop = () => page.locator('.reward-card').first().evaluate(el => el.offsetTop);
    const beforeWatch = await offerTop();
    await tap(page,'#class-award .watch-move');
    await expect(page.locator('#class-award .move-sample')).toBeVisible();
    expect(await offerTop()).toEqual(beforeWatch);
    await page.reload();
    await expect(rewardNames).toHaveText(names);
    await expect(page.locator('.earned-loot')).toHaveText(xpReceipt);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mvm_class_progress_v1')).xp.tactician)).toBe(100);
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    await waitForPicker(page, combatPicker, names.length);
    const nanoShield = page.locator('.reward-card').filter({ hasText: 'Nano-Shield' });
    await expect(nanoShield).toContainText('Start each fight with 5 Shield.');
    await captureLesson('first-module-390', nanoShield, { withHint: false });
    await chooseCombatReward(page, nanoShield);
    await playUntil(page, mapScreen, options);
    expect(await page.evaluate(id => Game.map.nodes.find(node => node.id === id)?.status, combatNode)).toBe('completed');
    await expect(page.locator('#analytics-consent-banner')).toBeHidden();
    expect(await page.evaluate(() => window.MVMConsent.read())).toBe(true);

    const second = await playUntil(page, openingHand, options);
    expect(second.dice.filter(die => die.type === 'SIGNATURE')).toHaveLength(1);
    await expect(labeledDice).toHaveCount(second.dice.length);
    await expect(page.locator('.die[aria-label="SPECIAL, Volley"]')).toBeVisible();
    expect(await page.evaluate(() => Game.player.shield)).toBe(5);
    await page.reload();
    await page.waitForFunction(() => window.Game?.canvas && !document.querySelector('#intro-overlay'));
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
    await expect(page.locator('#reward-instruction')).toHaveText('Choose one for this run');
    await chooseCombatReward(page);

    const third = await playUntil(page, openingHand, options);
    await expect(labeledDice).toHaveCount(third.dice.length);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mvm_class_progress_v1')).xp.tactician)).toBe(200);
    await expect(page.locator('#class-ability-widget [data-action="tact-shield"]')).toBeHidden();
    await playUntil(page, rewardScreen, options);
    await expect(page.locator('#class-award')).toContainText('Guard');
    await chooseCombatReward(page);
    await playUntil(page, openingHand, options);
    const commandShield = page.locator('#class-ability-widget [data-action="tact-shield"]');
    await playUntil(page, s => s.state === s.states.COMBAT && !s.locked && !s.unexpectedPrompt
      && !s.running && !s.depth && !s.paused
      && commandShield.isEnabled(), options);
    await expect(hint).toHaveText('COMMAND TRACK READY');
    await expect(page.locator('.hint-toast.open .hint-toast-body')).toContainText('Shield');
    const lesson = page.locator('.bottom-controls > .hint-toast.open');
    await expect(lesson).toBeVisible();
    await expect(lesson).toHaveCSS('opacity', '1');
    for (const width of [320, 390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      const clear = await lesson.evaluate(el => {
        const box = el.getBoundingClientRect();
        const targets = document.querySelectorAll('#btn-end-turn, #btn-reroll, #reroll-badge, .die-slot, #intent-preview .intent-note, #intent-preview .intent-support');
        return [...targets].filter(t => t.getClientRects().length).every(t => {
          const other = t.getBoundingClientRect();
          return box.left >= other.right + 2 || box.right <= other.left - 2 || box.top >= other.bottom + 2 || box.bottom <= other.top - 2;
        });
      });
      expect(clear, 'Guard overlaps a warning, turn control or die at ' + width).toBe(true);
      await captureLesson('command-track-' + width, commandShield);
    }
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
    await expect(page.locator('#btn-intro-continue')).toHaveText('Play');
    await expect(page.locator('#launch-brand svg')).toHaveCount(3);
    await expect(page.locator('#launch-city')).toHaveAttribute('data-painted', '1');
    await expect(page.locator('#intro-overlay button')).toHaveCount(2);
    await page.locator('#launch-brand').evaluate(title => Promise.all(title.getAnimations({ subtree: true })
      .filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished)));
    await captureActions(page, testInfo, 'prison-splash-' + width, ['#btn-intro-sound', '#btn-intro-continue']);
    await tap(page, '#btn-intro-continue');
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    await expect(page.locator('#first-launch-coach')).toBeVisible();
    await expect(page.locator('#first-launch-coach')).toContainText('ATTACK');
    await expect(page.locator('#btn-settings')).toBeHidden();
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
    await playUntil(page, s => s.breakout && s.room === 1 && s.dice.length === 1 && s.dice[0].type === 'TAC_DEFEND', { timeout: 25000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#launch-title')).toHaveText('Watch Drone');
    await expect(page.locator('#btn-intro-continue')).toHaveText('Resuming escape');
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    await expect(page.locator('#first-launch-coach')).toContainText('DEFEND');
    await expect(page.locator('#screen-start')).toBeHidden();
    const resumed = await readState(page);
    expect(resumed.room).toBe(1);
    expect(resumed.dice.map(die => die.type)).toEqual(['TAC_DEFEND']);
    expect(resumed.dice.every(die => !die.used)).toBe(true);
    const defend = '#dice-container .die[data-slot="defend"]';
    await expectTutorialSpotlight(page, testInfo, defend, 'shield-after-refresh-' + width);

    await expect(page.locator('#btn-settings')).toBeHidden();
    // Keep testing the existing shortcut, accessibility options and lesson resume.
    await page.keyboard.press('Escape');
    await expect.poll(() => page.locator('#modal-settings').evaluate(modal => Number(getComputedStyle(modal).opacity))).toBe(1);
    await captureActions(page, testInfo, 'lesson-settings-' + width,
      ['#btn-all-settings', '#btn-glossary']);
    await tap(page, '#btn-glossary');
    await expect.poll(() => page.locator('#modal-glossary .modal-glossary').evaluate(panel => Number(getComputedStyle(panel).opacity))).toBe(1);
    await captureActions(page, testInfo, 'lesson-quick-rules-' + width,
      ['#btn-glossary-close', '.glossary-tab[data-tab="status"]', '.glossary-tab[data-tab="combos"]',
        '.glossary-tab[data-tab="sectors"]', '.glossary-tab[data-tab="dice"]',
        '.glossary-tab[data-tab="classes"]'], { minGap: 4 });
    await tap(page, '.glossary-tab[data-tab="dice"]');
    await expect(page.locator('.glossary-tab[data-tab="dice"]')).toHaveClass(/active/);
    await tap(page, '#btn-glossary-close');
    await expect(page.locator('#modal-glossary')).toBeHidden();
    await expect(page.locator('#btn-glossary')).toBeFocused();
    if (width === 390) {
      await tap(page, '#btn-all-settings');
      await tap(page, '#settings-tab-display');
      const reducedMotion = page.locator('#chk-reduced-motion');
      await expect(reducedMotion).not.toBeChecked();
      await reducedMotion.check();
      await tap(page, '#btn-settings-back');
      await tap(page, '#settings-tab-more');
      await expect(page.locator('#btn-abandon-run')).toBeHidden();
      await tap(page, '#btn-settings-back');
      await tap(page, '#btn-settings-back');
      await tap(page, '#btn-quit');
      await tap(page, '#btn-save-confirm');
      await expect(page.locator('#btn-start-label')).toHaveText('Resume escape', { ignoreCase: true });
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mvm_settings_v1'))?.reducedMotion)).toBe(true);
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
      return turn.canEndTurn && !turn.locked && !turn.paused && !turn.running && !turn.depth && !turn.unexpectedPrompt;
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
    await expect(coach).toContainText('Drag ATTACK onto the drone');
    expect(await page.evaluate(() => window.__endTurnCalls)).toBe(1);
  });
}

for (const room of ['first-attack','shield-and-turn']) {
  test('a lethal ' + room + ' survives a native reload before contact', async ({ page }, testInfo) => {
    test.setTimeout(50000);
    const drone = room === 'shield-and-turn';
    await recoveryProfile(page, { first_launch_v1: JSON.stringify({v:1, roomIndex: Number(drone), roomId:room}) });
    await resumeProfile(page);
    if (drone) {
      await dragDie(page, 0, 'player');
      await expectTutorialSpotlight(page, testInfo, '#btn-end-turn');
      await tap(page, '#btn-end-turn');
      await expect(page.locator('#first-launch-coach')).toContainText('Drag ATTACK');
    }
    const attack = '#dice-container .die[data-slot="attack"]:not(.used)';
    await expectTutorialSpotlight(page, testInfo, attack);
    await page.keyboard.press('2');
    await page.keyboard.press('r');
    await page.keyboard.press('Space');
    expect((await readState(page)).dice.every(d => !d.used && !d.selected)).toBe(true);
  const observed = [];
  await page.exposeFunction('__reportLethalLesson', value => observed.push(value));
  await page.evaluate(() => {
    const observe = () => {
      if (Game.enemy?.currentHp <= 0 && Game._combatActionDepth > 0) {
        const toast = document.getElementById('achievement-toast');
        const death = {
          enemy: Game.enemy.name, hp: Game.enemy.currentHp, actionDepth: Game._combatActionDepth,
          visibleHp: Game._visibleVitals(Game.enemy).currentHp,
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
  await dragDie(page, 0, drone ? 'enemy' : { x:540, y:255 });
  await loaded;
  expect(observed).toHaveLength(1);
  expect(observed[0]).toMatchObject({
    enemy: drone ? 'WATCH DRONE' : 'CELL LOCK', hp:0, visibleHp:5, achievementVisible:false,
    checkpoint: { v:1, roomIndex:1, roomId:'shield-and-turn', ...(drone ? {complete:true} : {}) }
  });
  expect(observed[0].actionDepth).toBeGreaterThan(0);
  await expect(page.locator('#achievement-toast:not(.hidden)')).toHaveCount(0);
  if (drone) await expectFirstClassChoice(page,testInfo);
  else {
    await expect(page.locator('#first-launch-coach')).toContainText('Drag DEFEND');
    const state = await readState(page);
    expect(state.room).toBe(1);
    expect(state.enemyHp).toBe(5);
    expect(state.dice.map(d=>d.type)).toEqual(['TAC_DEFEND']);
    await expectTutorialSpotlight(page,testInfo,'#dice-container .die[data-slot="defend"]');
  }
  });
}

for (const width of [320,360,390,736]) {
  test('class carousel wraps, separates controls and resists accidental starts at ' + width + 'px', async ({page}, testInfo) => {
    await page.setViewportSize({width,height:width === 320 ? 568 : width === 736 ? 1024 : 844});
    await recoveryProfile(page, { first_launch_v1:JSON.stringify({v:1, roomIndex:1, roomId:'shield-and-turn', complete:true}),
      settings_v1:JSON.stringify({textScale: width===320 ? 140 : 100}) });
    await resumeProfile(page);
    await expectFirstClassChoice(page,testInfo);
    const portrait = page.locator('#select-portrait');
    const start = page.locator('#btn-view-operator');
    const before = await page.evaluate(() => localStorage.getItem('mvm_class_progress_v1'));
    await expect(start).toHaveText('Start as Tactician');
    await tap(page,'#operator-prev');
    await expect(start).toHaveText('Start as Summoner');
    await page.locator('#operator-prev').press('ArrowRight');
    await expect(start).toHaveText('Start as Tactician');
    const box = await portrait.boundingBox();
    const x = box.x + box.width/2, y = box.y + box.height/2;
    const touch = await page.context().newCDPSession(page);
    const gesture = async (sx,sy,dx,dy,hold = 0) => {
      const send = (type, touchPoints) => touch.send('Input.dispatchTouchEvent',{type,touchPoints});
      await send('touchStart',[{x:sx,y:sy}]);
      if (hold) await page.waitForTimeout(hold);
      if (dx || dy) await send('touchMove',[{x:sx+dx,y:sy+dy}]);
      await send('touchEnd',[]);
    };
    await gesture(x,y,-65,5);
    await expect(start).toHaveText('Start as Arcanist');
    await gesture(x,y,4,-35);
    await gesture(x,y,18,2);
    await expect(start).toHaveText('Start as Arcanist');
    await start.scrollIntoViewIfNeeded();
    const b = await start.boundingBox();
    await gesture(b.x+b.width/2,b.y+b.height/2,0,0,720);
    await touch.detach();
    await expect(start).toBeVisible();
    let anchor;
    for (const id of ['arcanist','bloodstalker','annihilator','sentinel','summoner','tactician']) {
      await expect(portrait).toHaveAttribute('data-operator',id);
      const bounds = await page.evaluate(() => {
        const box = id => document.getElementById(id).getBoundingClientRect().toJSON();
        return {name:box('operator-name'), description:box('operator-ability'), start:box('btn-view-operator')};
      });
      expect(bounds.start.top - bounds.description.bottom).toBeGreaterThanOrEqual(4);
      if (anchor != null) expect(Math.abs(anchor-bounds.start.top)).toBeLessThanOrEqual(1);
      anchor = bounds.start.top;
      await testInfo.attach(id + '-controls', {body:JSON.stringify(bounds), contentType:'application/json'});
      await tap(page,'#operator-next');
    }
    await tap(page,'#btn-replay-class');
    for (let i=0;i<5;i++) await tap(page,'#operator-prev');
    await expect(page.locator('#char-detail-overlay')).toBeHidden();
    expect(await recoverySave(page)).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('mvm_class_progress_v1'))).toBe(before);
    await tap(page,'#btn-class-guide');
    await expect(page.locator('#char-detail-overlay')).toContainText('0 lifetime XP');
    await expect(page.locator('.class-milestone .watch-move')).toHaveCount(0);
    await tap(page,'#btn-char-detail-back');
    await expect(start).toBeVisible();
    await page.reload();
    await expect(start).toHaveText('Start as Tactician');
    expect(await recoverySave(page)).toBeNull();
  });
}

test('the shield lesson cannot skip a beat through repeated taps on a short phone', async ({page},testInfo) => {
  await page.setViewportSize({width:320,height:568});
  await recoveryProfile(page, { first_launch_v1: JSON.stringify({v:1,roomIndex:1,roomId:'shield-and-turn'}),
    settings_v1: JSON.stringify({textScale:140}) });
  await resumeProfile(page);
  await expectTutorialSpotlight(page,testInfo,'#dice-container .die[data-slot="defend"]');
  const oldCoach = await page.locator('#first-launch-coach').elementHandle();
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
  await dragDie(page,0,'player');
  const rect = await page.locator('#dice-container .die').boundingBox();
  for (let i=0;i<5;i++) await page.touchscreen.tap(rect.x+rect.width/2,rect.y+rect.height/2);
  await expect(page.locator('#first-launch-coach')).toContainText('Press END TURN');
  const current = await readState(page);
  expect({wait:current.wait,turn:current.turn,hp:current.enemyHp}).toEqual({wait:'enemy_turn',turn:0,hp:5});
  expect(await oldCoach.evaluate(old => old.isConnected ? old.matches('[inert][aria-hidden="true"]:not([id])') : true)).toBe(true);
  await expect(page.locator('.first-launch-coach.coach-leaving')).toHaveCount(0);
  expect(await page.evaluate(() => window.__qaCoachFadeOverlap)).toBe(false);
  await expectTutorialSpotlight(page,testInfo,'#btn-end-turn');
  await expect(page.locator('#btn-settings')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#modal-settings')).toBeVisible();
  await tap(page, '#btn-all-settings');
  await tap(page, '#settings-tab-display');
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
  await seedJourney(page, 0x53415645);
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
      && !s.unexpectedPrompt && !s.depth, { timeout: 45000, events });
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


// Fault only the requested native-storage write. The game, its storage
// adapter and touch handlers still perform every transition and retry.
async function recoveryProfile(page, values = {}) {
  await page.addInitScript(({ values, prefix }) => {
    if (!sessionStorage.getItem('qa-recovery-seeded')) {
      for (const [key, value] of Object.entries(values)) localStorage.setItem(prefix + 'mvm_' + key, value);
      sessionStorage.setItem('qa-recovery-seeded', '1');
    }
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (window.__blockedWrite && key === prefix + 'mvm_' + window.__blockedWrite) {
        throw new DOMException('Storage full during test', 'QuotaExceededError');
      }
      return set.call(this, key, value);
    };
  }, { values, prefix: storagePrefix });
}

async function blockWrite(page, key) {
  await page.evaluate(target => { window.__blockedWrite = target; }, key);
}

async function retryWrite(page) {
  const retry = page.locator('#save-recovery[open] #retry-save');
  await expect(retry).toBeVisible();
  await retry.tap();
  await expect(retry).toBeVisible();
  await blockWrite(page, null);
  await retry.tap();
  await expect(page.locator('#save-recovery')).toBeHidden();
}

async function recoverySave(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('mvm_save_v1__A')));
}

async function resumeProfile(page) {
  // Returning campaigns auto-resume. Waiting for the final state avoids racing
  // a tap against the splash's automatic dismissal on slower devices.
  await page.goto('/');
  await page.waitForFunction(() => window.Game?.canvas && !document.querySelector('#intro-overlay'));
}

// Let the actual draft and campaign checkpoint select and persist the offers.
// Only the entering loadout, elite payout and previous draft count are fixtures.
async function rankedVictory(page, width, revealEvidence) {
  await page.setViewportSize({ width, height: width === 360 ? 740 : 844 });
  await seedJourney(page, 0x57494e);
  await recoveryProfile(page);
  await openGame(page, { returning: true });
  await configureEncounter(page, { ranked: true });
  const started = await page.evaluate(async () => {
    const { UPGRADES_POOL } = await import('/src/constants.js');
    const { Progress } = await import('/src/services/class-progress.js');
    const moduleAt = (id, ...paid) => ({ ...UPGRADES_POOL.find(item => item.id === id), rank: paid.length, paid });
    Game.player.relics = [moduleAt('nano_shield', 40, 75), moduleAt('spike_armor', 75),
      moduleAt('shield_gen'), moduleAt('static_field'), moduleAt('venom_edge')];
    Game.invalidateStackCache();
    Game.player.moduleProgress.drafts = 1;
    Game.map.nodes[0].type = 'elite';
    Game._rewardContext = { encounterType: 'elite', killName: 'Sentry Drone' };
    Game.generateRewards({ prepareOnly: true });
    Game.techFragments = 24;
    Game.pendingReward.loot = { frags: 24, sparks: 0, files: 0 };
    Game._lastClassAward = Progress.plan(Game, 'elite');
    if (!Game.saveGame() || !Game.hasCampaignSave()) throw new Error('Invalid ranked reward checkpoint');
    Game.showCombatWin();
    return performance.now();
  });
  const screen = page.locator('#screen-reward.active.ranked-win');
  const proceed = screen.locator('.victory-continue');
  await expect(screen).toHaveCSS('opacity', '1');
  await expect(proceed).toBeEnabled();
  await expect(proceed).toBeFocused();
  await expect(proceed.locator('span')).toHaveCSS('opacity', '1');
  expect(await screen.locator('#reward-options').evaluate(el => !!el.closest('[inert]'))).toBe(true);
  const meter = screen.locator('.xp-meter');
  const meterState = () => meter.evaluate(el => getComputedStyle(el, '::after').animationPlayState);
  expect(await meterState()).toBe('paused');
  if (revealEvidence) {
    // Wait beyond the previous automatic transition before deliberately proceeding.
    await page.waitForFunction(start => performance.now() - start >= 3400, started);
    await captureActions(page, revealEvidence, 'ranked-reveal-' + width, ['.victory-continue > span']);
    await slideAcross(page, proceed);
    await expect(proceed).toBeEnabled();
    await proceed.tap({ position: { x: 40, y: 90 } });
  } else {
    await proceed.tap();
  }
  await expect(screen.locator('.victory-reveal')).toHaveCount(0, { timeout: 700 });
  expect(await meterState()).toBe('running');
  await expect(screen.locator('#reward-review')).toHaveCount(0);
  await waitForPicker(page, combatPicker, 3);
  await expect(screen.locator('.earned-loot')).toContainText('+150 XP');
  await expect(screen.locator('#reward-options > .reward-card .reward-name').first()).toHaveText('Nano-Shield');
  const before = await recoverySave(page);
  expect(before.pendingReward).toMatchObject({ status: 'offered', promote: 'nano_shield', encounterType: 'elite' });
  expect(before.pendingReward.options.slice(3)).toEqual(['fusion_toxic_coil', 'fusion_reflective_plating']);
  return before;
}

async function slideAcross(page, button) {
  const box = await button.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  // At 390px release on the same button so the browser sends a compatibility
  // click. At 360px cancel the touch stream before the finger lifts.
  if (page.viewportSize().width === 390 || page.context().browser().browserType().name() !== 'chromium') {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 28, y);
    await page.mouse.up();
    return;
  }
  const touch = await page.context().newCDPSession(page);
  try {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 28, y }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  } finally {
    await touch.detach();
  }
}

for (const width of [360, 390]) {
  test(`@quick ranked victory keeps an unconfirmed promotion through reload and applies rapid taps once at ${width}px`, async ({ page }, testInfo) => {
    const before = await rankedVictory(page, width);
    const selectors = before.pendingReward.options.slice(0, 3).map(id => `#reward-options > button[data-module="${id}"]`);
    await captureActions(page, testInfo, 'ranked-victory-' + width, selectors);
    const card = page.locator(selectors[0]);
    await expect(card.locator('.reward-rarity')).toContainText('Legendary');
    const review = page.locator('#reward-review');
    const confirm = page.locator('#confirm-module');
    const rebound = '#reward-review button[data-perk="rebound"]';
    const backlash = '#reward-review button[data-perk="backlash"]';
    await slideAcross(page, card);
    await expect(review).toHaveCount(0);
    await card.tap();
    await expect(confirm).toBeDisabled();
    await page.locator(backlash).tap();
    await expect(confirm).toHaveText('Choose Backlash');
    await slideAcross(page, confirm);
    await expect(confirm).toBeEnabled();
    await review.locator('.win-back').tap();
    await expect(review).toHaveCount(0);
    await expect(card).toBeFocused();
    expect(await recoverySave(page)).toEqual(before);
    await card.tap();
    await expect(confirm).toBeDisabled();
    await page.locator(rebound).tap();
    await expect(confirm).toContainText('Rebound');
    expect(await recoverySave(page)).toEqual(before);
    await page.reload();
    await waitForPicker(page, combatPicker, 3);
    await expect(page.locator('.victory-reveal, #reward-review')).toHaveCount(0);
    expect(await page.evaluate(() => Game.pendingReward)).toEqual(before.pendingReward);
    await card.tap();
    await expect(confirm).toBeDisabled();
    await page.locator(rebound).tap();
    await expect(review).toHaveCSS('opacity', '1');
    await captureActions(page, testInfo, 'ranked-promotion-' + width,
      ['#reward-review .win-back', rebound, backlash, '#confirm-module']);
    const box = await confirm.boundingBox();
    for (let i = 0; i < 2; i++) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('#screen-map.active')).toBeVisible();
    const after = await recoverySave(page);
    expect(after.pendingReward).toBeNull();
    expect(after.fragments).toBe(before.fragments);
    expect(after.player.relics).toEqual([
      { ...before.player.relics[0], rank: 3, paid: [40, 75, 0], perk: 'rebound' }, ...before.player.relics.slice(1)
    ]);
    await page.reload();
    await expect(page.locator('#screen-map.active')).toBeVisible();
    expect(await page.evaluate(() => Game.player.relics)).toEqual(after.player.relics);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mvm_class_progress_v1')).xp.tactician)).toBe(1550);
  });

  test(`@quick ranked victory lists both fusions and refunds only the confirmed pair after retry at ${width}px`, async ({ page }, testInfo) => {
    const before = await rankedVictory(page, width, testInfo);
    const list = page.locator('#screen-reward .fusion-list-button');
    await expect(list).toContainText('2 fusions');
    await list.tap();
    const recipes = ['fusion_toxic_coil', 'fusion_reflective_plating'].map(id => `#reward-review button[data-fusion="${id}"]`);
    await expect(page.locator('#reward-review')).toHaveCSS('opacity', '1');
    await captureActions(page, testInfo, 'ranked-recipes-' + width, ['#reward-review .win-back', ...recipes]);
    await page.locator(recipes[0]).tap();
    await expect(page.locator('#reward-review')).toHaveAccessibleName('Toxic Coil');
    await page.locator('#reward-review .win-back').tap();
    await expect(list).toBeFocused();
    await list.tap();
    await page.locator(recipes[1]).tap();
    await expect(page.locator('#reward-review')).toHaveAccessibleName('Reflective Plating');
    await expect(page.locator('#reward-review .win-lost')).toContainText(['Shield Gen', 'Double Edge']);
    await expect(page.locator('#reward-review .win-refund')).toContainText('+35 Fragments');
    await expect(page.locator('#reward-review')).toHaveCSS('opacity', '1');
    await captureActions(page, testInfo, 'ranked-fusion-' + width, ['#reward-review .win-back', '#confirm-module']);
    expect(await recoverySave(page)).toEqual(before);
    await blockWrite(page, 'save_v1__A');
    await page.locator('#confirm-module').tap();
    await expect(page.locator('#save-recovery[open] #retry-save')).toBeVisible();
    expect(await recoverySave(page)).toEqual(before);
    await retryWrite(page);
    await expect(page.locator('#screen-map.active')).toBeVisible();
    const after = await recoverySave(page);
    expect(after.pendingReward).toBeNull();
    expect(after.fragments).toBe(before.fragments + 35);
    expect(after.firedFusions).toEqual(['fusion_reflective_plating']);
    expect(after.player.relics).toEqual([before.player.relics[0], ...before.player.relics.slice(3),
      expect.objectContaining({ id: 'fusion_reflective_plating', assembled: true })]);
    await page.reload();
    await expect(page.locator('#screen-map.active')).toBeVisible();
    expect(await page.evaluate(() => ({ items: Game.player.relics, fragments: Game.techFragments,
      xp: JSON.parse(localStorage.getItem('mvm_class_progress_v1')).xp.tactician })))
      .toEqual({ items: after.player.relics, fragments: after.fragments, xp: 1550 });
  });
}

test('ranked Panopticon victory plays through to a saved reward and opens sector two at 390px', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 390, height: 844 });
  await seedJourney(page, 0x424f5353);
  await recoveryProfile(page, { hints_seen: JSON.stringify(['first_boss', 'first_reward', 'first_relic']) });
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId: 'arcanist', ranked: true });
  await page.evaluate(async () => {
    Game.map.nodes[0].type = 'boss';
    await Game.startCombat('boss');
  });
  await page.waitForFunction(() => !Game.inputLocked && Game.dicePool.length && Game.enemy?.isBoss);
  // Set up the last hit only. The class action, death sequence, draft and
  // sector crossing all run on the normal presentation and save paths.
  expect(await page.evaluate(() => {
    Game.enemy.phase = 3;
    Game.enemy.currentHp = 1;
    Game.enemy.shield = 0;
    Game.enemy.minions = [];
    Game.updateHUD();
    return Game.enemy.name;
  })).toBe('THE PANOPTICON');
  await page.locator('#class-ability-widget .ca-glyph[data-idx="0"]').tap();
  const reveal = page.locator('#screen-reward.active.ranked-win .victory-reveal');
  await reveal.waitFor({ timeout: 20000 });
  const started = await page.evaluate(() => performance.now());
  await expect(reveal).toHaveAccessibleName('Sector cleared');
  const before = await recoverySave(page);
  expect(before.pendingReward).toMatchObject({ status: 'offered', encounterType: 'boss', sector: 1,
    killName: 'THE PANOPTICON', payoutState: 'settled' });
  expect(before.lastClassAward).toMatchObject({ classId: 'arcanist', amount: 200, after: 1600 });
  await page.waitForFunction(start => performance.now() - start >= 3800, started);
  await captureActions(page, testInfo, 'ranked-boss-reveal-390', ['.victory-continue > span']);
  await reveal.locator('.victory-continue > span').click();
  await expect(reveal).toHaveCount(0);
  await waitForPicker(page, combatPicker, 3);
  await expect(page.locator('#screen-reward .win-mast')).toContainText('Cleared');
  await expect(page.locator('#screen-reward .earned-loot')).toContainText('+200 XP');
  const cards = before.pendingReward.options.map(id => `#reward-options > button[data-module="${id}"]`);
  await captureActions(page, testInfo, 'ranked-boss-rewards-390', cards);
  const selected = await page.evaluate(async () => {
    const { UPGRADES_POOL } = await import('/src/constants.js');
    return Game.pendingReward.options.find(id => !UPGRADES_POOL.some(item => item.id === id && item.instant));
  });
  expect(selected).toBeTruthy();
  await chooseCombatReward(page, page.locator(`#reward-options > button[data-module="${selected}"]`));
  await expect(page.locator('#screen-map.active')).toBeVisible();
  const after = await recoverySave(page);
  expect(after).toMatchObject({ sector: 2, currentIdx: 'start', bossDefeated: false, pendingReward: null });
  expect(after.player.relics.map(item => item.id)).toEqual([selected]);
  await page.reload();
  await expect(page.locator('#screen-map.active')).toBeVisible();
  expect(await page.evaluate(() => ({ sector: Game.sector, receipt: Game.pendingReward,
    relics: Game.player.relics.map(item => item.id),
    xp: JSON.parse(localStorage.getItem('mvm_class_progress_v1')).xp.arcanist })))
    .toEqual({ sector: 2, receipt: null, relics: [selected], xp: 1600 });
});

test('ranked shop sells a module and saves one paid Nano-Shield perk after backing out at 390px', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await recoveryProfile(page, { hints_seen: JSON.stringify(['first_shop', 'first_relic']) });
  await openGame(page, { returning: true });
  await configureEncounter(page, { ranked: true });
  await page.evaluate(async () => {
    const { UPGRADES_POOL } = await import('/src/constants.js');
    Game.player.relics = [{ ...UPGRADES_POOL.find(item => item.id === 'nano_shield'), rank: 2, paid: [40, 75] }];
    Game.invalidateStackCache();
    Game.techFragments = 250;
    const node = Game.map.nodes[0];
    node.type = 'shop';
    Game._campaignCheckpoint = { kind: 'instance', type: 'shop', nodeId: node.id };
    Game._enterNodeInstance(node, { shop: { stock: [{ id: 'crit_lens', type: 'item', cost: 45 }] } });
  });
  const balance = page.locator('#shop-frag-count');
  const upgrade = page.locator('#shop-grid button[data-upgrade="nano_shield"]');
  await expect(page.locator('#screen-shop.active')).toHaveCSS('opacity', '1');
  await page.locator('#shop-grid button.shop-item').filter({ hasText: 'Crit Lens' }).tap();
  await expect(page.locator('#shop-purchase')).toContainText('205 Fragments left');
  await page.locator('#shop-purchase-confirm').tap();
  await expect(balance).toHaveText('205');
  const purchased = await recoverySave(page);
  expect(purchased.player.relics[1]).toMatchObject({ id: 'crit_lens', rank: 0 });
  expect(purchased.checkpoint.shop.stock[0].purchased).toBe(true);
  await expect(page.locator('#shop-grid button[data-upgrade="crit_lens"]')).toBeEnabled();
  await upgrade.tap();
  const sheet = page.locator('#screen-shop #reward-review');
  const confirm = sheet.locator('.win-confirm');
  await expect(sheet).toHaveAccessibleName('Legendary Nano-Shield');
  await expect(sheet).toContainText('120 Fragments');
  await expect(sheet).toContainText('85 Fragments left');
  await expect(confirm).toBeDisabled();
  await sheet.locator('[data-perk="rebound"]').tap();
  await expect(confirm).toContainText('Rebound');
  await sheet.locator('.win-back').tap();
  await expect(upgrade).toBeFocused();
  expect(await recoverySave(page)).toEqual(purchased);
  await upgrade.tap();
  await expect(confirm).toBeDisabled();
  await sheet.locator('[data-perk="backlash"]').tap();
  await expect(confirm).toHaveText('Buy Backlash · 120 Fragments');
  await expect(sheet).toHaveCSS('opacity', '1');
  await captureActions(page, testInfo, 'ranked-shop-promotion-390', ['#reward-review .win-back',
    '#reward-review [data-perk="rebound"]', '#reward-review [data-perk="backlash"]', '#reward-review .win-confirm']);
  await confirm.tap();
  await expect(balance).toHaveText('85');
  await expect(page.locator('#shop-grid .rank-buy')).toHaveCount(0);
  const settled = await recoverySave(page);
  expect(settled.checkpoint.shop.promotionUsed).toBe(true);
  expect(settled.player.relics[0]).toMatchObject({ id: 'nano_shield', rank: 3, paid: [40, 75, 120], perk: 'backlash' });
  await page.reload();
  await expect(page.locator('#screen-shop.active')).toBeVisible();
  await expect(balance).toHaveText('85');
  await expect(page.locator('#shop-grid .rank-buy')).toHaveCount(0);
  await expect(page.locator('#shop-grid .purchased')).toContainText('Crit Lens');
  expect(await page.evaluate(() => Game.player.relics.map(({ id, rank, perk }) => [id, rank, perk ?? null])))
    .toEqual([['nano_shield', 3, 'backlash'], ['crit_lens', 0, null]]);
});

async function openingProfile(page, { rematch = false } = {}) {
  const save = JSON.parse(await readFile(new URL('./returning-save.json', import.meta.url), 'utf8'));
  save.v = 11;
  Object.assign(save.map.nodes[1], { layer: 1, teachDiceLabels: true, enemyName: 'Sentry Drone', connections: ['next'] });
  save.map.nodes.push({ id: 'next', type: 'combat', status: 'locked', layer: 3,
    x: 50, y: 46, teachDiceLabels: true, connections: [] });
  if (rematch) {
    save.map.currentIdx = save.currentIdx = 'fight';
    save.checkpoint = { kind: 'combat', type: 'combat', nodeId: 'fight', enemyName: 'Sentry Drone' };
  } else save.player.hp = 1;
  save.opening = { pending: rematch, losses: rematch ? 1 : 0, won: false, interrupted: false };
  await recoveryProfile(page, { save_v1__A: JSON.stringify(save), campaign_state_v1: 'adopted', runs_started: '1',
    settings_v1: JSON.stringify({ combatPace: 200 }), class_briefing_seen_v4: '["tactician"]' });
  await resumeProfile(page);
  return save;
}

test.describe('save recovery', () => {
  test('the first class choice survives reload and a failed map write before the first fight', async ({ page }, testInfo) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 360, height: 800 });
    await recoveryProfile(page, { first_launch_v1: JSON.stringify({ v: 1, roomIndex: 1, roomId: 'shield-and-turn' }) });
    await resumeProfile(page);
    await expect(page.locator('#first-launch-coach')).toContainText('LESSON 2 OF 2');
    await playUntil(page, s => !s.breakout && s.state === s.states.CHAR_SELECT, { timeout: 60000 });
    await previewClass(page, 'sentinel');
    await tap(page, '#btn-class-guide');
    await tap(page, '#btn-char-detail-back');
    expect(await recoverySave(page)).toBeNull();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#launch-title')).toHaveText('Escape complete');
    await expect(page.locator('#btn-intro-continue')).toHaveText('Opening class selection');
    await expectFirstClassChoice(page, testInfo);
    await tap(page, '#btn-back-char');
    await expect(page.locator('#btn-start-label')).toHaveText('Choose class', { ignoreCase: true });
    await expect(page.locator('#btn-browse-classes, #btn-load-save, #btn-modes').filter({ visible: true })).toHaveCount(0);
    await tap(page, '#btn-start');
    await expect(page.locator('#screen-char-select.active')).toBeVisible();
    expect(await recoverySave(page)).toBeNull();
    await previewClass(page, 'bloodstalker');
    await blockWrite(page, 'save_v1__A');
    await tap(page, '#btn-view-operator');
    await expect(page.locator('#save-recovery[open]')).toBeVisible();
    expect(await recoverySave(page)).toBeNull();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mvm_first_launch_v1')).complete)).toBe(true);
    await retryWrite(page);
    await expect(page.locator('#screen-map.active')).toBeVisible();
    const map = await recoverySave(page);
    expect(map).toMatchObject({ sector: 1, currentIdx: 'start', player: { classId: 'bloodstalker' },
      opening: { pending: false, won: false, losses: 0 }, runRules: { difficulty: 'operator', ascension: 0 } });
    expect(await page.evaluate(() => localStorage.getItem('mvm_first_launch_v1'))).toBeNull();
    await page.getByRole('button', { name: /^Enter Combat$/i }).tap();
    await expect(page.locator('.class-briefing-overlay.active')).toHaveCount(0);
    const checkHand = async () => {
      await page.waitForFunction(() => window.Game?.turnCount === 1 && Game.dicePool.length > 0 && !Game.inputLocked);
      const opening = await readState(page);
      expect(opening).toMatchObject({ classId: 'bloodstalker', state: opening.states.COMBAT, breakout: false });
      expect(opening.dice.some(d => d.type.startsWith('BLD_'))).toBe(true);
      expect(opening.dice.every(d => !d.used && ['BLD_ATTACK', 'BLD_DEFEND'].includes(d.type))).toBe(true);
      expect(await page.evaluate(() => Game.enemy.name)).toBe('Sentry Drone');
      expect(await page.evaluate(() => localStorage.getItem('mvm_runs_started'))).toBe('1');
      return opening.mapCurrentIdx;
    };
    const node = await checkHand();
    await page.reload();
    expect(await checkHand()).toBe(node);
    await expect(page.locator('#screen-char-select')).toBeHidden();
    await expect(page.locator('.class-briefing-overlay')).toHaveCount(0);
    expect((await recoverySave(page)).player.classId).toBe('bloodstalker');
  });

  test('the lethal tutorial attack waits for storage, then reloads the next lesson', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await recoveryProfile(page);
    await openGame(page);
    await expect(page.locator('.die[data-slot="attack"]')).not.toHaveClass(/die-entering/);
    await blockWrite(page, 'first_launch_v1');
    await dragDie(page, (await readState(page)).dice[0].id, 'enemy');
    await captureActions(page, testInfo, 'lesson-retry-360', ['#retry-save']);
    await expect.poll(async () => (await readState(page)).depth).toBe(0);
    expect(await readState(page)).toMatchObject({ room: 0, enemyHp: 0, staged: true });
    const room = () => page.evaluate(() => JSON.parse(localStorage.getItem('mvm_first_launch_v1')).roomIndex);
    expect(await room()).toBe(0);
    await retryWrite(page);
    await expect.poll(room).toBe(1);
    await expect(page.locator('#first-launch-coach')).toContainText('DEFEND');
    await page.reload();
    await expect(page.locator('#first-launch-coach')).toContainText('DEFEND');
    expect(await readState(page)).toMatchObject({ room: 1, staged: true });
    expect(await recoverySave(page)).toBeNull();
  });

  test('a failed module pick retries once and survives a cold reload', async ({ page }, testInfo) => {
    const save = JSON.parse(await readFile(new URL('./returning-save.json', import.meta.url), 'utf8'));
    save.v = 10;
    save.map.currentIdx = save.currentIdx = 'fight';
    save.pendingReward = { v: 1, id: 'mobile-reward', status: 'offered', payoutState: 'settled',
      sector: 1, nodeId: 'fight', encounterType: 'combat', options: ['nano_shield', 'hull_plating', 'stim_pack'] };
    await recoveryProfile(page, { save_v1__A: JSON.stringify(save), campaign_state_v1: 'adopted' });
    await resumeProfile(page);
    const previous = await recoverySave(page);
    await blockWrite(page, 'save_v1__A');
    await page.locator('.reward-card').filter({ hasText: 'Nano-Shield' }).tap();
    await captureActions(page, testInfo, 'module-retry-390', ['#retry-save']);
    expect(await recoverySave(page)).toEqual(previous);
    expect(await page.evaluate(() => localStorage.getItem('mvm_achievements_v1'))).toBeNull();
    await retryWrite(page);
    await expect(page.locator('#screen-map.active')).toBeVisible();
    const settled = await recoverySave(page);
    expect(settled.map.nodes[1].status).toBe('completed');
    expect(settled.pendingReward).toBeNull();
    expect(settled.player.relics.map(item => item.id)).toEqual(['nano_shield']);
    const wallet = await page.evaluate(() => localStorage.getItem('mvm_sparks'));
    await page.reload();
    await expect(page.locator('#screen-map.active')).toBeVisible();
    expect(await page.evaluate(() => Game.player.relics.map(item => item.id))).toEqual(['nano_shield']);
    expect(await page.evaluate(() => localStorage.getItem('mvm_sparks'))).toBe(wallet);
  });

  test('a first defeat reopens the Sentry without spending another life or run', async ({ page }, testInfo) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 360, height: 740 });
    const save = await openingProfile(page);
    await blockWrite(page, 'save_v1__A');
    await page.getByRole('button', { name: /^Enter Combat$/i }).tap();
    await expect(page.locator('#save-recovery[open]')).toBeVisible();
    expect((await recoverySave(page)).currentIdx).toBe('start');
    await retryWrite(page);
    // Let the Sentry actually attack by passing instead of defending.
    const prompt = page.locator('#opening-rematch[open]');
    for (let i = 0; i < 10; i++) {
      await page.waitForFunction(() => document.querySelector('#opening-rematch[open]')
        || (Game.turnCount > 0 && !Game.inputLocked && !Game._endTurnRunning && !Game._combatActionDepth
          && !Game.qte?.active && Date.now() - Game._combatStartedAt >= 500));
      if (await prompt.isVisible()) break;
      const before = (await readState(page)).turn;
      await tap(page, '#btn-end-turn');
      await page.waitForFunction(turn => Game.turnCount !== turn || Game._endTurnRunning
        || document.querySelector('#opening-rematch[open]'), before);
    }
    await captureActions(page, testInfo, 'opening-rematch-360', ['#retry-opening', '#leave-opening']);
    const lost = await recoverySave(page);
    expect(lost.opening).toMatchObject({ pending: true, losses: 1, won: false });
    expect(lost.player.hp).toBe(save.player.hp);
    expect(lost.completedNode.currentIdx).toBe('start');
    expect(await page.evaluate(() => localStorage.getItem('mvm_run_history'))).toBeNull();
    await tap(page, '#retry-opening');
    await page.waitForFunction(() => Game.turnCount === 1 && !!Game.enemy && !Game.inputLocked);
    expect(await readState(page)).toMatchObject({ hp: save.player.hp, turn: 1, mapCurrentIdx: 'fight' });
    expect((await recoverySave(page)).opening).toMatchObject({ pending: false, losses: 1, won: false });
  });

  test('a rematch survives Save and Return and a failed retry, then records the win separately', async ({ page }, testInfo) => {
    test.setTimeout(240000);
    await seedJourney(page, 0x52455452);
    const save = await openingProfile(page, { rematch: true });
    await captureActions(page, testInfo, 'opening-rematch-390', ['#retry-opening', '#leave-opening']);
    await tap(page, '#leave-opening');
    await expect(page.locator('#screen-start.active')).toBeVisible();
    await tap(page, '#btn-load-save');
    await expect(page.locator('#opening-rematch[open]')).toBeVisible();
    await page.reload();
    await expect(page.locator('#opening-rematch[open]')).toBeVisible();
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    await blockWrite(page, 'save_v1__A');
    await tap(page, '#retry-opening');
    await expect(page.locator('#save-recovery[open]')).toBeVisible();
    expect((await recoverySave(page)).opening).toEqual(save.opening);
    await retryWrite(page);
    const ready = await playUntil(page, s => s.state === s.states.COMBAT && s.dice.length && !s.locked);
    expect(ready).toMatchObject({ hp: 30, turn: 1, mapCurrentIdx: 'fight' });
    expect(await page.evaluate(() => Game.enemy.name)).toBe('Sentry Drone');
    await playUntil(page, s => s.state === s.states.REWARD);
    expect((await recoverySave(page)).opening).toMatchObject({ pending: false, won: true, losses: 1 });
    // The first kill pays into the victory receipt. A separate toast would
    // cover the upgrade choice and repeat the same award.
    await continueVictory(page);
    await waitForPicker(page, combatPicker, 3);
    const award = await page.evaluate(async () => {
      const { Achievements } = await import('/src/services/achievements.js');
      return { firstKill: Achievements.isUnlocked('FIRST_KILL'),
        sparks: Game.pendingReward.loot.sparks, lifetime: Game.sparksLifetime };
    });
    expect(award.firstKill).toBe(true);
    expect(award.sparks).toBeGreaterThan(0);
    expect(award.sparks).toBe(award.lifetime);
    const receipt = page.locator('#class-award .earned-loot');
    await expect(receipt).toBeVisible();
    await expect(receipt).toContainText('+' + award.sparks + ' Spark');
    await expect(page.locator('#class-award .reward-goal')).toContainText('permanent Sanctuary upgrades');
    await expect(page.locator('#achievement-toast.active, #victory-tally.active')).toHaveCount(0);
    const gap = await receipt.evaluate(el => document.querySelector('#reward-options .reward-card').getBoundingClientRect().top
      - el.getBoundingClientRect().bottom);
    expect(gap).toBeGreaterThan(0);
    await page.screenshot({ path: testInfo.outputPath('rematch-victory-390.png') });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mvm_opening_result_v1'))))
      .toMatchObject({ losses: 1, firstTry: false });
    expect(await page.evaluate(() => localStorage.getItem('mvm_runs_started'))).toBe('1');
    expect(await page.evaluate(() => localStorage.getItem('mvm_run_history'))).toBeNull();
  });

  test('a Sanctuary purchase finishes exactly once after closing during a blocked write', async ({ page }) => {
    await recoveryProfile(page, { sparks: '9', sparks_lifetime: '9', upgrades: '[]',
      unlocks_v1: JSON.stringify({ sanctuary: true }), sanctuary_seen: '1' });
    await openGame(page, { returning: true });
    await tap(page, '#btn-upgrades');
    const card = page.locator('.upgrade-card').filter({ hasText: "Gaia's Heart" });
    await blockWrite(page, 'upgrades');
    await card.tap();
    await expect(page.locator('#save-recovery[open]')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('mvm_wallet_pending_v1'))).toBeTruthy();
    await page.reload();
    await tap(page, '#intro-overlay');
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    await tap(page, '#btn-upgrades');
    await expect(card).toHaveClass(/unlocked/);
    await expect(page.locator('#sanctuary-sparks')).toHaveText('4');
    expect(await page.evaluate(() => ({ pending: localStorage.getItem('mvm_wallet_pending_v1'),
      upgrades: JSON.parse(localStorage.getItem('mvm_upgrades')), balance: localStorage.getItem('mvm_sparks'),
      lifetime: localStorage.getItem('mvm_sparks_lifetime') })))
      .toEqual({ pending: null, upgrades: ['m_life'], balance: '4', lifetime: '9' });
  });
});

for (const width of [360,390]) {
  test('Sanctuary restoration and class mastery stay independent at ' + width + 'px', async ({page},testInfo) => {
    await page.setViewportSize({ width, height:844 });
    await recoveryProfile(page, {
      sparks:'8', sparks_lifetime:'8', upgrades:JSON.stringify(['m_life','m_thorn','m_greed']),
      unlocks_v1:JSON.stringify({ sanctuary:true }), sanctuary_seen:'1',
      achievements_v1:JSON.stringify(['CLEAR_SECTOR_1','CLEAR_SECTOR_2','CLEAR_SECTOR_3','CLEAR_SECTOR_4',
        'FIRST_RUN_COMPLETE','CLASS_TACTICIAN'])
    });
    await openGame(page,{returning:true});
    await tap(page,'#btn-upgrades');
    await expect(page.locator('#upgrade-list summary')).toHaveCount(6);
    await expect(page.locator('.recommended-upgrade')).toContainText('Hardened Hull');
    await expect(page.locator('#upgrade-list')).toHaveCSS('opacity','1');
    await captureActions(page,testInfo,'sanctuary-upgrades-'+width,[
      '.recommended-upgrade button','#btn-achievements','#btn-back-meta'
    ]);
    await tap(page,'#upgrade-list summary');
    await expect(page.locator('[data-upgrade="m_life"]')).toHaveAttribute('aria-pressed','true');
    await tap(page,'#btn-view-sanctuary');
    await expect(page.locator('#sanctuary-trophies button')).toHaveCount(5);
    await tap(page,'#sanctuary-trophies button');
    await expect(page.locator('#sanctuary-trophy-detail')).toContainText('Sector 1 cleared');
    await tap(page,'#sanctuary-next');
    await captureActions(page,testInfo,'sanctuary-world-'+width,[
      '#sanctuary-prev','#sanctuary-next','#btn-achievements','#btn-back-meta'
    ]);
    await tap(page,'#btn-sanctuary-upgrades');
    await expect(page.locator('#sanctuary-sparks')).toHaveText('8');
    await tap(page,'#btn-back-meta');
    await tap(page,'#btn-browse-classes');
    await tap(page,'.char-card[data-class-id="tactician"]');
    await tap(page,'#btn-class-guide');
    await tap(page,'.mastery-toggle');
    await expect(page.locator('.mastery-parts button')).toHaveCount(3);
    await tap(page,'.mastery-buttons button');
    await expect(page.locator('.style-status')).toContainText('Preview only');
    expect(await page.evaluate(()=>localStorage.getItem('mvm_mastery_styles_v1'))).toBeNull();
    // Inspect the final panel after the overlay's own entrance fade.
    await expect(page.locator('#char-detail-overlay')).toHaveCSS('opacity','1');
    await expect(page.locator('#char-detail-overlay .char-detail-content')).toHaveCSS('background-color','rgb(8, 15, 32)');
    await captureActions(page,testInfo,'mastery-preview-'+width,[
      '.mastery-parts button:first-child','.mastery-parts button:nth-child(2)','.mastery-parts button:last-child'
    ], {minGap:5});
    await tap(page,'.mastery-buttons button:last-child');
    await tap(page,'.mastery-parts button:last-child');
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('mvm_mastery_styles_v1'))))
      .toEqual({ tactician:{trim:false,trail:false,crest:true} });
    await tap(page,'#btn-char-detail-back');
    await tap(page,'#btn-class-guide');
    await tap(page,'.mastery-toggle');
    await expect(page.locator('.mastery-parts button:last-child')).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('.mastery-parts button:first-child')).toHaveAttribute('aria-pressed','false');
  });
}

async function captureActions(page, testInfo, name, selectors, { minGap = 6 } = {}) {
  for (const selector of selectors) {
    await expect(page.locator(selector)).toBeVisible();
  }
  // Compare controls in one frame. Separate browser calls can sample different
  // positions of a moving panel and count its travel as a smaller gap.
  const boxes = await page.evaluate(selectors => selectors.map(selector => {
    const node = document.querySelector(selector);
    const r = node.getBoundingClientRect();
    return { selector, x: r.x, y: r.y, width: r.width, height: r.height,
      reachable: node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) };
  }), selectors);
  for (const box of boxes) {
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.reachable).toBe(true);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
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
    await tap(page, '#btn-browse-classes');
    await playUntil(page, s => s.state === s.states.CHAR_SELECT, { timeout: 25000 });
    await page.waitForFunction(() => {
      const screen = document.getElementById('screen-char-select');
      return Number(getComputedStyle(screen).opacity) >= 0.99;
    });
    const operators = [];
    const markers = page.locator('#char-grid .char-card');
    await expect(markers).toHaveCount(6);
    for (const button of await markers.all()) {
      await button.tap();
      const label = await button.getAttribute('aria-label');
      await expect(page.locator('#operator-name')).toHaveText(label);
      await expect(page.locator('#btn-view-operator')).toHaveText('Start as ' + label);
      await expect(button).toHaveAttribute('aria-pressed', 'true');
    }
    await markers.first().tap();
    const levels = page.locator('#difficulty-frames .diff-frame');
    await expect(levels).toHaveCount(3);
    for (const button of [...await markers.all(), ...await levels.all()]) {
      await button.scrollIntoViewIfNeeded();
      const card = await button.evaluate(el => {
        const box = el.getBoundingClientRect(), label = el.querySelector('.diff-frame-name');
        const rect = label?.getBoundingClientRect();
        return { name: el.getAttribute('aria-label') || label?.textContent, left: box.left, right: box.right,
          height: box.height, width: box.width, labelLeft:rect?.left, labelRight:rect?.right,
          reachable: el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)) };
      });
      expect(card.name).toBeTruthy();
      expect(card.left).toBeGreaterThanOrEqual(0);
      expect(card.right).toBeLessThanOrEqual(width);
      if (card.labelLeft != null) {
        expect(card.labelLeft).toBeGreaterThan(card.left);
        expect(card.labelRight).toBeLessThan(card.right);
      }
      expect(card.width).toBeGreaterThanOrEqual(44);
      expect(card.height).toBeGreaterThanOrEqual(44);
      expect(card.reachable).toBe(true);
      operators.push(card);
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

async function defeatCampaign(page, sector = 1, boss = false) {
  await configureEncounter(page, { ranked:true, classId:'tactician', enemyName:boss ? 'THE PANOPTICON' : 'Heavy Loader', hp:1 });
  await page.evaluate(async ({sector,boss}) => {
    const { UPGRADES_POOL } = await import('/src/constants.js');
    Object.assign(Game, {runStartedAt:Date.now(), sector, _opening:null, _firstLaunchSession:null, _sparksAtStart:0,
      _sharedGauntletStarted:false, _userReducedMotion:false, _endlessActive:false,
      runStats:{turns:6,kills:3,damageTaken:30,totalDamage:70,synergies:[],rerollsUsed:1}});
    Game.enemy.isBoss = boss;
    Game.enemy.currentHp = 60;
    Game.player.relics = ['nano_shield','loot_bot'].map(id=>({...UPGRADES_POOL.find(m=>m.id===id),rank:2}));
    Game.player.currentHp=0;
    Game.gameOver();
  }, {sector,boss});
}

async function reopenReturn(page) {
  await page.reload();
  await expect(page.locator('#screen-gameover.active .return-panel:not([inert])')).toBeVisible({timeout:12000});
}
for (const width of [360,390]) {
  test('first return saves the purchase and restarts the same class at ' + width + 'px', async ({page},info) => {
    await page.setViewportSize({width,height:844});
    await openGame(page,{returning:true});
    await defeatCampaign(page);
    if (width===360) {
      await expect(page.locator('#screen-gameover.return-departing')).toHaveCount(1);
      await reopenReturn(page);
    }
    await expect(page.locator('.return-panel:not([inert]) .return-primary')).toContainText('Buy for 5 Sparks');
    await expect(page.locator('.return-upgrade')).toContainText("Gaia's Heart");
    await expect(page.locator('#screen-gameover')).toHaveCSS('opacity','1');
    await captureActions(page,info,'guided-return-'+width,['.return-primary','#btn-retry-class','.return-links button:first-child','#btn-defeat-sanctuary','#btn-menu'],{minGap:4});
    if (width === 360) {
      const contained = await page.evaluate(async () => {
        const scale = document.querySelector('#sld-text-scale');
        scale.value = '140';
        scale.dispatchEvent(new Event('change', { bubbles:true }));
        await document.fonts.ready;
        const frame = document.querySelector('#game-container').getBoundingClientRect();
        return [...document.querySelectorAll('.return-actions button,.return-links button')].map(node => {
          const b = node.getBoundingClientRect();
          return b.top >= frame.top && b.bottom <= frame.bottom && b.height >= 44
            && node.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
        });
      });
      expect(contained).toEqual([true,true,true,true,true]);
    }
    const balance = await page.evaluate(()=>Game.sparks);
    await page.locator('.return-primary').tap();
    await expect(page.locator('.return-upgrade')).toContainText('Installed');
    await reopenReturn(page);
    await expect(page.locator('.return-upgrade')).toContainText('Installed');
    expect(await page.evaluate(()=>[Game.sparks,Game.metaUpgrades.filter(id=>id==='m_life').length])).toEqual([balance-5,1]);
    await page.locator('#btn-retry-class').tap();
    await expect(page.locator('#screen-map.active')).toBeVisible();
    expect(await page.evaluate(()=>[Game.player.classId,Game.player.maxHp])).toEqual(['tactician',50]);
    await page.reload();
    await expect(page.locator('#screen-map.active')).toBeVisible();
    expect(await page.evaluate(()=>[Game.sparks,Game.player.maxHp])).toEqual([balance-5,50]);
  });
}
test('boss record precedes a single recoverable starter and survives reload', async ({page},info)=>{
  await recoveryProfile(page,{first_loss_support_v1:'1',runs_started:'2'});
  await openGame(page,{returning:true});
  await defeatCampaign(page,1,true);
  await expect(page.locator('.return-panel:not([inert]) .return-primary')).toHaveText('Recover a module');
  await expect(page.locator('.return-caption')).toContainText('12% HP left');
  await page.screenshot({path:info.outputPath('boss-return.png')});
  await tap(page,'.return-primary');
  await expect(page.locator('.return-choice')).toHaveCount(2);
  await page.locator('.return-choice').last().tap();
  await reopenReturn(page);
  await tap(page,'.return-primary');
  await expect(page.locator('.return-choice[aria-pressed=true]')).toContainText('Loot Bot');
  await expect(page.locator('.return-panel:not([inert])')).toBeVisible();
  await captureActions(page,info,'module-recovery',['.return-choice:first-child','.return-choice:last-child','.return-primary','#btn-retry-class'],{minGap:4});
  await tap(page,'.return-primary');
  await expect(page.locator('#screen-map.active')).toBeVisible();
  await page.reload();
  await expect(page.locator('#screen-map.active')).toBeVisible();
  expect(await page.evaluate(()=>Game.player.relics.map(m=>[m.id,m.rank||0]))).toEqual([['loot_bot',0]]);
  expect(await page.evaluate(()=>Game._runBenefits.sources)).toContain('loot_bot');
});
