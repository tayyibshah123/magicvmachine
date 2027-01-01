import { describe, expect, it, vi } from 'vitest';
import { combatAction, rewardScore } from '../../scripts/campaign/strategy.mjs';

// Decision snapshots, including the observed hand immediately before each
// v1.15.7 loss. Real damage forecasting is covered by campaign-input.
const attack = { type: 'ANH_ATTACK', slot: 'attack', target: 'enemy', cost: 0, power: 26 };
const skill = { type: 'EARTHQUAKE', target: 'all_enemies', cost: 2, power: 11 };
const bot = { type: 'ANH_MINION', slot: 'minion', cost: 0 };
const mana = { type: 'ANH_MANA', slot: 'mana', cost: 0 };
const defend = { type: 'ANH_DEFEND', slot: 'defend', cost: 0 };
const signature = { type: 'SIGNATURE', target: 'enemy', power: 28, cost: 0, pierce: true };
const control = { type: 'CONSTRICT', target: 'enemy', cost: 3 };
const boss = { name: 'THE PANOPTICON', hp: 26, boss: true, affixes: [], floor: 0 };
const state = (overrides = {}) => ({
    classId: 'annihilator', hp: 9, max: 70, mana: 3, manaCap: 5, shield: 0, phase: 3, turn: 6,
    incoming: 56, risk: 28, blindRate: 0.35, sector: 1, enemy: boss, enemyShield: 0,
    allies: 0, maxAllies: 2, companions: [], hostiles: [], relics: [], upgrades: ['ANH_ATTACK'],
    rerolls: 0, rerollTokens: 1, rerollEarned: true, rerollReady: true, rerollCost: 0,
    dice: [attack, skill, bot, skill], ...overrides
});
const play = (s, count = 0) =>
    combatAction(s, { visible: async () => true, click: vi.fn(), log: vi.fn() }, count);

describe('Annihilator campaign decisions', () => {
    it('tries the 26 HP finish before rerolling in Blind Protocol and reassesses a miss', async () => {
        const s = state();
        const first = await play(s);
        expect(first).toMatchObject({ kind: 'die', die: attack, target: boss, lethal: ['ANH_ATTACK'] });
        expect(first.reason).toContain('Blind');
        const next = await play({ ...s, dice: [{ ...attack, used: true }, skill, bot, skill] });
        expect(next).toMatchObject({ kind: 'reroll', lethal: [] });
    });

    it('uses an affordable combination, respecting total Mana, piercing and phase thresholds', async () => {
        const s = state({ enemy: { ...boss, hp: 35 }, enemyShield: 2 });
        expect((await play(s)).lethal).toEqual(['ANH_ATTACK', 'EARTHQUAKE']);
        expect((await play({ ...s, mana: 1 })).lethal).toEqual([]);
        expect((await play(state({ dice: [signature], enemyShield: 90 }))).lethal).toEqual(['SIGNATURE']);
        expect((await play(state({ enemy: { ...boss, floor: 10 } }))).lethal).toEqual([]);
        expect((await play(state({ dice: [{ ...attack, playable: false }] }))).lethal).toEqual([]);
        expect((await play(state({ realityShift: true }))).lethal).toEqual([]);
    });

    it('offers a duplicate Mana to Analyse and reserves several dice for a defensive reroll at 25 HP', async () => {
        const s = state({
            hp: 25, max: 50, turn: 4, phase: 2, incoming: 36, risk: 45, blindRate: 0, mana: 2,
            enemy: { ...boss, nullify: true, hp: 144, floor: 59 }, eyeLock: true,
            rerollTokens: 0, rerollEarned: false, overflow: true,
            dice: [bot, signature, mana, mana, mana, mana]
        });
        expect(await play(s)).toMatchObject({ die: mana, lethal: [] });
        s.enemy.nullify = false;
        s.dice.pop();
        expect(await play(s)).toMatchObject({ die: mana });
        s.dice.pop();
        s.mana++;
        s.rerolls++;
        expect(await play(s)).toMatchObject({ die: signature });
        s.dice.splice(1, 1);
        s.rerollEarned = true;
        expect(await play(s)).toMatchObject({ kind: 'reroll', reason: expect.stringContaining('defence') });
        s.dice = [bot, control, defend];
        expect(await play(s)).toMatchObject({ die: control });
    });

    it('funds a Meteor finish instead of rerolling and respects the Mana cap', async () => {
        const meteor = { type: 'METEOR', target: 'enemy', cost: 5, power: 86, playable: false };
        const s = state({ mana: 4, dice: [mana, meteor], player: { x: 50, y: 80 } });
        expect(await play(s)).toMatchObject({ die: mana, target: s.player, lethal: ['ANH_MANA', 'METEOR'] });
        expect((await play({ ...s, manaCap: 4 })).lethal).toEqual([]);
    });

    it('protects the last rerollable face and respects limits, real HP risk and paid rolls', async () => {
        const s = state({ dice: [skill], rerolls: 1, hp: 25, incoming: 36, risk: 26 });
        expect((await play(s)).kind).toBe('reroll');
        expect((await play({ ...s, risk: 1 })).kind).toBe('die');
        expect((await play(s, 5)).kind).toBe('die');
        expect((await play({ ...s, rerollCost: 10, dice: [bot], allies: 2 })).kind).toBe('end');
        expect((await play({ ...s, rerollReady: false })).kind).toBe('die');
    });

    it('reserves the volley and extra reflected damage and prefers protected attacks or bots', async () => {
        const mirror = { kind: 'mirror', hp: 18, affixes: ['Reflector'] };
        const hit = { ...attack, reflect: 22 };
        const s = state({ enemy: mirror, dice: [hit], hp: 20, risk: 8 });
        expect((await play(s)).kind).toBe('reroll');
        expect((await play({ ...s, dice: [hit, bot] })).die).toBe(bot);
        expect((await play({ ...s, dice: [hit, bot, defend] })).die).toBe(defend);
        expect((await play({ ...s, shield: 40 })).die).toBe(hit);
        const reflected = { ...s, enemy: { ...mirror, hp: 104 }, dice: [{ ...hit, reflect: 10 }],
            hp: 8, shield: 20, risk: 5, remainingShield: 0 };
        expect((await play(reflected)).kind).toBe('reroll');
    });

    it('blocks before a finishing attack into Thorns, even without the Mirror or Reflector labels', async () => {
        const s = state({ hp: 3, risk: 0, dice: [{ ...attack, reflect: 4 }, defend] });
        expect(await play(s)).toMatchObject({ die: defend, lethal: [] });
        expect(await play({ ...s, hp: 8, dice: [defend], enemy: { ...boss, thorns: 4 },
            heat: 100, ventReady: true, ventPower: 30, ventCost: 5 })).toMatchObject({ die: defend });
    });

    it('uses a two-charge summon to break Eye Lock and prioritises protection over a short-lived bot', async () => {
        const s = state({ eyeLock: true, survivingAllies: 0, dice: [bot, defend] });
        expect((await play(s)).die).toBe(defend);
        expect((await play({ ...s, upgrades: ['ANH_MINION'] })).die).toBe(bot);
        const ally = { name: 'Bomb Bot · TNT', charges: 1, hp: 2 };
        expect((await play({ ...s, allies: 1, companions: [ally] })).target).toBe(ally);
    });

    it('stores Overclock before a Heat spike, avoids lethal Vent and takes a safe red finish', async () => {
        const s = state({ ventReady: true, heat: 70, ventBonus: 1.4, dice: [mana] });
        expect((await play(s)).ability).toBe('Overclock');
        expect((await play({ ...s, heat: 50, dice: [{ ...signature, power: 20 }] })).ability).toBe('Overclock');
        expect((await play({ ...s, overclock: 1.4 })).ability).toBeUndefined();
        const red = { ...s, heat: 95, ventBonus: 1, ventCost: 5, ventPower: 30 };
        expect((await play(red)).ability).toBe('Vent');
        expect((await play({ ...red, hp: 5 })).ability).toBeUndefined();
        expect((await play({ ...red, dice: [attack] })).die).toBe(attack);
    });

    it('values upgrades that work with the current build and deprioritises unusable effects', () => {
        const s = state();
        expect(rewardScore('Coolant Loop', s)).toBeGreaterThan(rewardScore('Tidal Recycler', s));
        expect(rewardScore('Reroll Chip', s)).toBe(0);
        expect(rewardScore('Reflection Glass Requires Hologram', s)).toBe(0);
        const synergy = state({ relics: ['mana_syphon', 'shield_gen', 'iron_vault'] });
        for (const name of ['Pressure Valve', 'Tidal Recycler', 'Kinetic Battery'])
            expect(rewardScore(name, synergy)).toBeGreaterThan(rewardScore(name, s));
    });

    it('reserves the Sector 1 shop budget if Starfall cannot be funded reliably', () => {
        const item = '-40% Legendary Starfall UPGRADES Meteor 3 hits instead of 1';
        const fresh = state({ baseMana: 3, mana: 6 });
        expect(rewardScore(item, fresh)).toBeLessThan(55);
        for (const name of ['Heavy Bomb Bot', 'Deflector Array', 'Power Cell', 'Mana Syphon'])
            expect(rewardScore(name, fresh)).toBeGreaterThan(rewardScore(item, fresh));
        expect(rewardScore('★ Rare Power Cell Max HP +10. 36 Fragments left 30 FRAGS', fresh)).toBeGreaterThanOrEqual(55);
        for (const build of [{ baseMana: 4, relics: ['mana_syphon'] }, { relics: ['fusion_flux_cycler'] },
            { upgrades: ['ANH_MANA'] }, { sector: 2 }, { classId: 'arcanist' }])
            expect(rewardScore(item, { ...fresh, ...build })).toBe(195);
    });
});
