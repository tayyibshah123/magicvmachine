import { readFile } from 'node:fs/promises';
import { test, expect, storagePrefix } from './fixtures.js';
import { chooseCombatReward, openGame, configureEncounter, tap, dragDie } from './game-driver.js';
import { DICE_TYPES, STATE } from '../../src/constants.js';
import { readPaint } from '../helpers/paint.js';

const classIds = ['tactician', 'sentinel', 'arcanist', 'summoner', 'bloodstalker', 'annihilator'];

test('every patrol, elite, boss phase and arena draws distinct moving pixels', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.Game?.ctx);
  const failures = await page.evaluate(async () => {
    const { ENEMIES, BOSS_DATA, ELITE_AFFIXES } = await import('/src/constants.js');
    const { enemyDesign, paintEnemy, paintEnemyArena, paintWatchTower } = await import('/src/effects/enemy-art.js');
    const { enemyMotion } = await import('/src/effects/enemy-actions.js');
    const progress = () => JSON.stringify([Game._readSaveRaw(), Game.sparks, Game.sparksLifetime, Game.techFragments]);
    const before = progress();
    const errors = [];
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    const idle = enemyMotion([]);
    function frames(label, zoom, draw) {
      const [a, b] = [0.2, 1.47].map(t => {
        g.clearRect(0, 0, 192, 192);
        g.save();
        if (zoom) { g.translate(96, 96); g.scale(zoom, zoom); }
        draw(t);
        g.restore();
        return g.getImageData(0, 0, 192, 192).data;
      });
      let visible = 0, changed = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (Math.min(a[i + 3], b[i + 3]) > 100) visible++;
        if (Math.max(a[i + 3], b[i + 3]) > 100 && Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1])
          + Math.abs(a[i + 2] - b[i + 2]) + Math.abs(a[i + 3] - b[i + 3]) > 12) changed++;
      }
      if (visible < 100 || changed < 10) errors.push({ label, visible, changed });
      return a;
    }
    for (let sector = 1; sector <= 5; sector++) {
      const roster = ENEMIES.filter(e => e.sector === sector);
      if (roster.length !== 18) errors.push({ sector, count: roster.length });
      roster.forEach(({ name, elite }, i) => {
        const rig = enemyDesign({ name, isElite: !!elite, affixes: [ELITE_AFFIXES[0]] }, sector);
        if (rig?.b !== sector || rig.i !== i || rig.boss || !!rig.elite !== (i >= 15)) return errors.push({ name, rig });
        frames(name, 0.42, t => paintEnemy(g, rig, t, idle));
      });
    }
    for (const [sector, variant] of [1, 0, 0, 0, 1, 0, 1].entries()) {
      const name = BOSS_DATA[sector]?.name || 'WATCH DRONE';
      let previous;
      const phases = sector === 0 ? [100] : sector === 6 ? [100, 60, 30, 10] : [100, 45, 15];
      phases.forEach((currentHp, p) => {
        const boss = { name, isBoss: sector !== 0, phase: p + 1, currentHp, maxHp: 100 };
        const rig = enemyDesign(boss, sector);
        const label = name + ' phase ' + (p + 1);
        if (!rig?.boss || rig.b !== sector || rig.v !== variant || rig.p !== p) return errors.push({ label, rig });
        if (p && enemyDesign(boss, sector, { phase: p, currentHp: phases[p - 1], maxHp: 100 }).p !== p - 1)
          errors.push(label + ' revealed before contact');
        const body = frames(label, sector ? 0.2 : 0.65, t => sector ? paintEnemy(g, rig, t, idle) : paintWatchTower(g, t, idle));
        if (previous && !body.some((value, i) => value !== previous[i])) errors.push(label + ' unchanged');
        previous = body;
        frames(label + ' arena', 0, t => paintEnemyArena(g, rig, t, 192, 192));
      });
    }
    if (progress() !== before) errors.push('Rendering changed the campaign or currency');
    return errors;
  });
  expect(failures).toEqual([]);
});

test('Sunwatch stays round and targetable behind escorts on narrow and tall phones', async ({ page }, testInfo) => {
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId:'annihilator', minions: Array.from({length:5}, () => ({playerSide:false})) });
  await page.evaluate(async () => {
    const { Enemy } = await import('/src/entities/enemy.js');
    const { BOSS_DATA } = await import('/src/constants.js');
    const escorts = Game.enemy.minions;
    Game.enemy = new Enemy(BOSS_DATA[1], 0);
    Object.assign(Game.enemy, { phase:2, currentHp:161, spawnTimer:0, minions:escorts,
      nextIntents: [{type:'attack', val:33, target:Game.player}] });
    Game.player._panopticonNullifyFirst = true;
    Game.changeState(Game.currentState);
    Game.updateMinionPositions();
    Game._syncIntentPreview();
  });
  for (const [width, height] of [[320,568], [360,800], [390,844]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => Math.abs(Game.canvas.clientHeight - Game._fieldHeight) < 1);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const metrics = await page.evaluate(() => {
      const { ctx, canvas, enemy } = Game;
      const field = canvas.getBoundingClientRect();
      const ellipse = ctx.ellipse;
      const sizes = [];
      // Measure the outer lens in displayed pixels, including the field transform.
      ctx.ellipse = function(x, y, rx, ry, ...args) {
        if (x === 0 && y === 0 && Math.abs(rx - 41.93) < .01 && rx === ry) {
          const m = this.getTransform();
          sizes.push([rx * Math.hypot(m.a, m.b) * field.width / canvas.width,
            ry * Math.hypot(m.c, m.d) * field.height / canvas.height]);
        }
        return ellipse.call(this,x,y,rx,ry,...args);
      };
      const escorts = enemy.minions, point = [Game.mouseX, Game.mouseY];
      const scene = Game._sceneMs;
      Game._sceneMs = 1000;
      const target = (x,y) => {
        Game.mouseX = x;
        Game.mouseY = y;
        return Game.getDropTarget();
      };
      try {
        for (const count of [0,2,5]) {
          enemy.minions = escorts.slice(0,count);
          Game.drawEntity(enemy, false, 0);
        }
        Game.updateMinionPositions();
        return { sizes, minions: escorts.every(m => target(m.x,m.y) === m),
          crown: target(enemy.x+70,enemy.y-203) === enemy,
          wing: target(enemy.x+355,enemy.y-72) === enemy };
      } finally {
        ctx.ellipse = ellipse;
        Game._sceneMs = scene;
        enemy.minions = escorts;
        [Game.mouseX,Game.mouseY] = point;
      }
    });
    expect(metrics.sizes).toHaveLength(3);
    for (const [rx,ry] of metrics.sizes) {
      expect(Math.abs(rx / ry - 1)).toBeLessThan(.01);
      expect(rx).toBeCloseTo(metrics.sizes[0][0],1);
      expect(ry).toBeGreaterThan(width * .08);
    }
    expect(metrics).toMatchObject({ minions:true, crown:true, wing:true });
    await testInfo.attach('boss-proportions-' + width,{ body:JSON.stringify(metrics),contentType:'application/json' });
  }
});

test('defeat keeps the boss portrait, friendly damage, advice and Sanctuary separate', async ({ page }, testInfo) => {
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId: 'summoner', enemyName: 'TESSERACT PRIME', hp: 51,
    minions: [{ hp: 100 }] });
  const hp = await page.evaluate(async () => {
    const { CombatStats } = await import('/src/services/combat-stats.js');
    CombatStats.startCombat();
    Game.sector = 5;
    Game.runStats = { turns: 3, kills: 1, damageTaken: 0, synergies: [], totalDamage: 0 };
    const boss = Game.enemy;
    boss.isBoss = true;
    boss.shield = 0;
    const ally = Game.player.minions[0];
    ally.name = 'Spirit';
    boss.takeDamage(12, Game.player);
    ally.takeDamage(84, boss);
    const before = boss.currentHp;
    Game.player.takeDamage(51, boss);
    Game.gameOver();
    return { before, after: boss.currentHp, max: boss.maxHp };
  });
  expect(hp.before).toBeLessThan(hp.max);
  expect(hp.before).toBe(hp.after);
  await expect(page.locator('#screen-gameover.active')).toBeVisible();
  await expect(page.locator('.death-cards')).toBeHidden();
  await page.locator('#loss-details summary').tap();
  await expect(page.locator('.death-card').nth(1)).toContainText('12 on TESSERACT PRIME');
  await expect(page.locator('#go-desc')).toContainText('51 DMG');
  await expect(page.locator('#achievement-toast')).toBeHidden();
  await expect(page.locator('#go-spark-summary')).toContainText('permanent upgrades');
  await page.waitForTimeout(850);
  for (const [width, height] of [[320, 568], [360, 800], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.locator('#screen-gameover').evaluate(screen => screen.scrollTop = 0);
    await expect.poll(() => page.evaluate(() => {
      const screen = document.querySelector('#screen-gameover');
      const canvas = screen.querySelector('canvas.go-portrait');
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const occupied = data.filter((n, i) => i % 4 === 3 && n > 100).length;
      const bounds = ['#go-title', '.go-portrait', '#go-desc', '#defeat-debrief', '.death-cards',
        '#go-spark-summary', '#btn-defeat-sanctuary', '#btn-retry-class', '#btn-menu']
        .map(sel => screen.querySelector(sel).getBoundingClientRect());
      return occupied > 500 && occupied < 0.8 * canvas.width * canvas.height
        && bounds.every((b, index) => b.left >= 0 && b.right <= innerWidth && b.height > 0
          && (!index || bounds[index - 1].bottom <= b.top + 1));
    })).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('summoner-defeat-' + width + '.png') });
  }
  await page.locator('#btn-defeat-sanctuary').tap();
  await expect(page.locator('#screen-gameover')).toBeHidden();
});

for (const width of [360, 390]) {
  test(`Spire previews the incoming modifier and restores the named encounter at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await openGame(page, { returning: true });
    await page.evaluate(async () => {
      const { STATE, PLAYER_CLASSES } = await import('/src/constants.js');
      const { Player } = await import('/src/entities/player.js');
      Game.player = new Player(PLAYER_CLASSES[0]);
      Game.player.classId = PLAYER_CLASSES[0].id;
      Game.sector = 7;
      Game._endlessActive = true;
      Game._campaignCheckpoint = null;
      Game.pendingReward = null;
      Game.map = { currentIdx: 'start', nodes: [
        { id: 'start', status: 'completed', type: 'start', x: 50, y: 92, connections: ['fight'] },
        { id: 'fight', status: 'available', type: 'combat', x: 50, y: 50, connections: [] }
      ] };
      if (!Game.saveGame() || !Game.hasCampaignSave()) throw new Error('Spire fixture did not create a valid campaign');
      Game.changeState(STATE.MAP);
    });
    const forecast = page.locator('.map-route-help');
    const node = page.getByRole('button', { name: /Enter combat.*incoming reinforcement/i });
    await expect(forecast).toContainText('Frozen Signal');
    await expect(forecast).toContainText('One drone arrives on player turn 3');
    await expect(node).toBeVisible();
    await page.waitForFunction(() => {
      const screen = document.getElementById('screen-map');
      return screen.classList.contains('active') && getComputedStyle(screen).transform === 'matrix(1, 0, 0, 1, 0, 0)';
    });
    const bounds = await node.evaluate(element => {
      const screen = document.getElementById('screen-map').getBoundingClientRect();
      const forecast = document.querySelector('.map-route-help').getBoundingClientRect();
      const control = element.getBoundingClientRect();
      return { screen: screen.toJSON(), forecast: forecast.toJSON(), control: control.toJSON(),
        reachable: element.contains(document.elementFromPoint(control.x + control.width / 2, control.y + control.height / 2)) };
    });
    expect(bounds.forecast.left).toBeGreaterThanOrEqual(bounds.screen.left);
    expect(bounds.forecast.right).toBeLessThanOrEqual(bounds.screen.right);
    expect(bounds.control.top).toBeGreaterThan(bounds.forecast.bottom);
    expect(bounds.reachable).toBe(true);
    await testInfo.attach(`spire-forecast-${width}-bounds`, { body: JSON.stringify(bounds), contentType: 'application/json' });
    await testInfo.attach(`spire-forecast-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
    await node.tap();
    await expect(page.locator('.class-briefing-overlay.active')).toHaveCount(0);
    await page.waitForFunction(() => Game.currentState === 3 && Game.turnCount === 1 && !Game.inputLocked, null, { timeout: 10000 });
    const encounter = await page.evaluate(() => JSON.parse(Game._readSaveRaw()).checkpoint);
    expect(encounter).toMatchObject({ nodeId: 'fight', spireModifier: 'reinforcement' });
    await page.reload();
    await expect(page.locator('#intro-overlay')).toHaveCount(0, { timeout: 12000 });
    await page.waitForFunction(() => Game.currentState === 3 && Game.turnCount === 1 && !Game.inputLocked, null, { timeout: 12000 });
    expect(await page.evaluate(() => JSON.parse(Game._readSaveRaw()).checkpoint)).toEqual(encounter);
    expect(await page.evaluate(() => Game.enemy.name)).toBe(encounter.enemyName);
    await expect(page.locator('#sector-mech-pill')).toHaveText('REINFORCEMENT');
  });
}

test('spending Command deals seven reachable dice after a real turn transition', async ({ page }, testInfo) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 360, height: 800 });
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId: 'tactician',
    dice: ['TAC_DEFEND', 'TAC_DEFEND', 'TAC_DEFEND', 'TAC_ATTACK', 'TAC_MANA', 'TAC_ATTACK'] });
  for (let id = 0; id < 3; id++) {
    await page.waitForFunction(() => !Game.inputLocked && Game.inputCooldown <= 0
      && !Game._combatActionDepth && !document.querySelector('.die-entering'));
    await dragDie(page, id, 'player');
    await page.waitForFunction(id => Game.dicePool[id].used, id);
  }
  const command = page.locator('[data-action="tact-shield"]');
  await expect(command).toBeEnabled();
  await command.tap();
  await expect.poll(() => page.evaluate(() => Game.player.bonusDrawNextTurn)).toBe(1);
  await tap(page, '#btn-end-turn');
  await page.waitForFunction(() => Game.turnCount === 4 && !Game._endTurnRunning && !Game.inputLocked
    && !Game.player.bonusDrawNextTurn && Game.dicePool.length === 7, null, { timeout: 15000 });
  for (const [width, height] of [[320, 568], [360, 640], [360, 800], [390, 664], [390, 844], [414, 896], [768, 1024]]) {
    await page.setViewportSize({ width, height });
    // Viewport emulation can resolve before the resize observer applies
    // tablet zoom. Read all seven hit targets only once the field fits.
    await page.waitForFunction(expected => {
      const rect = document.querySelector('#game-container').getBoundingClientRect();
      const dice = document.querySelectorAll('#dice-container .die');
      return Math.abs(rect.width - expected) < 3 && Math.abs(Game._frameFit - expected) < 3 &&
        dice.length === 7 && [...dice].every(el =>
          !el.classList.contains('die-entering') && Number(getComputedStyle(el).opacity) > 0.99);
    }, Math.min(width, height * 9 / 16));
    const result = await page.evaluate(() => {
      const box = el => {
        const b = el.getBoundingClientRect();
        return { ...b.toJSON(), hit: el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)) };
      };
      const dice = [...document.querySelectorAll('#dice-container .die')].map(box);
      const controls = [...document.querySelectorAll('#btn-reroll, #btn-end-turn, .ca-act')].map(box);
      const gap = Math.min(...dice.flatMap(d => controls.map(c =>
        Math.max(c.left - d.right, d.left - c.right, c.top - d.bottom, d.top - c.bottom))));
      return { dice, controls, gap, shell: box(document.querySelector('#game-container')) };
    });
    const name = 'command-' + width + 'x' + height;
    await testInfo.attach(name + '-bounds', { body: JSON.stringify(result), contentType: 'application/json' });
    const path = testInfo.outputPath(name + '.png');
    await page.screenshot({ path });
    await testInfo.attach(name, { path, contentType: 'image/png' });
    expect(result.gap, name).toBeGreaterThanOrEqual(3);
    expect(result.dice).toHaveLength(7);
    for (const die of result.dice) {
      expect(die.hit, name).toBe(true);
      expect(die.width).toBeGreaterThanOrEqual(43.9);
      expect(die.left).toBeGreaterThanOrEqual(result.shell.left - 1);
      expect(die.right).toBeLessThanOrEqual(result.shell.right + 1);
    }
    for (const id of [0, 6]) {
      const die = result.dice[id];
      const before = await page.evaluate(id => Game.dicePool[id].selected, id);
      await page.touchscreen.tap(die.left + die.width / 2, die.top + die.height / 2);
      expect(await page.locator('body > .die').count(), name + ' leaves no stale die on tap').toBe(0);
      await expect.poll(() => page.evaluate(id => Game.dicePool[id].selected, id)).toBe(!before);
      await expect(page.locator('#tooltip')).toBeHidden();
    }
  }
});

test('all six class controls leave every die reachable at narrow phone widths', async ({ page }, testInfo) => {
  test.setTimeout(240000);
  await openGame(page, { returning: true });
  const measurements = [];
  for (const { width, accessible = false } of [{ width: 360 }, { width: 390 }, { width: 414 }, { width: 360, accessible: true }]) {
    const height = accessible ? 800 : 844;
    await page.setViewportSize({ width, height });
    if (accessible) await page.evaluate(() => {
      for (const [id, value] of [['chk-large-touch', true], ['sel-handedness', 'left'], ['sld-text-scale', '140']]) {
        const element = document.getElementById(id);
        if (typeof value === 'boolean') element.checked = value;
        else element.value = value;
        element.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    for (const classId of classIds) {
      await configureEncounter(page, { classId });
      for (const hand of (accessible ? [6, 7, 8, 9, 10] : [3, 4, 5, 6, 7, 8, 9, 10])) {
        const capture = (width === 390 || accessible) && hand === 6;
        const touchEdges = width === 360 && !accessible && (hand === 6 || hand === 7);
        const liveEntrance = capture || touchEdges;
        await page.evaluate(({ hand, liveEntrance }) => {
          Game.dicePool = Array.from({ length: hand }, (_, id) => ({ id,
            type: id % 2 ? 'TAC_DEFEND' : 'TAC_ATTACK', used: false, selected: false }));
          Game.renderDiceUI();
          // Only the static geometry cases may skip the deal stagger. Keep the
          // real CSS, hit testing and settled opacity check in all 174 cases.
          if (!liveEntrance) {
            for (const die of document.querySelectorAll('#dice-container .die')) {
              die.classList.remove('die-entering');
              for (const animation of die.getAnimations()) {
                if (Number.isFinite(animation.effect.getComputedTiming().endTime)) animation.finish();
              }
            }
          }
        }, { hand, liveEntrance });
        await page.waitForFunction(() => [...document.querySelectorAll('#dice-container .die')]
          .every(el => !el.classList.contains('die-entering') && Number(getComputedStyle(el).opacity) > 0.99));
        const result = await page.evaluate(() => {
          const rect = el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
          return {
            dice: [...document.querySelectorAll('#dice-container .die')].map(el => {
              const r = rect(el), top = document.elementFromPoint(r.x + r.w / 2, r.y + r.h / 2);
              return { ...r, reachable: el === top || el.contains(top) };
            }),
            controls: [...document.querySelectorAll('#btn-reroll, #btn-end-turn, #class-ability-widget button')]
              .filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
              .map(el => ({ id: el.id || el.dataset.action, ...rect(el) }))
          };
        });
        measurements.push({ width, height, accessible, classId, hand, liveEntrance, ...result });
        expect(result.dice, `${classId} hand ${hand} at ${width}px`).toHaveLength(hand);
        for (const die of result.dice) {
          expect(die.reachable, JSON.stringify({ width, classId, hand, die })).toBe(true);
          expect(die.x).toBeGreaterThanOrEqual(-1);
          expect(die.x + die.w).toBeLessThanOrEqual(width + 1);
          expect(die.y + die.h).toBeLessThanOrEqual(height + 1);
        }
        for (const control of result.controls) {
          expect(control.w, JSON.stringify(control)).toBeGreaterThanOrEqual(43.5);
          expect(control.h, JSON.stringify(control)).toBeGreaterThanOrEqual(43.5);
          for (const die of result.dice) {
            const gap = Math.max(control.x - die.x - die.w, die.x - control.x - control.w,
              control.y - die.y - die.h, die.y - control.y - control.h);
            expect(gap, JSON.stringify({ classId, width, hand, die, control })).toBeGreaterThanOrEqual(3);
          }
        }
        if (capture) {
          await testInfo.attach(classId + (accessible ? '-accessible' : '') + '-phone-combat', { body: await page.screenshot(), contentType: 'image/png' });
        }
        if (touchEdges) {
          for (const id of [0, hand - 1]) {
            if (classId === 'annihilator') {
              // This class deliberately disables selection without rerolls.
              // Verify the same edge dice through their actual drag action.
              await dragDie(page, id, id % 2 === 0 ? 'enemy' : 'player');
              await expect.poll(() => page.evaluate(id => Game.dicePool.find(d => d.id === id).used, id)).toBe(true);
              await expect.poll(() => page.evaluate(() => !Game.inputLocked
                && !(Game._combatActionDepth || 0) && Game.inputCooldown <= 0)).toBe(true);
            } else {
              const die = result.dice[id];
              await page.touchscreen.tap(die.x + die.w / 2, die.y + die.h / 2);
              await expect.poll(() => page.evaluate(id => Game.dicePool.find(d => d.id === id).selected, id)).toBe(true);
            }
          }
        }
      }
    }
  }
  expect(measurements).toHaveLength(174);
  expect(measurements.filter(m => m.liveEntrance)).toHaveLength(24);
  await testInfo.attach('174-phone-class-hand-layouts', { body: JSON.stringify(measurements, null, 2), contentType: 'application/json' });
});

for (const width of [360, 390, 428]) {
  const tag = width === 390 ? ' @classes' : '';
  test('all six classes show painted icons and labels on deal and paid reroll at ' + width + 'px' + tag, async ({ page }, info) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: width === 428 ? 749 : 844 });
    await openGame(page, { returning: true });
    for (const classId of classIds) {
      await configureEncounter(page, { classId });
      await page.evaluate(async () => {
        const { startGauntletRolls } = await import('/src/services/gauntlet-preset.js');
        startGauntletRolls({ seed: 0x44494345 });
        Game.map.nodes[0].enemyName = 'Sentry Drone';
        await Game.startCombat('combat');
      });
      const count = ['tactician', 'annihilator'].includes(classId) ? 6 : 5;
      const token = classId === 'annihilator';
      let dealt;
      for (const spent of [0, 1]) {
        const name = classId + (spent ? '-rerolled' : '-dealt');
        if (spent) await page.locator('#btn-reroll').tap();
        await page.waitForFunction(spent => Game.turnCount === 1 && !Game.inputLocked
          && (Game.turnStats?.rerollsUsed || 0) === spent && Game._rerollTimeout == null
          && [...document.querySelectorAll('#dice-container .die')].every(die =>
            !die.matches('.die-entering, .rerolling') && Number(getComputedStyle(die).opacity) > .99), spent);
        const hand = await page.evaluate(() => {
          const boxes = {}, dimIcons = {};
          const dice = Game.dicePool.map(die => {
            const el = document.querySelector('#dice-container .die[data-die-id="' + die.id + '"]');
            const icon = el.querySelector('.die-face svg');
            const label = el.querySelector('.first-launch-die-label');
            const icons = el.classList.contains('die--unaffordable') ? dimIcons : boxes;
            icons['icon' + die.id] = icon.getBoundingClientRect().toJSON();
            boxes['label' + die.id] = label.getBoundingClientRect().toJSON();
            return { type: die.type, label: label.textContent.trim(), visible: !!icon.getBBox().width && !!icon.getBBox().height
              && [el, icon, label].every(node => node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) };
          });
          return { boxes, dimIcons, dice, classId: Game.player.classId, rerolls: Game.rerolls, tokens: Game.player.rerollTokens };
        });
        expect(hand, name).toMatchObject({ classId, rerolls: token ? 0 : 2 - spent, tokens: token ? 1 - spent : 0 });
        expect(hand.dice, name).toHaveLength(count);
        // This seed deals a different second hand for every class. A stale
        // face list must not pass just because the reroll button paid its cost.
        const faces = hand.dice.map(die => die.type);
        if (spent) expect(faces, name).not.toEqual(dealt);
        else dealt = faces;
        const png = await page.screenshot();
        await info.attach(name, { body: png, contentType: 'image/png' });
        // Blood Mana uses a dark red fill. Unaffordable skill icons also have
        // reduced saturation and brightness. Both still need distinct strokes.
        const pixels = await readPaint(page, png, hand.boxes, undefined, { high: 120, low: 90 });
        if (Object.keys(hand.dimIcons).length) {
          Object.assign(pixels, await readPaint(page, png, hand.dimIcons, undefined, { high: 58, low: 37 }));
        }
        await info.attach(name + '-pixels', { body: JSON.stringify({ ...hand, pixels }), contentType: 'application/json' });
        for (const die of hand.dice) {
          expect(die.visible, name + ' ' + die.type).toBe(true);
          const data = DICE_TYPES[die.type];
          if (data?.classId) expect(data.classId, name + ' ' + die.type).toBe(classId);
          const label = die.type === 'SIGNATURE' ? 'SPECIAL' : die.type === 'BLD_DEFEND' ? 'HEAL'
            : data.isSkill ? 'SKILL' : data.slot === 'minion' ? 'ALLY' : data.slot.toUpperCase();
          expect(die.label, name + ' ' + die.type).toBe(label);
        }
        for (const [part, ink] of Object.entries(pixels)) {
          expect.soft(ink.light, name + ' ' + part + ' shows strokes').toBeGreaterThan(.02);
          expect.soft(ink.dark, name + ' ' + part + ' has contrast').toBeGreaterThan(.1);
        }
      }
    }
  });
}

test('stable health labels redraw for visible damage, Shield, Mana and movement', async ({ page }) => {
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId: 'summoner' });
  const draws = await page.evaluate(async () => {
    await document.fonts.ready;
    const calls = [];
    const draw = Game._drawHealthLabel;
    const unit = Game.player;
    const frame = () => Game.drawHealthBar(unit, 0);
    Object.assign(unit, { currentHp: 90, maxHp: 100, _displayHp: 90, shield: 0, mana: 2 });
    Game.shakeTime = 0;
    Game._drawHealthLabel = function(ctx, actor, shown, ...rest) {
      calls.push([ctx === Game.ctx ? 'live' : 'tile', shown.currentHp, shown.shield, shown.mana]);
      return draw.call(this, ctx, actor, shown, ...rest);
    };
    Game.ctx.save();
    try {
      frame();
      frame();
      unit.currentHp = 61;
      frame();
      unit._displayHp = 61;
      frame();
      frame();
      unit.shield = 19;
      frame();
      unit.mana = 4;
      frame();
      unit.x += 5;
      frame();
      unit._displayHp = unit.currentHp = 8;
      frame();
      frame();
      return calls;
    } finally {
      Game.ctx.restore();
      Game._drawHealthLabel = draw;
    }
  });
  expect(draws).toEqual([
    ['tile', 90, 0, 2], ['live', 61, 0, 2], ['tile', 61, 0, 2], ['tile', 61, 19, 2],
    ['tile', 61, 19, 4], ['tile', 61, 19, 4], ['live', 8, 19, 4], ['live', 8, 19, 4]
  ]);
});

test('graphics default to High and only change with consent between fights @quick', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await openGame(page, { returning: true });
  const choice = page.locator('#sel-perf-tier');
  const prompt = page.locator('#graphics-prompt');
  await expect(choice).toHaveValue('high');
  expect(await page.evaluate(() => [window.__perf.tier, window.__perf.pinned])).toEqual(['high', true]);
  for (const [index, action] of ['low', 'auto', 'high', 'back'].entries()) {
    await page.locator('#intro-overlay').waitFor({ state: 'hidden' });
    const width = index % 2 ? 390 : 360;
    await page.setViewportSize({ width, height: width === 390 ? 844 : 720 });
    await configureEncounter(page, { classId: 'tactician' });
    await page.evaluate(() => {
      // Undo the fixture's explicit override to model a previously unconfigured phone.
      for (const key of ['mvm_perf_auto', 'mvm_perf_override', 'mvm_settings_v1']) localStorage.removeItem(key);
      localStorage.setItem('mvm_perf_tier', 'mid');
      const perf = window.__perf;
      perf.detect();
      Game.loadSettings();
      perf.resetCombatSample();
      for (let i = 0; i <= 480; i++) perf.sampleHighFrame(i * 25);
      Game._offerGraphicsChoice();
    });
    await expect(prompt).toBeHidden();
    expect(await page.evaluate(() => window.__perf.tier)).toBe('high');
    await page.evaluate(state => Game.changeState(state), STATE.MAP);
    await expect(prompt).toBeVisible();
    await expect(prompt.getByRole('button')).toHaveCount(3);
    await expect(prompt.getByText('Set to Automatic')).toBeVisible();
    await expect(prompt.getByText('Set to Low')).toBeVisible();
    await expect(prompt.getByText('Leave unchanged')).toBeVisible();
    const bounds = await prompt.locator('button').evaluateAll(buttons => buttons.map(button => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return { x, y, width, height, reachable: document.elementFromPoint(x + width/2, y + height/2) === button,
        fits: x >= 0 && y >= 0 && x + width <= innerWidth && y + height <= innerHeight && button.scrollWidth <= button.clientWidth + 1 };
    }));
    expect(bounds.every(b => b.height >= 44 && b.reachable && b.fits)).toBe(true);
    expect(bounds.slice(1).every((b,i) => b.y >= bounds[i].y + bounds[i].height)).toBe(true);
    if (index < 2) {
      await testInfo.attach('graphics-choices-' + width, { body: await page.screenshot(), contentType: 'image/png' });
      await testInfo.attach('graphics-targets-' + width, { body: JSON.stringify(bounds), contentType: 'application/json' });
    }
    if (action === 'back') await page.keyboard.press('Escape');
    else await prompt.locator('[data-quality="' + action + '"]').tap();
    await expect(prompt).toBeHidden();
    await expect(page.locator('#modal-settings')).toBeHidden();
    const wanted = action === 'back' ? 'high' : action;
    await expect(choice).toHaveValue(wanted);
    expect(await page.evaluate(() => [window.__perf.tier, window.__perf.pinned, window.__perf.suggestQuality]))
      .toEqual([wanted === 'auto' ? 'mid' : wanted, wanted !== 'auto', false]);
    await page.reload();
    await page.waitForFunction(() => window.Game?.canvas && window.__perf);
    await expect(choice).toHaveValue(wanted);
    await page.evaluate(() => {
      for (let i = 0; i < 500; i++) window.__perf.sampleHighFrame(i * 25);
      Game._offerGraphicsChoice();
    });
    expect(await page.evaluate(() => window.__perf.suggestQuality)).toBe(false);
    await expect(prompt).toBeHidden();
  }
});

test('mobile canvas fits the display, updates graphics quality live and preserves touch targets', async ({ browser }, testInfo) => {
  const scaled = await browser.newContext({ baseURL: testInfo.project.use.baseURL,
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  try {
    await scaled.addInitScript(prefix => {
      if (sessionStorage.getItem('mvm_qa_graphics_seeded')) return;
      sessionStorage.setItem('mvm_qa_graphics_seeded', '1');
      localStorage.setItem(prefix + 'mvm_perf_override', 'high');
      localStorage.setItem(prefix + 'mvm_perf_tier', 'mid');
    }, storagePrefix);
    const mobile = await scaled.newPage();
    const errors = [];
    mobile.on('pageerror', error => errors.push(error.message));
    await openGame(mobile);
    const canvas = async () => mobile.evaluate(() => {
      const { canvas, ctx } = Game;
      const transform = ctx.getTransform();
      return { actual: [canvas.width, canvas.height], size: [canvas.clientWidth, canvas.clientHeight],
        logicalSize: [Math.round(canvas.width / transform.a), Math.round(canvas.height / transform.d)],
        scale: Game._canvasShadowScale, tier: window.__perf.tier, pinned: window.__perf.pinned };
    });
    const observe = async (scale, tier) => {
      await expect.poll(async () => {
        const result = await canvas();
        return result.tier === tier && result.actual.every((value, index) => value === Math.ceil(result.size[index] * scale));
      }).toBe(true);
      const result = await canvas();
      expect(result.logicalSize).toEqual([1080, 1920]);
      return result;
    };
    const high = await observe(2, 'high');
    expect(high.pinned).toBe(true);
    expect(high.actual[0]).toBeLessThan(1000);
    await mobile.setViewportSize({ width: 360, height: 740 });
    const resized = await observe(2, 'high');
    expect(resized.size[0]).toBeLessThan(high.size[0]);
    await expect(mobile.locator('#btn-settings')).toBeHidden();
    const chooseQuality = async (choice, tier) => {
      await mobile.keyboard.press('Escape');
      await tap(mobile, '#btn-all-settings');
      await tap(mobile, '#settings-tab-display');
      await mobile.locator('#sel-perf-tier').selectOption(choice);
      // Settings freezes the last presented frame. The render budget
      // changes immediately, and resizing takes effect on the next frame.
      expect(await mobile.evaluate(() => Game.paused)).toBe(true);
      expect((await canvas()).tier).toBe(tier);
      await tap(mobile, '#btn-resume');
    };
    await chooseQuality('low', 'low');
    const low = await observe(1, 'low');
    expect(low.scale).toBe(0);
    expect(low.pinned).toBe(true);
    await chooseQuality('auto', 'mid');
    const automatic = await observe(1.5, 'mid');
    expect(automatic.pinned).toBe(false);
    expect(await mobile.evaluate(() => ({ pin: localStorage.getItem('mvm_perf_override'), automatic: localStorage.getItem('mvm_perf_tier') })))
      .toEqual({ pin: null, automatic: 'mid' });
    await chooseQuality('mid', 'mid');
    const mid = await observe(1.5, 'mid');
    expect(mid.scale).toBeGreaterThan(0);
    expect(mid.scale).toBeLessThan(resized.scale);
    await expect.poll(() => mobile.locator('#tutorial-spotlight').isVisible()).toBe(true);
    const id = await mobile.locator('#dice-container .die').first().getAttribute('data-die-id');
    await dragDie(mobile, id, 'enemy');
    await expect.poll(() => mobile.evaluate(() => Game.enemy.currentHp)).toBe(0);
    await mobile.reload();
    await mobile.locator('#intro-overlay').waitFor({ state: 'hidden' });
    const reloaded = await observe(1.5, 'mid');
    await expect(mobile.locator('#first-launch-coach')).toContainText('LESSON 2 OF 2');
    expect(errors).toEqual([]);
    await testInfo.attach('mobile-canvas-dpr-and-tiers', { body: JSON.stringify({ high, resized, low, automatic, mid, reloaded }), contentType: 'application/json' });
  } finally {
    await scaled.close();
  }
});

test('labelled settings and the Intel archive stay reachable at phone widths', async ({ page }, testInfo) => {
  await page.addInitScript(prefix => localStorage.setItem(prefix + 'mvm_unlocks_v1', JSON.stringify({ intel: true })), storagePrefix);
  await openGame(page, { returning: true });
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  const close = settings.getByRole('button', { name: 'Close settings' });
  const open = page.locator('#btn-settings-main');
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await open.tap();
    await expect(settings).toBeVisible();
    await expect(close).toBeFocused();
    const directory = settings.getByRole('navigation', { name: 'Settings categories' });
    await expect(directory.getByRole('button')).toHaveCount(5);
    await expect(settings.getByRole('button', { name: 'Save and return' })).toHaveCount(0);
    await expect(settings.getByRole('button', { name: 'Abandon run' })).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(settings.locator('#settings-tab-audio')).toBeFocused();
    await page.keyboard.press('End');
    await expect(settings.locator('#settings-tab-more')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(settings.locator('#settings-tab-audio')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(settings.locator('#settings-tab-display')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Display', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(settings.locator('#settings-tab-display')).toBeFocused();
    await directory.getByRole('button', {name: /More options/}).tap();
    await expect(page.locator('#settings-tab-dev')).toBeHidden();
    await expect(page.locator('#btn-abandon-run')).toBeHidden();
    await page.keyboard.press('Escape');
    const bounds = await directory.getByRole('button').evaluateAll(tabs => tabs.map(tab => {
      const rect = tab.getBoundingClientRect();
      const text = tab.querySelector('span').getBoundingClientRect();
      return { left: rect.left, right: rect.right, width: rect.width, height: rect.height,
        labelWidth: text.width, reachable: tab.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) };
    }));
    for (const tab of bounds) {
      expect(tab.left).toBeGreaterThanOrEqual(0);
      expect(tab.right).toBeLessThanOrEqual(width);
      expect(tab.width).toBeGreaterThanOrEqual(44);
      expect(tab.height).toBeGreaterThanOrEqual(44);
      expect(tab.labelWidth).toBeLessThan(tab.width);
      expect(tab.reachable).toBe(true);
    }
    await testInfo.attach(`settings-categories-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
    await testInfo.attach(`settings-hit-targets-${width}`, { body: JSON.stringify(bounds), contentType: 'application/json' });
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    await expect(open).toBeFocused();

    await tap(page, '#btn-intel');
    const archive = page.locator('#screen-intel');
    await expect(archive).toHaveClass(/active/);
    const scroll = archive.locator('.intel-scroll');
    const exit = archive.getByRole('button', { name: /^main menu$/i });
    await expect(scroll).toBeVisible();
    await expect.poll(() => scroll.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(80);
    const archiveBounds = await archive.evaluate(async el => {
      await Promise.allSettled(el.getAnimations().filter(animation =>
        animation.effect.getTiming().iterations !== Infinity).map(animation => animation.finished));
      const content = el.querySelector('.intel-scroll');
      const back = el.querySelector('#btn-back-intel');
      content.scrollTop = content.scrollHeight;
      const exitBounds = back.getBoundingClientRect();
      return { contentBottom: content.getBoundingClientRect().bottom, exitTop: exitBounds.top,
        exitBottom: exitBounds.bottom, exitHeight: exitBounds.height, scroll: content.scrollTop,
        reachable: back.contains(document.elementFromPoint(exitBounds.x + exitBounds.width / 2,
          exitBounds.y + exitBounds.height / 2)) };
    });
    expect(archiveBounds.contentBottom).toBeLessThan(archiveBounds.exitTop);
    expect(archiveBounds.exitBottom).toBeLessThanOrEqual(800);
    expect(archiveBounds.exitHeight).toBeGreaterThanOrEqual(44);
    expect(archiveBounds.scroll).toBeGreaterThan(0);
    expect(archiveBounds.reachable).toBe(true);
    await testInfo.attach(`intel-archive-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
    await testInfo.attach(`intel-archive-bounds-${width}`, { body: JSON.stringify(archiveBounds), contentType: 'application/json' });
    await tap(page, '.intel-tab[data-intel-tab="dossier"]');
    await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBe(0);
    await tap(page, '.intel-tab[data-intel-tab="cipher"]');
    await exit.tap();
    await expect(page.locator('#screen-start')).toHaveClass(/active/);
  }
});

test('native save and return preserves a combat checkpoint and abandon requires confirmation', async ({ page }, testInfo) => {
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId: 'sentinel', hp: 57, enemyHp: 100 });
  await page.evaluate(() => { Game.techFragments = 23; Game.saveGame(); });
  await tap(page, '#btn-settings');
  await expect(page.locator('#modal-settings')).toBeVisible();
  await expect(page.locator('#quick-levels input')).toHaveCount(3);
  await expect(page.locator('[data-pane="quick"]')).toHaveCSS('opacity', '1');
  for (const [width,height] of [[360,640],[390,844],[800,1280]]) {
    await page.setViewportSize({width,height});
    await testInfo.attach('quick-pause-' + width, {body:await page.screenshot(), contentType:'image/png'});
    const controls = await page.locator('#quick-levels input, #quick-levels button, #btn-quit, #btn-all-settings, #btn-stay, #btn-glossary').evaluateAll(elements =>
      elements.map(el => {
        const rect = el.getBoundingClientRect();
        return {id: el.id || el.getAttribute('aria-label'), width: rect.width, height: rect.height,
          reachable: el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))};
      }));
    expect(controls).toHaveLength(9);
    for (const entry of controls) {
      expect(entry.reachable, entry.id).toBe(true);
      expect(Math.min(entry.width,entry.height), entry.id).toBeGreaterThanOrEqual(44);
    }
    await testInfo.attach('quick-pause-bounds-' + width, {body:JSON.stringify(controls), contentType:'application/json'});
  }
  await page.setViewportSize({width:390,height:844});
  const music = page.locator('#chk-music');
  const initial = await music.isChecked();
  await page.locator('.quick-mute').first().tap();
  expect(await music.isChecked()).toBe(!initial);
  await page.locator('.quick-mute').first().tap();
  expect(await music.isChecked()).toBe(initial);
  await page.locator('#sld-combat-pace').press('ArrowRight');
  await tap(page, '#btn-all-settings');
  await tap(page, '#settings-tab-gameplay');
  await expect(page.locator('#settings-pane-gameplay #sld-combat-pace')).toHaveValue('110');
  await page.keyboard.press('Escape');
  await tap(page, '#settings-tab-controls');
  await tap(page, 'label[for="chk-select-apply"]');
  await expect(page.locator('#touch-method')).toContainText('Apply');
  await tap(page, 'label[for="chk-select-apply"]');
  await expect(page.locator('#touch-method')).toContainText('Drag');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('#quick-levels #sld-combat-pace')).toHaveValue('110');
  await tap(page, '#btn-quit');
  await tap(page, '#btn-save-cancel');
  await expect(page.locator('#modal-settings')).toBeVisible();
  await tap(page, '#btn-quit');
  await tap(page, '#btn-save-confirm');
  await expect(page.locator('#screen-start')).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(Game._readSaveRaw()).player.hp)).toBe(57);
  await tap(page, '#btn-load-save');
  await expect.poll(() => page.evaluate(() => Game.currentState)).toBe(STATE.MAP);
  expect(await page.evaluate(() => ({ hp: Game.player.currentHp, fragments: Game.techFragments })))
    .toEqual({ hp: 57, fragments: 23 });
  await tap(page, '#btn-map-settings');
  await tap(page, '#btn-all-settings');
  await tap(page, '#settings-tab-more');
  await tap(page, '#btn-abandon-run');
  await expect(page.locator('#operator-sheet')).toContainText('You keep');
  await tap(page, '#btn-abandon-cancel');
  expect(await page.evaluate(() => !!Game._readSaveRaw())).toBe(true);
  await expect(page.locator('#modal-settings')).toBeVisible();
  await tap(page, '#btn-abandon-run');
  await tap(page, '#btn-abandon-confirm');
  await expect(page.locator('#screen-start')).toBeVisible();
  expect(await page.evaluate(() => Game._readSaveRaw())).toBeNull();
});

test('Self-destruct stays clear of the hand and turn controls after resizing', async ({page}, info) => {
  await page.addInitScript(prefix => localStorage.setItem(prefix + 'mvm_settings_v1',
    JSON.stringify({textScale: 140, highContrast: true})), storagePrefix);
  await openGame(page, { returning: true });
  await configureEncounter(page, { enemyName: 'Maintenance Spike', enemyKind: 'detonator' });
  await page.evaluate(() => {
    Game.enemy.currentHp = 1;
    Game.enemy.tryArmSelfDestruct();
    Game._updateBossCombatStatus();
  });
  await expect(page.locator('#boss-combat-status[data-hazard="detonate"]')).toContainText('Self-destruct');
  const warning = page.locator('#intent-preview .intent-note').filter({ hasText: /blast.*next turn/i });
  await expect(warning).toBeVisible();
  await expect(page.locator('#intent-preview .intent-hit[data-target="player"]')).toHaveText('166');
  await expect(page.locator('#btn-end-turn')).toHaveAccessibleName(/Self-destruct on your next turn/i);
  const results = [];
  for (const hand of [6, 7, 8, 9, 10]) {
    await page.evaluate(n => {
      Game.dicePool = Array.from({ length: n }, (_, id) => ({ id, type: id % 2 ? 'TAC_ATTACK' : 'TAC_DEFEND', used: false, selected: false }));
      Game.renderDiceUI();
    }, hand);
    await page.waitForFunction(() => !document.querySelector('.die-entering'));
    for (const [width, height] of [[320,568], [360,640], [360,800], [390,844], [430,932]]) {
      await page.setViewportSize({ width, height });
      const result = await warning.evaluate(async () => {
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const root = document.querySelector('#intent-preview');
        const boxes = [root.querySelector('.intent-note'), root.querySelector('.intent-hit')].map(el => el.getBoundingClientRect());
        const frame = document.querySelector('#game-container').getBoundingClientRect();
        const controls = [...document.querySelectorAll('#dice-container .die, #btn-end-turn, #btn-reroll')];
        return { bounds: boxes.map(b => b.toJSON()), frame: frame.toJSON(), controls: controls.map(control => {
          const r = control.getBoundingClientRect();
          const gap = Math.min(...boxes.map(box => Math.max(r.left-box.right, box.left-r.right, r.top-box.bottom, box.top-r.bottom)));
          const hit = document.elementFromPoint(r.left + r.width/2, r.top + r.height/2);
          return {gap, reachable: control.contains(hit)};
        }) };
      });
      results.push({ hand, width, height, ...result });
      expect(result.controls).toHaveLength(hand + 2);
      for (const box of result.bounds) {
        expect(box.width).toBeGreaterThan(0);
        expect(box.height).toBeGreaterThan(0);
        expect(box.left).toBeGreaterThan(result.frame.left);
        expect(box.right).toBeLessThan(result.frame.right);
      }
      expect(result.controls.every(c => c.gap >= 3 && c.reachable), JSON.stringify(results.at(-1))).toBe(true);
      if (height >= 800 && width <= 390 && [6, 7, 9].includes(hand)) {
        const name = 'detonator-' + width + '-' + hand;
        const path = info.outputPath(name + '.png');
        await page.screenshot({ path });
        await info.attach(name, { path, contentType: 'image/png' });
      }
    }
  }
  await info.attach('detonator-bounds', { body: JSON.stringify(results), contentType: 'application/json' });
});

test('first campaign dice and shop prices remain readable and actionable on narrow phones', async ({ page }, testInfo) => {
  await openGame(page, { returning: true });
  await configureEncounter(page, { dice: ['TAC_ATTACK', 'TAC_DEFEND', 'TAC_MANA', 'TAC_MINION', 'EARTHQUAKE', 'SIGNATURE'] });
  await page.evaluate(() => {
    Game.map.nodes[0].teachDiceLabels = true;
    Game.renderDiceUI();
  });
  const measureDice = () => page.locator('.die-has-opening-label').evaluateAll(dice => dice.map(die => {
    const label = die.querySelector('.first-launch-die-label');
    const box = label.getBoundingClientRect();
    const dieBox = die.getBoundingClientRect();
    const costBox = die.querySelector('.die-cost')?.getBoundingClientRect();
    return { label: label.textContent, inside: box.left >= dieBox.left && box.right <= dieBox.right,
      fits: label.scrollWidth <= label.clientWidth, gap: costBox ? box.top - costBox.bottom : null,
      reachable: die.contains(document.elementFromPoint(dieBox.x + dieBox.width / 2, dieBox.y + dieBox.height / 2)) };
  }));
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.locator('.die-has-opening-label').evaluateAll(dice => dice.every(die =>
      !die.classList.contains('die-entering') && Number(getComputedStyle(die).opacity) > 0.99))).toBe(true);
    await expect.poll(async () => (await measureDice()).every(die => die.inside && die.fits && die.reachable)).toBe(true);
    const dice = await measureDice();
    expect(dice.map(die => die.label)).toEqual(['ATTACK', 'DEFEND', 'MANA', 'ALLY', 'SKILL', 'SPECIAL']);
    await expect(page.locator('.die-has-opening-label').last()).toHaveAttribute('aria-label', 'SPECIAL, Volley');
    expect(dice.find(die => die.label === 'SKILL').gap).toBeGreaterThanOrEqual(4);
    await testInfo.attach(`opening-dice-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
    await testInfo.attach(`opening-dice-bounds-${width}`, { body: JSON.stringify(dice), contentType: 'application/json' });
  }

  await page.evaluate(state => {
    Game.enemy = null;
    Game.techFragments = 123;
    Game._campaignCheckpoint = { type: 'shop', nodeId: Game.map.currentIdx };
    Game.generateShop({ stock: [
      { type: 'item', id: 'minion_core', cost: 60 },
      { type: 'upgrade', key: 'TAC_MINION', cost: 200 }
    ] });
    Game.changeState(state);
    Game.renderShop();
  }, STATE.SHOP);
  const stock = page.locator('#shop-grid');
  const core = stock.getByRole('button', { name: /Minion Core/i });
  const elite = stock.getByRole('button', { name: /Elite Pawn/i });
  const fabricator = page.locator('#btn-hack-shop');
  await expect(fabricator).toContainText('25% off or pay double');
  await fabricator.tap();
  const preview = page.locator('#hack-preview');
  await expect(preview).toContainText('Minion Core');
  await expect(preview).toContainText('Win 45, lose 120');
  await preview.getByRole('button', { name: 'Back' }).tap();
  await expect(core).toBeEnabled();
  await expect(elite).toBeDisabled();
  await expect(elite).toContainText('Need 77 more');
  await expect.poll(() => page.locator('#screen-shop').evaluate(screen => {
    const style = getComputedStyle(screen);
    return Number(style.opacity) === 1 && ['none', 'blur(0px)'].includes(style.filter);
  })).toBe(true);
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const rows = await page.locator('button.shop-item').evaluateAll(cards => cards.map(card => {
      const details = card.querySelector('.shop-info').getBoundingClientRect();
      const price = card.querySelector('.shop-price').getBoundingClientRect();
      const rect = card.getBoundingClientRect();
      return { gap: price.left - details.right, height: rect.height,
        innerWidth: card.clientWidth, scrollWidth: card.scrollWidth,
        reachable: card.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) };
    }));
    expect(rows.every(row => row.gap >= 4 && row.height >= 44 && row.innerWidth >= row.scrollWidth && row.reachable)).toBe(true);
    await testInfo.attach(`shop-affordability-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
    await testInfo.attach(`shop-affordability-bounds-${width}`, { body: JSON.stringify(rows), contentType: 'application/json' });
  }
  await core.focus();
  await page.keyboard.press('Enter');
  const purchase = page.locator('#shop-purchase');
  await expect(purchase).toContainText('123 now · 63 Fragments left');
  await purchase.getByRole('button', { name: 'Back' }).tap();
  await expect(core).toBeFocused();
  await expect(page.locator('#shop-frag-count')).toHaveText('123');
  await page.keyboard.press('Enter');
  await page.locator('#shop-purchase-confirm').press('Enter');
  await expect(page.locator('#shop-frag-count')).toHaveText('63');
  await expect(page.getByText('Minion Core acquired')).toBeVisible();
  await expect(elite).toContainText('Need 137 more');
  await expect(page.locator('#btn-leave-shop')).toBeFocused();
  await expect(fabricator).toBeDisabled();
  await page.locator('#btn-shop-modules').tap();
  await expect(page.locator('#loadout-modal')).toBeVisible();
  await expect(page.locator('#loadout-modal [data-module="minion_core"]')).toBeVisible();
  await page.locator('#btn-loadout-close').tap();
  await expect(page.locator('#btn-shop-modules')).toBeFocused();
  await page.locator('#btn-leave-shop').tap();
  await expect(page.locator('#shop-exit')).toContainText('63 Fragments');
  await page.keyboard.press('Escape');
  await expect(page.locator('#shop-exit')).toHaveCount(0);
  await expect(stock).toBeVisible();
});

test('Fabricator keeps six item prices inside their cards at 140% text', async ({ page }, testInfo) => {
  await page.addInitScript(prefix => {
    localStorage.setItem(prefix + 'mvm_settings_v1', JSON.stringify({ textScale: 140 }));
    localStorage.setItem(prefix + 'mvm_hints_seen', JSON.stringify(['first_shop']));
  }, storagePrefix);
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId: 'tactician', hp: 82 });
  await page.evaluate(state => {
    Game.enemy = null;
    Game.techFragments = 145;
    Game._campaignCheckpoint = { type: 'shop', nodeId: Game.map.currentIdx };
    Game.generateShop({ stock: [
      { type: 'item', id: 'repair', cost: 15 },
      { type: 'item', id: 'minion_core', cost: 60 },
      { type: 'item', id: 'hp_up', cost: 30 },
      { type: 'upgrade', key: 'TAC_ATTACK', cost: 114, isDiscount: true },
      { type: 'upgrade', key: 'TAC_MANA', cost: 200 },
      { type: 'upgrade', key: 'METEOR', cost: 350 }
    ] });
    Game.changeState(state);
    Game.renderShop();
  }, STATE.SHOP);
  const grid = page.locator('#shop-grid');
  const cards = grid.locator('button.shop-item:visible');
  await expect(cards).toHaveCount(6);
  await expect(cards.first()).toContainText('82 → 100 / 100 HP');
  await cards.first().tap();
  await expect(page.locator('#shop-purchase')).toContainText('130 Fragments left');
  await page.locator('#shop-purchase .secondary').tap();
  for (const [width, height] of [[320, 588], [360, 640], [390, 730], [800, 1280], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    // After rotation the previous frame may still fit its own cards even
    // though its outer buttons are off the new display. Wait for the field.
    await page.waitForFunction(({width,height}) => {
      const f = document.getElementById('game-container').getBoundingClientRect();
      return Math.abs(f.width - Math.min(width, height*9/16)) < 1 && f.right <= width+1 && f.bottom <= height+1;
    }, {width,height});
    const rows = await cards.evaluateAll(elements => elements.map(card => {
      const price = card.querySelector('.shop-price').getBoundingClientRect();
      const bounds = card.getBoundingClientRect();
      return { height: card.clientHeight, content: card.scrollHeight,
        priceInset: bounds.bottom - price.bottom, overflow: card.scrollWidth - card.clientWidth };
    }));
    expect(rows.every(row => row.content <= row.height + 1 && row.priceInset >= 0 && row.overflow <= 1)).toBe(true);
    const controls = await page.locator('#screen-shop :is(.shop-footer,#shop-sections) button:visible, #btn-hack-shop, #btn-shop-modules').evaluateAll(buttons => buttons.map(button => {
      const bounds = button.getBoundingClientRect();
      const screen = button.closest('#screen-shop').getBoundingClientRect();
      return { width: bounds.width, height: bounds.height, overflow: button.scrollWidth - button.clientWidth,
        inside: bounds.left >= screen.left && bounds.right <= screen.right && bounds.top >= screen.top && bounds.bottom <= screen.bottom,
        reachable: button.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)) };
    }));
    expect(controls.every(c => c.width >= 44 && c.height >= 44 && c.inside && c.overflow <= 1 && c.reachable), JSON.stringify(controls)).toBe(true);
    await testInfo.attach(`workshop-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
    await testInfo.attach(`fabricator-six-prices-${width}`, { body: JSON.stringify(rows), contentType: 'application/json' });
  }
  await page.locator('#shop-sections [data-stock="upgrade"]').tap();
  await expect(cards).toHaveCount(3);
  await expect(cards.first()).toContainText('+3 base damage');
  await expect(cards.first()).toContainText('40% off');
  await testInfo.attach('workshop-discount', { body: await page.screenshot(), contentType: 'image/png' });
  await cards.first().tap();
  await expect(page.locator('#shop-purchase')).toContainText('Upgrades Tactical Strike');
  await expect(page.locator('#shop-purchase')).toHaveCSS('opacity', '1');
  await testInfo.attach('workshop-review', { body: await page.screenshot(), contentType: 'image/png' });
  await page.locator('#shop-purchase .secondary').tap();
  await page.locator('#shop-sections [data-stock="item"]').tap();
  await expect(cards).toHaveCount(3);
  await expect(cards.first()).toContainText('Nano-Repair');
  await page.locator('#shop-sections [data-stock="all"]').tap();
  await expect(cards).toHaveCount(6);
  await page.locator('#screen-shop [data-stock="trade"]').tap();
  await expect(page.locator('#shop-exchange-actions')).toBeVisible();
  await expect(page.locator('#btn-hack-shop')).toBeVisible();
  await page.locator('#screen-shop [data-stock="trade"]').tap();
  await expect(cards).toHaveCount(6);
  await expect(page.locator('#shop-frag-count')).toHaveText('145');
  await expect(page.locator('#btn-leave-shop')).toBeInViewport();
});

test('screen hints leave reward, Fabricator and Rest actions unobstructed', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 588 });
  await page.addInitScript(prefix => {
    localStorage.setItem(prefix + 'mvm_settings_v1', JSON.stringify({ textScale: 140 }));
    localStorage.setItem(prefix + 'mvm_hints_seen', JSON.stringify(['first_reward', 'first_shop', 'first_relic']));
  }, storagePrefix);
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId: 'tactician', hp: 100 });
  await page.evaluate(async ({ rewardState }) => {
    const { Hints } = await import('/src/services/hints.js');
    Game.map.nodes[0].connections.push('rest');
    Game.map.nodes.push({ id: 'rest', type: 'rest', restKind: 'shrine', status: 'locked',
      x: 50, y: 44, connections: [] });
    Game.changeState(rewardState);
    Hints.trigger('first_sparks');
  }, { rewardState: STATE.REWARD });
  // The combined screen defers unrelated notices until a safe destination.
  await expect(page.locator('#screen-reward .hint-toast.open')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mvm_hints_pending_v1')).includes('first_sparks'))).toBe(true);
  const first = page.locator('#reward-options .reward-card').first();
  await expect(first).toBeVisible();
  await expect.poll(() => first.evaluate(card => {
    const box = card.getBoundingClientRect();
    return card.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  })).toBe(true);
  await chooseCombatReward(page, first);
  const rewardHint = page.locator('.hint-toast.open');
  await expect(rewardHint.locator('.hint-toast-title')).toContainText('SPARKS');
  const separation = (screen, top, bottom) => screen.evaluate((node, [top, bottom]) => {
    return node.querySelector(bottom).getBoundingClientRect().top - node.querySelector(top).getBoundingClientRect().bottom;
  }, [top, bottom]);
  const dismiss = rewardHint.getByRole('button', { name: 'Dismiss hint' });
  await expect.poll(() => dismiss.evaluate(button => {
    const rect = button.getBoundingClientRect();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    return button.contains(document.elementFromPoint(x, y));
  })).toBe(true);
  await expect(page.locator('#screen-map')).toHaveCSS('opacity','1');
  await expect(rewardHint).toHaveCSS('opacity', '1');
  const closePosition = await dismiss.boundingBox();
  await page.touchscreen.tap(closePosition.x + closePosition.width / 2, closePosition.y + closePosition.height / 2);
  await expect(rewardHint).toBeHidden();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mvm_hints_seen')).includes('first_sparks'))).toBe(true);
  await page.evaluate(async ({ shopState }) => {
    const { Hints } = await import('/src/services/hints.js');
    const { Achievements } = await import('/src/services/achievements.js');
    Achievements.unlock('BIG_HIT_50');
    Game.sector = 3;
    Game.generateShop();
    Game.changeState(shopState);
    Hints.trigger('sector_rule_3');
  }, { shopState: STATE.SHOP });
  // A late award must not cover the challenge name or the price risk.
  await expect(page.locator('#achievement-toast')).toContainText('Heavy Strike');
  await expect(page.locator('#achievement-toast')).toHaveCSS('visibility', 'hidden');
  const shop = page.locator('#screen-shop');
  const shopHint = shop.locator('.hint-toast.open');
  await expect(shopHint.locator('.hint-toast-title')).toHaveText('HEAT TILES');
  await expect.poll(() => separation(shop, '.shop-header', '.hint-toast')).toBeGreaterThanOrEqual(0);
  await expect.poll(() => separation(shop, '.hint-toast', '#shop-grid .shop-item')).toBeGreaterThanOrEqual(4);
  await testInfo.attach('fabricator-hint-layout', { body: await page.screenshot(), contentType: 'image/png' });
  await page.evaluate(async ({ mapState }) => {
    const { TooltipMgr } = await import('/src/ui/tooltip.js');
    Game.changeState(mapState);
    TooltipMgr.show('REST. Select to enter', 180, 480);
  }, { mapState: STATE.MAP });
  await expect(page.locator('#tooltip')).toBeVisible();
  await page.evaluate(() => Game.visitNode(Game.map.nodes.find(node => node.id === 'rest')));
  await expect(page.locator('#screen-rest.active')).toBeVisible();
  await expect(page.locator('#game-container > .hint-toast')).toBeHidden();
  await expect(page.locator('#tooltip')).toBeHidden();
  await testInfo.attach('rest-no-overlap', { body: await page.screenshot(), contentType: 'image/png' });
});

test('boss warnings and the victory grade stay clear of pending hints', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId: 'arcanist', enemyName: 'THE PANOPTICON' });
  const toast = page.locator('.hint-toast.open');
  await page.evaluate(async () => {
    const { Hints } = await import('/src/services/hints.js');
    Game.tutorialHintsEnabled = true;
    Game.enemy.isBoss = true;
    // A random opening move could leave an intent warning up indefinitely.
    // Exercise both states, with the hint waiting for a free location.
    Game.enemy.nextIntents = [{ type: 'summon' }];
    Game._syncIntentPreview();
    Game._showBossIntro(Game.enemy);
    Hints.trigger('first_boss');
  });
  await expect(page.locator('#boss-intro.active')).toBeVisible();
  await expect(toast).toBeHidden();
  await expect(page.locator('#boss-intro')).toBeHidden();
  await expect(page.locator('#intent-preview .intent-note')).toContainText('Summon an ally');
  await expect(toast).toBeHidden();
  await page.evaluate(async () => {
    Game.enemy.nextIntents = [{ type: 'attack', val: 7, target: Game.player }];
    Game._syncIntentPreview();
    await Game.showPhaseBanner('PLAYER PHASE', '', { variant: 'player', routine: true });
  });
  await expect(page.locator('#intent-preview .intent-note')).toHaveCount(0);
  await expect(toast).toContainText('BOSS AHEAD');
  await expect(page.locator('#boss-intro')).toBeHidden();
  await page.evaluate(() => { Game._showDramaticBanner('RECOMPILE', 'Shield online', 'warning'); });
  await expect(page.locator('.dramatic-banner.active')).toBeVisible();
  await expect(toast).toBeHidden();
  await page.evaluate(async state => {
    const { Hints } = await import('/src/services/hints.js');
    localStorage.setItem('mvm_hints_pending_v1', JSON.stringify(['first_synergy', 'first_relic', 'first_heal']));
    Hints.init();
    Game.changeState(state);
  }, STATE.VICTORY);
  await expect(page.locator('#screen-victory.active')).toBeVisible();
  expect(await page.locator('.dramatic-banner, .dramatic-tint').count()).toBe(0);
  await expect(page.locator('.hint-toast')).toBeHidden();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mvm_hints_pending_v1')))).toEqual([]);
  await expect(page.locator('#restoration-lights')).toBeVisible();
  await tap(page, '#btn-victory-details');
  await expect(page.locator('#victory-grade-ring')).toHaveCSS('opacity', '1');
  await testInfo.attach('unobstructed-victory-360', { body: await page.screenshot(), contentType: 'image/png' });
  await tap(page, '#btn-close-results');
  await expect(page.locator('#restoration-lights')).toBeVisible();
});

test('closing a shared result returns focus to the actual defeat or victory share action', async ({ page }) => {
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId: 'tactician', hp: 100 });
  await page.evaluate(() => Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }));
  for (const [state, selector] of [[STATE.GAMEOVER, '#screen-gameover.active #btn-share-run'], [STATE.VICTORY, '#screen-victory.active #btn-share-victory']]) {
    await page.evaluate(state => Game.changeState(state), state);
    const share = page.locator(selector);
    const panel = page.locator('#run-share-dialog');
    await expect(share).toBeVisible();
    await share.focus();
    await expect(share).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(share).toBeFocused();
    await share.tap();
    await panel.getByRole('button', { name: 'Close' }).tap();
    await expect(panel).toBeHidden();
    await expect(share).toBeFocused();
  }
});

test('event stories appear above the choices without a dropdown @quick', async ({ page }, testInfo) => {
  await openGame(page, { returning: true });
  await configureEncounter(page);
  const screen = page.locator('#screen-event');
  const story = screen.locator('#event-desc');
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: width === 360 ? 740 : 844 });
    await page.evaluate(() => Game.startEvent('SKYGLASS RELIC'));
    await expect(screen).toHaveCSS('opacity', '1');
    await expect(story).toBeVisible();
    await expect(story).toHaveText('A mirrored obelisk reflects a younger you. Shattering it might grant a boon.');
    await expect(story).toHaveCSS('opacity', '1');
    await expect(screen.locator('details, summary')).toHaveCount(0);
    const buttons = screen.getByRole('button').filter({ hasText: /Shatter|Bow respectfully/ });
    await expect(buttons).toHaveCount(2);
    await expect(buttons.last()).toHaveCSS('opacity', '1');
    const bounds = await screen.evaluate(el => {
      const rect = node => node.getBoundingClientRect().toJSON();
      const hint = document.querySelector('#game-container > .hint-toast.open');
      return { hint: hint && rect(hint), title: rect(el.querySelector('#event-title')), story: rect(el.querySelector('#event-desc')),
        choices: [...el.querySelectorAll('.event-option-card')].map(node => {
          const r = rect(node);
          return { ...r, reachable: node.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2)) };
        }) };
    });
    if (bounds.hint) expect(bounds.hint.bottom).toBeLessThanOrEqual(bounds.title.top);
    expect(bounds.story.top - bounds.title.bottom).toBeGreaterThanOrEqual(4);
    expect(bounds.choices[0].top - bounds.story.bottom).toBeGreaterThanOrEqual(4);
    for (const choice of bounds.choices) {
      expect(choice.reachable).toBe(true);
      expect(choice.height).toBeGreaterThanOrEqual(44);
    }
    const name = 'skyglass-story-' + width;
    const path = testInfo.outputPath(name + '.png');
    await page.screenshot({ path });
    await testInfo.attach(name, { path, contentType: 'image/png' });
    await testInfo.attach(name + '-bounds', { body: JSON.stringify(bounds), contentType: 'application/json' });
  }
});

test('event prices, confirmation and saved ally capacity survive real taps and refresh @quick', async ({ page }) => {
  const snapshot = JSON.parse(await readFile(new URL('./returning-save.json', import.meta.url), 'utf8'));
  const { CAMPAIGN_SCHEMA_VERSION } = await import('../../src/services/save-sync.js');
  snapshot.v = CAMPAIGN_SCHEMA_VERSION;
  snapshot.sector = 2;
  snapshot.player.classId = 'summoner';
  snapshot.currentIdx = snapshot.map.currentIdx = 'fight';
  snapshot.map.nodes[1].type = 'event';
  snapshot.map.nodes[1].connections = ['grove'];
  snapshot.map.nodes.push({ id:'grove', type:'event', status:'locked', layer:2, x:50, y:45, connections:[] });
  snapshot.checkpoint = { kind:'instance', type:'event', nodeId:'fight', eventTitle:'DATA BROKER' };
  await page.addInitScript(({ snapshot, prefix }) => {
    if (sessionStorage.getItem('eventCheck')) return;
    sessionStorage.setItem('eventCheck', '1');
    localStorage.setItem(prefix + 'mvm_save_v1__A', JSON.stringify(snapshot));
    localStorage.setItem(prefix + 'mvm_analytics_consent', 'denied');
  }, { snapshot, prefix: storagePrefix });
  await page.goto('/');
  const screen = page.locator('#screen-event');
  const purchase = screen.getByRole('button', { name: /Buy a random module/ });
  await expect(purchase).toBeDisabled();
  await expect(purchase).toContainText('Need 38 more Fragments');
  await expect(screen.locator('#event-balances')).toContainText('12 Fragments');
  await purchase.dispatchEvent('click');
  await screen.getByRole('button', { name: /Decline/ }).tap();
  await expect(screen.locator('#event-result')).toContainText('-12 Fragments');
  await expect(screen.locator('#event-options')).toBeHidden();
  await page.reload();
  await expect(page.locator('#screen-map')).toBeVisible();
  expect(await page.evaluate(() => Game.techFragments)).toBe(0);
  await page.evaluate(() => {
    Game.visitNode(Game.map.nodes.find(n => n.id === 'grove'));
    Game.startEvent('GROVE SAPLING');
  });
  await screen.getByRole('button', { name: /Graft it/ }).tap();
  await expect(screen.locator('#event-result')).toContainText('room for one more minion');
  await page.reload();
  await expect(page.locator('#screen-map')).toBeVisible();
  expect(await page.evaluate(() => [Game.player.maxMinions, Game.player.groveSlot])).toEqual([5, true]);
});

for (const { width, height, hp, roll } of [
  { width: 320, height: 588, hp: 1, roll: null },
  { width: 360, height: 800, hp: 30, roll: 0.49 },
  { width: 390, height: 844, hp: 30, roll: 0.49 },
  { width: 390, height: 844, hp: 30, roll: 0.5 }
]) {
  const outcome = roll === null ? 'retreat' : roll < 0.5 ? 'ambush' : 'cache';
  test(`Broken Beacon shows both outcomes and preserves the ${outcome} at ${width}px`, async ({ page }, testInfo) => {
    const snapshot = JSON.parse(await readFile(new URL('./returning-save.json', import.meta.url), 'utf8'));
    const { CAMPAIGN_SCHEMA_VERSION } = await import('../../src/services/save-sync.js');
    snapshot.v = CAMPAIGN_SCHEMA_VERSION;
    snapshot.sector = 3;
    snapshot.currentIdx = snapshot.map.currentIdx = 'beacon';
    snapshot.map.nodes = [
      { id: 'start', type: 'start', status: 'completed', layer: 0, x: 50, y: 92, connections: ['beacon'] },
      { id: 'beacon', type: 'event', status: 'available', layer: 1, x: 50, y: 70, connections: ['next'] },
      { id: 'next', type: 'combat', status: 'locked', layer: 2, x: 50, y: 50, connections: [] }
    ];
    snapshot.checkpoint = { kind: 'instance', type: 'event', nodeId: 'beacon', eventTitle: 'BROKEN BEACON' };
    snapshot.player.hp = hp;
    await page.setViewportSize({ width, height });
    await page.addInitScript(({ snapshot, prefix, largeText }) => {
      if (sessionStorage.getItem('mvm_qa_beacon')) return;
      sessionStorage.setItem('mvm_qa_beacon', '1');
      localStorage.setItem(prefix + 'mvm_hints_pending_v1', '["first_event"]');
      localStorage.setItem(prefix + 'mvm_save_v1__A', JSON.stringify(snapshot));
      localStorage.setItem(prefix + 'mvm_analytics_consent', 'denied');
      if (largeText) localStorage.setItem(prefix + 'mvm_settings_v1', JSON.stringify({ textScale: 140 }));
    }, { snapshot, prefix: storagePrefix, largeText: width === 320 });
    await page.goto('/');
    const event = page.locator('#screen-event');
    const warning = event.locator('#event-desc');
    const story = 'The distress signal may be a trap. Choose the chance of an Elite fight or shut it down for 5 recoil damage.';
    const investigate = event.getByRole('button', { name: /Investigate the beacon.*50% chance of an Elite ambush.*50% chance of 100 Fragments/i });
    const retreat = event.getByRole('button', { name: /Disable the signal.*No fight.*5 recoil damage/i });
    await expect(warning).toBeVisible();
    await expect(warning).toHaveText(story);
    await expect(event.locator('details, summary')).toHaveCount(0);
    await expect(investigate).toHaveCSS('opacity', '1');
    await expect(retreat).toHaveCSS('opacity', '1');
    const bounds = await event.evaluate(screen => {
      function rect(selector) {
        const element = screen.querySelector(selector);
        const box = element.getBoundingClientRect();
        return { ...box.toJSON(), reachable: element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
          innerWidth: element.clientWidth, scrollWidth: element.scrollWidth };
      }
      return { warning: rect('#event-desc'), risk: rect('button.event-option-risk'),
        retreat: rect('button:not(.event-option-risk)'), screen: screen.getBoundingClientRect().toJSON() };
    });
    expect(bounds.risk.top - bounds.warning.bottom).toBeGreaterThanOrEqual(4);
    expect(bounds.retreat.top - bounds.risk.bottom).toBeGreaterThanOrEqual(4);
    for (const target of [bounds.risk, bounds.retreat]) {
      expect(target.height).toBeGreaterThanOrEqual(44);
      expect(target.reachable && target.bottom <= bounds.screen.bottom && target.innerWidth >= target.scrollWidth).toBe(true);
    }
    const path = testInfo.outputPath(`broken-beacon-${outcome}-${width}.png`);
    await page.screenshot({ path });
    await testInfo.attach(`broken-beacon-${width}`, { path, contentType: 'image/png' });
    await testInfo.attach(`broken-beacon-bounds-${width}`, { body: JSON.stringify(bounds), contentType: 'application/json' });

    await page.reload();
    await expect(warning).toBeVisible();
    await expect(warning).toHaveText(story);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mvm_hints_pending_v1') || '[]'))).toContain('first_event');
    if (roll === null) {
      await retreat.tap();
    } else {
      // Fix the event's single coin flip. Real combat and its restart still run.
      await investigate.evaluate((button, result) => {
        button.addEventListener('click', () => {
          const original = Math.random;
          Math.random = () => { Math.random = original; return result; };
        }, { capture: true, once: true });
      }, roll);
      await investigate.tap();
    }
    if (outcome === 'ambush') {
      const encounter = () => page.evaluate(() => ({ enemy: Game.enemy.name, elite: Game.enemy.isElite,
        hp: Game.player.currentHp, fragments: Game.techFragments, checkpoint: Game._campaignCheckpoint,
        nodes: Game.map.nodes.map(node => node.status) }));
      await expect.poll(() => page.evaluate(() => Game.currentState)).toBe(STATE.COMBAT);
      const before = await encounter();
      expect(before).toMatchObject({ elite: true, hp, fragments: 12,
        checkpoint: { kind: 'combat', type: 'elite', nodeId: 'beacon', eventTitle: 'BROKEN BEACON' }, nodes: ['completed', 'available', 'locked'] });
      expect(before.checkpoint.enemyName).toBe(before.enemy);
      await expect(page.locator('.class-briefing-overlay.active')).toHaveCount(0);
      const notice = page.locator('.dramatic-banner.warning-banner').filter({ hasText: 'ELITE AMBUSH' });
      await expect(notice).toContainText(`${before.enemy} · You act first.`);
      const opening = await page.evaluate(async () => {
        const { ParticleSys } = await import('/src/effects/particles.js');
        const { affixes, glitchMod } = Game.enemy;
        const names = affixes.map(name => name === glitchMod?.id ? glitchMod.name : name);
        const entries = ParticleSys._recentFloatingTexts.filter(item => /^(ELITE|⚠)/.test(item.text));
        const canvas = Game.canvas.getBoundingClientRect();
        const hpTop = Game.enemy.y - Game.enemy.radius - 46;
        const visibleTops = [...document.querySelectorAll('#intent-preview .intent-note, #intent-preview .intent-support')]
          .map(node => node.getBoundingClientRect()).filter(box => box.height > 0)
          .map(box => (box.top - canvas.top) * 1920 / canvas.height);
        return { names, labels: entries.map(item => item.text), y: entries[0]?.y, firstLabel: Math.min(hpTop, ...visibleTops) };
      });
      expect(opening.names.length).toBeGreaterThan(0);
      expect(opening.labels).toEqual([['ELITE', ...opening.names].join(' · ')]);
      expect(opening.y).toBeLessThanOrEqual(opening.firstLabel - 12);
      await expect(notice).not.toContainText(/inspect/i);
      await expect(page.locator('.hint-toast.open .hint-toast-title').filter({ hasText: /^EVENT$/ })).toHaveCount(0);
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mvm_hints_pending_v1') || '[]'))).not.toContain('first_event');
      const openingScreenshot = testInfo.outputPath(`elite-ambush-opening-${width}.png`);
      await page.screenshot({ path: openingScreenshot });
      await testInfo.attach(`elite-ambush-opening-${width}`, { path: openingScreenshot, contentType: 'image/png' });
      await page.reload();
      await expect.poll(() => page.evaluate(() => window.Game?.currentState)).toBe(STATE.COMBAT);
      expect(await encounter()).toEqual(before);
      await expect(notice).toContainText(`${before.enemy} · You act first.`);
    } else {
      const settled = () => page.evaluate(() => ({ hp: Game.player.currentHp, fragments: Game.techFragments,
        checkpoint: Game._campaignCheckpoint, nodes: Game.map.nodes.map(node => node.status) }));
      const expected = { hp, fragments: roll === null ? 12 : 112, checkpoint: null, nodes: ['completed', 'completed', 'available'] };
      await expect(event).toBeHidden();
      expect(await settled()).toEqual(expected);
      await page.reload();
      await expect.poll(() => page.evaluate(() => window.Game?.currentState)).toBe(STATE.MAP);
      expect(await settled()).toEqual(expected);
    }
  });
}

test('reset from a live run returns to a clean first launch', async ({ page }) => {
  await page.addInitScript(prefix => {
    if (localStorage.getItem('qa_reset_seeded')) return;
    localStorage.setItem('qa_reset_seeded', '1');
    localStorage.setItem(prefix + 'mvm_onboarding_done', '1');
    localStorage.setItem(prefix + 'mvm_first_run_done', '1');
    localStorage.setItem(prefix + 'mvm_analytics_consent', 'granted');
  }, storagePrefix);
  await openGame(page);
  await configureEncounter(page, { classId: 'tactician', hp: 28 });
  await page.evaluate(() => {
    Game.saveGame();
    localStorage.setItem('mvm_sparks', '9');
    localStorage.setItem('mvm_save_v1__B', 'old checkpoint');
    localStorage.setItem('mvm_first_launch_v1', JSON.stringify({ v: 1, roomIndex: 0, roomId: 'first-attack' }));
    sessionStorage.setItem('mvm_test_temporary', 'old session');
  });
  await tap(page, '#btn-settings');
  await tap(page, '#btn-all-settings');
  await tap(page, '#settings-tab-more');
  await tap(page, '#btn-reset-progress');
  await tap(page, '#btn-reset-confirm');
  await page.waitForFunction(() => window.Game?.canvas && document.getElementById('btn-intro-continue')?.textContent === 'Play');
  expect(await page.evaluate(() => ({
    save: Game._readSaveRaw(), legacy: localStorage.getItem('mvm_save_v1__B'),
    lesson: localStorage.getItem('mvm_first_launch_v1'), wallet: localStorage.getItem('mvm_sparks'),
    temporary: sessionStorage.getItem('mvm_test_temporary')
  }))).toEqual({ save: null, legacy: null, lesson: null, wallet: null, temporary: null });
  await tap(page, '#btn-intro-continue');
  await expect(page.locator('#first-launch-coach')).toContainText('ATTACK');
});

for (const ranked of [false, true]) {
  const title = 'a pending reward cold-resumes with the same offer and can only be collected once';
  test(title + (ranked ? ' on a ranked run' : ''), async ({ page }) => {
    await openGame(page, { returning: true });
    await configureEncounter(page, { classId: 'tactician', ranked });
    const before = await page.evaluate(() => {
      Game._rewardContext = { encounterType: 'combat', killName: 'Browser checkpoint' };
      Game.generateRewards({ prepareOnly: true });
      if (!Game.saveGame() || !Game.hasCampaignSave()) throw new Error('Reward fixture did not produce a valid campaign checkpoint');
      Game.showCombatWin();
      return structuredClone(Game.pendingReward);
    });
    await expect(page.locator('.victory-continue')).toBeEnabled();
    await expect(page.locator('#reward-options')).toHaveAttribute('inert', '');
    await page.reload();
    await page.waitForFunction(() => window.Game?.canvas);
    await expect(page.locator('#screen-reward')).toBeVisible();
    await expect(page.locator('#screen-reward.ranked-win')).toHaveCount(ranked ? 1 : 0);
    await expect(page.locator('.victory-reveal')).toHaveCount(0);
    expect(await page.evaluate(() => Game.pendingReward)).toEqual(before);
    await chooseCombatReward(page);
    await expect(page.locator('#screen-map')).toBeVisible();
    const settled = () => page.evaluate(() => ({ receipt: Game.pendingReward,
      relics: Game.player.relics.map(r => r.id), hp: Game.player.currentHp }));
    const after = await settled();
    expect(after.receipt).toBeNull();
    await page.reload();
    await page.waitForFunction(() => window.Game?.canvas);
    await expect(page.locator('#screen-map')).toBeVisible();
    expect(await settled()).toEqual(after);
  });
}

test('a reduced motion finale stays on the crest after a browser interruption until tapped', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openGame(page, { returning: true });
  await configureEncounter(page, { ranked: true });
  await page.evaluate(() => {
    // Reuse a previously opened pause panel, as on a phone returning from another app.
    Game._showPauseOverlay();
    Game._hidePauseOverlay();
    Game._presentFinalWin({ name: 'TESSERACT PRIME' }, 5).then(() => { window.finishedVictory = true; });
  });
  const proceed = page.locator('#game-container > .victory-reveal .victory-continue');
  await expect(proceed).toBeEnabled();
  await page.evaluate(() => {
    Game._suspendScene();
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('#pause-overlay.active')).toHaveCount(0);
  await expect(proceed).toHaveAccessibleName('Continue');
  await proceed.tap();
  await expect(proceed).toHaveCount(0);
  expect(await page.evaluate(() => window.finishedVictory)).toBe(true);
});

test('a lethal native class-widget attack settles HP before its full visual and victory', async ({ page }) => {
  await openGame(page, { returning: true });
  await configureEncounter(page, { classId: 'arcanist', enemyHp: 5 });
  const fire = page.locator('#class-ability-widget .ca-glyph[data-idx="0"]');
  await expect(fire).toBeEnabled();
  await fire.tap();
  await expect.poll(() => page.evaluate(() => Game.enemy.currentHp)).toBe(0);
  expect(await page.evaluate(() => ({ state: Game.currentState,
    lightning: Game.effects.some(e => e.type === 'lightning') }))).toEqual({ state: STATE.COMBAT, lightning: true });
  await expect.poll(() => page.evaluate(() => Game.currentState)).toBe(STATE.REWARD);
  expect(await page.evaluate(() => Game.effects.some(e => e.type === 'lightning'))).toBe(false);
  const proceed = page.getByRole('button', { name: 'View rewards' });
  await expect(proceed).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(proceed).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect(proceed).toHaveCount(0);
  await expect(page.locator('#reward-title')).toBeFocused();
  expect(await page.evaluate(() => Game.pendingReward.status)).toBe('offered');
});

test('all class widgets accept one native touch action even without a compatibility click', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 360, height: 800 });
  await openGame(page, { returning: true });
  await page.evaluate(async () => {
    const { ClassAbility } = await import('/src/ui/class-ability.js');
    const activate = ClassAbility._activate;
    window.__widgetActions = [];
    window.__suppressWidgetClicks = true;
    ClassAbility._activate = function (action, button) {
      window.__widgetActions.push(action);
      return activate.call(this, action, button);
    };
    document.addEventListener('click', event => {
      if (window.__suppressWidgetClicks && event.target.closest('#class-ability-widget button')) {
        event.stopImmediatePropagation();
      }
    }, true);
  });

  const widget = page.locator('#class-ability-widget');
  const ability = action => widget.locator(`[data-action="${action}"]`);
  const actions = () => page.evaluate(() => window.__widgetActions);
  const setup = async (classId, event, payload, options = {}) => {
    await configureEncounter(page, { classId, ...options });
    await page.evaluate(async ({ event, payload }) => {
      window.__widgetActions.length = 0;
      if (event) {
        const { ClassAbility } = await import('/src/ui/class-ability.js');
        ClassAbility.onEvent(event, payload);
      }
    }, { event, payload });
  };

  await setup('tactician');
  await page.evaluate(async () => {
    const { ClassAbility } = await import('/src/ui/class-ability.js');
    for (let i = 0; i < 3; i++) ClassAbility.onEvent('dice_used', { type: 'TAC_DEFEND' });
  });
  await ability('tact-shield').tap();
  expect(await actions()).toEqual(['tact-shield']);
  expect(await page.evaluate(() => Game.player.shield)).toBe(8);
  await expect(ability('tact-shield')).toBeDisabled();

  await setup('arcanist');
  const ice = page.locator('#class-ability-widget .ca-glyph[data-idx="1"]');
  await expect(ice).toBeEnabled();
  await ice.tap();
  expect(await actions()).toEqual(['arc-tap']);
  await expect(widget.locator('.ca-used-label')).toHaveText('USED');

  await setup('sentinel', 'shield_gained', { amount: 18 });
  await ability('wall-ready').tap();
  expect(await actions()).toEqual(['wall-ready']);
  expect(await page.evaluate(async () => (await import('/src/ui/class-ability.js')).ClassAbility.consumeAttackBlock())).toBe(true);

  await setup('summoner', 'minion_summoned', {}, { minions: [] });
  await ability('plot-0').tap();
  expect(await actions()).toEqual(['plot-0']);
  await expect.poll(() => page.evaluate(() => Game.player.minions.length)).toBe(1);

  await setup('bloodstalker', 'damage_taken', { amount: 10 });
  await ability('tribute-minor').tap();
  expect(await actions()).toEqual(['tribute-minor']);
  expect(await page.evaluate(() => Game.player.currentHp)).toBe(95);

  await setup('annihilator', 'heat_add', { amount: 80 }, { hp: 3 });
  const vent = ability('heat-vent');
  await page.evaluate(() => { window.__suppressWidgetClicks = false; });
  await vent.tap();
  // Deliver the matching compatibility click explicitly as well. Chrome may
  // omit its own after earlier touch gestures, which is the original bug.
  await vent.evaluate(button => {
    const { x, y, width, height } = button.getBoundingClientRect();
    button.dispatchEvent(new PointerEvent('click', { bubbles: true, cancelable: true,
      pointerType: 'touch', clientX: x + width / 2, clientY: y + height / 2 }));
  });
  expect(await actions()).toEqual(['heat-vent']);
  expect(await page.evaluate(() => Game.player.currentHp)).toBe(3);
  // A keyboard confirmation still works inside the touch click dedupe window.
  await vent.focus();
  await vent.press('Enter');
  expect(await actions()).toEqual(['heat-vent', 'heat-vent']);
  await expect.poll(() => page.evaluate(() => Game.player.currentHp)).toBe(0);
});

test.describe('iPhone browser framing', () => {
  test.use({ deviceScaleFactor: 2 });
  test('@quick proportional combat controls stay sharp after tablet rotation', async ({ page }, info) => {
    await page.setViewportSize({ width: 432, height: 768 });
    await openGame(page, { returning: true });
    await configureEncounter(page, { classId: 'arcanist', dice: Array(6).fill('ARC_ATTACK') });
    const ice = '.ca-glyph[data-idx="1"]', first = '#dice-container .die[data-die-id="0"]';
    await page.waitForFunction(() => !document.querySelector('.die-entering')
      && getComputedStyle(document.querySelector('#dice-container .die')).transform === 'none');
    const sizes = [];
    for (const [width, height] of [[432,768], [360,800], [1280,800], [800,1280]]) {
      await page.setViewportSize({ width, height });
      const expected = Math.min(width, height * 9 / 16);
      await page.waitForFunction(w => {
        const { canvas } = Game, rect = canvas.getBoundingClientRect();
        return Math.abs(document.getElementById('game-container').getBoundingClientRect().width - w) < 3
          && Math.abs(canvas.width - Math.ceil(rect.width * 2)) <= 2
          && Math.abs(canvas.height - Math.ceil(rect.height * 2)) <= 2;
      }, expected);
      const result = await page.evaluate(selectors => {
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        const box = rect('#game-container');
        const controls = selectors.map(selector => {
          const { x, y, width, height } = rect(selector);
          return { selector, width, height, left: x - box.x, top: y - box.y };
        });
        return { frame: box.toJSON(), controls, pixels: [Game.canvas.width, Game.canvas.height] };
      }, [first, '#btn-end-turn', ice]);
      sizes.push(result);
      const { frame, controls } = result;
      expect(Math.abs(frame.height - expected * 16 / 9)).toBeLessThan(3);
      expect(Math.abs(frame.x + frame.width / 2 - width / 2)).toBeLessThan(3);
      expect(Math.abs(frame.y + frame.height / 2 - height / 2)).toBeLessThan(3);
      for (const [i, control] of controls.entries()) {
        expect(Math.min(control.width, control.height), control.selector).toBeGreaterThanOrEqual(43.99);
        if (width < 432) continue;
        const scale = frame.width / sizes[0].frame.width;
        for (const field of ['width', 'height', 'left', 'top']) {
          expect(Math.abs(control[field] / scale - sizes[0].controls[i][field]), control.selector + ' ' + field).toBeLessThan(3);
        }
      }
    }
    await info.attach('phone-tablet-controls', { body: JSON.stringify(sizes), contentType: 'application/json' });
    const die = page.locator(first), box = await die.boundingBox();
    const touch = { pointerId: 19, isPrimary: true, pointerType: 'touch', buttons: 1,
      clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
    await die.dispatchEvent('pointerdown', touch);
    await die.dispatchEvent('pointermove', { ...touch, clientX: 400, clientY: 640 });
    await expect.poll(() => page.evaluate(() => {
      const r = Game.dragState.ghostElement?.getBoundingClientRect();
      return r ? Math.hypot(r.x + r.width / 2 - 400, r.y + r.height / 2 - 640) : Infinity;
    })).toBeLessThan(3);
    await die.dispatchEvent('pointercancel', { ...touch, buttons: 0 });
    await expect(page.locator('body > .die')).toHaveCount(0);
    expect(await page.evaluate(() => Game.dragState.active || Game.dicePool[0].used)).toBe(false);
    await page.locator(ice).tap();
    await expect.poll(() => page.evaluate(() => Game.player.shield)).toBeGreaterThan(0);
  });
});

async function archiveCapture(page, info, name, selector) {
  const bounds = await page.locator(selector).evaluateAll(nodes => nodes.map(el => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { id: el.id || el.innerText, x, y, width, height,
      reachable: el.contains(document.elementFromPoint(x + width / 2, y + height / 2)) };
  }));
  const path = info.outputPath(name + '.png');
  await page.screenshot({ path });
  await info.attach(name, { path, contentType: 'image/png' });
  await info.attach(name + '-bounds', { body: JSON.stringify(bounds), contentType: 'application/json' });
  expect(bounds.length).toBeGreaterThan(0);
  for (const b of bounds) {
    expect(b.reachable, b.id).toBe(true);
    expect(b.height, b.id).toBeGreaterThanOrEqual(43.99);
    expect(b.width, b.id).toBeGreaterThanOrEqual(43.99);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize().width + 0.1);
    for (const other of bounds) {
      if (b === other) continue;
      const gap = Math.max(b.x - other.x - other.width, other.x - b.x - b.width,
        b.y - other.y - other.height, other.y - b.y - b.height);
      expect(gap, b.id + ' and ' + other.id).toBeGreaterThanOrEqual(-0.1);
    }
  }
}

async function openOperatorLocker(page) {
  const snapshot = JSON.parse(await readFile(new URL('./returning-save.json', import.meta.url), 'utf8'));
  const { CAMPAIGN_SCHEMA_VERSION } = await import('../../src/services/save-sync.js');
  snapshot.v = CAMPAIGN_SCHEMA_VERSION;
  snapshot.sector = 2;
  snapshot.player.classId = 'tactician';
  snapshot.player.operatorStory = 'rescued';
  snapshot.currentIdx = snapshot.map.currentIdx = 'fight';
  snapshot.map.nodes[1].type = 'event';
  snapshot.checkpoint = { kind:'instance', type:'event', nodeId:'fight', eventTitle:'RETURN SIGNAL' };
  await page.addInitScript(({ snapshot, prefix }) => {
    if (sessionStorage.getItem('signalTest')) return;
    sessionStorage.setItem('signalTest', '1');
    localStorage.setItem(prefix + 'mvm_save_v1__A', JSON.stringify(snapshot));
    localStorage.setItem(prefix + 'mvm_analytics_consent', 'denied');
  }, { snapshot, prefix: storagePrefix });
  await page.goto('/');
  await expect(page.locator('#screen-event')).toHaveCSS('opacity', '1');
}

test('a rescued operator pays once across a browser exit between file and map saves', async ({ page }) => {
  await openOperatorLocker(page);
  expect(await page.evaluate(() => Game._awardIntelFiles(1, 'event_operator_cache'))).toBe(1);
  await page.reload();
  const choices = page.locator('#event-options button');
  await expect(choices).toHaveCount(1);
  await expect(choices).toContainText('Continue');
  await choices.tap();
  await expect(page.locator('#event-result')).toContainText('already collected');
  await page.reload();
  await expect(page.locator('#screen-map')).toBeVisible();
  expect(await page.evaluate(() => [Game.player.operatorStory, Game.encryptedFiles])).toEqual(['done', 1]);
});

test('a rescued operator pays a single file and the story survives a failed breach and refresh', async ({ page }, info) => {
  await openOperatorLocker(page);
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: width === 360 ? 740 : 844 });
    await expect(page.locator('#screen-event')).toHaveCSS('opacity', '1');
    await expect(page.locator('.event-origin')).toBeVisible();
    await expect(page.locator('#event-options button').last()).toHaveCSS('opacity', '1');
    await archiveCapture(page, info, 'return-signal-' + width, '#event-options button:enabled');
  }
  await expect(page.getByRole('button', { name: /Take the repair kit/ })).toBeDisabled();
  await page.getByRole('button', { name: /Copy an encrypted file/ }).tap();
  await expect(page.locator('#event-result')).toContainText('+1 encrypted file');
  await page.reload();
  await expect(page.locator('#screen-map')).toBeVisible();
  expect(await page.evaluate(() => [Game.player.operatorStory, Game.encryptedFiles])).toEqual(['done', 1]);
  await page.evaluate(menu => Game.changeState(menu), STATE.MENU);
  await tap(page, '#btn-intel');
  await tap(page, '#btn-decrypt');
  await expect(page.locator('#intel-modal')).toBeVisible();
  await tap(page, '#btn-file-breach');
  await tap(page, '#btn-cipher-start');
  for (let i = 0; i < 2; i++) {
    await page.waitForFunction(() => Game.hex?.acceptingInput, null, { timeout: 7500 });
    const target = await page.evaluate(() => (Game.hex.sequence[0] + 1) % Game.hex.nodes.length);
    await tap(page, '#hex-' + target);
  }
  await expect(page.locator('#hex-result-title')).toHaveText('TRY AGAIN');
  await page.reload();
  await expect(page.locator('#screen-map')).toBeVisible();
  expect(await page.evaluate(() => [Game.encryptedFiles, Game.unlockedLore, Game._canBreachFile(1)])).toEqual([0,[0],true]);
});

test('Restoration opens Intel, pays one optional bonus and keeps Endless after a reload', async ({ page }, info) => {
  test.setTimeout(65000);
  const snapshot = JSON.parse(await readFile(new URL('./returning-save.json', import.meta.url), 'utf8'));
  const { CAMPAIGN_SCHEMA_VERSION } = await import('../../src/services/save-sync.js');
  snapshot.v = CAMPAIGN_SCHEMA_VERSION;
  snapshot.sector = 5;
  snapshot.finale = { v:1, stage:'ending', killName:'TESSERACT PRIME', endless:true, fragments:400,
    files:3, earnedSparks:25, xp:200, promoted:1 };
  delete snapshot.checkpoint;
  await page.addInitScript(({ snapshot, prefix }) => {
    if (sessionStorage.getItem('finaleTest')) return;
    sessionStorage.setItem('finaleTest', '1');
    localStorage.setItem(prefix + 'mvm_save_v1__A', JSON.stringify(snapshot));
    localStorage.setItem(prefix + 'mvm_encrypted', '3');
    localStorage.setItem(prefix + 'mvm_analytics_consent', 'denied');
  }, { snapshot, prefix:storagePrefix });
  await page.goto('/');
  await expect(page.locator('#ending-title')).toHaveText('THE LAST SIGNAL');
  await tap(page, '#btn-finish-ending');
  await expect(page.locator('#screen-victory')).toHaveCSS('opacity', '1');
  await expect(page.locator('#restoration-lights button')).toHaveCount(5);
  for (const width of [360,390]) {
    await page.setViewportSize({ width, height: width === 360 ? 740 : 844 });
    await archiveCapture(page, info, 'restoration-' + width, '#restoration button:not(.hidden)');
    await tap(page, '#btn-victory-files');
    await expect(page.locator('#screen-intel')).toHaveCSS('opacity', '1');
    await archiveCapture(page, info, 'files-' + width, '#btn-decrypt,#btn-back-intel,#btn-intel-achievements');
    await tap(page, '#btn-back-intel');
    await expect(page.locator('#screen-victory')).toHaveCSS('opacity', '1');
  }
  await tap(page, '#btn-victory-files');
  await tap(page, '#btn-decrypt');
  await expect(page.locator('#intel-modal')).toBeVisible();
  const before = await page.evaluate(() => Game.sparks);
  for (const width of [360,390]) {
    await page.setViewportSize({ width, height: width === 360 ? 740 : 844 });
    await expect(page.locator('#intel-modal-body > p').last()).toHaveCSS('opacity', '1');
    await archiveCapture(page, info, 'story-' + width, '.intel-modal-close,#btn-file-breach');
  }
  await tap(page, '#btn-file-breach');
  await tap(page, '#btn-cipher-start');
  for (let round = 1; round <= 3; round++) {
    // Five lights at 800 ms each follow a 1 s transition and a 500 ms lead-in.
    await page.waitForFunction(n => Game.hex?.acceptingInput && Game.hex.round === n, round, { timeout: 8500 });
    if (round === 1) await archiveCapture(page, info, 'breach-390', '#hex-grid button,#btn-hex-exit');
    const sequence = await page.evaluate(() => Game.hex.sequence);
    expect(sequence.length).toBe(2 + round);
    for (const id of sequence) await tap(page, '#hex-' + id);
  }
  await expect(page.locator('#hex-result-rewards')).toContainText('+8 Sparks');
  await tap(page, '#btn-hex-result-continue');
  await expect(page.locator('#btn-file-breach')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#intel-modal')).toBeHidden();
  await expect(page.locator('#screen-intel')).toBeVisible();
  await tap(page, '#btn-back-intel');
  await expect(page.locator('#btn-victory-endless')).toBeVisible();
  await page.reload();
  await expect(page.locator('#btn-victory-endless')).toBeVisible();
  expect(await page.evaluate(() => [Game.encryptedFiles, Game.unlockedLore, Game.sparks, Game._canBreachFile(1)]))
    .toEqual([2,[0],before+8,false]);
});
