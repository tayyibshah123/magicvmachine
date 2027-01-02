// Save-sync abstraction.
//
// Launch config: **local-only**. Every save round-trips through localStorage
// with no network dependency, which means:
//   • zero backend cost at launch
//   • instant save/load on every device
//   • no auth flows, no privacy-policy complexity
//
// Cloud sync is opt-in via a provider that the host app can register later:
//
//    import { SaveSync } from './save-sync.js';
//    SaveSync.setProvider({
//        async push(key, data) { /* write to Firebase / Supabase / your own */ },
//        async pull(key)        { /* read the authoritative copy */ }
//    });
//
// Nothing in the rest of the game calls localStorage directly for save data
// — all routes go through SaveSync.write(key, data) and SaveSync.read(key).
// This keeps cloud integration a one-day swap instead of a refactor.

import { Progress } from './class-progress.js';
import { validFabricator } from './fabricator.js';
import { validRestSave } from './rest.js';
const PREFIX = 'mvm_';
import { PLAYER_CLASSES, UPGRADES_POOL, CORRUPTED_RELICS, MODULE_FUSIONS, DICE_UPGRADES, SPIRE_MODIFIERS, ELITE_AFFIXES, GLITCH_MODIFIERS } from '../constants.js';
import { validRunRules } from './run-rules.js';
import { validShopExchange } from './module-exchange.js';
import { validBenefits, validReturn, validBossRecords } from './return-flow.js';
import { validMasteryStyles } from '../ui/mastery.js';
import { goalName } from './featured-objective.js';
const RECOVERY_KEY = 'mvm_import_recovery_v1';
const WALLET_KEY = 'mvm_wallet_pending_v1';
const walletFields = new Set(['sparks', 'sparks_lifetime', 'upgrades', 'start_relic', 'start_receipt', 'encrypted', 'lore', 'hidden_lore', 'intel_rewards_v1', 'intel_receipts_v1',
    'achievements_v1', 'spark_receipts_v1', 'first_loss_support_v1', 'frag_to_spark_migrated',
    'return_v1', 'boss_records_v1', 'oracle_banked_reroll', 'oracle_claim_date']);
import { validRankSave } from './module-ranks.js';
export const CAMPAIGN_SCHEMA_VERSION = 20;
const regularRewardIds = new Set(UPGRADES_POOL.map(item => item.id));
const rewardIds = new Set([...UPGRADES_POOL, ...CORRUPTED_RELICS, ...MODULE_FUSIONS].map(item => item.id));
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

function snapshot() {
    const result = {};
    for (const key of Object.keys(localStorage)) {
        if (key.startsWith(PREFIX) && key !== RECOVERY_KEY) result[key.slice(PREFIX.length)] = localStorage.getItem(key);
    }
    return result;
}
function restore(values) {
    // Write replacements before removing anything. The durable journal keeps
    // the original profile recoverable even if rollback itself hits quota.
    for (const [key, value] of Object.entries(values)) localStorage.setItem(PREFIX + key, value);
    for (const key of Object.keys(localStorage)) {
        if (key.startsWith(PREFIX) && key !== RECOVERY_KEY && !Object.hasOwn(values, key.slice(PREFIX.length))) localStorage.removeItem(key);
    }
}
function safeSnapshot(values) {
    return plain(values) && Object.entries(values).every(([key, value]) =>
        /^[a-zA-Z0-9_.-]+$/.test(key)
        && !['__proto__', 'constructor', 'prototype', 'import_recovery_v1'].includes(key)
        && typeof value === 'string');
}
function validWallet(values) {
    return safeSnapshot(values) && Object.keys(values).every(key => walletFields.has(key))
        && Object.hasOwn(values, 'sparks') && validate({ version: 1, data: values });
}
function validate(blob) {
    if (!plain(blob) || blob.version !== 1 || !safeSnapshot(blob.data) || !Object.keys(blob.data).length) return false;
    for (const [key, value] of Object.entries(blob.data)) {
        if (key === 'class_progress_v1' && !Progress.parse(value)) return false;
        try {
            if (key === 'return_v1' && !validReturn(JSON.parse(value))) return false;
            if (key === 'boss_records_v1' && !validBossRecords(JSON.parse(value))) return false;
            if (key === 'mastery_styles_v1' && !validMasteryStyles(JSON.parse(value))) return false;
        } catch { return false; }
        if (key === 'oracle_banked_reroll' && !/^[0-5]$/.test(value)) return false;
        if (key === 'first_loss_support_v1' && value !== '1') return false;
        if (key === 'wallet_pending_v1') {
            try { if (!validWallet(JSON.parse(value))) return false; } catch (_) { return false; }
        }
        if (!/^[a-zA-Z0-9_.-]+$/.test(key) || ['__proto__', 'constructor', 'prototype', 'import_recovery_v1'].includes(key)
            || typeof value !== 'string') return false;
        if (/^save_v1(?:__[ABC])?$/.test(key)) {
            let save;
            try { save = JSON.parse(value); } catch (_) { return false; }
            if (!plain(save) || !plain(save.player) || typeof save.player.classId !== 'string'
                || !PLAYER_CLASSES.some(cls => cls.id === save.player.classId)
                || (save.v !== undefined && (!Number.isInteger(save.v) || save.v < 1 || save.v > CAMPAIGN_SCHEMA_VERSION))
                || !Number.isFinite(save.player.hp) || save.player.hp < 0
                || !Number.isFinite(save.player.maxHp) || save.player.maxHp <= 0
                || (save.player.relics !== undefined && (!Array.isArray(save.player.relics)
                    || !save.player.relics.every(item => plain(item) && typeof item.id === 'string' && item.id.length)))
                || (save.player.upgrades !== undefined && (!Array.isArray(save.player.upgrades)
                    || !save.player.upgrades.every(item => typeof item === 'string')))
                || !Number.isSafeInteger(save.sector) || save.sector < 1) return false;
            if (save.starterClaim != null && (!plain(save.starterClaim) || !rewardIds.has(save.starterClaim.id)
                || !(save.starterClaim.receipt === null || typeof save.starterClaim.receipt === 'string'))) return false;
            if (!validBenefits(save.runBenefits, rewardIds)
                || (save.player.operatorStory != null && !['rescued','sold','done'].includes(save.player.operatorStory))
                || (save.player.convoyStory != null && !['escorted','looted','done'].includes(save.player.convoyStory))
                || (save.player.skyglassStory != null && !['spared','broken','done'].includes(save.player.skyglassStory))
                || (save.player.eventRerolls != null && (!Number.isSafeInteger(save.player.eventRerolls) || save.player.eventRerolls < 0))
                || (save.player.nextFightMana != null && !Number.isSafeInteger(save.player.nextFightMana))
                || ['nextFightTraining', 'nextFightCurse', 'nextFightSentry', 'groveSlot'].some(key =>
                    save.player[key] != null && typeof save.player[key] !== 'boolean')
                || (save.starterClaim && save.runBenefits?.recovered)
                || (save.runStats?.featuredObjective != null && save.runStats.featuredObjective !== 'milestone'
                    && !goalName(save.runStats.featuredObjective))) return false;
            if (!plain(save.map) || !Array.isArray(save.map.nodes) || !save.map.nodes.length
                || !save.map.nodes.every(node => plain(node) && typeof node.id === 'string' && typeof node.type === 'string'
                    && Array.isArray(node.connections) && node.connections.every(id => typeof id === 'string'))) return false;
            const nodeIds = new Set(save.map.nodes.map(node => node.id));
            if (nodeIds.size !== save.map.nodes.length || !nodeIds.has(save.currentIdx || 'start')
                || !save.map.nodes.every(node => node.connections.every(id => nodeIds.has(id)))) return false;
            if (save.v >= 7) {
                const edges = new Set(save.map.nodes.flatMap(node => node.connections.map(id => `${node.id}|${id}`)));
                for (const key of ['icedEdges', 'glitchedEdges']) {
                    const hazard = save.map[key];
                    if (hazard !== undefined && (!Array.isArray(hazard) || !hazard.every(edge => edges.has(edge)))) return false;
                }
            }
            const completed = save.completedNode;
            if (completed != null && !SaveSync.validCompletedNode(save)) return false;
            const checkpoint = save.checkpoint;
            if (!validRankSave(save.player) || !validFabricator(save.fabricator, checkpoint?.shop) || !validRestSave(save)) return false;
            if (save.lastClassAward != null && (!Progress.validAward(save.lastClassAward)
                || save.player.classId !== save.lastClassAward.classId)) return false;
            const opening = save.opening;
            if (save.firedFusions != null && (!Array.isArray(save.firedFusions)
                || save.firedFusions.some(id => !MODULE_FUSIONS.some(item => item.id === id)))) return false;
            if (opening != null && (!plain(opening) || !Number.isSafeInteger(opening.losses) || opening.losses < 0
                || ['pending', 'won', 'interrupted'].some(key => typeof opening[key] !== 'boolean')
                || (opening.pending && (opening.won || !opening.losses || save.sector !== 1
                    || checkpoint?.kind !== 'combat' || checkpoint.enemyName !== 'Sentry Drone'
                    || save.pendingReward || save.finale || save.combatRecovery || save.player.hp <= 0)))) return false;
            if (checkpoint != null && (!plain(checkpoint) || !['combat', 'instance'].includes(checkpoint.kind)
                || !nodeIds.has(checkpoint.nodeId) || checkpoint.nodeId !== save.currentIdx
                || !(checkpoint.kind === 'combat' ? ['combat', 'elite', 'boss'] : ['shop', 'rest', 'event', 'pact']).includes(checkpoint.type)
                || (checkpoint.enemyName !== undefined && typeof checkpoint.enemyName !== 'string')
                || (checkpoint.eliteAffix != null && (checkpoint.type !== 'elite' || !ELITE_AFFIXES.includes(checkpoint.eliteAffix)))
                || (checkpoint.glitchId != null && (!['combat', 'elite'].includes(checkpoint.type)
                    || !GLITCH_MODIFIERS.some(mod => mod.id === checkpoint.glitchId)))
                || (checkpoint.spireModifier != null && (!save.endlessActive || save.sector < 6
                    || save.archiveMode || save.challengeMode || !['combat', 'elite'].includes(checkpoint.type)
                    || !Object.hasOwn(SPIRE_MODIFIERS, checkpoint.spireModifier)))
                || (checkpoint.eventTitle != null && typeof checkpoint.eventTitle !== 'string')
                || (checkpoint.restOfferIds !== undefined && (checkpoint.type !== 'rest'
                    || !Array.isArray(checkpoint.restOfferIds) || checkpoint.restOfferIds.length > 3
                    || new Set(checkpoint.restOfferIds).size !== checkpoint.restOfferIds.length
                    || checkpoint.restOfferIds.some(id => !regularRewardIds.has(id)))))) return false;
            if (checkpoint?.shop && (!plain(checkpoint.shop) || !Array.isArray(checkpoint.shop.stock)
                || checkpoint.shop.stock.length > 12 || checkpoint.shop.stock.some(item =>
                    !plain(item) || !['item', 'upgrade'].includes(item.type)
                    || !Number.isFinite(item.cost) || item.cost < 0
                    || (item.type === 'upgrade' ? !Object.hasOwn(DICE_UPGRADES, item.key)
                        : !['repair', 'hp_up', 'mana_up', 'nano_shield', 'crit_lens', 'spike_armor', 'minion_core', 'mana_syphon'].includes(item.id)))
                || (checkpoint.shop.exchange !== undefined && !validShopExchange(checkpoint.shop.exchange)))) return false;
            const pending = save.pendingReward;
            if (pending?.loot && (!plain(pending.loot) || ['frags', 'sparks', 'files'].some(k =>
                !Number.isSafeInteger(pending.loot[k]) || pending.loot[k] < 0))) return false;
            if (save.runRules != null && !validRunRules(save.runRules)) return false;
            if (pending && (!plain(pending) || pending.v !== 1 || !['offered', 'committed'].includes(pending.status)
                || pending.payoutState !== 'settled' || typeof pending.nodeId !== 'string'
                || !Number.isInteger(pending.sector) || pending.sector < 1
                || !['combat', 'elite', 'boss'].includes(pending.encounterType)
                || !Array.isArray(pending.options)
                || (pending.promote != null && (!pending.options.includes(pending.promote)
                    || !save.player.moduleProgress || (pending.status === 'offered' && !save.player.relics.some(m => m.id === pending.promote))))
                || (pending.status === 'offered' && new Set(pending.options).size !== pending.options.length) || !pending.options.every(id => rewardIds.has(id))
                || ['relicHpCost', 'sectorCrossDamage', 'fragDrainPerSector'].some(key => pending[key] !== undefined
                    && (!Number.isFinite(pending[key]) || pending[key] < 0))
                || (pending.selectedId && !pending.options.includes(pending.selectedId)))) return false;
            const finale = save.finale;
            if (finale != null && (!plain(finale) || finale.v !== 1
                || !['ending', 'victory', 'archive-choice'].includes(finale.stage)
                || typeof finale.endless !== 'boolean' || save.sector < 5 || checkpoint || pending
                || !['TESSERACT PRIME', 'THE ARCHIVIST'].includes(finale.killName)
                || (finale.stage === 'archive-choice' && finale.killName !== 'THE ARCHIVIST')
                || !Number.isFinite(finale.fragments) || finale.fragments < 0
                || ['files', 'xp', 'promoted'].some(k => finale[k] != null &&
                    (!Number.isSafeInteger(finale[k]) || finale[k] < 0))
                || finale.promoted > 20 || (finale.challenge != null && typeof finale.challenge !== 'boolean')
                || (finale.earnedSparks != null && (!Number.isSafeInteger(finale.earnedSparks) || finale.earnedSparks < 0))
                || (finale.sparks != null && (!Number.isFinite(finale.sparks) || finale.sparks < 0))
                || (finale.achievement != null && typeof finale.achievement !== 'string')
                || (finale.url != null && typeof finale.url !== 'string'))) return false;
        }
        if (key === 'intel_rewards_v1' || key === 'intel_receipts_v1') {
            try {
                const list = JSON.parse(value);
                if (!Array.isArray(list) || list.length !== new Set(list).size) return false;
                if (key === 'intel_rewards_v1' && list.some(id => !Number.isInteger(id) || id < 1 || id > 33)) return false;
                if (key === 'intel_receipts_v1' && (list.length > 128 || list.some(r => typeof r !== 'string' || r.length > 512))) return false;
            } catch (_) { return false; }
        }
        if (key === 'active_slot' && !['A', 'B', 'C'].includes(value)) return false;
        if (['sparks', 'sparks_lifetime', 'encrypted'].includes(key) && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))) return false;
        if (['upgrades', 'meta_disabled', 'lore', 'hidden_lore', 'read_lore', 'achievements_v1', 'custom_run',
            'run_history', 'challenge_history', 'archive_history', 'cosmetics_owned', 'streak_milestones'].includes(key)) {
            try { if (!Array.isArray(JSON.parse(value))) return false; } catch (_) { return false; }
        }
        if (['settings_v1', 'unlocks_v1', 'seen'].includes(key)) {
            try { if (!plain(JSON.parse(value))) return false; } catch (_) { return false; }
        }
    }
    return true;
}

let _provider = null;       // cloud provider hooks (optional)
let _dirty = new Set();     // keys changed locally but not yet pushed
let _autoPushTimer = null;

async function _flushToCloud() {
    if (!_provider || !_provider.push) return;
    const dirty = Array.from(_dirty);
    _dirty.clear();
    for (const k of dirty) {
        try {
            const raw = localStorage.getItem(PREFIX + k);
            if (raw != null) await _provider.push(k, raw);
        } catch (e) { /* swallow — local is already written */ }
    }
}

function _scheduleFlush() {
    if (!_provider) return;
    if (_autoPushTimer) clearTimeout(_autoPushTimer);
    // Batch for 2s so rapid saves coalesce into one cloud write.
    _autoPushTimer = setTimeout(_flushToCloud, 2000);
}

export const SaveSync = {
    // One fixed destination for every field. Recovering a partial purchase
    // cannot subtract its cost again, even if removing the journal failed.
    recoverWallet() {
        try {
            const raw = localStorage.getItem(WALLET_KEY);
            if (!raw) return true;
            const values = JSON.parse(raw);
            if (!validWallet(values)) return false;
            for (const [key, value] of Object.entries(values)) localStorage.setItem(PREFIX + key, value);
            localStorage.removeItem(WALLET_KEY);
            return true;
        } catch (_) { return false; }
    },
    writeWallet(values, expectedBalance) {
        try {
            if (!validWallet(values) || !this.recoverWallet()) return false;
            const current = Number(localStorage.getItem('mvm_sparks') || 0);
            if (Object.entries(values).every(([key, value]) => localStorage.getItem(PREFIX + key) === value)) return true;
            if (current !== expectedBalance) return false;
            localStorage.setItem(WALLET_KEY, JSON.stringify(values));
            return this.recoverWallet();
        } catch (_) { return false; }
    },
    validCompletedNode(save) {
        const node = save?.completedNode;
        return plain(node) && node.completedNode == null && !node.checkpoint && !node.pendingReward
            && !node.combatRecovery && !node.finale && node.player?.hp > 0
            && node.runStartedAt === save.runStartedAt && node.player.classId === save.player?.classId
            && this.isValidSave(node)
            && node.map.nodes.some(n => n.id === node.currentIdx && n.status === 'completed');
    },
    isValidSave(data) {
        try { return validate({ version: 1, data: { save_v1__A: JSON.stringify(data) } }); }
        catch (_) { return false; }
    },
    lastImportError: '',
    recoverImport() {
        let raw;
        try { raw = localStorage.getItem(RECOVERY_KEY); }
        catch (_) { return true; } // Storage-disabled browsers may still play without persistence.
        try {
            if (!raw) return true;
            const journal = JSON.parse(raw);
            if (journal.v !== 1 || !safeSnapshot(journal.before)) throw new Error('Invalid import recovery journal');
            restore(journal.before);
            localStorage.removeItem(RECOVERY_KEY);
            this.lastImportError = '';
            return true;
        } catch (_) {
            this.lastImportError = 'Original save recovery is pending. Free storage and reload before continuing.';
            return false;
        }
    },
    // Write a value locally. Synchronous and reliable. Cloud push is batched.
    write(key, data) {
        try {
            const serialized = typeof data === 'string' ? data : JSON.stringify(data);
            localStorage.setItem(PREFIX + key, serialized);
            _dirty.add(key);
            _scheduleFlush();
            return true;
        } catch (e) {
            // Quota exceeded / storage disabled — best-effort no-op.
            return false;
        }
    },

    // Read synchronously from local. Returns raw string (caller JSON.parses
    // if needed) so this stays symmetric with write().
    read(key) {
        try { return localStorage.getItem(PREFIX + key); }
        catch (e) { return null; }
    },

    // Parsed convenience wrapper.
    readJSON(key) {
        const raw = this.read(key);
        if (raw == null) return null;
        try { return JSON.parse(raw); } catch (e) { return null; }
    },

    remove(key) {
        try { localStorage.removeItem(PREFIX + key); _dirty.delete(key); } catch (e) {}
    },

    // Register a cloud provider. Fires an initial pull for every known key
    // so the authoritative copy wins on cold start.
    async setProvider(provider) {
        _provider = provider || null;
        if (!_provider) return;
        // On provider registration, reconcile: remote overwrites local for
        // known keys. If the host app wants merge semantics they can do it
        // in provider.pull itself before returning.
        for (const key of Object.keys(localStorage)) {
            if (!key.startsWith(PREFIX)) continue;
            const short = key.slice(PREFIX.length);
            try {
                const remote = await _provider.pull(short);
                if (remote != null) localStorage.setItem(key, remote);
            } catch (e) { /* offline / auth failure — keep local */ }
        }
    },

    hasProvider() { return _provider != null; },

    // Manual export — returns a snapshot of every mvm_* key as a portable
    // JSON blob. Useful for the "export save" button in Settings.
    exportAll() {
        if (!this.recoverImport()) throw new Error(this.lastImportError);
        return { version: 1, t: Date.now(), data: snapshot() };
    },

    // Manual import — inverse of exportAll(). Wipes existing mvm_* keys to
    // avoid half-merges.
    canImport(blob) {
        if (!validate(blob)) return false;
        if (!Progress.active) return true;
        const career = Progress.parse(blob.data.class_progress_v1);
        if (!career) return false;
        const save = JSON.parse(blob.data.save_v1__A || 'null');
        const receipt = save?.lastClassAward;
        // v14 introduced the current XP receipt. Its saved maze migrates
        // when the run is loaded, with the same career checks as v15.
        return (!save || (save.v >= 14 && save.v <= CAMPAIGN_SCHEMA_VERSION)) && (!receipt ||
            (career.run === receipt.run && career.wins.includes(receipt.id) && career.xp[receipt.classId] === receipt.after));
    },
    importAll(blob) {
        this.lastImportError = '';
        if (!Progress.current() || !this.canImport(blob)) { this.lastImportError = 'Invalid save file. Existing progress was not changed.'; return false; }
        if (!this.recoverImport()) return false;
        try {
            const before = snapshot();
            localStorage.setItem(RECOVERY_KEY, JSON.stringify({ v: 1, before }));
            restore(blob.data);
            localStorage.removeItem(RECOVERY_KEY);
            return true;
        } catch (_) {
            const recovered = this.recoverImport();
            if (recovered) this.lastImportError = 'Import failed. Your original progress has been preserved.';
            return false;
        }
    }
};
