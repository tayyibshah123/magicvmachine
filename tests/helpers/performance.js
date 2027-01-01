// Installed in a fresh Playwright page. Only observe frames admitted by the
// game's loop. Counting display rAFs would hide Adaptive's 30 Hz idle cadence.
export async function installPerformanceProbe(ios) {
  const { Perf } = await import('/src/services/perf.js');
  const { ParticleSys } = await import('/src/effects/particles.js');
  const { STATE, PLAYER_CLASSES, BOSS_DATA } = await import('/src/constants.js');
  const { Enemy } = await import('/src/entities/enemy.js');
  const { startGauntletRolls } = await import('/src/services/gauntlet-preset.js');
  const { APP_VERSION } = await import('/src/version.js');
  const game = window.Game, pace = game._framePacing, trace = Perf.trace;
  const check = (value, message) => { if (!value) throw new Error(message); };
  const now = () => performance.now();
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const find = selector => document.querySelector(selector);
  // The separate iPhone candidate can still have the earlier menu.
  const title = () => find('#screen-start.active #home-title, #screen-start.active h1.title, #screen-reward.active h2.neon-text-gold')
    ?.getAnimations().find(a => ['skyport-glow', 'menu-title-glow', 'rewardSectorClearedPulse'].includes(a.animationName));
  const mode = () => !pace ? 'web' : pace.adaptive ? 'adaptive' : 'premium';
  const render = () => ({
    state: game.currentState, tier: Perf.tier, quality: ParticleSys.quality,
    canvas: [game.canvas.width, game.canvas.height], mode: mode(), idle: !!pace?.idle,
    cards: document.querySelectorAll('#reward-options .reward-card').length,
    nodes: document.querySelectorAll('#map-nodes .map-node-abs').length
  });
  check(!!pace === ios, 'Unexpected frame pacing support for this bundle');
  check(!ios || mode() === 'premium', 'Fresh install must default to Premium');
  startGauntletRolls({ seed: 0x4d564d31 });

  let probe, attack, wake;
  window.addEventListener('pointerdown', () => { wake = { at: now(), idle: !!pace?.idle }; }, true);
  const begin = trace.beginFrame.bind(trace), end = trace.endFrame.bind(trace);
  trace.beginFrame = () => {
    begin();
    const time = now();
    if (wake && wake.delayMs == null) wake.delayMs = time - wake.at;
    if (attack) {
      if (game.effects.some(e => e.type === 'signature' && e.duration === 1500)) attack.signature = true;
      if (game.effects.some(e => ['observer_eye', 'sight_line'].includes(e.type))) attack.observer = true;
    }
    if (!probe) return;
    if (!probe.times.length && ios) trace.startSample(); // exclude the pre-window interval
    probe.times.push(time);
    if (!!pace?.idle !== probe.idle || document.hidden || game.paused) probe.pacing = false;
    if (Perf.tier !== 'high' || ParticleSys.quality !== 1) probe.fullQuality = false;
  };
  trace.endFrame = () => {
    end();
    if (!probe) return;
    probe.work.push(now() - probe.times.at(-1));
    const elapsed = Math.max(0, Math.min(100, game.lastTime - probe.lastPaint));
    probe.expectedClock += elapsed;
    probe.lastPaint = game.lastTime;
    if (probe.animation) {
      const offset = probe.animation.currentTime - game.lastTime;
      probe.offset ??= offset;
      probe.cssDrift = Math.max(probe.cssDrift, Math.abs(offset - probe.offset));
    }
  };
  const contact = game._impactContact.bind(game);
  game._impactContact = (kind = 'hit', feedback) => {
    const reveal = contact(kind, feedback), owner = attack;
    if (!owner || kind !== 'hit' || !reveal) return reveal;
    let reported = false;
    return (...args) => {
      if (!reported) owner.contacts.push(now() - owner.start);
      reported = true;
      return reveal(...args);
    };
  };

  async function strike(scene, index) {
    const hero = game.player, foe = game.enemy;
    const hp = () => [hero, foe, ...hero.minions, ...foe.minions].reduce((sum, x) => sum + x.currentHp, 0);
    const before = hp();
    const kind = scene === 'allies' ? 'volley' : index % 2 ? 'observer' : 'signature';
    attack = { kind, start: now(), contacts: [] };
    let action;
    if (kind === 'volley') {
      action = game._resolveAlliedVolley(hero.minions.slice());
    } else if (kind === 'signature') {
      const die = game.dicePool[0];
      die.used = false;
      game.renderDiceUI();
      action = game.useDie(die, find('#dice-container .die[data-die-id="0"]'), foe);
      check(die.used && die.type === 'SIGNATURE', 'Signature rejected');
    } else {
      action = game._runCombatAction(() => { hero.takeDamage(5, foe); },
        current => game._presentCombatHits('observer_strike', foe, hero, 1, current));
    }
    const settled = hp();
    check(before > settled && game.inputLocked, 'Damage must settle before presentation');
    const ok = await action;
    check(ok !== false && hp() === settled && !game.inputLocked && !game._combatActionDepth,
      'Combat remained locked or changed damage during presentation');
    check(attack.contacts.length === (kind === 'volley' ? 4 : 1), 'Wrong contact count for ' + kind);
    check(kind === 'volley' || attack[kind], 'Missing ' + kind + ' effect');
    const result = { ...attack, elapsedMs: now() - attack.start, damage: before - settled };
    attack = null;
    return result;
  }

  function selectMode(selected) {
    if (pace) {
      const power = find('#sel-power-mode');
      power.value = selected;
      power.dispatchEvent(new Event('change', { bubbles: true }));
    }
    check(mode() === selected && !pace?.idle, 'Failed to select ' + selected);
  }

  async function setup(scene) {
    if (scene === 'menu') game.changeState(STATE.MENU);
    if (scene === 'carousel' || scene === 'swipe') game.changeState(STATE.CHAR_SELECT);
    if (scene === 'map') game.selectClass(PLAYER_CLASSES[0]);
    if (scene === 'reward') {
      game._rewardContext = { encounterType: 'combat', killName: 'Training target' };
      game.generateRewards({ prepareOnly: true });
      game.changeState(STATE.REWARD);
    }
    if (scene === 'route') game._showSavedMap();
    if (scene === 'boss') {
      game.enemy = new Enemy(BOSS_DATA[1], 0);
      game.enemy.maxHp = game.enemy.currentHp = 9999;
      game.enemy.nextIntents = [{ type: 'attack', val: 5, effectiveVal: 5, target: game.player }];
      game.player.maxHp = game.player.currentHp = 9999;
      game.updateHUD();
      check(game.enemy.isBoss && game.enemy.name === 'THE PANOPTICON', 'Boss fixture unavailable');
    }
    if (scene === 'allies') {
      game.updateMinionPositions();
      check(game.player.minions.length === 4 && game.enemy.minions.length === 2, 'Missing dense allies');
    }
  }

  async function exercise(scene, index) {
    if (scene === 'allies' || scene === 'boss') return strike(scene, index);
    if (scene === 'carousel') {
      const before = find('#operator-name').textContent;
      find('#operator-next').click();
      check(find('#operator-name').textContent !== before, 'Carousel did not advance');
    } else if (scene === 'map') {
      const dialog = find('#route-key'), wasOpen = dialog.open;
      (wasOpen ? dialog.querySelector('button') : find('#btn-route-key')).click();
      check(dialog.open !== wasOpen, 'Map key did not toggle');
    } else if (scene === 'route' && game.currentState === STATE.REWARD) {
      game._showSavedMap();
    } else {
      game.changeState(scene === 'menu' ? STATE.MENU : STATE.REWARD);
    }
    await sleep(820);
    if (scene === 'route') {
      const reward = index % 2 === 0;
      check(find(reward ? '#screen-reward.active .reward-card' : '#screen-map.active .map-node-abs'),
        'Route did not alternate between reward and map');
      return reward ? 'reward' : 'map';
    }
    return scene;
  }

  async function sample({ scene, kind, durationMs }) {
    const idle = kind === 'settled' && mode() === 'adaptive';
    const checkTitle = scene === 'menu' || scene === 'reward';
    const expectedState = idle ? 'paused' : 'running';
    const initial = render(), startTitle = title()?.playState;
    const record = {
      idle, times: [], work: [], pacing: true, fullQuality: true,
      lastPaint: game.lastTime, expectedClock: game._sceneMs, cssDrift: 0,
      animation: idle && checkTitle ? title() : null
    };
    const tick = game._menuPulseTick;
    let beats = 0;
    if (tick && kind === 'settled') game._menuPulseTick = () => { beats++; tick(); };
    probe = record;
    const times = record.times;
    while (!times.length) await frame();
    const done = () => times.at(-1) - times[0] >= durationMs;
    const actions = [];
    let failure;
    const driver = (async () => {
      if (kind === 'settled' || scene === 'swipe') return;
      while (!done()) actions.push(await exercise(scene, actions.length));
    })().catch(error => { failure = error; });
    while (!done() && !failure) await frame();
    probe = null;
    if (tick && kind === 'settled') game._menuPulseTick = tick;
    const measured = ios ? trace.sampleStats() : null;
    if (ios) trace.sample = null;
    const clockDriftMs = game._sceneMs - record.expectedClock;
    const final = render();
    const checks = {
      pacing: record.pacing && initial.idle === idle && final.idle === idle && initial.mode === final.mode,
      quality: record.fullQuality && initial.canvas.every((v, i) => v > 0 && v === final.canvas[i]),
      clock: Math.abs(clockDriftMs) < 0.01 && record.work.length === times.length,
      title: !checkTitle || (startTitle === expectedState && (!idle || (record.animation &&
        record.animation.playState === 'paused' && record.cssDrift < 0.1))),
      menuBeat: !ios || scene !== 'menu' || kind !== 'settled' || beats === times.length,
      render: !game._saveProblem && (scene === 'route' || initial.state === final.state) &&
        (scene !== 'map' || final.nodes > 0) && (scene !== 'reward' || final.cards === 3)
    };
    // Let the last presentation finish outside the fixed timing window.
    await driver;
    if (failure) throw failure;
    if (checkTitle) checks.title &&= title()?.playState === expectedState;
    if (scene === 'map') find('#route-key').close();
    return { initial, final, actions, measured, clockDriftMs, cssDriftMs: record.cssDrift, beats, checks,
      raw: { gaps: times.slice(1).map((time, i) => time - times[i]), work: record.work } };
  }

  async function afterTouch() {
    while (wake?.delayMs == null) await frame();
    const result = { delayMs: wake.delayMs, awake: !wake.idle && !pace?.idle, title: title()?.playState };
    if (pace?.adaptive) {
      while (!pace.idle && now() - wake.at < 3500) await frame();
      result.idleMs = now() - wake.at;
      result.idle = pace.idle;
      result.idleTitle = title()?.playState;
      selectMode('premium');
      await frame();
      result.premiumTitle = title()?.playState;
    }
    return result;
  }
  window.profile = { setup, selectMode, sample, exercise, afterTouch, resetTouch() { wake = null; } };
  return APP_VERSION;
}
