import { describe, expect, it, vi } from 'vitest';
import { CORRUPTED_RELICS, MODULE_FUSIONS, UPGRADES_POOL } from '../constants.js';
import { getRegularModuleCap, getRewardTier, isRegularModuleEligible, pickRankedRewards } from '../services/reward-rarity.js';
import { abandonSession, freshSession, warmSession } from './helpers/session-fixture.js';

const byId = Object.fromEntries(UPGRADES_POOL.map(item => [item.id, item]));

describe('reward tier catalog', () => {
    it('assigns every ordinary reward to exactly one review tier', () => {
        const tierCounts = {};
        for (const item of UPGRADES_POOL) {
            tierCounts[item.rarity] = (tierCounts[item.rarity] || 0) + 1;
        }
        expect(UPGRADES_POOL).toHaveLength(77);
        expect(Object.keys(byId)).toHaveLength(77);
        expect(tierCounts).toEqual({ common: 14, rare: 24, epic: 30, legendary: 8, story: 1 });
        expect(byId.reroll_chip.rarity).toBe('epic');
        expect(byId.gamblers_chip.rarity).toBe('legendary');
        expect(byId.relentless.rarity).toBe('legendary');
        expect(byId.last_stand.rarity).toBe('rare');
        expect(byId.vermilion_hunger.rarity).toBe('epic');
        expect(byId.cellkey_shard.rarity).toBe('story');
    });

    it('keeps Corrupted and Fusion modules outside the ordinary tiers', () => {
        expect(CORRUPTED_RELICS).toHaveLength(16);
        expect(MODULE_FUSIONS).toHaveLength(12);
        expect(new Set(CORRUPTED_RELICS.map(getRewardTier))).toEqual(new Set(['corrupted']));
        expect(new Set(MODULE_FUSIONS.map(getRewardTier))).toEqual(new Set(['fusion']));
        const ids = [...UPGRADES_POOL, ...CORRUPTED_RELICS, ...MODULE_FUSIONS].map(item => item.id);
        expect(new Set(ids).size).toBe(ids.length);
    });
});

describe('canonical reward rarity and eligibility', () => {
    it('uses the current definitions for saved modules, Forge upgrades and shop aliases', () => {
        expect(getRewardTier({ id: 'reroll_chip', rarity: 'common' })).toBe('epic');
        expect(getRewardTier({ id: 'titan_module', rarity: 'gold' })).toBe('epic');
        expect(getRewardTier({ id: 'crit_lens', name: 'Luck Drive' })).toBe('rare');
        expect(getRewardTier({ id: 'fusion_pulse_hammer', rarity: 'red' })).toBe('fusion');
        expect(getRewardTier({ id: 'c_fracture', rarity: 'red' })).toBe('corrupted');
        expect(getRewardTier({ key: 'METEOR' })).toBe('legendary');
        expect(getRewardTier({ rarity: 'gold' })).toBe('rare');
        expect(getRewardTier({ rarity: 'red' })).toBe('epic');
    });

    it('respects both class locks and the Annihilator reroll rules', () => {
        expect(isRegularModuleEligible(byId.iron_vault, 'sentinel')).toBe(true);
        expect(isRegularModuleEligible(byId.iron_vault, 'tactician')).toBe(false);
        expect(isRegularModuleEligible('reroll_chip', 'tactician')).toBe(true);
        expect(isRegularModuleEligible('reroll_chip', 'annihilator')).toBe(false);
        expect(isRegularModuleEligible('gamblers_chip', 'annihilator')).toBe(false);
        expect(isRegularModuleEligible('kinetic_battery', 'annihilator')).toBe(true);
    });

    it('excludes Story, Fusion and Corrupted modules from ordinary offers', () => {
        for (const id of ['cellkey_shard', 'fusion_pulse_hammer', 'c_fracture']) {
            expect(isRegularModuleEligible(id, 'tactician')).toBe(false);
        }
    });

    it('uses actual owned copies for capped modules and retains fused exclusions', () => {
        expect(getRegularModuleCap('relentless')).toBe(3);
        expect(isRegularModuleEligible('relentless', 'sentinel', [byId.relentless, byId.relentless])).toBe(true);
        expect(isRegularModuleEligible('relentless', 'sentinel', Array(3).fill(byId.relentless))).toBe(false);
        expect(isRegularModuleEligible('static_field', 'sentinel', [byId.static_field])).toBe(false);
        expect(isRegularModuleEligible('nano_shield', 'sentinel', [{ ...byId.nano_shield, fused: true }])).toBe(false);
    });
});

describe('ranked reward draws', () => {
    const firstOfEachTier = [byId.nano_shield, byId.hull_plating, byId.reroll_chip, byId.relentless];

    it.each([
        ['combat', { common: 65, rare: 25, epic: 9, legendary: 1 }],
        ['elite', { common: 42, rare: 36, epic: 19, legendary: 3 }],
        ['boss', { common: 20, rare: 42, epic: 31, legendary: 7 }]
    ])('assigns the full 100-point tier range for %s rewards', (context, distribution) => {
        const tierCounts = {};
        for (let point = 0; point < 100; point++) {
            const [item] = pickRankedRewards(firstOfEachTier, 1, context, () => (point + 0.5) / 100);
            const tier = getRewardTier(item);
            tierCounts[tier] = (tierCounts[tier] || 0) + 1;
        }
        expect(tierCounts).toEqual(distribution);
    });

    it('rolls the tier before the item so catalog size does not increase a tier’s chance', () => {
        const pool = [...firstOfEachTier, ...UPGRADES_POOL.filter(item => item.rarity === 'epic' && item.id !== 'reroll_chip')];
        expect(pickRankedRewards(pool, 1, 'combat', () => 0.895)).toEqual([byId.hull_plating]);
        expect(pickRankedRewards(pool, 1, 'combat', () => 0.995)).toEqual([byId.relentless]);
    });

    it('draws distinct cards, ignores special tiers and stops when the eligible pool is empty', () => {
        const pool = [byId.nano_shield, byId.stim_pack, byId.repair, byId.cellkey_shard, MODULE_FUSIONS[0]];
        const snapshot = [...pool];
        const draws = [0, 0.99, 0, 0, 0, 0];
        const pick = () => pickRankedRewards(pool, 5, 'combat', () => draws.shift());
        expect(pick()).toEqual([byId.repair, byId.nano_shield, byId.stim_pack]);
        expect(pool).toEqual(snapshot);
        expect(pickRankedRewards([], 3, 'combat', () => 0)).toEqual([]);
    });
});

it('cold-loads an earlier first-victory receipt with the same options and updated rarity', async () => {
    localStorage.clear();
    vi.useFakeTimers();
    let active;
    let restored;
    try {
        active = await warmSession();
        const { Game, STATE } = active;
        Game.map = { currentIdx: 'fight', nodes: [
            { id: 'start', type: 'start', layer: 0, status: 'completed', x: 50, y: 92, connections: ['fight'] },
            { id: 'fight', type: 'combat', layer: 1, teachDiceLabels: true, status: 'available', x: 50, y: 70, connections: ['continue'] },
            { id: 'continue', type: 'combat', layer: 3, teachDiceLabels: true, status: 'locked', x: 50, y: 50, connections: [] }
        ] };
        Game.currentState = STATE.REWARD;
        const receipt = {
            v: 1, id: 'legacy-first-victory', status: 'offered', payoutState: 'settled', sector: 1,
            nodeId: 'fight', encounterType: 'combat', killName: 'Sentry Drone',
            options: ['hull_plating', 'nano_shield', 'reroll_chip'], relicHpCost: 0,
            sectorCrossDamage: 0, fragDrainPerSector: 0
        };
        Game.pendingReward = receipt;
        expect(Game.saveGame()).toBe(true);
        abandonSession(active);

        restored = await freshSession(active);
        expect(restored.Game.loadGame()).toBe(true);
        expect(restored.Game.pendingReward).toEqual(receipt);
        expect(restored.Game.techFragments).toBe(12);
        const cards = [...document.querySelectorAll('#reward-options .reward-card')];
        expect(cards.map(card => card.querySelector('.reward-name').textContent)).toEqual([
            'Hull Plating', 'Nano-Shield', 'Reroll Chip'
        ]);
        expect(cards[2].querySelector('.reward-rarity').textContent).toContain('Epic');
    } finally {
        if (restored) abandonSession(restored);
        else if (active) abandonSession(active);
        vi.clearAllTimers();
        vi.restoreAllMocks();
        vi.useRealTimers();
        localStorage.clear();
    }
}, 15000);
