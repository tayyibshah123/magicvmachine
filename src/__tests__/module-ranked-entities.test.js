import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Game } from '../game.js';
import { Minion } from '../entities/minion.js';
import { setupCombatFixture, teardownCombatFixture } from './helpers/combat-fixture.js';

beforeEach(() => {
    setupCombatFixture({
        profiles: ['cosmetics', 'ui', 'terminal-observers', 'class-events'],
        game: { _moduleFight: {}, _salvageKills: 0, _thanatosDebt: false }
    });
    vi.spyOn(Math, 'random').mockReturnValue(0.9);
});
afterEach(teardownCombatFixture);

function equip(ranks) {
    const player = Game.player;
    player.moduleProgress = {};
    player.relics = Object.entries(ranks).map(([id, rank]) => ({ id, rank }));
    Game.invalidateStackCache();
    return player;
}

function hostile(hp = 40) {
    const ally = new Minion(0, 0, Game.enemy.minions.length + 1, false);
    ally.currentHp = ally.maxHp = hp;
    Game.enemy.minions.push(ally);
    return ally;
}

it('charges the revised Quantum Core price on pickup and clamps current HP', () => {
    const player = equip({});
    player.addRelic({ id: 'c_quantum_core', name: 'Quantum Core' });
    expect([player.currentHp, player.maxHp]).toEqual([90, 90]);
});

it('keeps one corrupted pickup cost or bonus even if a second award is attempted', () => {
    const p = equip({});
    for (const id of ['c_quantum_core', 'c_void_siphon', 'c_unstable_core', 'c_overclock']) {
        p.addRelic({ id, name: id });
        p.addRelic({ id, name: id });
    }
    expect([p.relics.length, p.maxHp, p.baseMana]).toEqual([4, 85, 7]);
});

it('charges blockable tolls exactly and prevents reflections even under enemy blind', () => {
    const p = equip({ c_mirror_shard: 0, c_entropy: 0, spike_armor: 2, hologram: 2 });
    p.traits.vulnerable = true;
    p.incomingDamageMult = 3;
    p.shield = 1;
    Game.enemy.blindProtocol = true;
    Game.enemy.blindRate = 1;
    p.takeDamage(3, null, false, false, { cause: 'toll' });
    expect([p.shield, p.currentHp, Game.enemy.currentHp]).toEqual([0, 98, 100]);
    expect(Game._moduleFight.hologramUsed).toBeFalsy();
});

it('saves the guaranteed dodge for an attacker and resolves it before armour, Shield and Firewall', () => {
    const p = equip({ hologram: 2, reflection_glass: 3, firewall: 1 });
    p.shield = 10;
    p.armorPlating = 1;
    p.takeDamage(2, null, false, false, { cause: 'toll' });
    expect(p.shield).toBe(8);
    const attacker = hostile();
    const roll = vi.spyOn(Game, '_luckyChance').mockReturnValue(false);
    p.takeDamage(50, attacker);
    expect(roll).not.toHaveBeenCalled();
    expect([attacker.currentHp, Game.enemy.currentHp]).toEqual([24, 100]);
    expect([p.armorPlating, p.shield, p._firewallTriggersUsed || 0]).toEqual([1, 12, 0]);
    p.takeDamage(10, attacker);
    expect(roll).toHaveBeenCalledWith(0.2);
    expect(p.shield).toBe(11);
});

it.each([[0, 12, 1], [1, 16, 2]])('uses Firewall rank %i only on 20 or more unblocked damage', (rank, block, charges) => {
    const p = equip({ firewall: rank });
    p.shield = 5;
    p.takeDamage(24, Game.enemy);
    expect(p._firewallTriggersUsed || 0).toBe(0);
    for (let i = 0; i < charges; i++) {
        const before = p.currentHp;
        p.takeDamage(20 + p.shield, Game.enemy);
        expect([p.shield, before - p.currentHp]).toEqual([block, 20 - block]);
    }
    p.takeDamage(20 + block, Game.enemy);
    expect(p.shield).toBe(0);
    expect(p._firewallTriggersUsed).toBe(charges);
});

it('spends Lens on the next unblocked hostile hit only', () => {
    const p = equip({ glass_lens: 1 });
    p._glassLensIncomingDebt = 1;
    p.takeDamage(2);
    p.addShield(5);
    p.takeDamage(5, Game.enemy);
    expect(p._glassLensIncomingDebt).toBe(1);
    p.takeDamage(2, Game.enemy);
    expect([p.currentHp, p._glassLensIncomingDebt]).toEqual([95, 0]);
});

it.each([['rebound', 7, 100], ['backlash', 2, 92]])('pays Nano %s once and Coolant after spill once a turn', (perk, shield, hp) => {
    const p = equip({ nano_shield: 3, coolant_loop: 3 });
    p.hasRelic('nano_shield').perk = perk;
    p.shield = 12;
    p.takeDamage(20, Game.enemy);
    expect([p.currentHp, p.shield, Game.enemy.currentHp]).toEqual([97, shield, hp]);
    p.takeDamage(shield + 1, Game.enemy);
    expect([p.currentHp, p.shield, Game.enemy.currentHp]).toEqual([96, 0, hp]);
    Game.turnCount++;
    p.shield = 1;
    p.takeDamage(2, Game.enemy);
    expect([p.currentHp, p.shield, Game.enemy.currentHp]).toEqual([100, 2, hp]);
});

it('lets a Kit rescue a lethal break before Bramble heals and never revives a corpse with Bramble alone', () => {
    const p = equip({ emergency_kit: 0, fusion_bramble_cycle: 0 });
    p.currentHp = 2;
    p.shield = 5;
    p.takeDamage(10, Game.enemy);
    expect(p.currentHp).toBe(35);
    Game.turnCount++;
    p.shield = 5;
    p.takeDamage(50, Game.enemy);
    expect(p.currentHp).toBe(0);
});

it('saves the Kit when Reality Shift would invert the emergency heal', () => {
    const p = equip({ emergency_kit: 0 });
    p.currentHp = 10;
    p.addEffect('reality_shift', 1, 0);
    p.takeDamage(2, Game.enemy);
    expect(p.currentHp).toBe(8);
    expect(p.hasRelic('emergency_kit')).toBeTruthy();
});

it.each([['spike_armor', 2, 10, 5], ['fusion_reflective_plating', 0, 6, 1]])(
    'uses actual hostile HP loss for %s and its secondary hit without returning enemy reflections',
    (id, rank, returned, splash) => {
        const p = equip({ [id]: rank });
        const other = hostile();
        p.takeDamage(2);
        p.takeDamage(2, Game.enemy, false, false, { cause: 'reflection' });
        expect(Game.enemy.currentHp).toBe(100);
        p.shield = 5;
        p.takeDamage(25, Game.enemy);
        expect([Game.enemy.currentHp, other.currentHp]).toEqual([100 - returned, 40 - splash]);
    }
);

it('limits a lethal overkill return to the HP actually lost', () => {
    const p = equip({ spike_armor: 2 });
    p.currentHp = 4;
    p.takeDamage(50, Game.enemy);
    expect(Game.enemy.currentHp).toBe(98);
});

it('scales Retaliator to half maximum HP rounded up and gives Wounded Beast only one counter per hit', () => {
    const p = equip({ retaliator: 2 });
    p.maxHp = p.currentHp = 31;
    p.takeDamage(15, Game.enemy);
    expect(Game.enemy.currentHp).toBe(100);
    p.currentHp = 31;
    p.takeDamage(16, Game.enemy);
    expect([Game.enemy.currentHp, p.shield]).toEqual([80, 5]);
    equip({ fusion_wounded_beast: 0 });
    p.maxHp = p.currentHp = 100;
    p.takeDamage(25, Game.enemy);
    p._woundedBeastActive = true;
    p.takeDamage(20, Game.enemy);
    expect(Game.enemy.currentHp).toBe(40);
});

it.each(['kinetic_battery', 'fusion_voltaic_bulwark'])('uses actual Shield for %s with a two-reroll limit each turn', id => {
    const p = equip({ [id]: 0, c_mirror_shard: 0 });
    p.addShield(10, { silent: true });
    expect([p.shield, Game.rerolls]).toEqual([8, 2]);
    p.addShield(6);
    expect([p.shield, Game.rerolls]).toEqual([12, 2]);
    p.addShield(20);
    expect(Game.rerolls).toBe(4);
    Game.turnCount++;
    p.addShield(7);
    expect(Game.rerolls).toBe(5);
});

it('never returns a self-cost with Mirror Shard and leaves allied Shield unaffected', () => {
    const p = equip({ c_mirror_shard: 0 });
    p.takeDamage(6);
    expect(Game.enemy.currentHp).toBe(100);
    p.takeDamage(6, Game.enemy);
    expect(Game.enemy.currentHp).toBe(97);
    const ally = new Minion(0, 0, 1, true);
    ally.addShield(10);
    expect(ally.shield).toBe(10);
});

it('preserves a partial pierce through a miss, then spends it on the first connected Belt hit', () => {
    const p = equip({ munitions_belt: 2 });
    const hit = { ignoreShield: 5, beltPierce: true };
    Game.enemy.invincibleTurns = 1;
    Game.enemy.shield = 8;
    Game.enemy.takeDamage(6, p, false, false, hit);
    expect(hit.connected).toBeFalsy();
    Game.enemy.invincibleTurns = 0;
    Game.enemy.takeDamage(6, p, false, false, hit);
    expect([Game.enemy.currentHp, Game.enemy.shield, hit.connected, hit.ignoreShield]).toEqual([97, 5, true, 0]);
    Game.enemy.takeDamage(6, p, false, false, hit);
    expect(Game.enemy.currentHp).toBe(96);
});

it('retains additive Poison and Overcharge durations on older runs', () => {
    Game.player.moduleProgress = null;
    for (const id of ['poison', 'overcharge']) {
        Game.enemy.addEffect(id, 2, 1);
        Game.enemy.addEffect(id, 3, 1);
        expect(Game.enemy.hasEffect(id).duration).toBe(5);
    }
});

it('charges the Belt once even against a Phase shield', () => {
    const p = equip({ munitions_belt: 2 });
    const hit = { ignoreShield: 5, beltPierce: true };
    Game.enemy.affixes = ['Phase'];
    Game.enemy.shield = 8;
    Game.enemy.takeDamage(6, p, false, false, hit);
    expect([Game.enemy.shield, Game.enemy.currentHp]).toEqual([5, 97]);
    expect([hit.connected, hit.ignoreShield, Game._moduleFight.beltSpent]).toEqual([true, 0, true]);
});

it('refreshes Overcharge and Poison, with one immediate Venom tick per turn', () => {
    equip({ venom_edge: 1, kindling: 2 });
    const e = Game.enemy;
    e.addPlayerBleed(2, 2);
    e.addPlayerPoison(3, 3, true);
    e.addPlayerPoison(3, 3, true);
    e.addPlayerPoison(3, 3, true);
    expect(e.currentHp).toBe(94);
    expect(e.hasEffect('poison').duration).toBe(3);
    e.addEffect('overcharge', 3, 0);
    e.addEffect('overcharge', 3, 0);
    expect(e.hasEffect('overcharge').duration).toBe(3);
    expect(e._incomingPower(10, Game.player)).toBe(15);
});

it('boosts owned effects only and never amplifies Overheal Rot', () => {
    const p = equip({ kindling: 2 });
    p.addEffect('bleed', 1, 2);
    p.updateEffects();
    expect(p.currentHp).toBe(98);
    Game.enemy.addEffect('poison', 1, 2);
    Game.enemy.updateEffects();
    expect(Game.enemy.currentHp).toBe(98);
    Game.enemy.addPlayerBleed(1, 2);
    Game.enemy.updateEffects();
    expect(Game.enemy.currentHp).toBe(94);
});

it('credits a lethal Poison tick and spreads it to one survivor', () => {
    const p = equip({ venom_edge: 1, med_dispenser: 2, c_thanatos: 0 });
    p.currentHp = 40;
    p.addEffect('bleed', 2, 2);
    const m = hostile(3);
    m.addPlayerPoison(3, 3, true);
    m.updateEffects();
    expect(p.currentHp).toBe(45);
    expect(p.hasEffect('bleed')).toBeFalsy();
    expect(Game.enemy.hasEffect('poison')).toMatchObject({ duration: 3, val: 3, playerOwned: true });
    expect([Game.techFragments, Game._thanatosDebt]).toEqual([20, true]);
});

it('credits lethal Bleed and turns the final Predator reroll into healing', () => {
    const p = equip({ predators_mark: 2, vermilion_hunger: 1 });
    p.traits.bloodTierPerKill = 1;
    p.currentHp = 30;
    const m = hostile(1);
    m.addPlayerBleed(1, 2);
    m.updateEffects();
    expect([p.currentHp, p.bloodTier, Game.rerolls]).toEqual([37, 2, 3]);
    expect(Game.enemy.hasEffect('bleed')).toMatchObject({ val: 2, duration: 2 });
    Game.enemy.currentHp = 1;
    Game.enemy.updateEffects();
    expect([p.currentHp, p.bloodTier, Game.rerolls]).toEqual([46, 4, 3]);
});

it('limits Med and Siphon to three kills, Thanatos to two and still pays the finishing Siphon heal', () => {
    const p = equip({ med_dispenser: 0, siphon_blade: 1, c_thanatos: 0 });
    p.currentHp = 10;
    p.mana = 0;
    const ally = new Minion(0, 0, 1, true);
    hostile(1).takeDamage(1, ally);
    hostile(1).takeDamage(1, null, false, false, { cause: 'bomb_bot' });
    hostile(1).takeDamage(1, null, false, false, { playerOwned: true });
    hostile(1).takeDamage(1, p);
    expect([p.currentHp, p.mana, Game.techFragments]).toEqual([34, 7, 40]);
    Game.enemy.takeDamage(120, p);
    expect([p.currentHp, p.mana, Game.techFragments]).toEqual([36, 7, 40]);
});

it('fires one Brutalize explosion on a reflected kill, even when that explosion kills another minion', () => {
    const p = equip({ spike_armor: 0, brutalize: 1, med_dispenser: 0 });
    p.currentHp = 50;
    const attacker = hostile(1);
    hostile(4);
    const explosion = vi.spyOn(Game, 'triggerBrutalize');
    p.takeDamage(5, attacker);
    expect(explosion).toHaveBeenCalledTimes(1);
    expect([Game.enemy.currentHp, p.currentHp, p.shield]).toEqual([75, 51, 4]);
});

it('counts a linked minion kill once and prevents an explosion from starting another down the link', () => {
    const p = equip({ brutalize: 0, med_dispenser: 0, salvage_protocol: 0 });
    Game.enemy.name = 'NULL_POINTER';
    Game.enemy.voidShared = true;
    p.currentHp = 50;
    const primary = hostile(25);
    const linked = hostile(3);
    linked.shield = 20;
    const explosion = vi.spyOn(Game, 'triggerBrutalize');
    primary.takeDamage(6, p);
    expect(explosion).toHaveBeenCalledTimes(1);
    expect([p.currentHp, Game._salvageKills, Game.enemy.minions.length]).toEqual([56, 2, 0]);
});

it('consumes a curse immediately when it detonates and credits the kill', () => {
    const p = equip({ voodoo_doll: 1, med_dispenser: 1 });
    p.currentHp = 40;
    const target = hostile();
    const curse = target.addEffect('voodoo', 2, 150);
    expect(target.applyVoodooExpiry(curse)).toBe(true);
    expect(target.hasEffect('voodoo')).toBeFalsy();
    expect(p.currentHp).toBe(44);
});

it('keeps both Wisp Engine parts and the Warden identity for Phalanx, including later summons', () => {
    equip({ phalanx_drive: 1, fusion_wisp_engine: 0, fusion_aegis_field: 0 });
    Game.turnCount = 0;
    const opener = new Minion(0, 0, 1, true);
    expect([opener.currentHp, opener.dmg, opener.shield]).toEqual([8, 4, 0]);
    Game.turnCount++;
    const ally = new Minion(0, 0, 2, true);
    expect([ally.currentHp, ally.dmg, ally.shield]).toEqual([13, 4, 5]);
});

it('adds Neural Link Shield only to the first ally and Warden Shield only to later summons', () => {
    equip({ neural_link: 1, warden_protocol: 2 });
    Game.turnCount = 0;
    const first = new Minion(0, 0, 1, true);
    Game.turnCount++;
    const next = new Minion(0, 0, 2, true);
    expect([first.currentHp, first.dmg, first.shield, next.shield]).toEqual([7, 5, 5, 3]);
});

it('applies Vitality to Bait and reserves only the advertised number of single-target attacks', () => {
    const p = equip({ bait_drone: 2, wisp_hp: 3 });
    const bait = new Minion(0, 0, 1, true, 1, { decoyHp: 15 });
    p.minions.push(bait);
    expect([bait.maxHp, bait.dmg, bait.shield]).toEqual([25, 0, 9]);
    Game.enemy.isBoss = true;
    Game.enemy.bossData = { actionsPerTurn: 4 };
    vi.spyOn(Game.enemy, 'generateSingleIntent')
        .mockReturnValueOnce({ type: 'attack', val: 8, isAOE: true, target: p })
        .mockImplementation(() => ({ type: 'attack', val: 8, target: p }));
    Game.enemy.decideTurn();
    expect(Game.enemy.nextIntents.map(intent => intent.target === bait)).toEqual([false, true, true, false]);
    expect(bait.interceptions).toBe(2);
});

it('keeps legacy copies and four-stack fusions for older saves', () => {
    const p = Game.player;
    p.relics = [{ id: 'coolant_loop', fused: true }, { id: 'med_dispenser' }, { id: 'med_dispenser' }];
    Game.invalidateStackCache();
    p.currentHp = 30;
    p.shield = 5;
    p.takeDamage(7, Game.enemy);
    expect(p.currentHp).toBe(36);
    hostile(1).takeDamage(1, p);
    expect(p.currentHp).toBe(42);
});
