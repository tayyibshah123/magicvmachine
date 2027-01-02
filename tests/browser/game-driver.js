import { expect } from '@playwright/test';
import { storagePrefix } from './fixtures.js';

const touchSessions = new WeakMap();
async function touchSession(page) {
  if (!touchSessions.has(page)) {
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
    touchSessions.set(page, session);
  }
  return touchSessions.get(page);
}

export async function tap(page, selector) {
  const element = page.locator(selector).first();
  await expect(element).toBeVisible();
  if (!/#btn-(end-turn|reroll)|#dice-container|\.char-card|\.reward-card|#breakout-storyboard|#cb-dismiss/.test(selector)) {
    await element.tap();
    return;
  }
  await element.tap({ force: true });
}

export async function openGame(page, { returning = false } = {}) {
  if (returning) {
    await page.addInitScript(prefix => {
      if (sessionStorage.getItem('mvm_browser_returning_seeded')) return;
      sessionStorage.setItem('mvm_browser_returning_seeded', '1');
      localStorage.setItem(prefix + 'mvm_onboarding_done', '1');
      localStorage.setItem(prefix + 'mvm_first_run_done', '1');
      if (!localStorage.getItem(prefix + 'mvm_class_progress_v1')) {
        const ids = ['tactician', 'summoner', 'arcanist', 'annihilator', 'bloodstalker', 'sentinel'];
        localStorage.setItem(prefix + 'mvm_class_progress_v1', JSON.stringify({ v:1, revision:1, run:null,
          xp:Object.fromEntries(ids.map(id => [id, 1400])), shared:['reroll','mana','ally','combo'],
          seen:['skill','ally', ...ids.map(id => 'used-' + id)], wins:[] }));
      }
      localStorage.setItem(prefix + 'mvm_analytics_consent', 'denied');
    }, storagePrefix);
  }
  await page.goto('/');
  await page.waitForFunction(() => window.Game?.canvas && window.Game?.ctx);
  await tap(page, '#intro-overlay');
  await page.waitForFunction(() => !document.querySelector('#intro-overlay'));
}

export const combatPicker = { screen: '#screen-reward', subtitle: '#reward-instruction', list: '#reward-options' };

export async function skipVictoryReveal(page) {
  await expect(page.locator('#screen-reward.active')).toHaveCSS('opacity', '1');
  const skip = page.locator('#screen-reward.active .victory-reveal-skip');
  if (await skip.isVisible()) {
    try {
      await skip.tap({ timeout: 1500 });
    } catch (error) {
      // An intro can finish between observing the button and touching it.
      if (await skip.isVisible()) throw error;
    }
  }
  await expect(page.locator('#screen-reward .victory-reveal')).toHaveCount(0);
}

export async function chooseCombatReward(page, card = page.locator('#reward-options > .reward-card').first()) {
  await expect(page.locator('#screen-reward.active')).toBeVisible();
  await skipVictoryReveal(page);
  const ranked = await page.locator('#screen-reward.ranked-win').isVisible();
  const proceed = page.locator('#reward-options .reward-continue');
  if (await proceed.isVisible()) {
    await proceed.tap();
  } else {
    const fusions = page.locator('#screen-reward .fusion-list-button');
    if (ranked && await fusions.isVisible() && !await page.locator('#reward-options > .reward-card').count()) {
      await fusions.tap();
      await page.locator('#reward-review button[data-fusion]').first().tap();
    } else {
      await card.tap();
    }
    if (ranked) {
      const rebound = page.locator('#screen-reward button[data-perk="rebound"]');
      if (await rebound.isVisible()) await rebound.tap();
      await page.locator('#confirm-module').tap();
    }
  }
  await expect(page.locator('#screen-reward.active')).toHaveCount(0);
}

export async function waitForPicker(page, { screen, list }, count) {
  await expect(page.locator(screen)).toHaveCSS('opacity', '1');
  const cards = page.locator(`${list} > .reward-card`);
  await expect(cards).toHaveCount(count);
  await expect.poll(() => cards.evaluateAll(elements => elements.every(element =>
    getComputedStyle(element).opacity === '1' && element.getAnimations().every(animation =>
      animation.playState === 'finished' || animation.effect.getTiming().iterations === Infinity)))).toBe(true);
}

export async function readState(page) {
  return page.evaluate(async () => {
    const { Breakout } = await import('/src/services/breakout.js');
    const { DICE_TYPES, STATE } = await import('/src/constants.js');
    const g = Game, r = g.canvas.getBoundingClientRect();
    return {
      state: g.currentState, states: STATE, turn: g.turnCount, hp: g.player?.currentHp,
      classId: g.player?.classId, mana: g.player?.mana, enemyHp: g.enemy?.currentHp,
      locked: g.inputLocked, running: g._endTurnRunning, depth: g._combatActionDepth,
      paused: g.paused, room: Breakout._roomIdx, breakout: Breakout.isActive(), staged: Breakout.isStaged(),
      mapCurrentIdx: g.map?.currentIdx,
      wait: Breakout._room?.sequence?.[Breakout._beatIdx]?.wait, tapArmed: Breakout._tapAdvanceArmed,
      canEndTurn: Breakout.canEndTurn(), canReroll: Breakout.canReroll(),
      storyboard: document.getElementById('breakout-storyboard')?.style.display === 'flex',
      unexpectedPrompt: !!g.qte?.active || typeof g.startQTE === 'function',
      rect: { x: r.x, y: r.y, width: r.width, height: r.height },
      player: g.player ? { x: g.player.x, y: g.player.y } : null,
      enemy: g.enemy ? { x: g.enemy.x, y: g.enemy.y } : null,
      minions: (g.player?.minions || []).map(m => ({ x: m.x, y: m.y, hp: m.currentHp })),
      dice: g.dicePool.map(d => ({
        id: d.id, type: d.type, used: d.used, selected: d.selected, sealed: d.sealed,
        canPlay: Breakout.canUseDie(d), canKeep: Breakout.canSelectDie(d),
        slot: g._dieSlot(d.type), target: DICE_TYPES[d.type]?.target, cost: DICE_TYPES[d.type]?.cost || 0
      }))
    };
  });
}

export async function dragDie(page, dieId, target = 'enemy') {
  const location = await page.evaluate(({ dieId, target }) => {
    const element = document.querySelector('#dice-container .die[data-die-id="' + dieId + '"]');
    if (!element) return null;
    const d = element.getBoundingClientRect(), r = Game.canvas.getBoundingClientRect();
    const entity = typeof target === 'object' ? target
      : target === 'player' ? Game.player : target === 'ally' ? Game.player.minions[0] : Game.enemy;
    if (!entity) return null;
    return {
      sx: d.x + d.width / 2, sy: d.y + d.height / 2,
      tx: r.x + entity.x / 1080 * r.width, ty: r.y + entity.y / 1920 * r.height
    };
  }, { dieId, target });
  if (!location) throw new Error('Missing die or target for die ' + dieId);
  const cdp = await touchSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: location.sx, y: location.sy, id: 1 }] });
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{
        x: location.sx + (location.tx - location.sx) * i / 8,
        y: location.sy + (location.ty - location.sy) * i / 8, id: 1
      }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

export async function previewClass(page, classId) {
  await expect(page.locator('#screen-char-select')).toHaveClass(/active/);
  const card = page.locator(`#char-grid .char-card[data-class-id="${classId}"]`);
  await card.tap();
  await expect(page.locator('#char-detail-overlay')).toBeHidden();
  await expect(page.locator('#btn-view-operator')).toHaveAttribute('data-class-id', classId);
  await expect(card).toHaveAttribute('aria-pressed', 'true');
}

async function waitForDie(page, id) {
  // A fresh die gets its own stagger. Check the actual control each frame
  // instead of backing off to the next assertion poll or dragging too early.
  await page.waitForFunction(id => {
    const die = document.querySelector('#dice-container .die[data-die-id="' + id + '"]');
    if (!die || die.classList.contains('die-entering') || !die.checkVisibility({ opacityProperty: true })) return false;
    const r = die.getBoundingClientRect();
    return die.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }, id, { timeout: 8000 });
}

export async function playUntil(page, predicate, { timeout = 360000, events = [] } = {}) {
  const deadline = Date.now() + timeout;
  let previous = '';
  let lastProgress = Date.now();
  let previousStage = '';
  let repeatedDrag = '';
  let unchangedDrags = 0;
  while (Date.now() < deadline) {
    const s = await readState(page);
    if (s.unexpectedPrompt) throw new Error("Unexpected timing prompt");
    const signature = JSON.stringify([s.state, s.room, s.mapCurrentIdx, s.wait, s.turn, s.hp, s.enemyHp, s.depth,
      s.dice.map(d => [d.id, d.used, d.selected])]);
    if (signature !== previous) {
      events.push({ time: Date.now(), ...s }); previous = signature; lastProgress = Date.now();
    } else if (Date.now() - lastProgress > 30000) {
      throw new Error('No journey progress for 30 seconds: ' + JSON.stringify(s));
    }
    const stage = JSON.stringify([s.state, s.room, s.breakout, s.mapCurrentIdx]);
    if (stage !== previousStage) {
      console.log('Journey progress: ' + JSON.stringify({ state: s.state, room: s.room, breakout: s.breakout,
        mapCurrentIdx: s.mapCurrentIdx, turn: s.turn, hp: s.hp, enemyHp: s.enemyHp }));
      previousStage = stage;
    }
    if (await predicate(s)) return s;
    const ui = await page.evaluate(() => {
      const visible = selector => {
        const element = document.querySelector(selector);
        return !!element && element.getClientRects().length > 0
          && getComputedStyle(element).visibility !== 'hidden';
      };
      return {
        onboarding: visible('#onb-name'),
        confirm: visible('#screen-char-select.active #btn-view-operator'), banner: visible('.class-briefing-overlay.active #cb-dismiss'),
        rest: visible('#screen-rest.active'),
        pause: visible('#pause-overlay.active'), recap: visible('.combat-recap.active [data-action="skip"]')
      };
    });
    if (ui.onboarding) {
      await page.locator('#onb-name').fill('BROWSER QA');
      await tap(page, '#onb-next-1');
      await page.locator('#onb-name').waitFor({ state: 'hidden' });
      continue;
    }
    if (ui.confirm) {
      await tap(page, '#screen-char-select.active #btn-view-operator');
      await page.locator('#screen-char-select.active #btn-view-operator').waitFor({ state: 'hidden' });
      continue;
    }
    if (s.state === s.states.GAMEOVER) throw new Error('Journey unexpectedly ended in GAMEOVER');
    if (ui.banner) throw new Error('Unexpected class briefing');
    if (ui.pause) { await tap(page, '#pause-overlay.active button'); continue; }
    if (s.state === s.states.STORY) {
      await tap(page, '#screen-story :is(#sb-btn-next, #sb-btn-begin):visible');
      continue;
    }
    if (s.state === s.states.CHAR_SELECT) {
      await previewClass(page, 'summoner');
      continue;
    }
    if (s.storyboard) {
      // Production arms this slate's click listener 350ms after opening.
      await page.waitForTimeout(400);
      await tap(page, '#breakout-storyboard');
      await page.locator('#breakout-storyboard').waitFor({ state: 'hidden' });
      continue;
    }
    if (ui.recap) {
      await tap(page, '.combat-recap.active [data-action="skip"]'); continue;
    }
    if (s.state === s.states.REWARD) {
      await chooseCombatReward(page); continue;
    }
    if (ui.rest) {
      await tap(page, '#rest-content :is(#btn-rest-sleep,#btn-rest-meditate,#btn-rest-apply):enabled');
      if (await page.locator('#rest-confirm-confirm').isVisible()) await tap(page, '#rest-confirm-confirm');
      await page.locator('#screen-rest').waitFor({ state: 'hidden' });
      continue;
    }
    if (s.state === s.states.SHOP) {
      await tap(page, '#btn-leave-shop');
      await tap(page, '#shop-exit-confirm');
      await page.locator('#screen-shop').waitFor({ state:'hidden' });
      continue;
    }
    if (s.state === s.states.EVENT) {
      const index = await page.evaluate(() => {
        const buttons = [...document.querySelectorAll('#event-options button')];
        const enabled = buttons.map((button, index) => ({ button, index })).filter(({ button }) => !button.disabled);
        const safe = enabled.find(({ button }) => /\b(leave|ignore|decline|walk\s+away)\b/i.test(button.textContent));
        return (safe || enabled.at(-1))?.index ?? -1;
      });
      if (index < 0) throw new Error('Event has no enabled choice');
      await tap(page, '#event-options button:nth-of-type(' + (index + 1) + ')');
      // Effects complete the node immediately, then leave EVENT after1s.
      // Await that exit so one native choice cannot be granted repeatedly.
      await page.waitForFunction(() => Game.currentState !== 11);
      continue;
    }
    // The combat lock can remain set on the map after a win. Map nodes use
    // their own live handlers and do not consult the dice interaction lock.
    const inCombat = [s.states.COMBAT, s.states.BREAKOUT].includes(s.state);
    if (inCombat && (s.locked || s.running || s.depth || s.paused || !s.dice.length)) {
      // Never bypass a presentation. Wake on its actual completion, a new
      // phase, a prompt or an overlay, without repeatedly serialising the hand.
      await page.waitForFunction(({ state, turn, depth }) =>
        Game.currentState !== state || Game.turnCount !== turn || Game._combatActionDepth !== depth
        || Game.qte?.active || typeof Game.startQTE === 'function'
        || !!document.querySelector('#pause-overlay.active, .combat-recap.active [data-action="skip"]')
        || (!Game.paused && !Game.inputLocked && !Game._endTurnRunning && !Game._combatActionDepth && Game.dicePool.length > 0),
      { state: s.state, turn: s.turn, depth: s.depth }, { timeout: 30000 });
      continue;
    }
    if (s.breakout && s.wait === 'tap') {
      if (s.staged) await tap(page, '#first-launch-continue');
      else if (s.tapArmed) await page.touchscreen.tap(195, 400);
      else await page.waitForTimeout(50);
      continue;
    }
    if (s.state === s.states.MAP) {
      let node;
      for (const type of ['combat', 'rest', 'shop', 'event', 'elite', 'boss']) {
        const candidates = page.locator('.map-node-abs.available:enabled[data-type="' + type + '"]');
        if (await candidates.count()) { node = candidates.first(); break; }
      }
      if (!node) throw new Error('No available combat, shop, rest, event, elite or boss route');
      await page.waitForFunction(selector => {
        const el = document.querySelector(selector);
        return el && !el.classList.contains('node-entering') && el.checkVisibility({ opacityProperty: true });
      }, '.map-node-abs.available:enabled[data-type="' + await node.getAttribute('data-type') + '"]', { timeout: 8000 });
      // Slow hosts can offer a graphics change immediately after a win. Keep
      // the same quality and locate the route again once the dialog closes.
      const graphics = page.locator('#graphics-prompt[open]');
      if (await graphics.isVisible()) {
        await graphics.getByRole('button', { name: 'Leave unchanged' }).tap();
        continue;
      }
      const box = await node.boundingBox();
      if (!box) throw new Error('Available map node has no native touch target');
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      if (await page.locator('#route-confirm-confirm').isVisible()) await tap(page, '#route-confirm-confirm');
      await page.waitForFunction(({ state, idx }) => Game.currentState !== state || Game.map.currentIdx !== idx,
        { state: s.state, idx: s.mapCurrentIdx }, { timeout: 8000 });
      continue;
    }
    if (![s.states.COMBAT, s.states.BREAKOUT].includes(s.state)) { await page.waitForTimeout(50); continue; }
    if (s.staged && s.wait?.startsWith('die_selected:')) {
      const slot = s.wait.slice('die_selected:'.length);
      const keep = s.dice.find(die => !die.used && die.slot === slot);
      if (!keep) throw new Error('Missing kept die for lesson ' + s.wait);
      if (keep.canKeep) {
        const button = page.locator('#dice-container .die[data-die-id="' + keep.id + '"]');
        await waitForDie(page, keep.id);
        await button.tap();
      }
      await page.waitForTimeout(50);
      continue;
    }
    const unused = s.dice.filter(d => !d.used);
    const available = unused.filter(d => d.cost <= s.mana && (!s.staged || d.canPlay));
    const required = s.breakout && s.wait?.startsWith('die_used:') ? s.wait.slice('die_used:'.length) : null;
    const needsMana = unused.some(d => d.cost > s.mana);
    const heavy = available.filter(d => ['METEOR', 'EARTHQUAKE'].includes(d.type))
      .sort((a, b) => b.cost - a.cost)[0];
    let die = required ? available.find(d => required === 'signature' ? d.type === 'SIGNATURE' : d.slot === required)
      : s.breakout && s.wait === 'die_used' ? available.find(d => d.type === 'SIGNATURE') || available[0]
        : (needsMana && available.find(d => d.slot === 'mana'))
          || available.find(d => d.type === 'SIGNATURE') || heavy
          || (s.classId === 'summoner' && available.find(d => d.slot === 'minion'))
          || available.find(d => d.slot === 'attack') || available.find(d => d.slot === 'minion')
          || available.find(d => d.slot === 'defend') || available.find(d => d.slot !== 'mana');
    if (s.breakout && s.wait === 'enemy_turn') die = null;
    if (s.breakout && s.wait === 'reroll') {
      if (!s.staged) {
        if (available[0] && !available.some(d => d.selected)) {
          await tap(page, '#dice-container .die[data-die-id="' + available[0].id + '"]');
        }
        await tap(page, '#btn-reroll');
      } else if (s.canReroll) {
        await tap(page, '#btn-reroll');
        // The committed practice reroll changes both the hand and the beat.
        await expect(page.locator('#btn-reroll')).toBeHidden();
      }
    } else if (die) {
      const target = die.slot === 'minion' ? { x: 540, y: 950 } : ['enemy', 'all_enemies'].includes(die.target) ? 'enemy' : 'player';
      await waitForDie(page, die.id);
      await dragDie(page, die.id, target);
      const after = await readState(page);
      if (after.state === s.state && after.turn === s.turn && after.room === s.room
        && !after.unexpectedPrompt && !after.depth && !after.dice.find(d => d.id === die.id)?.used) {
        const key = JSON.stringify([s.state, s.room, s.turn, s.wait, die.id, die.type]);
        unchangedDrags = key === repeatedDrag ? unchangedDrags + 1 : 1;
        repeatedDrag = key;
        if (unchangedDrags >= 4) {
          const gesture = await page.evaluate(dieId => {
            const el = document.querySelector('#dice-container .die[data-die-id="' + dieId + '"]');
            const r = el?.getBoundingClientRect();
            const top = r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return { dragActive: Game.dragState.active, dragDie: Game.dragState.die?.type,
              mouseX: Game.mouseX, mouseY: Game.mouseY, dropTarget: Game.getDropTarget()?.name,
              dieClass: el?.className, topTag: top?.tagName, topClass: top?.className,
              activeScreens: [...document.querySelectorAll('.screen.active')].map(screen => screen.id),
              mapClass: document.getElementById('screen-map')?.className,
              bodyClass: document.body.className, revivePending: !!Game._revivePending };
          }, die.id);
          events.push({ time: Date.now(), action: 'unchanged-drag', die, target, gesture, ...after });
          throw new Error('Four native drags did not use ' + die.type + ': ' + JSON.stringify(gesture));
        }
      } else {
        repeatedDrag = '';
        unchangedDrags = 0;
      }
    } else if (!s.staged || s.canEndTurn) {
      await tap(page, '#btn-end-turn');
    }
    if (s.staged && !die && !s.canEndTurn && !s.canReroll) {
      await page.waitForFunction(async () => {
        const { Breakout } = await import('/src/services/breakout.js');
        return !Breakout.isStaged() || !!Breakout._inputBeat() || !!Game.inputLocked;
      }, null, { timeout: 8000 });
    }
  }
  throw new Error('Journey deadline reached. Last state: ' + JSON.stringify(await readState(page)));
}

export async function configureEncounter(page, options = {}) {
  return page.evaluate(async o => {
    const { Player } = await import('/src/entities/player.js');
    const { Enemy } = await import('/src/entities/enemy.js');
    const { Minion } = await import('/src/entities/minion.js');
    const { PLAYER_CLASSES, STATE } = await import('/src/constants.js');
    const { ClassAbility } = await import('/src/ui/class-ability.js');
    const { Perf } = await import('/src/services/perf.js');
    Game.clearTrackedTimers();
    Game._combatGen = (Game._combatGen || 0) + 1;
    Game.player = new Player(PLAYER_CLASSES.find(c => c.id === (o.classId || 'tactician')), !!o.ranked);
    Game.player.classId = o.classId || 'tactician';
    Game.player.maxHp = 100;
    Game.player.currentHp = o.hp ?? 100;
    Game.player.mana = 20;
    Game.player.shield = 0;
    Game.player.diceUpgrades = o.upgrades || [];
    Game.enemy = new Enemy({ name: o.enemyName || 'Browser QA', hp: o.enemyHp ?? 500, dmg: 20, kind: o.enemyKind }, 0);
    Object.assign(Game, {
      _guidedRun: null, _practiceSession: false,
      currentState: STATE.COMBAT, _combatActionDepth: 0, _revivePending: null, _endTurnRunning: false,
      _winCombatRunning: false, _combatStartedAt: 0, inputLocked: false, paused: false,
      assistDisabled: true,
      combatPaceMult: 1, turnCount: 3, sector: 1, godMode: false, effects: [],
      _activeSectorMech: null, _ascEffects: {}, activePacts: new Set(), challengeMode: false, archiveMode: false,
      map: { currentIdx: 'fight', nodes: [{ id: 'fight', type: 'combat', status: 'current', x: 50, y: 70, connections: [] }] }
    });
    ClassAbility.init(Game);
    ClassAbility.startCombat();
    if (o.minions) {
      Game.player.minions = [];
      Game.enemy.minions = [];
    }
    for (const [index, data] of (o.minions || []).entries()) {
      const friendly = data.playerSide !== false;
      const minion = new Minion(friendly ? 260 : 820, friendly ? 1080 : 550, index + 1, friendly);
      minion.currentHp = minion.maxHp = data.hp ?? 10;
      minion.dmg = data.dmg ?? 20;
      (friendly ? Game.player : Game.enemy).minions.push(minion);
    }
    Game.changeState(STATE.COMBAT);
    Game.invalidateStackCache();
    Game._syncSignatureDie();
    Game.enemy.decideTurn();
    Game.dicePool = (o.dice || ['TAC_ATTACK', 'TAC_DEFEND']).map((type, id) => ({ id, type, used: false, selected: false }));
    Game.renderRelics();
    Game.renderDiceUI();
    Game.updateHUD();
    document.getElementById('btn-end-turn').disabled = false;
    Perf.setOverride(o.performance || 'high');
  }, options);
}
