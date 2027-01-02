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
    await page.waitForFunction(w => {
      const field = Game.canvas.getBoundingClientRect();
      return field.width > w - 4 && field.width <= w && document.querySelector('#intent-preview .intent-note rect')?.getBoundingClientRect().width > 0;
    }, width);
    // A nonzero width can precede the first painted frame on a resize.
    // Wait for the normal HUD fade, then measure all four warnings
    // against the live field on the same frame.
    await expect(host.locator('svg')).toHaveCSS('opacity','1');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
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
    expect(new Set(boxes.map(item => item.y)).size, JSON.stringify({ width, boxes })).toBe(2);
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

test('a boss sweep keeps only separate direct attacks above the rear allies', async ({ page }) => {
  await page.setViewportSize({width:320,height:568});
  await openGame(page,{returning:true});
  await configureEncounter(page,{classId:'summoner',minions:Array.from({length:5},()=>({hp:20}))});
  await page.evaluate(() => {
    Object.assign(Game.enemy,{name:'HIVE PROTOCOL',isBoss:true,radius:137,
      nextIntents:[{type:'aoe_sweep', val:12}]});
    Game.updateMinionPositions();
    Game._syncIntentPreview();
  });
  const markers = page.locator('#intent-preview .intent-hit');
  await expect(markers).toHaveCount(1);
  await expect(markers).toHaveText('All take 7');
  await expect(markers).toHaveAttribute('data-target','team');
  await expect(page.locator('#intent-preview .intent-tip')).toHaveCount(0);
  await page.evaluate(() => {
    Game.assistDisabled = false;
    localStorage.setItem('mvm_difficulty', 'initiate');
    Game._captureRunRules();
    Game.player.shield = 30;
    Game._syncIntentPreview();
  });
  await expect(markers).toHaveText('You 5 · Allies 7 each');
  await expect(page.locator('#intent-preview')).toHaveAttribute('aria-label', /You take 5 damage. Each ally takes 7 damage/);
  await page.evaluate(() => {
    Game.assistDisabled = true;
    Game.player.shield = 0;
    Game.enemy.nextIntents.push({type:'multi_attack', val:12, hits:2, target:Game.player},
      ...Game.player.minions.slice(2,4).map(target => ({type:'attack', val:7, target})));
    Game._syncIntentPreview();
  });
  await expect(markers).toHaveCount(4);
  await expect(page.locator('#intent-preview .intent-tip')).toHaveCount(3);
  for (const [id,text] of [['player','7 × 2'], ['ally-2','7'], ['ally-3','7'], ['team','All take 7']]) {
    await expect(page.locator('#intent-preview [data-target="'+id+'"]')).toHaveText(text);
  }
  const clear = await markers.evaluateAll(nodes => {
    const buttons = ['#btn-reroll','#reroll-badge','#btn-end-turn']
      .map(id=>document.querySelector(id).getBoundingClientRect());
    return nodes.every(node => {
      const r = node.querySelector('rect').getBoundingClientRect();
      const others = nodes.filter(other => other !== node).map(other => other.querySelector('rect').getBoundingClientRect());
      return [...buttons,...others].every(b => r.bottom < b.top || r.top > b.bottom || r.right < b.left || r.left > b.right);
    });
  });
  expect(clear).toBe(true);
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
  await expect(marks).toHaveCount(1);
  await expect(marks).toHaveAttribute('data-target','team');
  await expect(marks).toHaveText('You 7 · Allies 4 each');
  await expect(host).toHaveAttribute('aria-label', /You take 7 damage. Each ally takes 4 damage/);
  await expect(host.locator('.intent-tip,.intent-route')).toHaveCount(0);
  await expect(host.locator('.intent-note')).toContainText('half damage');
  for (const width of [320,360,390,428]) {
    await page.setViewportSize({width,height: Math.ceil(width * 1.9)});
    await page.waitForTimeout(190);
    const metrics = await host.evaluate(root => {
      const frame = Game.canvas.getBoundingClientRect();
      const badges = [...root.querySelectorAll('.intent-hit')];
      const boxes = badges.map(el => el.getBoundingClientRect());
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
        textGap:badges[i].querySelector('text').getBoundingClientRect().left - badges[i].querySelector('path').getBoundingClientRect().right,
        clear:Math.min(...[...controls,...life,...boxes.slice(i+1)].map(b => gap(box,b))),
        passthrough:document.elementFromPoint(box.x+box.width/2,box.y+box.height/2) === Game.canvas}));
    });
    for (const entry of metrics) {
      expect(entry.margin, JSON.stringify(entry)).toBeGreaterThan(0);
      expect(entry.textGap, JSON.stringify(entry)).toBeGreaterThan(0);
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
  await expect(marks).toHaveText('All take ?');
  await expect(host).toHaveAttribute('aria-label', /You and all allies, hidden damage/);
  await expect(host).not.toHaveAttribute('aria-label',/\d/);
  await page.evaluate(() => { Game.enemy.nextIntents.push({type:'attack',val:12,target:Game.player.minions[2]}); });
  await expect(host.locator('[data-target="ally-2"]')).toHaveText('?');
  await expect(host.locator('[data-target="team"]')).toHaveText('All take ?');
  await expect(host.locator('.intent-tip')).toHaveCSS('animation-name','none');
  await page.evaluate(() => { Game._customHideIntentNumbers = false; Game.enemy.nextIntents = [{type:'summon_void',count:2}]; });
  await expect(host.locator('.intent-note')).toHaveText('Summon 2 Voidlings');
  await expect(marks).toHaveCount(0);
  await page.evaluate(() => { Game.enemy.nextIntents = [{type:'multi_attack',val:12,hits:3,target:Game.player}]; });
  await expect(marks).toHaveText('7 × 3');
  await page.evaluate(() => { Game._endTurnRunning = true; });
  await expect(host).toBeHidden();
});
