import { readFile } from 'node:fs/promises';
import { test, expect, storagePrefix } from './fixtures.js';
import { combatPicker, waitForPicker, openGame, configureEncounter } from './game-driver.js';
import { UPGRADES_POOL } from '../../src/constants.js';
import { readPaint } from '../helpers/paint.js';

const menuActions = [
  '#btn-settings-main', '#home-class-prev', '#home-class-next', '#btn-start',
  '#btn-browse-classes', '#btn-modes', '#btn-upgrades', '#btn-intel'
];
const settingsActions = [
  '#btn-resume', '#settings-tab-audio', '#settings-tab-display',
  '#settings-tab-controls', '#settings-tab-gameplay', '#settings-tab-more', '#btn-glossary'
];

async function measure(page, selectors) {
  return page.evaluate(selectors => Object.fromEntries(selectors.map(selector => {
    const element = document.querySelector(selector);
    const rect = element.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element.querySelector('.ttl, .sky-label') || element);
    const label = range.getBoundingClientRect();
    return [selector, { ...rect.toJSON(), labelLeft: label.left, labelRight: label.right,
      labelTop: label.top, labelBottom: label.bottom,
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

const combatModuleIds = ['retaliator', 'bait_drone', 'emergency_kit'];
const restPicker = { screen: '#screen-module-pick', subtitle: '.module-pick-subtitle', list: '#module-pick-options' };
const rewardFixture = JSON.parse(await readFile(new URL('./returning-save.json', import.meta.url), 'utf8'));

test('Sky bridges present a single touch target per route and preserve all sector hazards', async ({ page }, testInfo) => {
  await openGame(page, { returning: true });
  await page.evaluate(async () => {
    const { STATE, PLAYER_CLASSES } = await import('/src/constants.js');
    const { Player } = await import('/src/entities/player.js');
    Game.player = new Player(PLAYER_CLASSES[0]);
    Game.player.classId = PLAYER_CLASSES[0].id;
    Game.techFragments = 130;
    Game.sector = 1;
    Game.generateMap();
    Game.changeState(STATE.MAP);
  });
  const map = page.locator('#screen-map');
  await expect(map).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: width === 360 ? 740 : 844 });
    for (const sector of [1, 2, 3, 4, 5]) {
      await page.evaluate(async sector => {
        const { FirstLaunch } = await import('/src/services/first-launch.js');
        Game.sector = sector;
        Game.generateMap();
        if (sector === 1) FirstLaunch.prepareCampaignMap(Game.map);
        const route = Game.map;
        route.currentIdx = '2-0';
        for (const n of route.nodes) {
          if (n.layer <= 2) n.status = 'completed';
          if (n.layer === 3) {
            n.status = 'available';
            if (sector > 1) Object.assign(n, { type: n.lane === 1 ? 'event' : 'combat', hot: false, shifting: false });
          }
        }
        const right = route.nodes.find(n => n.id === '3-2');
        if (sector === 1) right.watched = true;
        if (sector === 2) route.icedEdges = new Set(['2-0|3-2']);
        if (sector === 3) right.hot = true;
        if (sector === 4) right.infested = true;
        if (sector === 5) route.glitchedEdges = new Set(['2-0|3-2']);
        Game.renderMap();
      }, sector);
      const buttons = page.locator('#map-nodes button');
      await expect(buttons).toHaveCount(3);
      await expect(buttons.last()).toContainText(['+5 Fragments', 'Blocked', 'Hot', 'Infested', '30% diversion'][sector - 1]);
      expect(await buttons.last().isDisabled()).toBe(sector === 2);
      await expect(page.locator('#route-count')).toHaveText('2/11');
      await expect(page.locator('#route-frags')).toHaveText('130');
      await expect(buttons.last()).toHaveCSS('opacity', '1');
      const targets = [1, 2, 3].map(i => '#map-choices button:nth-child(' + i + ')');
      const bounds = await capture(page, testInfo, 'sky-bridges-s' + sector + '-' + width, ['#game-container', ...targets, '.map-node-abs.current', '.sky-boss']);
      for (const [i, target] of targets.entries()) {
        expectTapTarget(bounds[target], bounds['#game-container']);
        expectTextInside(bounds[target]);
        if (i) expect(bounds[target].left - bounds[targets[i - 1]].right).toBeGreaterThan(6);
        expect(bounds['.map-node-abs.current'].top - bounds[target].bottom).toBeGreaterThan(6);
      }
    }
  }
});

for (const width of [360, 390]) {
  test(`hot route confirms its cost, then first Rest shows a real HP preview at ${width}px`, async ({ page }, testInfo) => {
    const save = structuredClone(rewardFixture);
    save.sector = 3;
    save.player.hp = 24;
    Object.assign(save.map.nodes[1], { type: 'rest', restKind: 'market', hot: true, layer: 1, x: 35 });
    save.map.nodes[0].connections.push('elite');
    save.map.nodes.push({ id: 'elite', type: 'elite', status: 'available', x: 72, y: 70, layer: 1, connections: [] });
    await page.setViewportSize({ width, height: width === 360 ? 740 : 844 });
    await page.addInitScript(({ prefix, save, width }) => {
      const store = (key, value) => localStorage.setItem(prefix + 'mvm_' + key, value);
      if (localStorage.getItem(prefix + 'mvm_save_v1__A')) return;
      store('onboarding_done', '1');
      store('first_run_done', '1');
      store('settings_v1', JSON.stringify({ textScale: width === 360 ? 140 : 100 }));
      store('save_v1__A', JSON.stringify(save));
    }, { prefix: storagePrefix, save, width });
    await page.goto('/');
    const list = page.locator('#map-choices button');
    await expect(list.first()).toContainText('24 → 19 HP');
    await expect(list.last()).toContainText('150 XP');
    await page.locator('#btn-route-key').tap();
    await page.locator('#route-key button').tap();
    await expect(page.locator('#map-nodes #map-choices button.map-node-abs.available')).toHaveCount(2);
    await expect(page.locator('#screen-map button.map-node-abs:not(#map-choices button)')).toHaveCount(0);
    const mapActions = ['#btn-map-settings', '#btn-route-key', '#map-choices button:first-child', '#map-choices button:last-child'];
    const map = await capture(page, testInfo, 'hot-route-' + width, ['#game-container', ...mapActions]);
    for (const selector of mapActions) expectTapTarget(map[selector], map['#game-container']);
    expect(map['#map-choices button:last-child'].left - map['#map-choices button:first-child'].right).toBeGreaterThan(5);
    expectTextInside(map['#map-choices button:first-child']);
    expectTextInside(map['#map-choices button:last-child']);
    await expect(page.locator('#btn-map-settings')).toHaveAccessibleName('Settings');
    const dialog = page.locator('#route-confirm');
    await list.first().tap();
    await dialog.getByRole('button', { name: 'Back' }).tap();
    expect(await page.evaluate(() => Game.player.currentHp)).toBe(24);
    await list.first().tap();
    await dialog.getByRole('button', { name: 'Enter path' }).tap();
    await expect(page.locator('#btn-rest-sleep')).toContainText('19 → 30 / 30 HP');
    const restActions = ['#btn-rest-sleep', '#btn-rest-offer-0', '#btn-rest-offer-1'];
    await expect(page.locator('#rest-heading')).toHaveText('Night Market');
    await expect(page.locator('#rest-content .rs-card')).toHaveCount(2);
    await expect(page.locator('#screen-rest')).toHaveCSS('opacity', '1');
    const rest = await capture(page, testInfo, 'first-rest-' + width, ['#game-container', ...restActions]);
    for (const selector of restActions) {
      await page.locator(selector).scrollIntoViewIfNeeded();
      const current = (await measure(page, [selector]))[selector];
      expectTapTarget(current, rest['#game-container']);
      expectTextInside(current);
    }
    await page.locator('#btn-rest-offer-0').tap();
    await page.locator('#rest-confirm').getByRole('button', { name: 'Back' }).tap();
    expect(await page.evaluate(() => Game.player.currentHp)).toBe(19);
    await page.locator('#btn-rest-sleep').tap();
    await page.locator('#rest-confirm-confirm').tap();
    await expect(page.locator('#screen-rest')).toBeHidden();
    expect(await page.evaluate(() => Game.player.currentHp)).toBe(30);
  });
}

async function openRewardCheckpoint(page, { type = 'combat', options, textScale = 100, owned = [] }) {
  const save = structuredClone(rewardFixture);
  save.v = 10;
  save.sector = type === 'boss' ? 3 : 1;
  save.currentIdx = save.map.currentIdx = 'fight';
  save.map.nodes[1].type = type;
  save.map.nodes[1].connections = ['rest'];
  save.map.nodes.push({ id: 'rest', type: 'rest', restKind: 'market', status: 'locked', x: 50, y: 44, connections: [] });
  save.player.relics = UPGRADES_POOL.filter(item => owned.includes(item.id));
  if (type === 'rest') {
    save.checkpoint = { kind: 'instance', nodeId: 'fight', type, restOfferIds: options };
  } else {
    save.pendingReward = { v: 1, id: 'layout-offer', status: 'offered', payoutState: 'settled',
      sector: save.sector, nodeId: 'fight', encounterType: type,
      killName: type === 'boss' ? 'THE COMPILER' : 'SENTRY DRONE', options };
  }
  await page.addInitScript(({ save, prefix, textScale }) => {
    if (sessionStorage.getItem('mvm-layout-reward-opened')) return;
    sessionStorage.setItem('mvm-layout-reward-opened', '1');
    localStorage.setItem(prefix + 'mvm_first_run_done', '1');
    localStorage.setItem(prefix + 'mvm_analytics_consent', 'denied');
    localStorage.setItem(prefix + 'mvm_hints_seen', JSON.stringify(['first_reward', 'first_fusion', 'first_relic']));
    localStorage.setItem(prefix + 'mvm_settings_v1', JSON.stringify({ textScale }));
    localStorage.setItem(prefix + 'mvm_save_v1__A', JSON.stringify(save));
  }, { save, prefix: storagePrefix, textScale });
  await page.goto('/');
  await expect(page.locator('#intro-overlay')).toHaveCount(0);
}

function pickerSelectors({ screen, subtitle, list }, count) {
  return ['#game-container', screen, `${screen} > h2`, subtitle,
    ...Array.from({ length: count }, (_, index) => `${list} > .reward-card:nth-child(${index + 1})`)];
}

function expectTextInside(box) {
  expect(box.labelLeft).toBeGreaterThanOrEqual(box.left - 1);
  expect(box.labelRight).toBeLessThanOrEqual(box.right + 1);
  expect(box.labelTop).toBeGreaterThanOrEqual(box.top - 2);
  expect(box.labelBottom).toBeLessThanOrEqual(box.bottom + 2);
}

async function captureCenteredPicker(page, testInfo, name, picker) {
  const selectors = pickerSelectors(picker, 3);
  const bounds = await capture(page, testInfo, name, selectors);
  const [shell, panel, title, subtitle, ...cards] = selectors.map(selector => bounds[selector]);
  expectInside(panel, shell);
  expectInside(title, panel);
  expectInside(subtitle, panel);
  expectTextInside(title);
  expectTextInside(subtitle);
  expect(subtitle.top - title.bottom).toBeGreaterThanOrEqual(4);
  expect(cards[0].top - subtitle.bottom).toBeGreaterThanOrEqual(4);
  expect(panel.scrollHeight).toBe(panel.clientHeight);
  expect(Math.abs(title.top - panel.top - (panel.bottom - cards.at(-1).bottom))).toBeLessThanOrEqual(8);
  for (const card of cards) {
    expectTapTarget(card, panel);
    expectTextInside(card);
  }
}

for (const { width, height } of [{ width: 360, height: 740 }, { width: 390, height: 844 }]) {
  test(`combat picker centres all cards and Night Market keeps its offers at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await openRewardCheckpoint(page, { options: combatModuleIds });
    await waitForPicker(page, combatPicker, 3);
    await expect(page.locator('#reward-title')).toHaveText('COMBAT WON');
    await expect(page.locator('#class-award')).toHaveCount(0);
    await captureCenteredPicker(page, testInfo, `combat-module-picker-centred-${width}`, combatPicker);
    await page.locator(`${combatPicker.list} > .reward-card`).last().tap();
    await expect(page.locator(combatPicker.screen)).toBeHidden();
    expect(await page.evaluate(() => Boolean(Game.player.hasRelic('emergency_kit')))).toBe(true);

    await page.getByRole('button', { name: 'Enter REST, Night Market', exact: true }).tap();
    await expect(page.locator('#rest-content .rs-card')).toHaveCount(2);
    const market = await page.locator('#rest-content .rs-card').allTextContents();
    await page.reload();
    await expect(page.locator('#rest-content .rs-card')).toHaveText(market);
    await page.locator('#rest-content [data-reward="module"]').first().tap();
    await page.locator('#rest-confirm-confirm').tap();
    await expect(page.locator('#map-gain')).toBeVisible();
    expect(await page.evaluate(() => Game.map.nodes.find(n => n.id === 'rest').status)).toBe('completed');
  });

  test(`legacy Rest drafts keep all three cards centred at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await openRewardCheckpoint(page, { type: 'rest', options: ['bait_drone', 'relentless', 'retaliator'] });
    await waitForPicker(page, restPicker, 3);
    await expect(page.locator(`${restPicker.screen} > h2`)).toHaveText('INSTALL A MODULE');
    await expect(page.locator(restPicker.list)).not.toContainText('Field Repair');
    await expect(page.locator('#achievement-toast')).toBeHidden();
    await captureCenteredPicker(page, testInfo, `rest-module-picker-centred-${width}`, restPicker);
    await page.locator(`${restPicker.list} > .reward-card`).last().tap();
    await expect(page.locator(restPicker.screen)).toBeHidden();
    await expect(page.locator('#map-gain')).toBeVisible();
    expect(await page.evaluate(() => Game.map.nodes.find(node => node.id === 'fight').status)).toBe('completed');
  });
}

test('a touch begun on a transparent reward cannot claim it after the fade', async ({ page }) => {
  await openRewardCheckpoint(page, { options: combatModuleIds });
  await waitForPicker(page, combatPicker, 3);
  const card = page.locator('#reward-options .reward-card').first();
  const point = await card.evaluate(el => {
    const group = el.parentElement;
    group.style.transition = 'none';
    group.style.opacity = '0';
    window.addEventListener('pointerdown', () => { window.__rewardPressed = getComputedStyle(group).opacity; }, {capture:true, once:true});
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const touch = await page.context().newCDPSession(page);
  try {
    await touch.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[point]});
    await page.waitForFunction(() => window.__rewardPressed === '0');
    await card.evaluate(el => { el.parentElement.style.opacity = '1'; });
    await touch.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
  } finally {
    await touch.detach();
  }
  expect(await page.evaluate(() => Game.pendingReward?.status)).toBe('offered');
  await card.tap();
  await expect(page.locator('#screen-reward')).toBeHidden();
  expect(await page.evaluate(() => Boolean(Game.player.hasRelic('retaliator')))).toBe(true);
});

const shortPickerCases = [
  { type: 'boss', options: [...combatModuleIds, 'relentless'], owned: ['manifestor'], selected: 'relentless' },
  { type: 'elite', options: [...combatModuleIds, 'relentless', 'fusion_toxic_coil'],
    owned: ['manifestor', 'static_field', 'venom_edge'], selected: 'fusion_toxic_coil' },
  { type: 'rest', options: ['bait_drone', 'relentless', 'retaliator'], selected: 'retaliator' }
];

for (const { type, options, owned, selected } of shortPickerCases) {
  test(`${type} picker keeps all ${options.length} cards readable and tappable on a short screen at 140%`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 360, height: 390 });
    await openRewardCheckpoint(page, { type, options, owned, textScale: 140 });
    const picker = type === 'rest' ? restPicker : combatPicker;
    await waitForPicker(page, picker, options.length);

    const [shell, panel, title, subtitle, ...cards] = pickerSelectors(picker, options.length);
    const header = type === 'boss' ? [title, '#reward-boss-destroyed', subtitle] : [title, subtitle];
    if (type === 'boss') await expect(page.locator('#reward-boss-destroyed')).toHaveText('THE COMPILER DESTROYED');
    const start = await capture(page, testInfo, `${type}-module-picker-large-text-top-360`,
      [shell, panel, ...header, ...cards]);
    const startPanel = start[panel];
    expect(await page.locator(panel).evaluate(element => element.scrollTop)).toBe(0);
    expect(startPanel.scrollHeight).toBeGreaterThan(startPanel.clientHeight);
    expect(startPanel.scrollWidth).toBe(startPanel.clientWidth);
    const peak = await page.locator(title).evaluate(heading => {
      const underline = heading.getAnimations({ subtree: true }).find(animation => animation.animationName === 'menu-heading-bar');
      const time = underline.currentTime;
      try {
        // The decorative underline is widest halfway through its pulse.
        underline.currentTime = underline.effect.getComputedTiming().duration / 2;
        const { scrollWidth, clientWidth } = heading.parentElement;
        return { scrollWidth, clientWidth };
      } finally {
        underline.currentTime = time;
      }
    });
    expect(peak.scrollWidth).toBe(peak.clientWidth);
    expect(start[title].top - startPanel.top).toBeLessThan(30);
    for (const selector of header) {
      expectInside(start[selector], startPanel);
      expectTextInside(start[selector]);
    }
    expect(start[cards[0]].top).toBeGreaterThanOrEqual(start[subtitle].bottom + 4);
    expect(start[cards[0]].top).toBeLessThan(startPanel.bottom);
    const copy = `${cards[0]} > .reward-desc`;
    const { actual, root } = await page.locator(copy).evaluate(element => ({
      actual: parseFloat(getComputedStyle(element).fontSize),
      root: parseFloat(getComputedStyle(document.documentElement).fontSize)
    }));
    expect(actual).toBeCloseTo(root * 0.72 * 1.4, 1);

    await swipeUp(page, startPanel);
    await expect.poll(() => page.locator(panel).evaluate(element => element.scrollTop)).toBeGreaterThan(20);
    const cardBounds = [];
    for (const selector of cards) {
      await page.locator(selector).scrollIntoViewIfNeeded();
      const cardCopy = [`${selector} > .reward-name`, `${selector} > .reward-desc`];
      if (type === 'elite' && selector === cards.at(-1)) {
        cardCopy.push(`${selector} > .reward-fusion-inputs`, `${selector} > .reward-fusion-net`);
      }
      const bounds = await measure(page, [panel, selector, ...cardCopy]);
      expectTapTarget(bounds[selector], bounds[panel]);
      for (const textSelector of cardCopy) {
        expectInside(bounds[textSelector], bounds[selector]);
        expectTextInside(bounds[textSelector]);
      }
      cardBounds.push(bounds);
    }
    await testInfo.attach(`${type}-module-picker-large-text-all-card-bounds`, {
      body: JSON.stringify(cardBounds, null, 2), contentType: 'application/json'
    });
    await capture(page, testInfo, `${type}-module-picker-large-text-bottom-360`, [shell, panel, cards.at(-1)]);
    await page.locator(cards.at(-1)).tap();
    await expect(page.locator(panel)).toBeHidden();
    expect(await page.evaluate(id => Boolean(Game.player.hasRelic(id)), selected)).toBe(true);
  });
}

const profiles = [
  { width: 320, height: 568 }, { width: 360, height: 640 },
  { width: 360, height: 800 }, { width: 390, height: 664 }, { width: 414, height: 896 },
  { width: 320, height: 640 }, { width: 360, height: 740 },
  { width: 390, height: 844 }, { width: 768, height: 1024 },
  { width: 1280, height: 720 }
];

async function captureHome(page, info, name, actions = menuActions) {
  await expect(page.locator('#screen-start.active')).toHaveCSS('opacity', '1');
  await expect(page.locator('#home-footer')).toHaveText('ALPHA V1');
  await expect.poll(() => page.locator('.home-deck').evaluate(element => element.getAnimations({ subtree: true }).every(
    animation => animation.playState === 'finished' || animation.effect.getTiming().iterations === Infinity))).toBe(true);
  const captions = actions.includes('#btn-load-save') ? ['#menu-operator', '#menu-location'] : ['#menu-operator'];
  const artwork = ['#home-title', '#home-operator', '#home-actions', '#home-footer'];
  const bounds = await capture(page, info, name, ['#game-container', ...artwork, ...captions, ...actions]);
  for (const id of [...artwork, ...captions]) expectInside(bounds[id], bounds['#game-container']);
  for (const id of captions) expectTextInside(bounds[id]);
  expect(bounds['#home-operator'].top - bounds['#home-title'].bottom).toBeGreaterThanOrEqual(4);
  expect(bounds['#home-actions'].top - bounds['#home-operator'].bottom).toBeGreaterThanOrEqual(0);
  for (const [index, selector] of actions.entries()) {
    const target = bounds[selector];
    expectTapTarget(target, bounds['#game-container']);
    expect(target.labelLeft).toBeGreaterThanOrEqual(target.left - 1);
    expect(target.labelRight).toBeLessThanOrEqual(target.right + 1);
    for (const other of actions.slice(0, index)) {
      const rect = bounds[other];
      const gap = Math.max(rect.top - target.bottom, target.top - rect.bottom,
        rect.left - target.right, target.left - rect.right);
      expect(gap, selector + ' to ' + other).toBeGreaterThanOrEqual(4);
    }
  }
  await expect(page.locator('#screen-start button').filter({ hasText: /tutorial|lesson|practice/i })).toHaveCount(0);
  await expect(page.locator('#btn-menu-tutorial, #btn-challenge, #btn-gauntlet-preset').filter({ visible: true })).toHaveCount(0);
}

for (const width of [360, 390]) {
  const quick = width === 360 ? ' @quick' : '';
  test(`home carousel starts the shown class and protects a saved route at ${width}px${quick}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 360 ? 640 : 844 });
    await page.addInitScript(({ prefix, width }) => {
      if (sessionStorage.getItem('qa_home')) return;
      sessionStorage.setItem('qa_home', '1');
      const store = (key, value) => localStorage.setItem(prefix + 'mvm_' + key, JSON.stringify(value));
      store('onboarding_done', 1);
      store('first_run_done', 1);
      store('unlocks_v1', { daily: true, sanctuary: true, intel: true });
      store('settings_v1', { textScale: width === 360 ? 140 : 100 });
    }, { prefix: storagePrefix, width });
    await page.goto('/');
    const press = selector => page.locator(selector).tap();
    const checkpoint = () => page.evaluate(() => Game._readSaveRaw());
    await expect(page.locator('#btn-intro-continue')).toHaveText('Continue');
    await expect(page.locator('#launch-brand')).toBeVisible();
    await expect(page.locator('#launch-city')).toHaveAttribute('data-painted', '1');
    await page.locator('#launch-brand').evaluate(title => Promise.all(title.getAnimations({ subtree: true })
      .filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished)));
    const splash = await capture(page, info, 'welcome-back-' + width,
      ['#game-container', '#launch-brand', '#btn-intro-sound', '#btn-intro-continue']);
    expectInside(splash['#launch-brand'], splash['#game-container']);
    for (const id of ['#btn-intro-sound', '#btn-intro-continue']) expectTapTarget(splash[id], splash['#game-container']);
    await press('#btn-intro-continue');
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    await expect(page.locator('#btn-load-save')).toBeHidden();
    await press('#btn-modes');
    const choices = ['#route-btn-challenge', '#route-btn-gauntlet-preset', '#btn-menu-cancel'];
    await expect(page.locator('#operator-sheet button')).toHaveCount(choices.length);
    await expect(page.locator('#operator-sheet')).toHaveCSS('opacity', '1');
    const routes = await capture(page, info, 'extra-modes-' + width, ['#game-container', '#operator-sheet', ...choices]);
    expectInside(routes['#operator-sheet'], routes['#game-container']);
    for (const id of choices) expectTapTarget(routes[id], routes['#operator-sheet']);
    await press('#btn-menu-cancel');
    await expect(page.locator('#operator-sheet')).toHaveCount(0);
    const portrait = page.locator('#home-operator');
    const start = await portrait.getAttribute('data-class-id');
    expect(start).toBeTruthy();
    await expect.poll(() => page.locator('#home-title').evaluate(title => title.getAnimations().some(
      animation => animation.animationName === 'skyport-glow' && animation.playState === 'running'))).toBe(true);
    await press('#home-class-prev');
    await expect(portrait).not.toHaveAttribute('data-class-id', start);
    await press('#home-class-next');
    await expect(portrait).toHaveAttribute('data-class-id', start);
    const cdp = await page.context().newCDPSession(page);
    const box = await portrait.boundingBox();
    const points = [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 }];
    try {
      for (const type of ['touchCancel', 'touchEnd']) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...points[0], x: points[0].x - 62 }] });
        await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [] });
        if (type === 'touchCancel') await expect(portrait).toHaveAttribute('data-class-id', start);
      }
    } finally { await cdp.detach(); }
    await expect(portrait).not.toHaveAttribute('data-class-id', start);
    const choice = await portrait.getAttribute('data-class-id');
    expect(choice).toBeTruthy();
    expect(choice).not.toEqual(start);
    await expect(page.locator('#btn-start-label')).toHaveText('Play as ' + choice, { ignoreCase: true });
    expect(await checkpoint()).toBeFalsy();
    await press('#btn-start');
    await expect(page.locator('#screen-map.active')).toBeVisible();
    expect(JSON.parse(await checkpoint())).toMatchObject({ sector: 1, player: { classId: choice } });
    await press('#btn-map-settings');
    await press('#btn-quit');
    await press('#btn-save-confirm');
    const savedActions = menuActions.filter(id => !id.startsWith('#home-class-')).concat('#btn-load-save');
    await captureHome(page, info, 'saved-run-' + width, savedActions);
    if (width === 360) {
      await page.setViewportSize({ width: 320, height: 568 });
      await captureHome(page, info, 'saved-run-large-text-320', savedActions);
      await page.setViewportSize({ width, height: 640 });
    }
    await expect(page.locator('#btn-start-label')).toHaveText('New run', { ignoreCase: true });
    await expect(portrait).toHaveAttribute('data-class-id', choice);
    await expect(page.locator('#home-class-prev, #home-class-next').filter({ visible: true })).toHaveCount(0);
    const before = await checkpoint();
    await press('#btn-modes');
    await press('#route-btn-challenge');
    await expect(page.locator('#btn-replace-run')).toBeVisible();
    await press('#btn-menu-cancel');
    expect(await checkpoint()).toBe(before);
    await press('#btn-browse-classes');
    await expect(page.locator('#screen-char-select.active')).toBeVisible();
    await press('#operator-next');
    await expect(page.locator('#btn-view-operator')).toBeHidden();
    await press('#btn-back-char');
    await press('#btn-start');
    await expect(page.locator('#btn-replace-run')).toBeVisible();
    await press('#btn-menu-cancel');
    expect(await checkpoint()).toBe(before);
    await press('#btn-start');
    await press('#btn-replace-run');
    await expect(page.locator('#screen-char-select.active #btn-view-operator')).toBeVisible();
    await press('#btn-back-char');
    expect(await checkpoint()).toBe(before);
    await press('#btn-load-save');
    await expect(page.locator('#screen-map.active')).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#btn-intro-continue')).toHaveText('Opening map');
    await expect(page.locator('#launch-title')).toHaveText(/Sector 1 .* Map/);
    const resume = await capture(page, info, 'resume-map-' + width,
      ['#game-container', '#launch-title', '#launch-sub', '#btn-intro-continue']);
    for (const id of ['#launch-title', '#launch-sub', '#btn-intro-continue']) {
      expectInside(resume[id], resume['#game-container']);
      expectTextInside(resume[id]);
    }
    await expect(page.locator('#intro-overlay')).toHaveCount(0);
    await expect(page.locator('#screen-map.active')).toBeVisible();
    expect(JSON.parse(await checkpoint())).toMatchObject({ sector: 1, player: { classId: choice } });
  });
}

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
      await captureHome(page, testInfo, `unlocked-menu-${width}`);

      await activate('#btn-settings-main');
      await expect(page.locator('[data-pane="directory"]')).toHaveCSS('opacity', '1');
      const directory = await capture(page, testInfo, `settings-directory-${width}`,
        ['#game-container', '.settings-modal', ...settingsActions]);
      expectInside(directory['.settings-modal'], directory['#game-container'], 8);
      for (const selector of settingsActions) expectTapTarget(directory[selector], directory['.settings-modal']);
      await activate('#settings-tab-display');
      const label = page.locator('label[for="chk-high-contrast"]');
      const baseSize = await label.evaluate(element => parseFloat(getComputedStyle(element).fontSize));
      await page.locator('#sld-text-scale').focus();
      await page.keyboard.press('End');
      await expect(page.locator('.setting-value[data-for="sld-text-scale"]')).toHaveText('140%');
      expect(await label.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeCloseTo(baseSize * 1.4, 1);
      await expect(page.locator('#settings-pane-display')).toHaveCSS('opacity', '1');
      const settings = await capture(page, testInfo, `settings-display-large-text-${width}`,
        ['#game-container', '.settings-modal', '.settings-body', '#btn-settings-back', '#btn-resume']);
      expectInside(settings['.settings-modal'], settings['#game-container'], 8);
      expect(settings['.settings-body'].scrollHeight).toBeGreaterThan(settings['.settings-body'].clientHeight);
      expect(settings['.settings-body'].scrollWidth).toBeLessThanOrEqual(settings['.settings-body'].clientWidth + 1);
      for (const selector of ['#btn-settings-back', '#btn-resume']) expectTapTarget(settings[selector], settings['.settings-modal']);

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
      await activate('#btn-settings-back');
      await activate('#settings-tab-gameplay');
      await expect(page.locator('#settings-pane-gameplay')).toBeVisible();
      await expect.poll(() => pane.evaluate(element => element.scrollTop)).toBe(0);
      await activate('#btn-settings-back');
      await activate('#settings-tab-more');
      await activate('#settings-tab-credits');
      await expect(page.locator('#settings-pane-credits')).toBeVisible();
      await activate('#btn-settings-back');
      await activate('#btn-settings-back');
      await activate('#btn-glossary');
      await expect(page.locator('.modal-glossary')).toHaveCSS('opacity', '1');
      const glossary = await capture(page, testInfo, `quick-rules-large-text-${width}`,
        ['#game-container', '.modal-glossary', '#btn-glossary-close', '#glossary-body',
          ...['status', 'combos', 'sectors', 'dice', 'classes'].map(tab => `.glossary-tab[data-tab="${tab}"]`)]);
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

      await captureHome(page, testInfo, `unlocked-menu-large-text-${width}`);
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
  await page.locator('#btn-browse-classes').tap();
  await expect(page.locator('#screen-char-select')).toHaveCSS('opacity', '1');

  // Check the real animation tracks, independent of the runner's frame rate.
  // A full-size gradient repaint or width animation can stall the entire picker.
  await page.evaluate(async () => (await import('/src/services/perf.js')).Perf.setOverride('high'));
  const tracks = await page.locator('#screen-char-select').evaluate(screen => {
    const names = ['vfx-aurora-drift', 'vfx-grid-scroll', 'menu-heading-bar', 'vfx-rune-breath'];
    return Object.fromEntries(screen.getAnimations({ subtree: true })
      .filter(a => names.includes(a.animationName))
      .map(a => [a.animationName, a.effect.getKeyframes()]));
  });
  // The skyline replaces the separate aurora, grid and rune layers.
  // Re-enabling any one would add a full-screen animation.
  await expect(page.locator('#screen-char-select > .vfx-host')).toBeHidden();
  expect(Object.keys(tracks)).toEqual(['menu-heading-bar']);
  const portrait = page.locator('#screen-char-select canvas#select-portrait');
  await expect(portrait).toHaveCount(1);
  const sample = () => portrait.evaluate(canvas => Array.from(canvas.getContext('2d').getImageData(302,334,24,24).data));
  const first = await sample();
  await expect.poll(sample).not.toEqual(first);
  for (const name of Object.keys(tracks)) {
    expect(tracks[name]?.some(frame => frame.transform), name).toBe(true);
    for (const frame of tracks[name]) {
      expect(Object.keys(frame)).not.toContain('width');
      expect(Object.keys(frame).some(key => key.startsWith('backgroundPosition'))).toBe(false);
    }
  }
  await page.evaluate(async () => (await import('/src/services/perf.js')).Perf.setOverride('auto'));

  const selectTitle = '#screen-char-select > h2';
  const title = await capture(page, testInfo, 'operator-title-320', ['#game-container', selectTitle]);
  expect(title[selectTitle].labelLeft).toBeGreaterThanOrEqual(title[selectTitle].left - 1);
  expect(title[selectTitle].labelRight).toBeLessThanOrEqual(title[selectTitle].right + 1);
  await page.evaluate(() => document.documentElement.style.setProperty('--text-scale-multiplier', '1.4'));
  await page.locator('.char-card[data-class-id="bloodstalker"]').tap();
  await page.locator('#btn-class-guide').tap();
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

async function checkModuleIcons(page, testInfo, width) {
  const name = 'modules-icon-list-' + width;
  const rows = ['echo_round', 'nano_shield', 'thorn_mail'].map(id => '[data-module="' + id + '"]');
  const boxes = await capture(page, testInfo, name, [
    '#game-container', '.loadout-panel', '#loadout-body', '#btn-loadout-close', '#relic-list .module-count',
    ...rows.flatMap(row => [row + ' .module-icon', row + ' .module-icon svg', row + ' dd'])
  ]);
  expectInside(boxes['.loadout-panel'], boxes['#game-container'], 8);
  expectTapTarget(boxes['#btn-loadout-close'], boxes['.loadout-panel']);
  expectInside(boxes['#relic-list .module-count'], boxes['#loadout-body']);
  const icons = {};
  for (const row of rows) {
    const holder = boxes[row + ' .module-icon'];
    const icon = boxes[row + ' .module-icon svg'];
    const effect = boxes[row + ' dd'];
    expectInside(holder, boxes['#loadout-body']);
    expectInside(icon, holder);
    expectInside(effect, boxes['#loadout-body']);
    expect(effect.left - holder.right, row + ' icon and effect gap').toBeGreaterThanOrEqual(4);
    icons[row] = icon;
  }
  // Sample only the inner SVG, so the tile border alone cannot pass this check.
  const paint = await readPaint(page, await readFile(testInfo.outputPath(name + '.png')), icons);
  await testInfo.attach(name + '-pixels', { body: JSON.stringify(paint), contentType: 'application/json' });
  for (const row of rows) {
    expect(paint[row].light, row + ' visible icon strokes').toBeGreaterThan(.04);
    expect(paint[row].dark, row + ' contrasting background').toBeGreaterThan(.1);
  }
}

for (const width of [360, 390]) {
  test(`Modules opens directly to installed effects and keeps long lists accessible at ${width}px`, async ({ page }, testInfo) => {
    await checkModules(page, testInfo, width);
  });
}

async function checkModules(page, testInfo, width) {
  await page.setViewportSize({ width, height: width === 360 ? 640 : 844 });
  await openGame(page, { returning: true });
  await configureEncounter(page, { upgrades: ['TAC_ATTACK'] });
  const trigger = page.getByRole('button', { name: 'Modules', exact: true });
  const panel = page.getByRole('dialog', { name: 'MODULES' });
  const body = page.locator('#loadout-body');
  const close = panel.getByRole('button', { name: 'Close modules' });
  await page.evaluate(() => {
    Game.player.relics = [];
    Game.invalidateStackCache();
    Game.activePacts.add('ruin');
  });
  await trigger.tap();
  await expect(panel.locator('.loadout-empty')).toBeVisible();
  await expect(panel.getByRole('button')).toHaveCount(1);
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.evaluate(() => {
    Game.player.relics = [{ id: 'echo_round' }];
    Game.invalidateStackCache();
  });
  await trigger.tap();
  await expect(panel).toHaveCSS('opacity', '1');
  await expect(panel.locator('dt')).toHaveText('Echo Round');
  await expect(panel.locator('dd')).toHaveText('Every third Attack die in a turn hits another random enemy for half damage.');
  await expect(panel.locator('.loadout-empty')).toBeHidden();
  await expect(panel).not.toContainText(/operator|dice composition|active modifiers|skill upgrades/i);
  await capture(page, testInfo, 'modules-echo-round-' + width, ['#game-container', '.loadout-panel', '#relic-list dd', '#btn-loadout-close']);
  await page.locator('#loadout-backdrop').tap({ position: { x: 16, y: 16 } });
  await expect(panel).toBeHidden();
  await page.evaluate(() => {
    Game.player.relics.push({ id: 'nano_shield' }, { id: 'nano_shield' }, { id: 'thorn_mail' });
    Game.invalidateStackCache();
  });
  await trigger.tap();
  await expect(panel).toHaveCSS('opacity', '1');
  await expect(panel.locator('dt')).toHaveText(['Echo Round', /Nano-Shield\s*×2/, 'Thorn Mail']);
  await expect(panel.locator('dt .module-count')).toHaveText('×2');
  await expect(panel.locator('dt .module-icon[aria-hidden="true"] svg')).toHaveCount(3);
  await expect(panel.locator('[data-module="nano_shield"] dd')).toHaveText('Start each fight with 10 Shield.');
  await expect(panel.locator('[data-module="thorn_mail"] dd')).toHaveText('Gain 2 Shield for each Attack die you play.');
  await checkModuleIcons(page, testInfo, width);
  await close.tap();
  await expect(panel).toBeHidden();
  const before = await page.evaluate(() => {
    document.documentElement.style.setProperty('--text-scale-multiplier', '1.4');
    Game.player.relics = [
      { id: 'echo_round' },
      { id: 'nano_shield', fused: true, desc: 'Start with 80 Shield.' },
      { id: 'kinetic_battery' }, { id: 'kinetic_battery' },
      ...['firewall','tacticians_eye','fusion_toxic_coil','crit_lens','thorn_mail','kindling',
        'c_unstable_core','venom_edge','last_stand','spike_armor','spark_battery'].map(id => ({ id }))
    ];
    Game.invalidateStackCache();
    return [Game.rerolls, Game.turnCount, Game.dicePool[0].selected];
  });
  await trigger.tap();
  await expect(panel).toHaveCSS('opacity', '1');
  await expect(panel.locator('[data-module="nano_shield"] dd')).toHaveText('Start each fight with 20 Shield.');
  await expect(panel.locator('[data-module="nano_shield"] .module-count')).toHaveText('×4');
  await expect(panel.locator('[data-module="kinetic_battery"] .module-count')).toHaveText('×2');
  await expect(panel.locator('[data-module="kinetic_battery"] dd')).toContainText('5 shields gained grants +2');
  await expect(panel.locator('[data-module="fusion_toxic_coil"] dd')).toContainText('Poison');
  await expect(panel).not.toContainText('Effect unavailable.');
  await page.keyboard.press('Tab');
  await expect(body).toBeFocused();
  await page.keyboard.press('r');
  await page.keyboard.press('1');
  expect(await page.evaluate(() => [Game.rerolls, Game.turnCount, Game.dicePool[0].selected])).toEqual(before);
  const first = await capture(page, testInfo, 'modules-large-text-' + width,
    ['#game-container', '.loadout-panel', '#loadout-body', '#btn-loadout-close']);
  expectInside(first['.loadout-panel'], first['#game-container'], 8);
  expect(first['#loadout-body'].scrollWidth).toBeLessThanOrEqual(first['#loadout-body'].clientWidth);
  await swipeUp(page, first['#loadout-body']);
  await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await panel.locator('dd').last().scrollIntoViewIfNeeded();
  const last = await capture(page, testInfo, 'modules-last-effect-' + width,
    ['.loadout-panel', '#loadout-body', '[data-module="spark_battery"] dd', '#btn-loadout-close']);
  expectInside(last['[data-module="spark_battery"] dd'], last['#loadout-body']);
  expectTapTarget(last['#btn-loadout-close'], last['.loadout-panel']);
  await close.tap();
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.tap();
  expect(await body.evaluate(el => el.scrollTop)).toBe(0);
  expect(await page.evaluate(() => Game.handleBackPress())).toBe(true);
  await expect(panel).toBeHidden();
}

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
      localStorage.setItem(prefix + 'mvm_settings_v1', JSON.stringify({ textScale: 140 }));
      localStorage.setItem(prefix + 'mvm_save_v1__A', JSON.stringify(snapshot));
    }, { snapshot, prefix: storagePrefix });
    await page.goto('/');
    const combat = page.locator('.map-node-abs.available[data-type="combat"]');
    await expect(combat).toBeVisible();
    const ambient = await page.locator('#screen-map').evaluate(map => {
      const host = map.querySelector('.vfx-host');
      return {
        clipped: !host.offsetHeight || !host.offsetWidth,
        effects: [...host.children].flatMap(layer => layer.getAnimations({ subtree: true })).length,
        running: map.getAnimations({ subtree: true }).map(a => a.animationName)
      };
    });
    expect(ambient.clipped).toBe(true);
    expect(ambient.effects).toBe(0);
    expect(ambient.running).toEqual(expect.arrayContaining(['map-scan-travel', 'map-radar-sweep', 'map-node-inner-pulse']));
    expect(ambient.running.filter(name => name === 'map-motes')).toHaveLength(3);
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
    await expect(page.locator('.class-briefing-overlay')).toHaveCount(0);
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
    // and minion attacks. A shield-only phase leaves the player's shield in
    // place so the following turn produces the real Shield Decays hint.
    await page.evaluate(() => {
      Game.player.minions = [];
      Game.player.addShield(10);
      Game.enemy.nextIntents = [{ type: 'shield', val: 3 }];
      // A simple strike leaves the notice band available for the Shield lesson.
      Game.enemy.generateSingleIntent = () => ({ type: 'attack', val: 5, target: Game.player });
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
      await expect(page.locator('.hint-toast')).toBeHidden();
    }

    const modules = page.getByRole('button', { name: 'Modules', exact: true });
    const dismissHint = page.getByRole('button', { name: 'Dismiss hint' });
    const activeHint = page.locator('.hint-toast.open');
    await expect(activeHint.locator('.hint-toast-title')).toHaveText('SHIELD DECAYS');
    await expect(activeHint).toBeVisible();
    await expect(activeHint).toHaveCSS('opacity', '1');
    const hint = await capture(page, testInfo, `combat-hint-keeps-toolbar-clear-${width}`,
      ['#game-container', '.top-bar', '.hint-toast', '.hint-toast-body', '.hint-toast-dismiss', '#btn-loadout']);
    expectTapTarget(hint['.hint-toast-dismiss'], hint['.hint-toast']);
    expectTapTarget(hint['#btn-loadout'], hint['#game-container']);
    expect(hint['.hint-toast'].top).toBeGreaterThanOrEqual(hint['.top-bar'].bottom - 2);
    // Exercise the real closing style without consuming the player's hint
    // or depending on which combo was rolled on this particular run.
    const fade = await activeHint.evaluate(async hint => {
      const probe = hint.cloneNode(true);
      probe.removeAttribute('id');
      probe.setAttribute('inert', '');
      probe.setAttribute('aria-hidden', 'true');
      hint.after(probe);
      try {
        const bounds = () => probe.getBoundingClientRect().toJSON();
        const samples = [bounds()];
        probe.classList.remove('open');
        samples.push(bounds());
        for (const animation of probe.getAnimations()) {
          animation.pause();
          animation.currentTime = animation.effect.getTiming().duration / 2;
        }
        samples.push(bounds());
        probe.getAnimations().forEach(animation => animation.finish());
        samples.push(bounds());
        return samples;
      } finally {
        probe.remove();
      }
    });
    for (const sample of fade) {
      expect(Math.abs(sample.top - fade[0].top)).toBeLessThan(1);
      expect(sample.top).toBeGreaterThanOrEqual(hint['.top-bar'].bottom - 2);
      const incoming = await page.locator('#intent-preview .intent-hit').boundingBox();
      expect(incoming.y - sample.bottom).toBeGreaterThanOrEqual(4);
    }
    await testInfo.attach('hint-fade-' + width, { body: JSON.stringify(fade), contentType: 'application/json' });
    const toolbar = ['#btn-loadout', '#btn-settings'];
    await expect(page.locator('.top-bar > button')).toHaveCount(2);
    await expect(page.locator('#btn-combat-log, .combat-log-overlay')).toHaveCount(0);
    const controls = await capture(page, testInfo, `combat-toolbar-${width}`, ['#game-container', ...toolbar]);
    for (const selector of toolbar) expectTapTarget(controls[selector], controls['#game-container']);
    expect(controls['#btn-settings'].left - controls['#btn-loadout'].right).toBeGreaterThanOrEqual(4);
    await modules.tap();
    await expect(modules).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#loadout-modal')).toHaveCSS('opacity', '1');
    await expect(dismissHint).toBeHidden();
    await expect(page.locator('#relic-list dt')).toHaveCount(3);
    await expect(page.locator('[data-module="thorn_mail"] dd')).toHaveText('Gain 2 Shield for each Attack die you play.');
    const loadout = await capture(page, testInfo, `combat-loadout-${width}`,
      ['#game-container', '.loadout-panel', '.loadout-body', '.loadout-header', '#btn-loadout-close']);
    expectInside(loadout['.loadout-panel'], loadout['#game-container'], 8);
    expectTapTarget(loadout['#btn-loadout-close'], loadout['.loadout-panel']);
    expect(loadout['.loadout-body'].top).toBeGreaterThanOrEqual(loadout['.loadout-header'].bottom);
    await page.locator('#btn-loadout-close').tap();
    await expect(page.locator('#loadout-modal')).toBeHidden();
    await expect(modules).toHaveAttribute('aria-expanded', 'false');
    await expect(modules).toBeFocused();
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
    const pauseActions = ['#btn-resume', '#btn-all-settings', '#btn-glossary', '#btn-stay',
      '#sld-music-vol', '#sld-sfx-vol', '#sld-combat-pace', '#btn-quit'];
    const settings = await capture(page, testInfo, `combat-settings-after-resize-${width}`,
      ['#game-container', '.settings-modal', '.settings-body', ...pauseActions]);
    expectInside(settings['.settings-modal'], settings['#game-container'], 8);
    for (const selector of pauseActions) expectTapTarget(settings[selector], settings['.settings-modal']);
    for (const label of await page.locator('#quick-levels label').all()) {
      expect(await label.evaluate(el => el.clientHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))).toBe(true);
    }
    await page.locator('#btn-quit').scrollIntoViewIfNeeded();
    const saveAction = await measure(page, ['#btn-quit', '#btn-abandon-run', '.settings-body', '#btn-resume']);
    expectTapTarget(saveAction['#btn-quit'], settings['.settings-modal']);
    expect(saveAction['#btn-abandon-run'].reachable).toBe(false);
    expect(saveAction['#btn-resume'].reachable).toBe(true);
    await page.locator('#btn-resume').tap();
    await expect(page.locator('#modal-settings')).toBeHidden();
    await expect(page.locator('#btn-settings')).toBeFocused();
  });
}
