import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { Minion } from '../entities/minion.js';
import { ClassAbility } from '../ui/class-ability.js';
import { setupCombatFixture, teardownCombatFixture, createCombatPlayer } from './helpers/combat-fixture.js';
import { renderFor } from './helpers/combat-renderer.js';
import { UPGRADES_POOL as regular, CORRUPTED_RELICS as corrupted, MODULE_FUSIONS as fusions, DICE_TYPES, DICE_UPGRADES, STATE } from '../constants.js';
import { AudioMgr } from '../audio.js';
import { ClassBriefing } from '../services/class-briefing.js';
import { Progress } from '../services/class-progress.js';

const catalog = [...regular, ...corrupted, ...fusions];
const byId = (id) => catalog.find((x) => x.id === id);
const die = (type) => ({ type, id: 0, selected: false, used: false });

beforeEach(() => {
    setupCombatFixture({ profiles: ['cosmetics', 'ui', 'renderer', 'terminal-services'], game: {
        turnCount: 0,
        map: { currentIdx: 'fight', nodes: [{ id: 'fight', type: 'combat', status: 'available' }] },
        _stagedOnboarding: false,
        _sigThornsActive: false,
        _saveProblem: null,
        _thanatosDebt: false,
        _salvageKills: 0,
        _ghostCacheUsed: false,
        _echoChamberUsedThisCombat: false,
        _customCritVariance: null,
        _manaSpentThisCombat: 0,
        _voltPrimerUsedThisTurn: false,
        _pulseHammerUsedThisTurn: false,
        firstDefendUsedThisTurn: false,
        recycleBinCount: 0,
        _fluxCyclerHeal: 0,
        _momentumApexArmed: false,
        synergiesTriggered: new Set(),
        firedFusions: new Set(),
        _runRules: null
    } });
    ClassAbility.init(Game);
    ClassAbility.startCombat();
    vi.spyOn(Math, 'random').mockReturnValue(0.75);
    vi.spyOn(AudioMgr, 'startSectorAmbient').mockImplementation(() => {});
    vi.spyOn(AudioMgr, 'setSectorMusic').mockImplementation(() => {});
    vi.spyOn(ClassBriefing, 'show').mockResolvedValue();
    vi.spyOn(Game, 'sleep').mockResolvedValue();
});

afterEach(() => {
    ClassAbility.endCombat();
    teardownCombatFixture();
});

function load(classId, ...ids) {
    const p = createCombatPlayer(classId);
    ClassAbility.startCombat();
    for (const id of ids) p.addRelic({ ...byId(id) });
    return p;
}

async function play(type, target = Game.enemy, upgraded = false) {
    const d = die(type);
    Game.dicePool = [d];
    if (upgraded) Game.player.diceUpgrades.push(type);
    Game.useDie(d, document.createElement('div'), target);
    expect(d.used, 'die should be consumed').toBe(true);
    // Sentinel's signature includes a 54-frame Shield. At 15 fps it lasts 3.6s.
    await renderFor(4200, 15);
    expect(Game._combatActionDepth, 'no action pending').toBe(0);
}

const extraEnemy = () => {
    const m = new Minion(300, 500, 1, false);
    m.maxHp = m.currentHp = 100;
    Game.enemy.minions = [m];
    return m;
};

it('keeps 1 Max HP safe at events but vulnerable after Shield runs out in combat', () => {
    const p = load('tactician');
    p.currentHp = p.maxHp = 6;
    Game.currentState = STATE.EVENT;
    p.addRelic(byId('c_void_siphon'));
    p.takeDamage(5);
    expect([p.maxHp, p.currentHp]).toEqual([1, 1]);
    Game.currentState = STATE.COMBAT;
    p.shield = 1;
    p.takeDamage(1, Game.enemy);
    expect([p.shield, p.currentHp]).toEqual([0, 1]);
    expect(p.takeDamage(1, Game.enemy)).toBe(true);
    expect(p.currentHp).toBe(0);
});

it('keeps Overclock damage and Unstable Core odds fixed when only the Mana bonus stacks', async () => {
    const p = load('tactician', 'c_overclock', 'c_overclock', 'c_unstable_core', 'c_unstable_core');
    const hp = p.currentHp;
    expect(p.baseMana).toBe(11);
    expect(Game.getRelicDescription(byId('c_overclock'), 2)).toContain('+4 Base Mana. Take 3 DMG');
    expect(Game.getRelicDescription(byId('c_unstable_core'), 2)).toContain('+4 Base Mana. Skills have a 25%');
    await Game.startTurn();
    expect(p.currentHp).toBe(hp - 3);
});

it.each(['METEOR','EARTHQUAKE','CONSTRICT','VOODOO','OVERCHARGE','RECKLESS_CHARGE'])(
    'an upgraded %s can fail once before settlement without losing the turn or consuming a held attack', type => {
        const p = load('tactician', 'c_unstable_core', 'voodoo_doll', 'overcharge_chip', 'reckless_drive');
        p.mana = 10;
        p.nextAttackMult = 2;
        p.diceUpgrades.push(type);
        const target = DICE_TYPES[type].target === 'self' ? p : Game.enemy;
        const hp = Game.enemy.currentHp;
        const skill = die(type);
        const other = { ...die('TAC_ATTACK'), id: 1 };
        Game.dicePool = [skill, other];
        const preview = Game._dieCombatDescription(skill, DICE_TYPES[type], DICE_UPGRADES[type], target);
        expect(preview).toContain('25% chance to fail');
        const resolve = vi.spyOn(Game, '_runCombatAction');
        Math.random.mockReturnValue(0.249);
        const cast = () => Game.useDie(skill, document.createElement('div'), target);
        cast();
        cast();
        expect(skill.used).toBe(true);
        expect(p.mana).toBe(10 - DICE_TYPES[type].cost);
        expect(p.nextAttackMult).toBe(2);
        expect(Game.enemy.currentHp).toBe(hp);
        expect(Game.enemy.effects).toHaveLength(0);
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(Game.inputLocked).toBe(false);
        expect(resolve).not.toHaveBeenCalled();
        Game.useDie(other, document.createElement('div'), Game.enemy);
        expect(other.used).toBe(true);
        expect(resolve).toHaveBeenCalledOnce();
    });

it('consumes a free Echo Chamber cast on a failed skill without charging Mana', () => {
    const p = load('tactician', 'c_unstable_core', 'echo_chamber');
    Math.random.mockReturnValue(0);
    p.mana = 0;
    const skill = die('METEOR');
    Game.dicePool = [skill];
    Game.useDie(skill, document.createElement('div'), Game.enemy);
    expect([skill.used, p.mana, Game._echoChamberUsedThisCombat, Game.inputLocked]).toEqual([true, 0, true, false]);
});

it.each([
    ['bloodstalker', 'BLD_ATTACK', 'mirror', null],
    ['bloodstalker', 'SIGNATURE', 'mirror', null],
    ['bloodstalker', 'BLD_ATTACK', 'basic', 'c_pyre'],
    ['summoner', 'SUM_ATTACK', 'basic', 'c_pyre'],
    ['tactician', 'METEOR', 'mirror', 'med_dispenser'],
    ['tactician', 'METEOR', 'volatile', 'siphon_blade']
])('resolves lethal damage before ordinary healing for %s %s against %s with %s', async (id, type, foe, module) => {
    const p = load(id, ...(module ? [module] : []));
    p.currentHp = 1;
    p.mana = 10;
    if (foe === 'volatile') Game.enemy.glitchMod = { id: 'volatile' };
    else Game.enemy.kind = foe;
    if (type === 'METEOR') Game.enemy.currentHp = 1;
    if (type === 'SIGNATURE') Game._syncSignatureDie();
    await play(type, Game.enemy, type === 'SUM_ATTACK');
    expect(p.currentHp).toBe(0);
    expect(Game.currentState).toBe(STATE.GAMEOVER);
    expect(Game.showCombatWin).not.toHaveBeenCalled();
});

it('allows a consumed Emergency Kit to save a lethal hit once', () => {
    const p = load('tactician', 'emergency_kit');
    p.currentHp = 1;
    p.takeDamage(2, Game.enemy);
    expect(p.currentHp).toBe(Math.floor(p.maxHp * 0.3));
    expect(p.hasRelic('emergency_kit')).toBeFalsy();
    p.takeDamage(p.maxHp, Game.enemy);
    p.heal(p.maxHp);
    expect(p.currentHp).toBe(0);
});

it('Wounded Beast carries its promised extra reroll through turn setup', async () => {
    const p = load('tactician', 'fusion_wounded_beast');
    p.currentHp = 20;
    await Game.startTurn();
    expect(p._woundedBeastActive).toBeTruthy();
    expect(Game.rerolls).toBe(3);
});

it('Voltaic Bulwark retains the every-5-Shield Kinetic trigger after consuming its components', () => {
    const p = load('tactician', 'fusion_voltaic_bulwark');
    Game.rerolls = 0;
    p.addShield(10);
    expect(Game.rerolls).toBe(2);
});

it('Kinetic Battery retains rerolls from Shield Gen at start of turn', async () => {
    const p = load('tactician', 'shield_gen', 'kinetic_battery');
    await Game.startTurn();
    expect(p.shield).toBe(5);
    expect(Game.rerolls).toBe(3);
});

it('Toxic Coil chains five damage on an attack to a second enemy', async () => {
    load('tactician', 'fusion_toxic_coil');
    const other = extraEnemy();
    await play('TAC_ATTACK');
    expect(Game.enemy.currentHp).toBeLessThan(100);
    expect(other.currentHp).toBe(95);
});

it('Echo Round strikes another enemy on attack three', async () => {
    load('tactician', 'echo_round');
    const other = extraEnemy();
    const damage = [];
    for (let i = 1; i <= 4; i++) {
        await play('TAC_ATTACK');
        damage.push(100 - other.currentHp);
    }
    expect(damage).toEqual([0, 0, 2, 2]);
});

it('Phoenix Protocol restores a usable kit when its revive is consumed', () => {
    const p = load('tactician', 'fusion_phoenix_protocol');
    p.currentHp = 0;
    Game.gameOver();
    expect(p.currentHp).toBe(100);
    expect(p.hasRelic('fusion_phoenix_protocol')).toBeFalsy();
    p.takeDamage(75, Game.enemy);
    expect(p.currentHp).toBe(55);
});

it('a single Neural Link grants only +3 HP and +3 damage to a newly summoned spirit', async () => {
    const p = load('summoner', 'neural_link');
    p.minions = [];
    await play('SUM_MINION', null);
    const m = p.minions[0];
    expect({ hp: m.maxHp, dmg: m.dmg }).toEqual({ hp: 5, dmg: 4 });
});

it('duplicate Thorn Mail scales as its displayed +4 Shield states', async () => {
    const p = load('tactician', 'thorn_mail', 'thorn_mail');
    expect(Game.getRelicDescription(byId('thorn_mail'), 2)).toContain('4');
    await play('TAC_ATTACK');
    expect(p.shield).toBe(4);
});

it('Arcanist Flux at the expanded cap never loses mana on gain', async () => {
    const p = load('arcanist', 'flux_overload');
    p.mana = 10;
    await Game.startTurn();
    expect(p.mana).toBe(11);
    expect([Game.gainMana(1), p.mana]).toEqual([0, 11]);
});

it('Arcanist Flux Regen triggers Recycle Bin', async () => {
    const p = load('arcanist', 'recycle_bin');
    p.currentHp = 50;
    p.mana = 0;
    await Game.startTurn();
    expect(p.mana).toBe(1);
    expect(p.currentHp).toBe(51);
});

it('Tactician Spark Battery cannot be triggered by a failed reroll with no tokens', () => {
    const p = load('tactician', 'spark_battery');
    p.mana = 0;
    Game.rerolls = 0;
    Game.dicePool = [die('TAC_ATTACK')];
    Game.rerollDice();
    expect([p.mana, Game._sparkBatteryUsed]).toEqual([0, false]);
});

it('Echo Chamber free skill is shown as playable at zero Mana', async () => {
    const p = load('arcanist', 'echo_chamber');
    p.mana = 0;
    Game.dicePool = [die('CONSTRICT')];
    Game.renderDiceUI.mockRestore();
    Game.renderDiceUI();
    const d = document.querySelector('.die');
    const observed = {
        dim: d.classList.contains('die--unaffordable'),
        cost: d.querySelector('.die-cost')?.textContent || '0',
        end: document.querySelector('#btn-end-turn').classList.contains('no-moves-pulse')
    };
    await play('CONSTRICT');
    expect(p.mana).toBe(0);
    expect(observed).toEqual({ dim: false, cost: '0', end: false });
});

it('Prismatic Ward at 2 Mana grants 7 Shield and 1 Mana', async () => {
    const p = load('arcanist');
    p.mana = 2;
    await play('ARC_DEFEND', p, true);
    expect({ shield: p.shield, mana: p.mana }).toEqual({ shield: 7, mana: 3 });
});

it('Arcanist Resonance at 3 Mana grants 3 Mana', async () => {
    const p = load('arcanist');
    p.mana = 3;
    await play('ARC_MANA', p, true);
    expect(p.mana).toBe(6);
});

it('Living Fortress grants 6 Shield and 4 to each ally', async () => {
    const p = load('summoner');
    await play('SUM_DEFEND', p, true);
    expect({ self: p.shield, minions: p.minions.map((m) => m.shield) }).toEqual({ self: 6, minions: [4, 4] });
});

it('Summoner Minion Core and Nano Forge respect 4 ally cap at combat start', async () => {
    const p = load('summoner', 'minion_core', 'minion_core', 'nano_forge');
    await Game.startCombat('combat');
    await vi.advanceTimersByTimeAsync(0);
    expect(p.minions).toHaveLength(p.maxMinions);
    expect(p.minions.find(ally => ally.name.startsWith('Forged '))).toBeTruthy();
    expect(p.minions.reduce((sum, ally) => sum + ally.shield, 0)).toBe(10);
});

it.each([999, 1000])('applies Armoured Guardian once to each module, revival and die spawn at %i XP', async xp => {
    vi.spyOn(Progress, 'has').mockImplementation((id, threshold) => id === 'sentinel' && xp >= threshold);
    const p = load('sentinel', 'minion_core', 'nano_forge', 'ghost_cache');
    await Game.startCombat('combat');
    await vi.advanceTimersByTimeAsync(0);
    const shield = xp === 1000 ? 10 : 0;
    expect(p.minions.map(ally => ally.shield)).toEqual([shield + 5, shield]);
    await Game._resolvePartyHazard('heat', 4);
    expect(Game.deadMinionsThisTurn).toBe(2);
    await Game.startTurn();
    expect(p.minions).toHaveLength(1);
    expect(p.minions[0]).toMatchObject({ currentHp: 1, shield });
    await play('SEN_MINION', p, true);
    expect(p.minions[1].shield).toBe(shield + 10);
});

it('does not grant a Sentinel Bait Drone the class Guardian bonus', async () => {
    const p = load('sentinel', 'bait_drone', 'nano_forge');
    await Game.startCombat('combat');
    await vi.advanceTimersByTimeAsync(0);
    expect(p.minions[0]).toMatchObject({ isDecoy: true, shield: 0 });
    expect(p.minions[1].shield).toBe(10);
});

it('Annihilator consumes the bank once and earns a reroll with its first damaging die each turn', async () => {
    const p = load('annihilator', 'celestial_sync', 'celestial_sync');
    Game._bankedRerollTokens = 2;
    await Game.startCombat('combat');
    await vi.advanceTimersByTimeAsync(0);
    expect(Game.inputLocked).toBe(false);
    Game.enemy.currentHp = Game.enemy.maxHp = 500;
    p.currentHp = 50;
    p.mana = 10;
    expect([p.rerollTokens, Game._bankedRerollTokens]).toEqual([3, 0]);
    await play('ANH_DEFEND', p);
    expect([p.rerollTokens, p.currentHp]).toEqual([3, 50]);
    await play('METEOR', Game.enemy, true);
    expect([p.rerollTokens, p.currentHp]).toEqual([4, 56]);
    await play('ANH_ATTACK');
    expect([p.rerollTokens, p.currentHp]).toEqual([4, 56]);
    await Game.startTurn();
    await play('ANH_ATTACK');
    expect([p.rerollTokens, p.currentHp]).toEqual([5, 62]);
});

it('does not spend the first-damage reward on a failed skill or give it twice to a double strike', async () => {
    const player = load('annihilator', 'c_unstable_core', 'celestial_sync');
    player.currentHp = 50;
    player.mana = 10;
    player.rerollTokens = 0;
    Math.random.mockReturnValue(0.2);
    await play('METEOR', Game.enemy, true);
    expect([player.rerollTokens, player.currentHp]).toEqual([0, 50]);
    Game.comboDoubleStrike = true;
    await play('ANH_ATTACK');
    expect([player.rerollTokens, player.currentHp]).toEqual([1, 53]);
});

it.each([[0, 1], [1000, 0]])('counts an actual critical once per die against %i Shield', async (shield, hits) => {
    const p = load('tactician');
    p.traits = { ...p.traits, critChance: 1 };
    Game.runStats = {};
    Game.enemy.shield = shield;
    Game.comboDoubleStrike = true;
    const damage = vi.spyOn(Game.enemy, 'takeDamage');
    await play('TAC_ATTACK');
    expect(damage).toHaveBeenCalledTimes(2);
    expect(Game.runStats.criticalHits || 0).toBe(hits);
    expect(Game.enemy.currentHp).toBe(shield ? 100 : 86);
});

it('Tactician Inferno attack adds +5 and starts turn burning for 5', async () => {
    const p = load('tactician', 'c_inferno');
    await Game.startTurn();
    Game.comboFlurry = Game.comboDoubleStrike = false;
    Game.enemy.maxHp = Game.enemy.currentHp = 100;
    await play('TAC_ATTACK');
    expect([p.currentHp, 100 - Game.enemy.currentHp]).toEqual([95, 11]);
});

it('Tactician Amputation loses a die and gains 50% damage', async () => {
    const p = load('tactician', 'c_amputation');
    await Game.startTurn();
    const len = Game.dicePool.length;
    Game.comboFlurry = Game.comboDoubleStrike = false;
    Game.enemy.maxHp = Game.enemy.currentHp = 100;
    await play('TAC_ATTACK');
    expect([len, 100 - Game.enemy.currentHp]).toEqual([5, 8]);
});

it('Thanatos grants 20 fragments and 2 Mana for a minion kill', async () => {
    const p = load('tactician', 'c_thanatos');
    p.mana = 0;
    const m = extraEnemy();
    m.currentHp = 1;
    await play('TAC_ATTACK', m);
    expect([Game.techFragments, p.mana]).toEqual([20, 2]);
    m.takeDamage(99, p);
    expect([Game.techFragments, p.mana]).toEqual([20, 2]);
    await Game.startTurn();
    expect(Game.dicePool).toHaveLength(5);
    await Game.startTurn();
    expect(Game.dicePool).toHaveLength(6);
});

it('Oracle tax costs Sector 1 HP at combat entry', async () => {
    const p = load('tactician', 'c_oracle');
    await Game.startCombat('combat');
    await vi.advanceTimersByTimeAsync(0);
    expect(p.currentHp).toBe(99);
    expect(Game.enemy.getEffectiveDamage(20)).toBe(10);
    await Game.startTurn();
    expect(Game.enemy.getEffectiveDamage(20)).toBe(10);
    await Game.startTurn();
    expect(Game.enemy.getEffectiveDamage(20)).toBe(20);
    expect(p.currentHp).toBe(99);
});

it('named fusion never removes an enhanced copy if a plain spare is available', () => {
    const p = load('tactician', 'crit_lens', 'crit_lens', 'volt_primer');
    p.relics[0].fused = true;
    Game.invalidateStackCache();
    document.body.insertAdjacentHTML('beforeend', '<div id="reward-options"></div>');
    Game.currentState = STATE.REWARD;
    vi.spyOn(Game, 'flyRewardToStrip').mockImplementation(() => {});
    vi.spyOn(Game, '_finishPendingReward').mockImplementation(() => {});
    Game.generateRewards();
    const button = document.querySelector('.reward-fusion-card');
    expect(button).toBeTruthy();
    button.click();
    expect(p.hasRelic('fusion_pulse_hammer')).toBeTruthy();
    expect(Game.stackCount('crit_lens')).toBe(4);
});

it('a same-copy shop fusion cannot modify the catalogue, a spare or a future run', () => {
    const p = load('tactician');
    const lens = Object.freeze({ ...byId('crit_lens') });
    for (let i = 0; i < 3; i++) p.addRelic(lens);
    const grid = document.createElement('div');
    Game.techFragments = 80;
    Game.currentState = STATE.SHOP;
    vi.spyOn(Game, 'renderShop').mockImplementation(() => {});
    Game.renderFusionPanel(grid);
    const button = grid.querySelector('.shop-fuse');
    expect(button.textContent).toContain('75%');
    button.click();
    button.click();
    expect(Game.techFragments).toBe(80);
    document.querySelector('#shop-purchase-confirm').click();
    expect(Game.techFragments).toBe(40);
    expect(Game.stackCount('crit_lens')).toBe(5);
    expect(p.relics.filter((r) => r.fused)).toHaveLength(1);
    const fresh = load('tactician');
    fresh.addRelic(lens);
    expect(Game.stackCount('crit_lens')).toBe(1);
});

it('Tactician Attack consumes a primed Command bonus exactly once and previews it without spending it', async () => {
    load('tactician');
    for (let i = 0; i < 2; i++) ClassAbility.onEvent('dice_used', { type: 'TAC_ATTACK' });
    ClassAbility._activate('tact-dmg');
    expect(Game.calculateCardDamage(5, 'TAC_ATTACK', Game.enemy, { peek: true })).toBe(10);
    await play('TAC_ATTACK');
    expect(Game.enemy.currentHp).toBe(89);
    await play('TAC_ATTACK');
    expect(Game.enemy.currentHp).toBe(84);
});

it('Pulse Hammer doubles the first signature now and cannot prime a second crit', async () => {
    load('tactician', 'fusion_pulse_hammer');
    Game.runStats = {};
    expect(Game.calculateCardDamage(7, 'ATTACK', Game.enemy, { peek: true })).toBe(38);
    await play('SIGNATURE');
    expect(Game.enemy.currentHp).toBe(57);
    expect(Game.runStats.criticalHits).toBe(1);
    await play('TAC_ATTACK');
    expect(Game.enemy.currentHp).toBe(52);
    expect(Game.runStats.criticalHits).toBe(1);
});

it.each([[1, 25], [2, 37], [3, 59]])('Munitions Belt boosts tier %i signature preview and piercing damage', async (tier, expected) => {
    const player = load('annihilator', 'munitions_belt');
    player.signatureTier = tier;
    Game._syncSignatureDie();
    Game.enemy.shield = 20;
    const preview = Game._dieCombatDescription(die('SIGNATURE'), DICE_TYPES.SIGNATURE, null, Game.enemy);
    expect(preview).toContain('POWER · ' + expected);
    await play('SIGNATURE');
    expect([100 - Game.enemy.currentHp, Game.enemy.shield]).toEqual([expected, 20]);
});

it('previews a charged signature without spending Overclock, then uses both bonuses once', async () => {
    const player = load('annihilator', 'munitions_belt');
    player.nextAttackMult = 2;
    ClassAbility.onEvent('heat_add', { amount: 50 });
    ClassAbility._activate('heat-vent');
    const preview = () => Game._dieCombatDescription(die('SIGNATURE'), DICE_TYPES.SIGNATURE, null, Game.enemy);
    expect(preview()).toContain('POWER · 69');
    expect(preview()).toContain('POWER · 69');
    await play('SIGNATURE');
    expect(Game.enemy.currentHp).toBe(31);
    expect(preview()).toContain('POWER · 25');
    await play('ANH_ATTACK');
    expect(Game.enemy.currentHp).toBe(18);
});

it.each(['observer_strike', 'shield_strip_attack'])('Precision Strike pays its bonus against a direct %s attack', async type => {
    const p = load('tactician');
    Game.enemy.nextIntents = [{ type, val: 15, target: p }];
    Game.rerolls = 0;
    await play('TAC_ATTACK', Game.enemy, true);
    expect([Game.enemy.currentHp, p.shield, Game.rerolls]).toEqual([91, 3, 1]);
});

it.each([[2, 15, 9, 0], [3, 22, 16, 3]])('Sentinel signature tier %i redirects only direct attacks and clears Thorns next turn', async (tier, shield, damage, thorns) => {
    const p = load('sentinel');
    const ally = new Minion(300, 700, 1, true);
    p.minions = [ally];
    p.signatureTier = tier;
    Game._syncSignatureDie();
    const attack = { type: 'multi_attack', hits: 3, val: 5, target: ally };
    const support = { type: 'heal', val: 1, target: Game.enemy };
    const area = { type: 'aoe_sweep', val: 5, target: ally };
    Game.enemy.nextIntents = [attack, support, area];
    await play('SIGNATURE');
    expect([p.shield, 100 - Game.enemy.currentHp, p.tempThorns || 0]).toEqual([shield, damage, thorns]);
    expect(attack.target).toBe(p);
    expect(support.target).toBe(Game.enemy);
    expect(area.target).toBe(ally);
    await Game.startTurn();
    expect(p.tempThorns).toBe(0);
    expect(Game._sigThornsActive).toBe(false);
});

it.each([[false, 21, 20], [true, 21, 31], [false, 110, 60]])('Fortress Strike carries Shield once, capped before Sentinel regeneration (Vault %s, Shield %i)', async (vault, shield, expected) => {
    const p = load('sentinel', ...(vault ? ['iron_vault'] : []));
    p.shield = shield;
    await play('SEN_ATTACK', Game.enemy, true);
    await Game.startTurn();
    expect(p.shield).toBe(expected);
    expect(p._fortressCarry).toBe(false);
    if (!vault) {
        await Game.startTurn();
        expect(p.shield).toBe(10);
    }
});

it.each([[10, 2], [11, 3]])('Bastion Protocol checks Shield after adding 5 (starting Shield %i)', async (shield, mana) => {
    const p = load('sentinel');
    p.mana = 0;
    p.shield = shield;
    p.currentHp = 50;
    await play('SEN_MANA', p, true);
    expect([p.mana, p.shield, p.currentHp]).toEqual([mana, shield + 5, 51]);
});

it('Class actions cannot spend Command during a reroll, a save problem or an open modal', () => {
    const p = load('tactician');
    for (let i = 0; i < 2; i++) ClassAbility.onEvent('dice_used', { type: 'TAC_ATTACK' });
    Game._rerollTimeout = 123;
    ClassAbility._activate('tact-shield');
    Game._rerollTimeout = null;
    Game._saveProblem = {};
    ClassAbility._activate('tact-shield');
    Game._saveProblem = null;
    const modal = document.createElement('dialog');
    modal.id = 'die-action-dialog';
    modal.open = true;
    document.body.appendChild(modal);
    ClassAbility._activate('tact-shield');
    expect(p.shield).toBe(0);
    modal.remove();
    ClassAbility._activate('tact-shield');
    expect(p.shield).toBe(8);
});

it('a deferred Summoner spawn cannot outlive the combat that requested it', async () => {
    const p = load('summoner');
    const count = p.minions.length;
    expect(count).toBeLessThan(p.maxMinions);
    const request = ClassAbility._spawnSummonerSpirit();
    Game._combatGen++;
    await request;
    expect(p.minions).toHaveLength(count);
});

it('Annihilator Attack consumes yellow vent and Plasma Cannon splashes only its stated fraction', async () => {
    load('annihilator');
    const other = extraEnemy();
    ClassAbility.onEvent('heat_add', { amount: 50 });
    ClassAbility._activate('heat-vent');
    expect(Game.calculateCardDamage(12, 'ANH_ATTACK', Game.enemy, { peek: true })).toBe(25);
    await play('ANH_ATTACK', Game.enemy, true);
    expect(Game.enemy.currentHp).toBe(72);
    expect(other.currentHp).toBe(95);
    expect(ClassAbility.getHeat()).toBe(15);
    expect(Game.calculateCardDamage(12, 'ANH_ATTACK', Game.enemy, { peek: true })).toBe(18);
});

it('Predator checks for Bleed and half health before the current hit', async () => {
    load('bloodstalker');
    Game.enemy.currentHp = 52;
    await play('BLD_ATTACK');
    expect(Game.enemy.currentHp).toBe(46);
    await play('BLD_ATTACK');
    expect(Game.enemy.currentHp).toBe(37);
});

it('Arcane Barrage caps Mana scaling and weakens the target for this enemy turn', async () => {
    const p = load('arcanist');
    p.mana = 9;
    await play('ARC_ATTACK', Game.enemy, true);
    expect(Game.enemy.currentHp).toBe(82);
    expect(Game.enemy.getEffectiveDamage(20)).toBe(10);
    await Game.startTurn();
    expect(Game.enemy.getEffectiveDamage(20)).toBe(20);
});

it('Wrath of the Wild heals once per living ally', async () => {
    const p = load('summoner');
    p.currentHp = 50;
    p.minions[0].currentHp = 0;
    await play('SUM_ATTACK', Game.enemy, true);
    expect([p.currentHp, Game.enemy.currentHp]).toEqual([51, 90]);
});

it('Living Fortress counters an attack on an ally once per intent, then expires', async () => {
    const p = load('summoner');
    await play('SUM_DEFEND', p, true);
    Game.turnCount = 1;
    p.minions.forEach((ally) => {
        ally.dmg = 0;
    });
    Game.enemy.nextIntents = [{ type: 'multi_attack', hits: 2, val: 1, effectiveVal: 1, target: p.minions[0] }];
    const damage = vi.spyOn(Game.enemy, 'takeDamage');
    const turn = Game.endTurn();
    await renderFor(7e3);
    await turn;
    expect(damage.mock.calls.filter(([amt]) => amt === 1)).toHaveLength(1);
    expect(p.minions.every((ally) => !ally.tempThorns)).toBe(true);
});

it.each([
    ['sentinel', 'SEN_DEFEND', 6],
    ['arcanist', 'ARC_DEFEND', 8],
    ['summoner', 'SUM_DEFEND', 4]
])('%s uses its own base Defend values', async (cls, type, shield) => {
    const p = load(cls);
    await play(type, p);
    expect(p.shield).toBe(shield);
});

it.each([
    [[], 0, 0],
    [['iron_lung'], 5, 0],
    [['fusion_voltaic_bulwark'], 8, 3],
    [['fusion_voltaic_bulwark', 'iron_lung'], 13, 4]
])('Sanguine Pact grants only the earned first Defend bonuses for %j', async (modules, shield, rerolls) => {
    const p = load('bloodstalker', ...modules);
    p.currentHp = 18;
    Game.rerolls = 0;
    await play('BLD_DEFEND', p);
    expect([p.currentHp, p.shield, Game.rerolls]).toEqual([21, shield, rerolls]);
    await play('BLD_DEFEND', p, true);
    expect([p.currentHp, p.shield, Game.rerolls]).toEqual([26, shield, rerolls]);
});

it.each([[false, 1, 6], [false, 2, 12], [true, 2, 6]])(
    'siphons actual HP lost with decoy=%s and level=%i', (isDecoy, level, healed) => {
        const p = load('bloodstalker');
        const ally = new Minion(300, 500, 1, true);
        Object.assign(ally, { isDecoy, level, maxHp: 6, currentHp: 6 });
        p.minions.push(ally);
        p.currentHp = 18;
        ally.takeDamage(40, Game.enemy);
        expect(p.currentHp).toBe(18 + healed);
    }
);

it('a refreshed Iron Lung cannot cancel Voltaic Bulwark', async () => {
    const p = load('tactician', 'fusion_voltaic_bulwark', 'iron_lung');
    await play('TAC_DEFEND', p);
    expect([p.shield, Game.rerolls]).toEqual([18, 8]);
    await play('TAC_DEFEND', p);
    expect([p.shield, Game.rerolls]).toEqual([23, 10]);
});

it('Toxic Coil applies its first Poison tick and still arcs after a lethal minion hit', async () => {
    load('tactician', 'fusion_toxic_coil');
    await Game.startTurn();
    expect(Game.enemy.currentHp).toBe(78);
    expect(Game.enemy.hasEffect('poison')).toMatchObject({ val: 4, duration: 2 });
    const other = extraEnemy();
    other.currentHp = 1;
    Game.comboFlurry = Game.comboDoubleStrike = false;
    await play('TAC_ATTACK', other);
    expect(Game.enemy.currentHp).toBe(73);
});

it('Flux Cycler heals per actual point gained up to 8 HP per turn', async () => {
    const p = load('tactician', 'fusion_flux_cycler');
    p.mana = 0;
    p.currentHp = 50;
    await Game.startTurn();
    expect([p.mana, p.currentHp]).toEqual([2, 54]);
    Game.gainMana(3);
    expect(p.currentHp).toBe(58);
    Game.gainMana(1);
    expect(p.currentHp).toBe(58);
    await Game.startTurn();
    expect(p.currentHp).toBe(62);
});

it('a lethal inverted Flux Regen cannot roll a new hand', async () => {
    const p = load('arcanist', 'recycle_bin');
    p.mana = 0;
    p.currentHp = 1;
    p.effects.push({ id: 'reality_shift', duration: 2, val: 1 });
    const roll = vi.spyOn(Game, 'rollDice');
    await Game.startTurn();
    expect(roll).not.toHaveBeenCalled();
    expect(Game.currentState).toBe(STATE.GAMEOVER);
});

it('Amputation, Thanatos and Jammer never reduce the hand below 3 dice', async () => {
    const p = load('arcanist', 'c_amputation', 'c_thanatos');
    const other = extraEnemy();
    other.takeDamage(101, p);
    Game.enemy.affixes = ['Jammer'];
    await Game.startTurn();
    expect(Game.dicePool).toHaveLength(3);
});

it('Defend bonuses and Poison describe fixed durations and thresholds accurately', () => {
    load('tactician');
    expect(Game.getRelicDescription(byId('venom_edge'), 4)).toContain('8 damage per turn for 3 turns');
    expect(Game.getRelicDescription(byId('kinetic_battery'), 2)).toContain('5 shields gained grants +2');
    expect(Game.getRelicDescription(byId('titan_module'), 4)).toContain('×2.44');
});

it('a valid Spark Battery reroll pays once after rejected attempts', () => {
    const p = load('tactician', 'spark_battery');
    p.mana = 0;
    Game.dicePool = [];
    Game.rerollDice();
    expect(p.mana).toBe(0);
    Game.dicePool = [die('TAC_DEFEND')];
    Game.rerollDice();
    expect(p.mana).toBe(1);
    vi.advanceTimersByTime(1200);
    Game.rerollDice();
    expect(p.mana).toBe(1);
});

it('a consumed free skill restores its normal discount and highlights a hand with no affordable moves', async () => {
    const p = load('arcanist', 'echo_chamber', 'hex_fragment');
    p.mana = 0;
    await play('CONSTRICT');
    Game.dicePool = [die('CONSTRICT')];
    Game.renderDiceUI.mockRestore();
    Game.renderDiceUI();
    const item = document.querySelector('.die');
    expect(item.querySelector('.die-cost')?.textContent).toBe('2');
    expect(item.classList.contains('die--unaffordable')).toBe(true);
    expect(document.querySelector('#btn-end-turn').classList.contains('no-moves-pulse')).toBe(true);
});
