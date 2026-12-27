import { describe, expect, it, vi } from 'vitest';
import { chooseRest, combatAction, rewardScore } from '../../scripts/campaign/strategy.mjs';

const defend = { type: 'BLD_DEFEND', cost: 0, slot: 'defend', target: 'self' };
const summon = { type: 'BLD_MINION', cost: 0, slot: 'minion', target: 'any' };
const attack = { type: 'BLD_ATTACK', cost: 0, slot: 'attack', target: 'enemy', power: 6 };
const meteor = { type: 'METEOR', cost: 5, target: 'enemy', power: 50 };
const control = { type: 'CONSTRICT', cost: 3, target: 'enemy' };
const tributes = { minor: { cost: 2 }, major: { cost: 7, power: 20 }, grand: { cost: 15, power: 40 } };

function state(overrides = {}) {
    return {
        classId: 'bloodstalker', sector: 3, turn: 18, hp: 51, max: 51, mana: 4, shield: 8, rerolls: 3,
        blood: { risk: 57, tributes: {}, firstDefend: true }, enemyShield: 0, incoming: 99,
        enemy: { name: 'THE COMPILER', hp: 54, boss: true, affixes: [] },
        hostiles: [], allies: 0, maxAllies: 3, companions: [], upgrades: [], relics: ['iron_lung'],
        dice: [defend], ...overrides
    };
}

async function play(s, used = 0) {
    const click = vi.fn();
    const result = await combatAction(s, { visible: async () => true, click, log: vi.fn() }, used);
    return result.kind === 'ability' ? click.mock.calls[0][0] : result;
}

describe('Bloodstalker campaign decisions', () => {
    it('avoids buying dependent Glass or duplicate dodge and prioritises real upgrades', () => {
        const s = state({ relics: [] });
        const glass = 'Reflection Glass Requires Hologram. Each dodge deals 8 DMG to the attacker.';
        expect(rewardScore(glass, s)).toBe(0);
        expect(rewardScore('FUSE: ' + glass, s)).toBe(0);
        expect(rewardScore('Tidal Recycler', s)).toBe(0);
        expect(rewardScore('Hologram', s)).toBeGreaterThan(rewardScore('Nano-Shield', s));
        s.relics.push('hologram');
        expect(rewardScore(glass, s)).toBeGreaterThan(rewardScore('Hologram', s));
        expect(rewardScore('Crimson Cascade', s)).toBeGreaterThan(rewardScore(glass, s));
        expect(rewardScore('Starfall', s)).toBeGreaterThan(rewardScore('Crimson Cascade', s));
    });

    it('uses early Tinkers, keeps healing available, then fills out the build', () => {
        const s = state({ sector: 1, upgrades: ['BLD_DEFEND'] });
        expect(chooseRest(s)).toBe('tinker');
        expect(chooseRest({ ...s, hp: 20 })).toBe('sleep');
        s.upgrades.push('BLD_ATTACK');
        expect(chooseRest(s)).toBe('module');
        expect(chooseRest({ ...s, sector: 2 })).toBe('tinker');
    });

    it('rerolls the last full-health Defend from attempt 10 when even Iron Lung cannot prevent death', async () => {
        expect(await play(state())).toEqual({ kind: 'reroll' });
        expect(await play(state({ blood: { risk: 53, tributes: {}, firstDefend: true } }))).toMatchObject({ die: defend });
        expect(await play(state({ dice: [control, defend], incoming: 0 }))).toMatchObject({ die: control });
    });

    it('protects the only Eye Lock counter even when the first die will be nullified', async () => {
        const s = state({ sector: 1, phase: 2, dice: [summon, attack], enemy: {
            name: 'THE PANOPTICON', hp: 120, boss: true, affixes: [], nullify: true
        } });
        expect(await play(s)).toMatchObject({ die: attack });
        s.enemy.nullify = false;
        expect(await play(s)).toMatchObject({ die: summon });
    });

    it('targets Mechs with Meteor unless a direct strike can finish the fight', async () => {
        const mech = { name: 'Bolster Mech', hp: 200 };
        const s = state({ hostiles: [mech], dice: [meteor], mana: 5 });
        expect(await play(s)).toMatchObject({ die: meteor, target: mech });
        s.enemy.hp = 48;
        expect(await play(s)).toMatchObject({ die: meteor, target: s.enemy });
    });

    it('can chip a fresh Mirror with a small attack while avoiding lethal reflection', async () => {
        const s = state({ sector: 1, hp: 35, max: 35, mana: 5, shield: 0, dice: [attack, meteor],
            blood: { risk: 4, tributes }, enemy: { hp: 104, kind: 'mirror', affixes: [] } });
        expect(await play(s)).toMatchObject({ die: attack });
        s.hp = 8;
        expect(await play(s)).toEqual({ kind: 'reroll' });
        s.hp = 35;
        s.dice = [meteor];
        expect(await play(s)).toEqual({ kind: 'reroll' });
    });

    it('chooses the cheapest lethal Tribute or a safe Grand and respects Recompile and Reality Shift', async () => {
        const s = state({ dice: [attack, defend], blood: { risk: 0, tributes } });
        expect(await play(s)).toContain('tribute-grand');
        s.blood.recompileSoon = true;
        expect(await play(s)).toMatchObject({ die: attack });
        s.enemy.hp = 18;
        expect(await play(s)).toContain('tribute-major');
        s.enemyShield = 15;
        expect(await play(s)).toContain('tribute-grand');
        s.realityShift = true;
        expect(await play(s)).toEqual({ kind: 'reroll' });
    });

    it('reserves Minor for a usable emergency reroll and respects the reroll limit', async () => {
        const s = state({ blood: { risk: 57, tributes }, rerolls: 0 });
        expect(await play(s)).toContain('tribute-minor');
        expect(await play(s, 5)).toMatchObject({ die: defend });
        expect(await play({ ...s, dice: [] })).toEqual({ kind: 'end' });
    });
});
