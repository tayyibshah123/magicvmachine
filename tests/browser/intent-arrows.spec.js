import { test, expect } from './fixtures.js';
import { openGame, configureEncounter } from './game-driver.js';

test('four Archive warnings fit two readable lines above the boss', async ({ page }) => {
  await openGame(page, { returning: true });
  await configureEncounter(page, {minions:[{hp:20}]});
  await page.evaluate(() => {
    Object.assign(Game.enemy, {name:'THE ARCHIVIST', isBoss:true, radius:137, nextIntents:[
      {type:'reality_overwrite'}, {type:'analyse'}, {type:'frost_aoe', val:12},
      {type:'attack', val:8, random:true}
    ]});
    Game._syncIntentPreview();
  });
  const host = page.locator('#intent-preview');
  await expect(host).toHaveAttribute('aria-label', /Attacks heal. Healing hurts.*First die cancelled.*half damage.*random target/);
  for (const width of [320,360,390]) {
    await page.setViewportSize({width, height: Math.ceil(width * 1.9)});
    await page.waitForTimeout(200);
    const boxes = await host.locator('.intent-note').evaluateAll(items => items.map(item => {
      const rect = item.querySelector('rect').getBoundingClientRect();
      const text = item.querySelector('text');
      const area = text.getBoundingClientRect();
      const field = Game.canvas.getBoundingClientRect();
      return { y: Math.round(rect.y), font: text.getScreenCTM().d * Number(text.getAttribute('font-size')),
        inside: area.right < rect.right && area.left > rect.left && rect.left >= field.left &&
          rect.right <= field.right && rect.bottom < field.top + (Game.enemy.y - Game.enemy.radius - 50) * field.height / 1920 };
    }));
    expect(boxes).toHaveLength(4);
    expect(new Set(boxes.map(item => item.y)).size).toBe(2);
    for (const box of boxes) {
      expect(box.inside).toBe(true);
      expect(box.font).toBeGreaterThan(10);
    }
  }
  await page.evaluate(() => { Game.showPhaseBanner('THE ARCHIVIST', 'PHASE 2', {variant:'boss', duration:800}); });
  await expect(host.locator('svg')).toHaveCSS('opacity', '0');
  await expect(host).toHaveAttribute('aria-label', /Attacks heal/);
  await expect(host.locator('svg')).toHaveCSS('opacity', '1');
});

test('incoming arrows follow the threatened ally, area attacks and hidden values @quick', async ({ page }, testInfo) => {
  await page.setViewportSize({width: 360, height: 740});
  await openGame(page, {returning: true});
  await configureEncounter(page, {classId: 'summoner', minions: Array.from({length: 5}, () => ({hp: 37})),
    dice: ['SUM_ATTACK', 'SUM_DEFEND', 'SUM_MINION', 'SUM_MANA', 'SIGNATURE']});
  const host = page.locator('#intent-preview');
  const marks = host.locator('.intent-hit');
  await page.evaluate(() => {
    Game.player.maxMinions = 5;
    Game.updateMinionPositions();
    Game.enemy.nextIntents = [{type:'attack', val:9, target: Game.player.minions[1]}];
    Game._syncIntentPreview();
  });
  await expect(marks).toHaveCount(1);
  await expect(marks).toHaveAttribute('data-target','ally-1');
  await expect(marks).toHaveText('9');
  await page.evaluate(() => { Game.enemy.nextIntents[0].target = Game.player; });
  await expect(marks).toHaveAttribute('data-target','player');
  await expect(marks).toHaveText('5');
  await page.evaluate(() => {
    Game.enemy.nextIntents = [{type:'frost_aoe', val:12}];
    Game._syncIntentPreview();
  });
  await expect(marks).toHaveText(['7','4','4','4','4','4']);
  await expect(host.locator('.intent-note')).toContainText('half damage');
  for (const width of [320,360,390,428]) {
    await page.setViewportSize({width,height: Math.ceil(width * 1.9)});
    await page.waitForTimeout(190);
    const metrics = await host.evaluate(root => {
      const frame = Game.canvas.getBoundingClientRect();
      const boxes = [...root.querySelectorAll('.intent-hit')].map(el => el.getBoundingClientRect());
      const controls = [...document.querySelectorAll('#btn-end-turn,#btn-reroll,#dice-container .die')]
        .map(el => el.getBoundingClientRect());
      const life = [Game.player, ...Game.player.minions].map(target => {
        const half = target === Game.player ? 115 : 48;
        const y = target.y - target.radius - 46;
        return {left:frame.x+(target.x-half)*frame.width/1080, right:frame.x+(target.x+half)*frame.width/1080,
          top:frame.y+(y-8)*frame.height/1920,bottom:frame.y+(y+28)*frame.height/1920};
      });
      const gap = (a,b) => Math.max(b.left-a.right,a.left-b.right,b.top-a.bottom,a.top-b.bottom);
      return boxes.map((box,i) => ({box:box.toJSON(), margin:Math.min(box.left-frame.left,frame.right-box.right),
        clear:Math.min(...[...controls,...life,...boxes.slice(i+1)].map(b => gap(box,b))),
        passthrough:document.elementFromPoint(box.x+box.width/2,box.y+box.height/2) === Game.canvas}));
    });
    for (const entry of metrics) {
      expect(entry.margin, JSON.stringify(entry)).toBeGreaterThan(0);
      expect(entry.clear, JSON.stringify({width,entry})).toBeGreaterThan(0);
      expect(entry.passthrough).toBe(true);
    }
    if (width === 360 || width === 390) {
      const name = 'incoming-arrows-' + width;
      const path = testInfo.outputPath(name + '.png');
      await page.screenshot({path});
      await testInfo.attach(name,{path,contentType:'image/png'});
      await testInfo.attach(name+'-bounds',{body:JSON.stringify(metrics),contentType:'application/json'});
    }
  }
  await page.evaluate(() => {
    Game._customHideIntentNumbers = true;
    document.body.classList.add('reduced-motion');
  });
  await expect(marks).toHaveText(Array(6).fill('?'));
  await expect(host.locator('.intent-tip').first()).toHaveCSS('animation-name','none');
  await expect(host).not.toHaveAttribute('aria-label',/\b7\b/);
  await page.evaluate(() => { Game._customHideIntentNumbers = false; Game.enemy.nextIntents = [{type:'summon_void',count:2}]; });
  await expect(host.locator('.intent-note')).toHaveText('Summon 2 Voidlings');
  await expect(marks).toHaveCount(0);
  await page.evaluate(() => { Game.enemy.nextIntents = [{type:'multi_attack',val:12,hits:3,target:Game.player}]; });
  await expect(marks).toHaveText('7 × 3');
  await page.evaluate(() => { Game._endTurnRunning = true; });
  await expect(host).toBeHidden();
});
