import { describe, expect, it, vi } from 'vitest';
import { attemptResults, auditDecision, decisionRecorder } from '../../scripts/campaign/diagnostics.mjs';
import { createJourney } from '../../scripts/campaign/journey.mjs';

const state = {
    classId: 'annihilator', xp: 450, state: 'COMBAT', sector: 1, node: '11-0',
    turn: 6, phase: 3, hp: 9, mana: 3, shield: 0, incoming: 56, risk: 28, riskUncertain: true,
    enemy: { name: 'THE PANOPTICON', boss: true, hp: 26, assistActive: false },
    blindRate: 0.35, eyeLock: false, heat: 20, rerollTokens: 1, rerollCost: 0,
    dice: [{ type: 'ANH_ATTACK', id: 4, cost: 0, power: 26, playable: true }],
    intents: [{ type: 'attack', target: 'player', value: 28, hits: 2 }]
};

describe('campaign diagnostics', () => {
    it('keeps estimates and the visible hand even if a possible killing blow misses', () => {
        const rows = [];
        const log = decisionRecorder(row => rows.push(row));
        log.record(state, { kind: 'die', die: state.dice[0], target: state.enemy,
            reason: 'potential lethal', lethal: ['ANH_ATTACK'] }, 1, 0);
        log.observe({ ...state, damageLocked: true });
        expect(rows).toHaveLength(0);
        log.observe({ ...state, heat: 35 });
        log.observe(null);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            attempt: 1, xp: 450, die: 'ANH_ATTACK', dieId: 4, target: state.enemy.name,
            reason: 'potential lethal', lethal: ['ANH_ATTACK'],
            before: { enemyHp: 26, blindRate: 0.35, dice: state.dice, estimatedHpLoss: 28,
                riskUncertain: true, intents: state.intents, tokens: 1 },
            after: { enemyHp: 26, heat: 35 }
        });
    });

    it('records Vent, the reroll payment, replacement dice and an interrupted decision separately', () => {
        const rows = [];
        const log = decisionRecorder(row => rows.push(row));
        log.record({ ...state, heat: 60 }, {kind: 'ability', ability: 'vent', reason: 'boost'}, 1, 0);
        log.observe(state);
        log.record(state, {kind: 'reroll', reason: 'defence', lethal: ['ANH_ATTACK']}, 1, 0);
        const next = { ...state, rerollTokens: 0, dice: [{ type: 'ANH_DEFEND' }] };
        log.observe(next);
        log.record(next, {kind: 'end', reason: 'no rerolls'}, 1, 1);
        log.observe(null);
        expect(rows).toMatchObject([
            { kind: 'ability', ability: 'vent', before: {heat: 60}, after: {heat: 20} },
            { kind: 'reroll', before: {tokens: 1, rerollCost: 0}, after: {tokens: 0, dice: next.dice} },
            { kind: 'end', before: {usedRerolls: 1}, after: null }
        ]);
        expect(rows[1].flags.declinedFinish).toMatchObject([{ type: 'ANH_ATTACK', power: 26 }]);
        expect(log.totals.decisions).toBe(3);
    });

    it('flags declined damage without calling a reflection safe or a phase change a kill', () => {
        const before = { ...state, enemyHp: 18, enemyShield: 14, heat: 100,
            dice: [{ id: 0, type: 'ANH_ATTACK', power: 31, reflect: 27, playable: true }] };
        const audit = opts => auditDecision({ kind: 'end', classId: 'annihilator', before: { ...before, ...opts } });
        expect(audit({})).toEqual({ autoVentPending: true });
        expect(audit({ enemyShield: 0 })).toMatchObject({ declinedFinish: [{ reflect: 27 }] });
        for (const opts of [{ enemyFloor: 10 }, { nullify: true }, { realityShift: true }])
            expect(audit({ enemyShield: 0, ...opts }).declinedFinish).toBeUndefined();
    });

    it('flags the uncertain damage of a new summon without guessing its target', () => {
        const rows = [];
        const log = decisionRecorder(row => rows.push(row));
        log.record({ ...state, risk: 0, riskUncertain: false, intents: [{type: 'summon'}] },
            { kind: 'end' }, 1, 0);
        log.observe({ ...state, hp: 6 });
        expect(rows[0].before).toMatchObject({ estimatedHpLoss: 0, riskUncertain: true });
    });

    it('captures Eye Lock exposure without comparing the following turn to the current one', () => {
        const rows = [];
        const log = decisionRecorder(row => rows.push(row));
        const before = { ...state, phase: 1, risk: 15, enemy: { ...state.enemy, hp: 150, floor: 149 } };
        const after = { ...state, phase: 2, risk: 37, enemy: { ...state.enemy, hp: 149, floor: 59 } };
        log.record(before, { kind: 'die', die: state.dice[0] }, 1, 0);
        log.observe(after);
        log.record(before, { kind: 'end' }, 1, 0);
        log.observe({ ...after, turn: before.turn + 1 });
        expect(rows[0].flags.eyeLockStarted).toEqual({ atEndTurn: false, bossHpLost: 1,
            forecastBefore: 15, forecastAfter: 37 });
        expect(rows[1].flags.eyeLockStarted.atEndTurn).toBe(true);
        expect(rows[1].before.riskUncertain).toBe(true);
        expect(rows[1].flags.eyeLockStarted.forecastAfter).toBeUndefined();
        expect(log.totals.eyeLockStarted).toBe(2);
    });

    it('distinguishes a fresh profile, earned upgrades and actual adaptive boss assistance', () => {
        const boss = { sector: 1, boss: state.enemy.name, bossMaxHp: 300, bossEntryXp: 450, bossAssisted: false };
        const attempts = [
            { attempt: 1, xpStart: 0, xpEnd: 450, status: 'defeat', meta: [], sectors: [boss] },
            { attempt: 2, xpStart: 450, xpEnd: 800, status: 'defeat', meta: ['m_life'],
                sectors: [{ ...boss, bossEntryXp: 800 }] },
            { attempt: 3, xpStart: 800, xpEnd: 1150, status: 'defeat', meta: ['m_life'],
                sectors: [{ ...boss, bossEntryXp: 1150 }] },
            { attempt: 4, xpStart: 1150, xpEnd: 1700, meta: ['m_life'],
                sectors: [{ ...boss, bossEntryXp: 1500, bossMaxHp: 270, bossAssisted: true }, {sector: 2}] }
        ];
        const rows = attemptResults(attempts, 'checkpoint');
        expect(rows[0]).toMatchObject({firstClassAttempt: true, clearedSectorOne: false, status: 'defeat'});
        expect(rows[1]).toMatchObject({firstClassAttempt: false, xpStart: 450, bosses: [{assisted: false}]});
        expect(rows[3]).toMatchObject({status: 'checkpoint', clearedSectorOne: true, xpEnd: 1700,
            bosses: [{assisted: true, hp: 270, xp: 1500}]});
        expect(attempts[3].status).toBeUndefined();
    });

    it('buys protection and keeps the remaining fragments when only an unsupported Starfall is offered', async () => {
        const s = { ...state, baseMana: 3, frags: 236, relics: [], upgrades: ['ANH_ATTACK'] };
        const menu = vi.fn().mockResolvedValueOnce(['Starfall', 'Heavy Bomb Bot', 'Mana Core'])
            .mockResolvedValue(['Starfall']);
        const tap = vi.fn(), log = vi.fn();
        const journey = createJourney({
            page: { locator: () => ({ allTextContents: menu, nth: i => ({ tap: () => tap(i) }) }) },
            controls: { inspect: async () => ({ ...s, frags: 20 }), click: vi.fn() }, log, screenshot: vi.fn()
        });
        await journey.shop(s);
        expect(tap).toHaveBeenCalledTimes(1);
        expect(tap).toHaveBeenCalledWith(1);
        expect(log).toHaveBeenCalledWith('shop declined', expect.objectContaining({ reason: 'below threshold',
            baseMana: 3, frags: 20, declined: [expect.objectContaining({ text: 'Starfall' })] }));
    });

    it.each([66, 68])('uses a spare %i fragments for Power Cell even above 45 max HP', async frags => {
        const s = { ...state, max: 50, hp: 50, frags, relics: [], upgrades: [] };
        const menu = vi.fn().mockResolvedValueOnce([
            'Epic Minion Core Start with an extra ally with 5 Shield. 60 FRAGS',
            'Rare Power Cell Max HP +10. 30 FRAGS'
        ]).mockResolvedValue([]);
        const tap = vi.fn(), log = vi.fn();
        const journey = createJourney({
            page: { locator: () => ({ allTextContents: menu, nth: i => ({ tap: () => tap(i) }) }) },
            controls: { inspect: async () => ({ ...s, frags: frags - 30 }), click: vi.fn() }, log, screenshot: vi.fn()
        });
        await journey.shop(s);
        expect(tap).toHaveBeenCalledTimes(1);
        expect(tap).toHaveBeenCalledWith(1);
        expect(log).toHaveBeenCalledWith('shop purchase', expect.objectContaining({ frags,
            text: expect.stringContaining('Power Cell') }));
    });

    it('rechecks Annihilator purchases and explains why the remaining shop option was declined', async () => {
        const inspect = vi.fn().mockResolvedValue({ ...state, relics: ['hologram'] });
        const menu = vi.fn().mockResolvedValueOnce(['Hologram', 'Reflection Glass', 'Reroll Chip'])
            .mockResolvedValueOnce(['Reflection Glass', 'Reroll Chip']).mockResolvedValue(['Reroll Chip']);
        const tap = vi.fn();
        const log = vi.fn();
        const journey = createJourney({
            page: {locator: () => ({allTextContents: menu, nth: () => ({tap})})},
            controls: {inspect, click: vi.fn()}, log, screenshot: vi.fn()
        });
        await journey.shop({...state, max: 70, upgrades: []});
        expect(inspect).toHaveBeenCalledTimes(2);
        expect(tap).toHaveBeenCalledTimes(2);
        expect(log).toHaveBeenNthCalledWith(1, 'shop purchase', expect.objectContaining({text: 'Hologram'}));
        expect(log).toHaveBeenNthCalledWith(2, 'shop purchase', expect.objectContaining({text: 'Reflection Glass'}));
        expect(log).toHaveBeenCalledWith('shop declined', expect.objectContaining({reason: 'below threshold',
            declined: [expect.objectContaining({text: 'Reroll Chip'})]}));
    });
});
