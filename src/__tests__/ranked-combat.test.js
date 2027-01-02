import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { Minion } from '../entities/minion.js';
import { ClassAbility } from '../ui/class-ability.js';
import { DICE_TYPES, MODULE_FUSIONS, UPGRADES_POOL } from '../constants.js';
import { Breakout } from '../services/breakout.js';
import { describeModule } from '../services/module-ranks.js';
import { AudioMgr } from '../audio.js';
import { ClassBriefing } from '../services/class-briefing.js';
import { setupCombatFixture, teardownCombatFixture, createCombatPlayer } from './helpers/combat-fixture.js';
import { renderFor } from './helpers/combat-renderer.js';

beforeEach(() => {
    setupCombatFixture({ profiles: ['cosmetics', 'ui', 'renderer', 'terminal-services'], game: {
        customRunModifiers: new Set(),
        map: { currentIdx: 'fight', nodes: [{ id: 'fight', type: 'combat', status: 'available' }] },
        _saveProblem: null, _salvageKills: 0, _ghostCacheUsed: false,
        turnCount: 0, _moduleFight: {}, _stagedOnboarding: false, _sigThornsActive: false, _thanatosDebt: false,
        _echoChamberUsedThisCombat: false, _customCritVariance: null, _manaSpentThisCombat: 0,
        _voltPrimerUsedThisTurn: false, _pulseHammerUsedThisTurn: false, firstDefendUsedThisTurn: false,
        recycleBinCount: 0, _fluxCyclerHeal: 0, _momentumApexArmed: false, _runRules: null,
        synergiesTriggered: new Set(), firedFusions: new Set()
    } });
    ClassAbility.init(Game);
    vi.spyOn(Math, 'random').mockReturnValue(0.75);
    vi.spyOn(Game, 'sleep').mockResolvedValue();
});

afterEach(() => {
    ClassAbility.endCombat();
    teardownCombatFixture();
});

function equip(modules, classId = 'tactician') {
    const p = createCombatPlayer(classId);
    p.moduleProgress = { v: 1, drafts: 0, rotation: [] };
    p.relics = Object.entries(modules).map(([id, rank]) => ({ id, rank }));
    p.traits.critChance = 0;
    Game.invalidateStackCache();
    ClassAbility.startCombat();
    return p;
}

function hand(type) {
    const die = { id: 0, type, selected: false, used: false };
    Game.dicePool = [die];
    return die;
}

async function play(type, target = Game.enemy) {
    const die = hand(type);
    Game.useDie(die, document.createElement('div'), target);
    expect(die.used).toBe(true);
    await renderFor(4200, 15);
    expect(Game._combatActionDepth).toBe(0);
}

it('prices Bulwark Bash from Shield before Aegis Cycler spends it, once per turn', async () => {
    const p = equip({ aegis_cycler: 3 }, 'sentinel');
    p.shield = 10;
    const tip = Game._dieCombatDescription(hand('SEN_ATTACK'), DICE_TYPES.SEN_ATTACK, null, Game.enemy);
    expect(tip).toContain('POWER · 16');
    expect(p.shield).toBe(10);
    await play('SEN_ATTACK');
    expect([p.shield, Game.enemy.currentHp]).toEqual([5, 84]);
    await play('SEN_ATTACK');
    expect([p.shield, Game.enemy.currentHp]).toEqual([5, 80]);
});

it('keeps both Dawn hits through a miss and counts a double strike as one Attack die', async () => {
    equip({ dawn_protocol: 1 });
    Game.enemy.invincibleTurns = 1;
    await play('TAC_ATTACK');
    expect(Game.firstAttackDealt).toBe(false);
    Game.enemy.invincibleTurns = 0;
    Game.comboDoubleStrike = true;
    await play('TAC_ATTACK');
    expect(Game.enemy.currentHp).toBe(78);
    await play('TAC_ATTACK');
    expect(Game.enemy.currentHp).toBe(70);
    await play('TAC_ATTACK');
    expect(Game.enemy.currentHp).toBe(65);
});

it('guarantees the fifth Lens roll after four misses, with no extra rolls from inspecting it', async () => {
    equip({ crit_lens: 2 });
    for (let i = 0; i < 4; i++) await play('TAC_ATTACK');
    expect(Game.enemy.currentHp).toBe(80);
    expect(Game._dieCombatDescription(hand('TAC_ATTACK'), DICE_TYPES.TAC_ATTACK, null, Game.enemy)).toContain('POWER · 10');
    await play('TAC_ATTACK');
    expect([Game.enemy.currentHp, Game._moduleFight.critMisses]).toEqual([70, 0]);
});

it('pays Thorn Mail and Dervish once for the third Attack even when it hits twice', async () => {
    const p = equip({ thorn_mail: 1, relentless: 0, dervish_mode: 2 });
    p.mana = Game._manaCap();
    await play('TAC_ATTACK');
    await play('TAC_ATTACK');
    Game.comboDoubleStrike = true;
    await play('TAC_ATTACK');
    expect([p.shield, Game.enemy.currentHp]).toEqual([18, 56]);
});

it('preserves the Titan bypass through inspection and consumes it on only one damaging die', async () => {
    equip({ titan_module: 1 });
    Game.enemy.shield = 15;
    const tip = Game._dieCombatDescription(hand('TAC_ATTACK'), DICE_TYPES.TAC_ATTACK, null, Game.enemy);
    expect(tip).toContain('Ignores 15 Shield.');
    await play('TAC_ATTACK');
    expect([Game.enemy.shield, Game.enemy.currentHp]).toEqual([15, 94]);
    await play('TAC_ATTACK');
    expect([Game.enemy.shield, Game.enemy.currentHp]).toEqual([9, 94]);
});

it('uses the Solar payout to reach four Mana before resolving Capacitor', async () => {
    const p = equip({ solar_battery: 1, static_capacitor: 2 });
    vi.spyOn(Game, 'rollDice').mockImplementation(() => {});
    Game.turnCount = 1;
    p.mana = 2;
    await Game.startTurn();
    expect([p.mana, p.shield, Game.enemy.currentHp]).toEqual([4, 2, 84]);
});

it('restores the fallen ally itself once per sector, and pays Shard Reactor on the loss', async () => {
    const p = equip({ ghost_cache: 3, shard_reactor: 2 });
    vi.spyOn(Game, 'rollDice').mockImplementation(() => {});
    const ally = new Minion(0, 0, 1, true);
    p.minions = [ally];
    p.mana = 0;
    ally.currentHp = 0;
    Game._cullPlayerMinions();
    await Game.startTurn();
    expect(p.minions[0]).toBe(ally);
    expect([p.mana, p.shield, ally.currentHp, ally.shield]).toEqual([1, 3, ally.maxHp, 5]);
    ally.currentHp = 0;
    Game._cullPlayerMinions();
    await Game.startTurn();
    expect(p.minions).toHaveLength(0);
});

it('detonates the previous Voodoo curse before starting a fresh two-turn timer', async () => {
    const p = equip({ voodoo_doll: 1 });
    p.mana = p.maxMana = 9;
    Game.enemy.currentHp = Game.enemy.maxHp = 400;
    await play('VOODOO');
    expect(Game.enemy.hasEffect('voodoo').duration).toBe(2);
    p.mana = 9;
    await play('VOODOO');
    expect(Game.enemy.currentHp).toBe(250);
    expect(Game.enemy.hasEffect('voodoo').duration).toBe(2);
});

it('credits a free Echo Chamber cast to Vent only after that cast deals its damage', async () => {
    const p = equip({ echo_chamber: 1, overcharge_vent: 2 });
    p.mana = 0;
    await play('METEOR');
    expect([Game.enemy.currentHp, p.mana, p._overchargeVentBonus]).toEqual([43, 0, 3]);
    expect(Game._dieCost(DICE_TYPES.METEOR).effectiveCost).toBe(5);
    await play('TAC_ATTACK');
    expect(Game.enemy.currentHp).toBe(34);
});

it('reserves free charges when Paradox or Hex already covers the full cost', async () => {
    const p = equip({ c_paradox: 0, echo_chamber: 1, hex_fragment: 1 });
    p.mana = 3;
    await play('METEOR');
    await play('OVERCHARGE');
    expect(Game._moduleFight.echoUses).toBeUndefined();
    expect(Game._dieCost(DICE_TYPES.METEOR).usesEchoChamber).toBe(true);
    expect(p.mana).toBe(3);
});

it('consumes every fourth Unstable skill without Mana, Vent credit or a spent Echo charge', async () => {
    const p = equip({ c_unstable_core: 0, echo_chamber: 1, overcharge_vent: 1 });
    p.mana = 9;
    Game._moduleFight.unstableSkills = 3;
    const tip = Game._dieCombatDescription(hand('METEOR'), DICE_TYPES.METEOR, null, Game.enemy);
    expect(tip).toContain('fourth skill will fail');
    expect(tip).not.toContain('POWER');
    await play('METEOR');
    expect([Game.enemy.currentHp, p.mana, Game._manaSpentThisCombat]).toEqual([100, 9, 0]);
    expect(Game._dieCost(DICE_TYPES.METEOR).usesEchoChamber).toBe(true);
});

it('uses free and ordinary rerolls before charging Fracture and rejects a lethal payment', () => {
    const p = equip({ dice_cache: 1, c_fracture: 0 });
    p.mana = 0;
    p.currentHp = 4;
    p.shield = 8;
    Game.rerolls = 1;
    hand('TAC_DEFEND');
    Game.rerollDice();
    expect([p.currentHp, p.mana, Game.rerolls]).toEqual([4, 1, 1]);
    vi.advanceTimersByTime(1200);
    Game.rerollDice();
    expect([p.currentHp, Game.rerolls]).toEqual([4, 0]);
    vi.advanceTimersByTime(1200);
    Game.rerollDice();
    expect([p.currentHp, p.shield]).toEqual([2, 8]);
    vi.advanceTimersByTime(1200);
    Game.rerollDice();
    expect(p.currentHp).toBe(2);
    expect(Game.inputLocked).toBe(false);
});

it('shows one marker per Attack die, including double strikes, and marks the upcoming triple', () => {
    equip({ relentless: 0 });
    hand('TAC_ATTACK');
    Game.renderDiceUI.mockRestore();
    Game.renderDiceUI();
    const item = document.querySelector('.die');
    expect(item.querySelector('.die-attack-progress').textContent).toBe('○○○');
    Game.attacksThisTurn = 2;
    Game._updateRelentlessDice();
    expect(item.querySelector('.die-attack-progress').textContent).toBe('●●○');
    expect(item.classList.contains('die-relentless')).toBe(true);
});

it('shows lethal Pyre recoil and the promoted Reckless Drive risk before use', async () => {
    const p = equip({ c_pyre: 0, reckless_drive: 2 });
    p.currentHp = 1;
    expect(Game._dieCombatDescription(hand('TAC_ATTACK'), DICE_TYPES.TAC_ATTACK, null, Game.enemy)).toContain('can kill');
    const tip = Game._dieCombatDescription(hand('RECKLESS_CHARGE'), DICE_TYPES.RECKLESS_CHARGE, null, p);
    expect(tip).toContain('No damaging die');
    expect(tip).toContain('Take x1.5');
    p.shield = 1;
    p.mana = 2;
    await play('RECKLESS_CHARGE', p);
    expect(p.incomingDamageMult).toBe(1.5);
    await play('TAC_ATTACK');
    expect([p.shield, p.currentHp, Game.enemy.currentHp]).toEqual([0, 1, 86]);
});

it('warns with the full Glitch range and the independent combined chance of a critical hit', () => {
    const p = equip({ c_glitch_blade: 0, crit_lens: 1 });
    p.traits.critChance = .15;
    const tip = Game._dieCombatDescription(hand('TAC_ATTACK'), DICE_TYPES.TAC_ATTACK, null, Game.enemy);
    expect(tip).toContain('4 to 12 damage');
    expect(tip).toContain('33.7% chance');
});

it('keeps two Bait interceptions and distributes both blocked Core Shield grants on a full board', async () => {
    const p = equip({ minion_core: 1, nano_forge: 1, bait_drone: 2 }, 'summoner');
    vi.spyOn(AudioMgr, 'startSectorAmbient').mockImplementation(() => {});
    vi.spyOn(AudioMgr, 'setSectorMusic').mockImplementation(() => {});
    vi.spyOn(ClassBriefing, 'show').mockResolvedValue();
    await Game.startCombat('combat');
    await vi.advanceTimersByTimeAsync(0);
    expect(p.minions).toHaveLength(p.maxMinions);
    const bait = p.minions.find(ally => ally.isDecoy);
    expect(bait).toMatchObject({ interceptions: 2, shield: 6 });
    expect(p.minions.find(ally => ally.name.startsWith('Forged ')).shield).toBe(5);
    expect(p.minions.reduce((sum, ally) => sum + ally.shield, 0)).toBe(21);
});

it('fires one Swarm Beacon arrival shot each turn, even after losing an entire team', async () => {
    const p = equip({ swarm_beacon: 1 });
    Game.turnCount = 1;
    await play('TAC_MINION', p);
    expect(Game.enemy.currentHp).toBeLessThan(100);
    const afterShot = Game.enemy.currentHp;
    p.minions[0].currentHp = 0;
    Game._cullPlayerMinions();
    await play('TAC_MINION', p);
    expect(Game.enemy.currentHp).toBe(afterShot);
});

it('skips the Oracle tax against status immunity and the Inferno cost at 4 HP', async () => {
    const p = equip({ c_oracle: 0, c_inferno: 0 });
    vi.spyOn(Game, 'rollDice').mockImplementation(() => {});
    p.currentHp = 4;
    Game.enemy.isImmuneToStatuses = true;
    await Game.startTurn();
    expect([p.currentHp, Game._moduleFight.oracle, Game._moduleFight.inferno]).toEqual([4, false, false]);
    await play('TAC_ATTACK');
    expect(Game.enemy.currentHp).toBe(95);
});

it('targets the weakest enemy with Static Field and gives the Shield reward only for a connected Capacitor', async () => {
    const p = equip({ static_field: 0, static_capacitor: 2 });
    vi.spyOn(Game, 'rollDice').mockImplementation(() => {});
    p.mana = 3;
    const foe = new Minion(300, 500, 1, false);
    foe.currentHp = foe.maxHp = 20;
    Game.enemy.minions = [foe];
    await Game.startTurn();
    expect([Game.enemy.currentHp, foe.currentHp, p.shield]).toEqual([100, 5, 0]);
    foe.currentHp = 0;
    Game._cullEnemyMinions();
    p.mana = 4;
    Game.enemy.invincibleTurns = 2;
    await Game.startTurn();
    expect([Game.enemy.currentHp, p.shield]).toEqual([100, 0]);
});

it('ticks Poison and Voodoo on a hostile minion before it acts', async () => {
    equip({ voodoo_doll: 1 });
    vi.spyOn(Game, 'rollDice').mockImplementation(() => {});
    const foe = new Minion(300, 500, 1, false);
    foe.currentHp = foe.maxHp = 200;
    Game.enemy.minions = [foe];
    foe.addPlayerPoison(3, 4);
    foe.addEffect('voodoo', 1, 150, '', 'Curse');
    const turn = Game.startTurn();
    await renderFor(4200, 15);
    await turn;
    expect(foe.currentHp).toBe(46);
    expect(foe.hasEffect('poison').duration).toBe(2);
    expect(foe.hasEffect('voodoo')).toBeUndefined();
});

it('draws two different new Starter Kit modules and honours later custom restrictions', () => {
    const p = equip({ nano_shield: 0 });
    Game.customRunModifiers = new Set(['starter_kit', 'no_reroll']);
    Math.random.mockReturnValue(0);
    Game._applyCustomRunModifiers();
    expect(new Set(p.relics.map(m => m.id)).size).toBe(3);
    expect(p.hasRelic('nano_shield').rank).toBe(0);
    expect(p.hasRelic('spark_battery')).toBeFalsy();
    Game._applyCustomRunModifiers({ restore: true });
    expect(p.relics).toHaveLength(3);
});

it('keeps the Cellkey bonus in legacy Breakout without granting it to new runs', () => {
    const p = equip({});
    Breakout._grantCellkey(Game);
    expect([p.currentHp, p.maxHp, p.relics.length]).toEqual([100, 100, 0]);
    const legacy = createCombatPlayer('tactician');
    Breakout._grantCellkey(Game);
    Breakout._grantCellkey(Game);
    expect([legacy.currentHp, legacy.maxHp, legacy.relics.length]).toEqual([103, 103, 1]);
    expect(legacy.hasRelic('cellkey_shard')).toBeTruthy();
});

it.each(['second_life', 'emergency_kit'])('keeps Smith Phoenix banked if a starting bonus included %s', id => {
    const p = equip({ [id]: 0 });
    expect(Game._grantSmithStarter('fusion_phoenix_protocol')).toBe(false);
    expect(p.relics.map(m => m.id)).toEqual([id]);
});

it('grants Smith Phoenix without its parts and reserves Aegis Field for a Sentinel', () => {
    const p = equip({});
    expect(Game._grantSmithStarter('fusion_phoenix_protocol')).toBe(true);
    expect(Game._grantSmithStarter('fusion_aegis_field')).toBe(false);
    expect(p.relics.map(m => m.id)).toEqual(['fusion_phoenix_protocol']);
    equip({}, 'sentinel');
    expect(Game._grantSmithStarter('fusion_aegis_field')).toBe(true);
});

it('shows current starter descriptions and class limits in both Smith views', () => {
    equip({});
    const modal = document.createElement('div');
    modal.id = 'sanctuary-npc-modal';
    modal.innerHTML = '<div class="sanctuary-npc-title"></div><div class="sanctuary-npc-body"></div><div class="sanctuary-npc-actions"></div>';
    document.body.append(modal);
    Game.openSanctuaryNPC('smith');
    const starters = modal.querySelectorAll('[data-relic-id]');
    expect(starters).toHaveLength(3);
    for (const button of starters) {
        const item = UPGRADES_POOL.find(m => m.id === button.dataset.relicId);
        expect(button.querySelector('.npc-relic-desc').textContent).toBe(describeModule(item));
    }
    Game._openFusionForge();
    for (const item of MODULE_FUSIONS) {
        const pick = modal.querySelector('[data-fusion-id="' + item.id + '"]');
        expect(pick.querySelector('.npc-relic-desc').textContent).toBe(describeModule(item));
        if (item.id === 'fusion_aegis_field') expect(pick.textContent).toContain('Sentinel only');
    }
});
