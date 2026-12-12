import { readFile } from 'node:fs/promises';
import { test, expect, storagePrefix } from './fixtures.js';
import { UPGRADES_POOL } from '../../src/constants.js';

const menuActions = [
  '#btn-settings-main', '#btn-start', '#btn-challenge', '#btn-upgrades',
  '#btn-intel', '#btn-menu-tutorial', '#btn-gauntlet-preset'
];
const settingsActions = [
  '#btn-resume', '#settings-tab-audio', '#settings-tab-display',
  '#settings-tab-gameplay', '#settings-tab-credits', '#btn-glossary'
];

async function measure(page, selectors) {
  return page.evaluate(selectors => Object.fromEntries(selectors.map(selector => {
    const element = document.querySelector(selector);
    const rect = element.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element.querySelector('.ttl') || element);
    const label = range.getBoundingClientRect();
    return [selector, { ...rect.toJSON(), labelLeft: label.left, labelRight: label.right,
      clientHeight: element.clientHeight, scrollHeight: element.scrollHeight,
      clientWidth: element.clientWidth, scrollWidth: element.scrollWidth,
      reachable: element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) }];
  })), selectors);
}

function expectInside(box, shell, margin = 0) {
  expect(box.left, 'left edge').toBeGreaterThanOrEqual(shell.left + margin - 1);
  expect(box.top, 'top edge').toBeGreaterThanOrEqual(shell.top + margin - 1);
  expect(box.right, 'right edge').toBeLessThanOrEqual(shell.right - margin + 1);
  expect(box.bottom, 'bottom edge').toBeLessThanOrEqual(shell.bottom - margin + 1);
}

function expectTapTarget(target, container) {
  expectInside(target, container);
  expect(target.height).toBeGreaterThanOrEqual(44 - 0.01);
  expect(target.width).toBeGreaterThanOrEqual(44 - 0.01);
  expect(target.reachable).toBe(true);
}

async function swipeUp(page, box) {
  const cdp = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2;
  const start = box.y + box.height * 0.78;
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: start, id: 1 }] });
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove',
        touchPoints: [{ x, y: start - box.height * 0.54 * i / 8, id: 1 }] });
    }
    // Let the last touch position settle so the measurement sees its scroll.
    await page.waitForTimeout(140);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

async function capture(page, testInfo, name, selectors) {
  const bounds = await measure(page, selectors);
  const path = testInfo.outputPath(name + '.png');
  await page.screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
  await testInfo.attach(name + '-bounds', { body: JSON.stringify(bounds, null, 2), contentType: 'application/json' });
  return bounds;
}

const profiles = [
  { width: 320, height: 640 }, { width: 360, height: 740 },
  { width: 390, height: 844 }, { width: 768, height: 1024 },
  { width: 1280, height: 720 }
];

for (const viewport of profiles) {
  const { width, height } = viewport;
  test.describe(`shell layout at ${width} × ${height}`, () => {
    test.use({ viewport, isMobile: width < 1000, hasTouch: width < 1000 });
    test('unlocked title menu and large-print settings stay inside the shell', async ({ page }, testInfo) => {
      await page.addInitScript(prefix => {
        localStorage.setItem(prefix + 'mvm_first_run_done', '1');
        localStorage.setItem(prefix + 'mvm_analytics_consent', 'denied');
        localStorage.setItem(prefix + 'mvm_unlocks_v1', JSON.stringify({ daily: true, sanctuary: true, intel: true }));
      }, storagePrefix);
      const activate = selector => {
        const target = page.locator(selector);
        return width < 1000 ? target.tap() : target.click();
      };
      await page.goto('/');
      await expect(page.locator('#btn-intro-continue')).toHaveText('Continue', { ignoreCase: true });
      await activate('#btn-intro-continue');
      await expect(page.locator('#intro-overlay')).toHaveCount(0);
      await expect(page.locator('#screen-start')).toHaveCSS('opacity', '1');
      await expect.poll(() => page.locator('.db-footer').evaluate(element => element.getAnimations().every(
        animation => animation.playState === 'finished' || animation.effect.getTiming().iterations === Infinity))).toBe(true);
      const menu = await capture(page, testInfo, `unlocked-menu-${width}`,
        ['#game-container', '.db-orb-stage', '.db-orb', '.db-bottom-block', ...menuActions]);
      for (const selector of menuActions) expectTapTarget(menu[selector], menu['#game-container']);
      expect(menu['.db-bottom-block'].top - menu['.db-orb'].bottom).toBeGreaterThanOrEqual(0);

      await activate('#btn-settings-main');
      await activate('#settings-tab-display');
      const label = page.locator('label[for="chk-high-contrast"]');
      const baseSize = await label.evaluate(element => parseFloat(getComputedStyle(element).fontSize));
      await page.locator('#sld-text-scale').focus();
      await page.keyboard.press('End');
      await expect(page.locator('.setting-value[data-for="sld-text-scale"]')).toHaveText('140%');
      expect(await label.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeCloseTo(baseSize * 1.4, 1);
      await expect(page.locator('#settings-pane-display')).toHaveCSS('opacity', '1');
      const settings = await capture(page, testInfo, `settings-display-large-text-${width}`,
        ['#game-container', '.settings-modal', '.settings-body', '.settings-tabs', ...settingsActions]);
      expectInside(settings['.settings-modal'], settings['#game-container'], 8);
      expect(settings['.settings-body'].scrollHeight).toBeGreaterThan(settings['.settings-body'].clientHeight);
      expect(settings['.settings-body'].scrollWidth).toBeLessThanOrEqual(settings['.settings-body'].clientWidth + 1);
      for (const selector of settingsActions) expectTapTarget(settings[selector], settings['.settings-modal']);

      const pane = page.locator('.settings-body');
      if (width < 1000) {
        await swipeUp(page, settings['.settings-body']);
      } else {
        const body = settings['.settings-body'];
        await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2);
        await page.mouse.wheel(0, 500);
      }
      await expect.poll(() => pane.evaluate(element => element.scrollTop)).toBeGreaterThan(20);
      expect(await page.locator('#modal-settings').evaluate(element => element.scrollTop)).toBe(0);
      await activate('#settings-tab-gameplay');
      await expect(page.locator('#settings-tab-gameplay')).toHaveAttribute('aria-selected', 'true');
      await expect.poll(() => pane.evaluate(element => element.scrollTop)).toBe(0);
      await activate('#btn-glossary');
      await expect(page.locator('.modal-glossary')).toHaveCSS('opacity', '1');
      const glossary = await capture(page, testInfo, `quick-rules-large-text-${width}`,
        ['#game-container', '.modal-glossary', '#btn-glossary-close', '#glossary-body',
          ...['status', 'combos', 'sectors', 'dice', 'qte', 'classes'].map(tab => `.glossary-tab[data-tab="${tab}"]`)]);
      expectInside(glossary['.modal-glossary'], glossary['#game-container'], 8);
      for (const [selector, bounds] of Object.entries(glossary)) {
        if (selector === '#btn-glossary-close' || selector.startsWith('.glossary-tab')) {
          expectTapTarget(bounds, glossary['.modal-glossary']);
          expect(bounds.labelLeft).toBeGreaterThanOrEqual(bounds.left);
          expect(bounds.labelRight).toBeLessThanOrEqual(bounds.right);
        }
      }
      if (width === 320) {
        for (const tab of ['classes', 'combos']) {
          await activate(`.glossary-tab[data-tab="${tab}"]`);
          const visibleEntries = await capture(page, testInfo, `quick-rules-${tab}-${width}`,
            ['#glossary-body', '.glossary-item-name']);
          const body = visibleEntries['#glossary-body'];
          expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1);
          expect(visibleEntries['.glossary-item-name'].labelRight).toBeLessThanOrEqual(body.right);
        }
      }
      if (width === 360 || width === 390) {
        await swipeUp(page, glossary['#glossary-body']);
        await expect.poll(() => page.locator('#glossary-body').evaluate(element => element.scrollTop)).toBeGreaterThan(20);
        expect(await page.locator('#modal-glossary').evaluate(element => element.scrollTop)).toBe(0);
      }
      await activate('#btn-glossary-close');
      await expect(page.locator('#modal-glossary')).toBeHidden();
      await expect(page.locator('#btn-glossary')).toBeFocused();
      await activate('#btn-resume');
      await expect(page.locator('#modal-settings')).toBeHidden();

      const enlargedMenu = await capture(page, testInfo, `unlocked-menu-large-text-${width}`, ['#game-container', ...menuActions]);
      for (const selector of menuActions) {
        const target = enlargedMenu[selector];
        expectTapTarget(target, enlargedMenu['#game-container']);
        expect(target.labelLeft).toBeGreaterThanOrEqual(target.left - 1);
        expect(target.labelRight).toBeLessThanOrEqual(target.right + 1);
      }
    });
  });
}

test('operator selection, class details and Custom Run fit small touch screens', async ({ page }, testInfo) => {
  test.setTimeout(75000);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(prefix => {
    localStorage.setItem(prefix + 'mvm_first_run_done', '1');
    localStorage.setItem(prefix + 'mvm_analytics_consent', 'denied');
    localStorage.setItem(prefix + 'mvm_ascension_unlocked', '3');
  }, storagePrefix);
  await page.goto('/');
  await page.locator('#btn-intro-continue').tap();
  await expect(page.locator('#screen-start')).toHaveCSS('opacity', '1');
  await page.locator('#btn-start').tap();
  for (let scene = 1; scene <= 5; scene++) await page.locator('#sb-btn-next').tap();
  await page.locator('#sb-btn-begin').tap();
  await expect(page.locator('#screen-char-select')).toHaveCSS('opacity', '1');

  const selectTitle = '#screen-char-select > h2';
  const title = await capture(page, testInfo, 'operator-title-320', ['#game-container', selectTitle]);
  expect(title[selectTitle].labelLeft).toBeGreaterThanOrEqual(title[selectTitle].left - 1);
  expect(title[selectTitle].labelRight).toBeLessThanOrEqual(title[selectTitle].right + 1);
  await page.evaluate(() => document.documentElement.style.setProperty('--text-scale-multiplier', '1.4'));
  await page.locator('.char-card[data-class-id="bloodstalker"]').tap();
  await expect(page.locator('#char-detail-overlay')).toHaveCSS('opacity', '1');
  const detail = await capture(page, testInfo, 'class-detail-320', ['#game-container',
    '.char-detail-content', '.char-detail-body', '.char-detail-actions', '#btn-char-detail-back', '#btn-char-detail-confirm']);
  const panel = detail['.char-detail-content'];
  const detailBody = detail['.char-detail-body'];
  expectInside(panel, detail['#game-container'], 8);
  expect(detailBody.scrollWidth).toBeLessThanOrEqual(detailBody.clientWidth + 1);
  expect(detailBody.bottom).toBeLessThanOrEqual(detail['.char-detail-actions'].top);
  expectTapTarget(detail['#btn-char-detail-back'], panel);
  expectTapTarget(detail['#btn-char-detail-confirm'], panel);
  await swipeUp(page, detailBody);
  await expect.poll(() => page.locator('.char-detail-body').evaluate(element => element.scrollTop)).toBeGreaterThan(20);
  await page.locator('#btn-char-detail-back').tap();
  await expect(page.locator('#char-detail-overlay')).toBeHidden();

  await page.locator('#btn-custom-run').tap();
  const controls = ['#btn-custom-run-clear', '#btn-custom-run-apply'];
  await expect(page.locator('.custom-run-panel')).toHaveCSS('opacity', '1');
  const custom = await capture(page, testInfo, 'custom-run-320',
    ['#game-container', '.custom-run-panel', '.custom-run-scroll', ...controls]);
  expectInside(custom['.custom-run-panel'], custom['#game-container'], 8);
  const customScroll = custom['.custom-run-scroll'];
  expect(customScroll.scrollWidth).toBeLessThanOrEqual(customScroll.clientWidth + 1);
  expect(customScroll.scrollHeight).toBeGreaterThan(customScroll.clientHeight);
  for (const selector of controls) {
    expectTapTarget(custom[selector], custom['.custom-run-panel']);
    const lineCount = await page.locator(selector).evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getClientRects().length;
    });
    expect(lineCount).toBe(1);
  }
  await swipeUp(page, customScroll);
  await expect.poll(() => page.locator('.custom-run-scroll').evaluate(element => element.scrollTop)).toBeGreaterThan(20);
  await page.locator('#btn-custom-run-clear').tap();
  await page.locator('#btn-custom-run-apply').tap();
  await expect(page.locator('#custom-run-modal')).toBeHidden();
});

for (const width of [360, 390]) {
  test(`combat phase text and built-in panels fit a ${width}px touch screen`, async ({ page }, testInfo) => {
    test.setTimeout(75000);
    page.setDefaultTimeout(15000);
    await page.setViewportSize({ width, height: 780 });
    const snapshot = JSON.parse(await readFile(new URL('./returning-save.json', import.meta.url), 'utf8'));
    snapshot.player.hp = snapshot.player.maxHp = 100;
    snapshot.map.nodes[1].enemyName = 'Sentry Drone';
    snapshot.player.relics = UPGRADES_POOL.filter(module => ['minion_core', 'thorn_mail', 'shield_gen'].includes(module.id));
    await page.addInitScript(({ snapshot, prefix }) => {
      localStorage.setItem(prefix + 'mvm_first_run_done', '1');
      localStorage.setItem(prefix + 'mvm_analytics_consent', 'denied');
      localStorage.setItem(prefix + 'mvm_settings_v1', JSON.stringify({ textScale: 140, autoQTE: true }));
      localStorage.setItem(prefix + 'mvm_save_v1__A', JSON.stringify(snapshot));
    }, { snapshot, prefix: storagePrefix });
    await page.goto('/');
    const combat = page.locator('.map-node-abs.available[data-type="combat"]');
    await expect(combat).toBeVisible();
    // Keep the real banners on screen long enough to sample their settled CSS
    // and capture a screenshot on a busy runner. The compact notice is still
    // nonblocking, and its normal timeout is covered by the lifecycle tests.
    await page.evaluate(() => {
      const showPhaseBanner = Game.showPhaseBanner;
      Game.showPhaseBanner = function (text, subtext, options) {
        return showPhaseBanner.call(this, text, subtext,
          options?.routine ? { ...options, duration: 2000 } : options);
      };
    });
    await combat.tap();
    await page.getByRole('button', { name: 'FIGHT', exact: true }).tap();
    const phase = page.locator('#phase-banner');
    await expect(phase).toHaveClass(/active/);
    await expect(phase.locator('.banner-sub')).toHaveText('COMMAND LINK ESTABLISHED');
    await expect(phase).toHaveCSS('opacity', '1');
    const selectors = ['#game-container', '.top-bar', '#phase-banner', '.banner-text', '.banner-sub'];
    const first = await capture(page, testInfo, `first-combat-phase-${width}`, selectors);
    expectInside(first['#phase-banner'], first['#game-container'], 6);
    expectInside(first['.banner-text'], first['#phase-banner']);
    expectInside(first['.banner-sub'], first['#phase-banner']);
    expect(first['#phase-banner'].height).toBeLessThan(90);

    const end = page.getByRole('button', { name: 'End turn', exact: true });
    await expect(end).toBeEnabled();
    await expect.poll(() => page.evaluate(() => Game.turnCount === 1 && !Game.inputLocked)).toBe(true);
    // Keep this layout fixture independent of randomly rolled enemy attacks
    // and minion timing. A shield-only phase leaves the player's shield in
    // place so the following turn produces the real Shield Decays hint.
    await page.evaluate(() => {
      Game.player.minions = [];
      Game.player.addShield(10);
      Game.enemy.nextIntents = [{ type: 'shield', val: 3 }];
    });
    await end.tap();
    await expect(phase.locator('.banner-sub')).toHaveText('INCOMING DATA STREAM');
    await expect(phase).toHaveCSS('opacity', '1');
    const enemy = await capture(page, testInfo, `first-enemy-phase-${width}`, selectors);
    expectInside(enemy['.banner-sub'], enemy['#phase-banner']);
    await expect(phase).toHaveClass(/compact-notice/, { timeout: 20000 });
    await expect(phase).toHaveCSS('opacity', '1');
    await expect.poll(() => page.evaluate(() => !Game.inputLocked
      && document.querySelector('#phase-banner').matches('.compact-notice.active:not(.exit)'))).toBe(true);
    const repeat = await capture(page, testInfo, `repeat-combat-notice-${width}`,
      [...selectors.slice(0, 4), '.hint-toast']);
    expectInside(repeat['#phase-banner'], repeat['#game-container'], 6);
    expect(repeat['#phase-banner'].top - repeat['.top-bar'].bottom).toBeGreaterThanOrEqual(4);
    expect(repeat['#phase-banner'].height).toBeLessThan(first['#phase-banner'].height);
    if (repeat['.hint-toast'].height) {
      expect(repeat['.hint-toast'].top - repeat['#phase-banner'].bottom).toBeGreaterThanOrEqual(0);
    }

    const modules = page.getByRole('button', { name: 'Modules', exact: true });
    const dismissHint = page.getByRole('button', { name: 'Dismiss hint' });
    const activeHint = page.locator('.hint-toast.open');
    await expect(activeHint.locator('.hint-toast-title')).toHaveText('SHIELD DECAYS');
    await expect(activeHint).toHaveCSS('opacity', '1');
    const hint = await capture(page, testInfo, `combat-hint-keeps-toolbar-clear-${width}`,
      ['#game-container', '.top-bar', '.hint-toast', '.hint-toast-body', '.hint-toast-dismiss', '#btn-relics']);
    expectTapTarget(hint['.hint-toast-dismiss'], hint['.hint-toast']);
    expectTapTarget(hint['#btn-relics'], hint['#game-container']);
    expect(hint['.hint-toast'].top).toBeGreaterThanOrEqual(hint['.top-bar'].bottom - 2);
    await modules.tap();
    await expect(modules).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#relic-dropdown')).toHaveCSS('opacity', '1');
    await expect(dismissHint).toBeHidden();
    const toolbar = ['#btn-relics', '#btn-loadout', '#btn-combat-log', '#btn-settings'];
    const dropdown = await capture(page, testInfo, `combat-modules-dropdown-${width}`,
      ['#game-container', '.top-bar', '#relic-dropdown', ...toolbar]);
    expectInside(dropdown['#relic-dropdown'], dropdown['#game-container'], 6);
    expect(dropdown['#relic-dropdown'].top).toBeGreaterThanOrEqual(dropdown['.top-bar'].bottom - 2);
    for (const selector of toolbar) expectTapTarget(dropdown[selector], dropdown['#game-container']);
    await modules.tap();
    await expect(modules).toHaveAttribute('aria-expanded', 'false');
    await page.locator('#btn-loadout').tap();
    await expect(page.locator('.loadout-panel')).toHaveCSS('opacity', '1');
    const loadout = await capture(page, testInfo, `combat-loadout-${width}`,
      ['#game-container', '.loadout-panel', '.loadout-body', '.loadout-header', '#btn-loadout-close']);
    expectInside(loadout['.loadout-panel'], loadout['#game-container'], 8);
    expectTapTarget(loadout['#btn-loadout-close'], loadout['.loadout-panel']);
    expect(loadout['.loadout-body'].top).toBeGreaterThanOrEqual(loadout['.loadout-header'].bottom);
    await page.locator('#btn-loadout-close').tap();
    await expect(page.locator('#loadout-modal')).toBeHidden();
    await page.locator('#btn-combat-log').tap();
    await expect(page.locator('.combat-log-overlay')).toHaveCSS('opacity', '1');
    const combatLog = await capture(page, testInfo, `combat-log-${width}`, ['.combat-log-panel', '.combat-log-close']);
    expectTapTarget(combatLog['.combat-log-close'], combatLog['.combat-log-panel']);
    await page.locator('.combat-log-close').tap();
    await expect(page.locator('.combat-log-panel')).toBeHidden();
    await page.locator('#btn-settings').tap();
    await expect(page.locator('#btn-resume')).toBeFocused();
    await expect(dismissHint).toBeHidden();
    await page.setViewportSize({ width: 320, height: 590 });
    await expect(page.locator('#modal-settings')).toHaveCSS('opacity', '1');
    await expect(page.locator('.settings-modal')).toHaveCSS('opacity', '1');
    // A focused control can ask the browser to scroll any overflow-hidden
    // ancestor after the browser chrome changes size. The dialog's fixed
    // frames must ignore that request while the settings body still scrolls.
    const scrollOffsets = await page.evaluate(() => ['#game-container', '#modal-settings', '.settings-modal'].map(selector => {
      const element = document.querySelector(selector);
      element.scrollTo(55, 0);
      return element.scrollLeft;
    }));
    expect(scrollOffsets).toEqual([0, 0, 0]);
    const settings = await capture(page, testInfo, `combat-settings-after-resize-${width}`,
      ['#game-container', '.settings-modal', '.settings-body', ...settingsActions]);
    expectInside(settings['.settings-modal'], settings['#game-container'], 8);
    for (const selector of settingsActions) expectTapTarget(settings[selector], settings['.settings-modal']);
    await page.locator('#btn-quit').scrollIntoViewIfNeeded();
    const saveAction = await measure(page, ['#btn-quit', '#btn-abandon-run', '.settings-body', '#btn-resume']);
    expectTapTarget(saveAction['#btn-quit'], saveAction['.settings-body']);
    expect(saveAction['#btn-resume'].reachable).toBe(true);
    await page.locator('#btn-resume').tap();
    await expect(page.locator('#modal-settings')).toBeHidden();
    await expect(page.locator('#btn-settings')).toBeFocused();
  });
}
