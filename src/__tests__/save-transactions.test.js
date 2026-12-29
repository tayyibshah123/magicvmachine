import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SaveSync } from '../services/save-sync.js';
import { RetiredUpgrades, RETIRED_UPGRADE_PRICES } from '../services/retired-upgrades.js';
import { getRewardTier, isRegularModuleEligible } from '../services/reward-rarity.js';
import { abandonSession, freshSession, warmSession } from './helpers/session-fixture.js';
import { V2_SAVE } from './helpers/save-fixtures.js';

let sessions = [];
beforeEach(() => { localStorage.clear(); });
afterEach(() => {
    for (const session of sessions) abandonSession(session);
    sessions = [];
    vi.clearAllTimers();
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
});
async function game() {
    vi.useFakeTimers();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const context = await warmSession();
    sessions.push(context);
    vi.spyOn(context.Game, 'flyRewardToStrip').mockImplementation(() => {});
    return context;
}
const oldProfile = { sparks: '7', sparks_lifetime: '123', upgrades: '["m_life"]', save_v1__A: JSON.stringify(V2_SAVE) };
function seed(values) { for (const [key, value] of Object.entries(values)) localStorage.setItem('mvm_' + key, value); }

describe('Sanctuary wallet recovery', () => {
    it('does not overwrite a newer purchase when another tab returns to the same balance', async () => {
        const { Game } = await game();
        Object.assign(Game, { sparks: 9, metaUpgrades: [] });
        seed({ sparks: '9', upgrades: '["m_reroll"]' });
        expect(Game.spendSparks(5, 'meta_m_life', { upgrades: '["m_life"]' })).toBe(false);
        expect(localStorage.getItem('mvm_upgrades')).toBe('["m_reroll"]');
        expect(localStorage.getItem('mvm_sparks')).toBe('9');
        expect(document.querySelector('#save-recovery[open]').textContent).toContain('another tab');
    });

    it('persists all awards and their checkpoint after consecutive failed transactions', async () => {
        const active = await game();
        const { Game } = active;
        Object.assign(Game, { runStartedAt: 1234, sparks: 0, sparksLifetime: 0 });
        const original = Storage.prototype.setItem;
        const fault = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
            if (key === 'mvm_wallet_pending_v1') throw new Error('Full');
            original.call(this, key, value);
        });
        expect(Game.grantSparks(3, 'boss_kill_1')).toBe(3);
        expect(Game.grantSparks(1, 'flawless_1')).toBe(1);
        expect(Game.grantSparks(3, 'boss_kill_1')).toBe(0);
        Game.techFragments = 192;
        expect(Game.saveGame()).toBe(false);
        expect(Game._retrySave()).toBe(false);
        fault.mockRestore();
        expect(Game._retrySave()).toBe(true);
        expect(Game._retrySave()).toBe(false);
        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        fresh.Game.loadGame();
        expect(fresh.Game.techFragments).toBe(192);
        expect(localStorage.getItem('mvm_sparks')).toBe('4');
        expect(localStorage.getItem('mvm_sparks_lifetime')).toBe('4');
        expect(JSON.parse(localStorage.getItem('mvm_spark_receipts_v1'))).toHaveLength(2);
        expect(fresh.Game.grantSparks(1, 'flawless_1')).toBe(0);
    });

    it('consumes a paid starter only once the map is durable and preserves a later identical purchase', async () => {
        const { Game } = await game();
        const claim = { id: 'nano_shield', receipt: '12' };
        Game._starterClaim = claim;
        seed({ start_relic: claim.id, start_receipt: '12' });
        const original = Storage.prototype.setItem;
        const fault = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
            if (key === Game._saveKey()) throw new Error('Full');
            original.call(this, key, value);
        });
        expect(Game.saveGame()).toBe(false);
        expect(localStorage.getItem('mvm_start_relic')).toBe(claim.id);
        fault.mockRestore();
        expect(Game._retrySave()).toBe(true);
        expect(localStorage.getItem('mvm_start_relic')).toBeNull();
        seed({ start_relic: claim.id, start_receipt: '13' });
        Game.loadGame();
        expect(localStorage.getItem('mvm_start_relic')).toBe(claim.id);
    });

    it.each(['wallet_pending_v1', 'sparks', 'upgrades'])('charges once across a failure at %s', async key => {
        const { Game } = await game();
        Game.sparks = 9;
        seed({ sparks: '9', upgrades: '[]' });
        const original = Storage.prototype.setItem;
        const fault = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (name, value) {
            if (name === 'mvm_' + key) throw new DOMException('Full', 'QuotaExceededError');
            return original.call(this, name, value);
        });
        const purchase = { upgrades: '["m_life"]' };
        expect(Game.spendSparks(5, 'meta_m_life', purchase)).toBe(false);
        expect(Game.spendSparks(5, 'meta_m_life', purchase)).toBe(false);
        expect(Game._retrySave()).toBe(false);
        fault.mockRestore();
        expect(Game._retrySave()).toBe(true);
        expect(Game._retrySave()).toBe(false);
        expect(Game.sparks).toBe(4);
        expect(Game.metaUpgrades).toEqual(['m_life']);
        expect(SaveSync.recoverWallet()).toBe(true);
        expect(localStorage.getItem('mvm_sparks')).toBe('4');
        expect(localStorage.getItem('mvm_upgrades')).toBe(purchase.upgrades);
        expect(localStorage.getItem('mvm_wallet_pending_v1')).toBeNull();
    });

    it('finishes a banked item on cold start and never overwrites a newer balance', () => {
        seed({ sparks: '4', wallet_pending_v1: JSON.stringify({ sparks: '4', start_relic: 'nano_shield' }) });
        expect(SaveSync.recoverWallet()).toBe(true);
        expect(localStorage.getItem('mvm_start_relic')).toBe('nano_shield');
        expect(SaveSync.writeWallet({ sparks: '2', upgrades: '["m_life"]' }, 7)).toBe(false);
        expect(localStorage.getItem('mvm_sparks')).toBe('4');
    });

    it.each([[2, 2, 5], [6, 2, 2]])('tops up only lifetime earnings of %i after the first campaign', async (total, balance, expected) => {
        const { Game } = await game();
        Object.assign(Game, { sparks: balance, sparksLifetime: total, _opening: { won: true }, runStartedAt: 10 });
        seed({ sparks: String(balance), sparks_lifetime: String(total) });
        Game._rewardCampaignProgress();
        Game._rewardCampaignProgress();
        expect(Game.sparks).toBe(expected);
        expect(Game.sparksLifetime).toBe(Math.max(5, total));
        expect(localStorage.getItem('mvm_first_loss_support_v1')).toBe('1');
    });
});

describe('validated, recoverable profile imports', () => {
    it.each([null, {}, { version: 1, data: [] }, { version: 1, data: {} },
        { version: 1, data: { sparks: 'NaN' } }, { version: 1, data: { save_v1__A: '{}' } }])('rejects malformed import %# without changing existing progress', blob => {
        seed(oldProfile);
        expect(SaveSync.importAll(blob)).toBe(false);
        expect(SaveSync.exportAll().data).toEqual(oldProfile);
    });

    it('imports valid exported data and leaves non-game storage alone', () => {
        seed(oldProfile);
        localStorage.setItem('unrelated', 'keep');
        const incoming = { sparks: '19', upgrades: '[]', save_v1__C: JSON.stringify(V2_SAVE) };
        expect(SaveSync.importAll({ version: 1, data: incoming })).toBe(true);
        expect(SaveSync.exportAll().data).toEqual(incoming);
        expect(localStorage.getItem('unrelated')).toBe('keep');
    });

    it.each([
        { ...V2_SAVE, map: undefined },
        { ...V2_SAVE, v: 999 },
        { ...V2_SAVE, currentIdx: 'missing' },
        { ...V2_SAVE, player: { ...V2_SAVE.player, relics: [null] } },
        { ...V2_SAVE, player: { ...V2_SAVE.player, upgrades: [null] } }
    ])('rejects an unplayable checkpoint %# before replacing the original profile', save => {
        seed(oldProfile);
        expect(SaveSync.importAll({ version: 1, data: { save_v1__A: JSON.stringify(save) } })).toBe(false);
        expect(SaveSync.exportAll().data).toEqual(oldProfile);
    });

    it('accepts an actual current serializer export, including its pending reward receipt', async () => {
        const { Game, STATE } = await game();
        Game._rewardContext = { encounterType: 'elite', killName: 'Test elite' };
        Game.generateRewards({ prepareOnly: true });
        Game.saveGame();
        const receipt = structuredClone(Game.pendingReward);
        const exported = SaveSync.exportAll();
        seed({ sparks: '999' });
        expect(SaveSync.importAll(exported)).toBe(true);
        Game.loadGame();
        expect(Game.currentState).toBe(STATE.REWARD);
        expect(Game.pendingReward).toEqual(receipt);
    });

    it.each([1, 2, 3, 4])('restores the original profile after import write %s fails', failAt => {
        seed(oldProfile);
        const original = Storage.prototype.setItem;
        let writes = 0;
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
            if (++writes === failAt) throw new DOMException('Full', 'QuotaExceededError');
            return original.call(this, key, value);
        });
        expect(SaveSync.importAll({ version: 1, data: { sparks: '999', upgrades: '[]', new_setting: 'new' } })).toBe(false);
        expect(SaveSync.exportAll().data).toEqual(oldProfile);
        expect(SaveSync.lastImportError).toMatch(/preserved|^$/);
    });

    it('keeps a durable original until a blocked rollback can finish on the next boot', () => {
        seed(oldProfile);
        const original = Storage.prototype.setItem;
        const block = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
            if (key === 'mvm_upgrades') throw new DOMException('Blocked', 'SecurityError');
            return original.call(this, key, value);
        });
        expect(SaveSync.importAll({ version: 1, data: { sparks: '999', upgrades: '[]' } })).toBe(false);
        expect(localStorage.getItem('mvm_import_recovery_v1')).toBeTruthy();
        expect(SaveSync.lastImportError).toContain('recovery is pending');
        block.mockRestore();
        expect(SaveSync.recoverImport()).toBe(true);
        expect(SaveSync.exportAll().data).toEqual(oldProfile);
        expect(localStorage.getItem('mvm_import_recovery_v1')).toBeNull();
    });
});

describe('retired upgrade refunds', () => {
    it.each([1, 2, 3, 4, 5])('recovers refund write %s without double credit or changing lifetime earnings', failAt => {
        seed({ sparks: '7', sparks_lifetime: '123', upgrades: JSON.stringify([...Object.keys(RETIRED_UPGRADE_PRICES), 'm_life']),
            meta_disabled: '["s_extra_choice","m_life"]' });
        const original = Storage.prototype.setItem;
        let writes = 0;
        const fail = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
            if (++writes === failAt) throw new DOMException('Full', 'QuotaExceededError');
            return original.call(this, key, value);
        });
        expect(RetiredUpgrades.recoverAndRefund().ok).toBe(false);
        fail.mockRestore();
        expect(RetiredUpgrades.recoverAndRefund()).toEqual({ ok: true, refunded: 80 });
        expect(RetiredUpgrades.recoverAndRefund()).toEqual({ ok: true, refunded: 0 });
        expect(localStorage.getItem('mvm_sparks')).toBe('87');
        expect(localStorage.getItem('mvm_sparks_lifetime')).toBe('123');
        expect(JSON.parse(localStorage.getItem('mvm_upgrades'))).toEqual(['m_life']);
        expect(JSON.parse(localStorage.getItem('mvm_meta_disabled'))).toEqual(['m_life']);
    });

    it('does not offer the eight retired purchases in the actual catalog', async () => {
        const { SPARKS_UPGRADES } = await import('../constants.js');
        expect(SPARKS_UPGRADES.some(item => Object.hasOwn(RETIRED_UPGRADE_PRICES, item.id))).toBe(false);
    });
});

describe('checkpoint navigation', () => {
    it('cancels Challenge through its actual button before clearing the checkpoint or changing mode', async () => {
        const { Game, Challenge } = await game();
        Game.saveGame();
        const raw = Game._readSaveRaw();
        vi.spyOn(window, 'confirm').mockReturnValue(false);
        Game.bindEvents();
        document.getElementById('btn-challenge').click();
        expect(Game._readSaveRaw()).toBe(raw);
        expect(Game.challengeMode).toBe(false);
        expect(Challenge.isActive()).toBe(false);
    });
    it('preserves the checkpoint and current run when new-run or abandonment confirmation is cancelled', async () => {
        const { Game, STATE, PLAYER_CLASSES } = await game();
        Game.saveGame();
        const raw = Game._readSaveRaw();
        const player = Game.player;
        vi.spyOn(window, 'confirm').mockReturnValue(false);
        Game.selectClass(PLAYER_CLASSES[1]);
        expect(Game.player).toBe(player);
        expect(Game._readSaveRaw()).toBe(raw);
        expect(Game.abandonRun()).toBe(false);
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(Game._readSaveRaw()).toBe(raw);
    });

    it('saves and returns without losing run currency, then confirms abandonment while preserving legacy archives', async () => {
        const { Game, STATE } = await game();
        Game.techFragments = 87;
        localStorage.setItem('mvm_save_v1__C', JSON.stringify(V2_SAVE));
        expect(Game.saveAndReturn()).toBe(true);
        expect(Game.currentState).toBe(STATE.MENU);
        expect(Game.techFragments).toBe(87);
        Game.loadGame();
        expect(Game.techFragments).toBe(87);
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        expect(Game.abandonRun()).toBe(true);
        expect(Game._readSaveRaw()).toBeNull();
        expect(localStorage.getItem('mvm_save_v1__C')).toBe(JSON.stringify(V2_SAVE));
        expect(Game.techFragments).toBe(0);
        expect(JSON.parse(localStorage.getItem('mvm_run_history'))).toHaveLength(1);
        expect(Game.abandonRun()).toBe(false);
    });

    it('stays in the run if Save and Return cannot write its checkpoint', async () => {
        const { Game, STATE } = await game();
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
        expect(Game.saveAndReturn()).toBe(false);
        expect(Game.currentState).toBe(STATE.COMBAT);
    });
});

describe('durable post-combat reward receipts', () => {
    it.each(['combat', 'boss'])('retries a blocked %s pick without repeating the item, costs or map transition', async encounterType => {
        const active = await game();
        const { Game, STATE } = active;
        const boss = encounterType === 'boss';
        const intro = vi.spyOn(Game, 'playSectorIntro').mockImplementation(() => {});
        Game.techFragments = 100;
        Game.player.currentHp = 25;
        Game.map.nodes[1].type = encounterType;
        Game.pendingReward = {
            v: 1, id: 'earned', status: 'offered', payoutState: 'settled', sector: 1, nodeId: 'fight',
            encounterType, options: ['nano_shield', 'hull_plating', 'stim_pack'],
            relicHpCost: 2, sectorCrossDamage: boss ? 3 : 0, fragDrainPerSector: boss ? 0.1 : 0
        };
        Game.changeState(STATE.REWARD);
        const before = Game._readSaveRaw();
        expect(JSON.parse(before).pendingReward.status).toBe('offered');
        const [pick, other] = [...document.querySelectorAll('#reward-options .reward-card')].map(card => card.onclick);
        const original = Storage.prototype.setItem;
        const commits = [];
        let blocked = true;
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const writes = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
            if (key === Game._saveKey()) {
                if (blocked) throw new DOMException('Full', 'QuotaExceededError');
                commits.push(JSON.parse(value));
            }
            return original.call(this, key, value);
        });

        pick();
        const retry = document.querySelector('#save-recovery[open] #retry-save');
        expect(retry).not.toBeNull();
        retry.click();
        expect(document.querySelector('#save-recovery[open]')).not.toBeNull();
        expect(Game._readSaveRaw()).toBe(before);
        expect(Game.currentState).toBe(STATE.REWARD);
        expect(intro).not.toHaveBeenCalled();
        blocked = false;
        // Simulate stale input handlers and a lifecycle save before the player retries.
        other();
        pick();
        expect(Game.saveGame()).toBe(false);
        expect(Game._readSaveRaw()).toBe(before);
        retry.click();
        retry.click();
        other();
        expect(document.querySelector('#save-recovery[open]')).toBeNull();
        expect(Game.currentState).toBe(STATE.MAP);
        expect(intro).toHaveBeenCalledTimes(boss ? 1 : 0);
        expect(commits).toHaveLength(1);
        const [saved] = commits;
        expect(saved).toMatchObject({
            pendingReward: null, checkpoint: null, sector: boss ? 2 : 1, fragments: boss ? 90 : 100,
            player: { hp: boss ? 20 : 23, relics: [expect.objectContaining({ id: 'nano_shield' })] }
        });
        if (!boss) expect(saved.map.nodes[1].status).toBe('completed');
        writes.mockRestore();
        const sparks = localStorage.getItem('mvm_sparks');
        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        expect(fresh.Game.loadGame()).toBe(true);
        expect(fresh.Game.currentState).toBe(STATE.MAP);
        expect(fresh.Game.sector).toBe(saved.sector);
        expect(fresh.Game.techFragments).toBe(saved.fragments);
        expect(fresh.Game.player.currentHp).toBe(saved.player.hp);
        expect(fresh.Game.player.relics.map(item => item.id)).toEqual(['nano_shield']);
        expect(localStorage.getItem('mvm_sparks')).toBe(sparks);
    });

    it('persists both Daily Dupes pickups and their passive effects before an immediate cold reload', async () => {
        const active = await game();
        const { Game, UPGRADES_POOL } = active;
        Game.customRunModifiers = new Set(['daily_dupes']);
        Game._applyCustomRunModifiers({ restore: true });
        const legendary = UPGRADES_POOL.filter(item => getRewardTier(item) === 'legendary'
            && isRegularModuleEligible(item, Game.player.classId, Game.player.relics));
        const gamblerIndex = legendary.findIndex(item => item.id === 'gamblers_chip');
        expect(gamblerIndex).toBeGreaterThanOrEqual(0);
        // Draw the actual reward. Select from the upper end of the tier roll,
        // then land in the middle of Gambler's Chip's slot in its tier.
        vi.spyOn(Math, 'random').mockReturnValue(0)
            .mockReturnValueOnce(0.99999)
            .mockReturnValueOnce((gamblerIndex + 0.5) / legendary.length);
        Game.generateRewards({ prepareOnly: true });
        expect(Game.pendingReward.options).toContain('gamblers_chip');
        Game.saveGame();
        abandonSession(active);
        const restored = await freshSession(active);
        sessions.push(restored);
        vi.spyOn(restored.Game, 'flyRewardToStrip').mockImplementation(() => {});
        restored.Game.loadGame();
        const before = restored.Game.player.maxHp;
        const index = restored.Game.pendingReward.options.indexOf('gamblers_chip');
        document.querySelectorAll('#reward-options .reward-card')[index].onclick();
        const picked = JSON.parse(restored.Game._readSaveRaw());
        expect(picked.player.relics.filter(item => item.id === 'gamblers_chip')).toHaveLength(2);
        expect(picked.player.maxHp).toBe(before - 10);
        // No timer advance is allowed between the pick and this fresh import.
        abandonSession(restored);
        const fresh = await freshSession(restored);
        sessions.push(fresh);
        fresh.Game.loadGame();
        expect(fresh.Game.player.relics.filter(item => item.id === 'gamblers_chip')).toHaveLength(2);
        expect(fresh.Game.player.maxHp).toBe(before - 10);
    }, 15000);

    it('persists a Dark Contract elite as completed without inventing a reward or replaying its payout', async () => {
        const active = await game();
        const { Game, STATE } = active;
        Game.enemy.isElite = true;
        Game.enemy.currentHp = 0;
        Game._ascEffects = { noEliteRewards: true };
        const won = Game.winCombat();
        await vi.advanceTimersByTimeAsync(400);
        await won;
        expect(Game.pendingReward).toMatchObject({ encounterType: 'elite', options: [], status: 'offered' });
        expect(Game.pendingReward.noChoiceReason).toContain('Dark Contract');
        const fragments = Game.techFragments;
        expect(JSON.parse(Game._readSaveRaw()).pendingReward.options).toEqual([]);
        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        fresh.Game.loadGame();
        expect(fresh.Game.currentState).toBe(STATE.REWARD);
        expect(document.querySelectorAll('#reward-options .reward-card')).toHaveLength(0);
        document.querySelector('#reward-options .reward-continue').click();
        expect(fresh.Game.currentState).toBe(STATE.MAP);
        expect(fresh.Game.pendingReward).toBeNull();
        expect(fresh.Game.techFragments).toBe(fragments);
        expect(fresh.Game.map.nodes.find(node => node.id === 'fight').status).toBe('completed');
    });

    it('finishes the real boss presentation before Save and Return persists its earned choice', async () => {
        const active = await game();
        const { Game, Enemy, BOSS_DATA, STATE } = active;
        Game.sparks = 11;
        Game.sparksLifetime = 21;
        seed({ sparks: '11', sparks_lifetime: '21' });
        Game.saveGame();
        Game.enemy = new Enemy(BOSS_DATA[1], 0);
        Game.enemy.currentHp = 0;
        vi.spyOn(Game, '_runBossDeathDissolve').mockResolvedValue();
        const won = Game.winCombat();
        await vi.advanceTimersByTimeAsync(0);
        const returning = Game.saveAndReturn();
        expect(Game.saveAndReturn()).toBe(returning);
        expect(Game.currentState).toBe(STATE.COMBAT);
        expect(localStorage.getItem('mvm_sparks')).toBe('11');
        await vi.advanceTimersByTimeAsync(1100);
        await won;
        expect(await returning).toBe(true);
        expect(Game.currentState).toBe(STATE.MENU);
        const receipt = JSON.parse(Game._readSaveRaw()).pendingReward;
        expect(receipt).toMatchObject({ status: 'offered', encounterType: 'boss' });
        const wallet = localStorage.getItem('mvm_sparks');
        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        fresh.Game.loadGame();
        expect(fresh.Game.currentState).toBe(STATE.REWARD);
        expect(fresh.Game.pendingReward).toEqual(receipt);
        expect(localStorage.getItem('mvm_sparks')).toBe(wallet);
    });

    it('restores a real boss reward without repeating boss currency or losing transition penalties', async () => {
        const active = await game();
        const { Game, Enemy, BOSS_DATA } = active;
        Game.enemy = new Enemy(BOSS_DATA[1], 0);
        Game.enemy.currentHp = 0;
        Game._ascEffects = { relicHpCost: 8, sectorCrossDamage: 12 };
        Game._customFragDrainPerSector = 0.10;
        // Fix the real reward roll so an HP-costing module cannot change this transition assertion.
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        vi.spyOn(Game, '_runBossDeathDissolve').mockResolvedValue();
        const won = Game.winCombat();
        await vi.advanceTimersByTimeAsync(1100);
        await won;
        const pending = structuredClone(Game.pendingReward);
        const wallet = localStorage.getItem('mvm_sparks');
        const files = localStorage.getItem('mvm_encrypted');
        const fragments = Game.techFragments;
        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        vi.spyOn(fresh.Game, 'flyRewardToStrip').mockImplementation(() => {});
        vi.spyOn(fresh.Game, 'playSectorIntro').mockImplementation(() => {});
        fresh.Game.loadGame();
        expect(fresh.Game.pendingReward).toEqual(pending);
        expect(localStorage.getItem('mvm_sparks')).toBe(wallet);
        expect(localStorage.getItem('mvm_encrypted')).toBe(files);
        const id = pending.options.find(id => !fresh.UPGRADES_POOL.find(item => item.id === id)?.instant);
        expect(id).toBeTruthy();
        const beforeHp = fresh.Game.player.currentHp;
        document.querySelectorAll('#reward-options .reward-card')[pending.options.indexOf(id)].onclick();
        expect(fresh.Game.sector).toBe(2);
        expect(fresh.Game.player.currentHp).toBe(Math.max(1, beforeHp - 20));
        expect(fresh.Game.techFragments).toBe(fragments - Math.floor(fragments * 0.10));
        fresh.Game.loadGame();
        expect(fresh.Game.sector).toBe(2);
        expect(localStorage.getItem('mvm_sparks')).toBe(wallet);
    });
    it('restores the same real win choices and currencies, then applies a pick once without replaying combat', async () => {
        const active = await game();
        const { Game, STATE, UPGRADES_POOL } = active;
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        Game.enemy.currentHp = 0;
        const won = Game.winCombat();
        await vi.advanceTimersByTimeAsync(1000);
        await won;
        const receipt = structuredClone(Game.pendingReward);
        expect(receipt).toMatchObject({ status: 'offered', payoutState: 'settled', encounterType: 'combat' });
        expect(receipt.options).toHaveLength(3);
        const fragments = Game.techFragments;
        const sparks = localStorage.getItem('mvm_sparks');
        abandonSession(active);
        const fresh = await freshSession(active);
        sessions.push(fresh);
        vi.spyOn(fresh.Game, 'flyRewardToStrip').mockImplementation(() => {});
        fresh.Game.loadGame();
        expect(fresh.Game.currentState).toBe(STATE.REWARD);
        expect(fresh.Game.pendingReward).toEqual(receipt);
        expect(fresh.Game.techFragments).toBe(fragments);
        expect(localStorage.getItem('mvm_sparks')).toBe(sparks);
        expect(fresh.Game.enemy).toBeNull();
        const id = receipt.options.find(id => !UPGRADES_POOL.find(item => item.id === id)?.instant);
        expect(id).toBeTruthy();
        const index = receipt.options.indexOf(id);
        const card = document.querySelectorAll('#reward-options .reward-card')[index];
        const pick = card.onclick;
        pick();
        const count = fresh.Game.player.relics.filter(item => item.id === id).length;
        expect(count).toBe(1);
        pick();
        expect(fresh.Game.player.relics.filter(item => item.id === id)).toHaveLength(count);
        expect(fresh.Game.currentState).toBe(STATE.MAP);
        expect(fresh.Game.pendingReward).toBeNull();
        expect(fresh.Game.map.nodes.find(node => node.id === 'fight').status).toBe('completed');
        expect(JSON.parse(fresh.Game._readSaveRaw()).pendingReward).toBeNull();
    });

    it('finishes a persisted committed boss selection without granting it or advancing a sector twice', async () => {
        const { Game, STATE } = await game();
        Game.pendingReward = { v: 1, id: 'committed', status: 'committed', payoutState: 'settled',
            sector: 1, nodeId: 'fight', encounterType: 'boss', options: ['crit_lens'], selectedId: 'crit_lens' };
        Game.player.relics = [{ id: 'crit_lens' }];
        Game.saveGame();
        vi.spyOn(Game, 'playSectorIntro').mockImplementation(() => {});
        Game.loadGame();
        expect(Game.currentState).toBe(STATE.MAP);
        expect(Game.sector).toBe(2);
        expect(Game.player.relics.filter(item => item.id === 'crit_lens')).toHaveLength(1);
        Game.loadGame();
        expect(Game.sector).toBe(2);
        expect(Game.player.relics.filter(item => item.id === 'crit_lens')).toHaveLength(1);
    });
});
