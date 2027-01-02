// Save-data schema migration tests.
//
// Exercise historical payloads and the migration engine independently of UI.

import { describe, it, expect } from 'vitest';
import { LEGACY_V1_SAVE, V2_SAVE, saveFixture } from './helpers/save-fixtures.js';

describe('save schema migration', () => {
    it('clears pre-v20 event branches at both checkpoints and validates new story outcomes', async () => {
        const { Game } = await import('../game.js');
        const { SaveSync } = await import('../services/save-sync.js');
        const source = saveFixture(V2_SAVE, { v:19 });
        Object.assign(source.player, { operatorStory:'rescued', convoyStory:'looted', skyglassStory:'broken' });
        source.completedNode = { ...structuredClone(source), currentIdx:'start' };
        const migrated = Game._migrateSave(source);
        for (const save of [migrated, migrated.completedNode]) expect(save.player).toEqual(V2_SAVE.player);
        Object.assign(migrated.player, { operatorStory:'sold', convoyStory:'done', skyglassStory:'spared' });
        expect(SaveSync.isValidSave(migrated)).toBe(true);
        migrated.player.operatorStory = 'invalid';
        expect(SaveSync.isValidSave(migrated)).toBe(false);
    });
    it('initialises pending event rewards without replaying events at either v18 checkpoint', async () => {
        const { Game } = await import('../game.js');
        const { SaveSync } = await import('../services/save-sync.js');
        const source = saveFixture(V2_SAVE, { v:18 });
        source.player.nextFightTraining = true;
        source.completedNode = { ...structuredClone(source), currentIdx: 'start' };
        const migrated = Game._migrateSave(source);
        expect(migrated.v).toBe(Game.SAVE_SCHEMA_VERSION);
        for (const save of [migrated, migrated.completedNode]) {
            expect(save.player).toEqual(V2_SAVE.player);
        }
        expect(source.player.nextFightTraining).toBe(true);
        migrated.player.nextFightMana = -1;
        expect(SaveSync.isValidSave(migrated)).toBe(true);
        migrated.player.eventRerolls = -1;
        expect(SaveSync.isValidSave(migrated)).toBe(false);
    });
    it('preserves paid starter provenance at v18 without altering either v17 checkpoint', async () => {
        const { Game } = await import('../game.js');
        const { SaveSync } = await import('../services/save-sync.js');
        const starterClaim = { id:'nano_shield', receipt:'42' };
        const source = saveFixture(V2_SAVE, { v:17, starterClaim });
        const migrated = Game._migrateSave(source);
        expect(migrated.v).toBe(Game.SAVE_SCHEMA_VERSION);
        expect(migrated.runBenefits).toMatchObject({ sources: ['nano_shield'], recovered: null, oracle: 0 });
        expect(source.runBenefits).toBeUndefined();
        expect(migrated.starterClaim).toEqual(starterClaim);
        expect(SaveSync.isValidSave(migrated)).toBe(true);
        expect(SaveSync.isValidSave({ ...migrated, runBenefits: { ...migrated.runBenefits, returnRun: 8, recovered: 'nano_shield' } })).toBe(false);
    });
    it('keeps v16 duplicate stacks intact and validates v17 ranks without granting upgrades on load', async () => {
        const { Game } = await import('../game.js');
        const { SaveSync } = await import('../services/save-sync.js');
        const source = saveFixture(V2_SAVE, { v:16 });
        source.player.relics.push({ ...source.player.relics[0] });
        const migrated = Game._migrateSave(source);
        expect(migrated.v).toBe(Game.SAVE_SCHEMA_VERSION);
        expect(migrated.player).toEqual(source.player);
        expect(SaveSync.isValidSave(migrated)).toBe(true);
        migrated.player.moduleProgress = {v:1,drafts:2,rotation:['nano_shield'],favourite:'nano_shield'};
        expect(SaveSync.isValidSave(migrated)).toBe(false);
        migrated.player.relics = [{id:'nano_shield',name:'Nano-Shield',rank:2,paid:[0,75]}];
        expect(SaveSync.isValidSave(migrated)).toBe(true);
        expect(Game._migrateSave(migrated)).toEqual(migrated);
        migrated.player.relics[0].rank=3;
        expect(SaveSync.isValidSave(migrated)).toBe(false);
    });
    it('retains a v15 module draft and fixes the upcoming rest types once', async () => {
        const { Game } = await import('../game.js');
        const { SaveSync } = await import('../services/save-sync.js');
        const checkpoint = { kind: 'instance', nodeId: 'fight', type: 'rest', restOfferIds: ['nano_shield', 'stim_pack'] };
        const source = saveFixture(V2_SAVE, { v: 15, checkpoint });
        Object.assign(source.map.nodes[1], { type: 'rest', connections: ['next'] });
        source.map.nodes.push({ id: 'next', type: 'rest', status: 'locked', connections: [] });
        const migrated = Game._migrateSave(source);
        expect(migrated.checkpoint).toEqual(checkpoint);
        expect(migrated.map.nodes[1].restKind).toBeTruthy();
        expect(migrated.map.nodes[2].restKind).not.toBe(migrated.map.nodes[1].restKind);
        expect(Game._migrateSave(migrated)).toEqual(migrated);
        expect(source.map.nodes[1]).not.toHaveProperty('restKind');
        expect(SaveSync.isValidSave(migrated)).toBe(true);
        expect(SaveSync.isValidSave({ ...migrated, forgeBoost: 'special' })).toBe(false);
        expect(SaveSync.isValidSave({ ...migrated, repairKit: 2 })).toBe(false);
        expect(SaveSync.isValidSave({ ...migrated, checkpoint: { ...checkpoint, market: ['TAC_ATTACK'] } })).toBe(false);
    });
    it('resumes the exact v14 maze and retains the attempt when migrating a shop', async () => {
        const { Game } = await import('../game.js');
        const { newBoard } = await import('../services/fabricator.js');
        const { SaveSync } = await import('../services/save-sync.js');
        const maze = newBoard({ key: 'maze', hard: true });
        delete maze.key;
        maze.left = 4720;
        const shop = { stock: [], maze, hacked: true, hasHacked: true };
        const old = saveFixture(V2_SAVE, { v:14, checkpoint:{ kind:'instance', nodeId:'fight', type:'shop', shop } });
        const migrated = Game._migrateSave(old);
        expect(migrated.checkpoint.shop.maze).toEqual({ ...maze, key: 'maze' });
        expect(migrated.fabricator).toEqual({ last: 'maze', remaining: ['circuit','echo','twins'], attempted: true });
        expect(SaveSync.isValidSave(migrated)).toBe(true);
        expect(old.checkpoint.shop.maze.key).toBeUndefined();
    });
    it('adds an empty XP receipt to v13 without deriving XP from previous runs', async () => {
        const { Game } = await import('../game.js');
        const old = saveFixture(V2_SAVE, { v: 13 });
        expect(Game._migrateSave(old)).toEqual({ ...old, v: Game.SAVE_SCHEMA_VERSION, lastClassAward: null });
        expect(old).not.toHaveProperty('lastClassAward');
    });

    it('upgrades a v12 elite checkpoint and rejects unsupported encounter traits', async () => {
        const { Game } = await import('../game.js');
        const { SaveSync } = await import('../services/save-sync.js');
        const checkpoint = { kind: 'combat', nodeId: 'fight', type: 'elite', enemyName: 'Furnace Knight' };
        const old = saveFixture(V2_SAVE, { v: 12, checkpoint });
        const migrated = Game._migrateSave(old);
        expect(migrated.v).toBe(Game.SAVE_SCHEMA_VERSION);
        expect(migrated.checkpoint).toEqual({ ...checkpoint, eliteAffix: null });
        expect(old.checkpoint).not.toHaveProperty('eliteAffix');
        expect(SaveSync.isValidSave(migrated)).toBe(true);
        for (const bad of [{ eliteAffix: 'unknown' }, { glitchId: 'unknown' }]) {
            expect(SaveSync.isValidSave({ ...migrated, checkpoint: { ...checkpoint, ...bad } })).toBe(false);
        }
    });
    it('adds empty reroll banks to pre-v12 runs and their fallback without changing the original', async () => {
        const { Game } = await import('../game.js');
        const source = { v: 11, completedNode: { sector: 2 } };
        expect(Game._migrateSave(source)).toMatchObject({ bankedRerollTokens: 0, completedNode: { sector: 2, bankedRerollTokens: 0 } });
        expect(source.completedNode).toEqual({ sector: 2 });
    });
    it('migrates schema5 saves to a map checkpoint without inventing an encounter start', async () => {
        const { Game } = await import('../game.js');
        const old = saveFixture(V2_SAVE, { v: 5, pendingReward: null, runRules: null });
        const migrated = Game._migrateSave(old);
        expect(migrated.v).toBe(Game.SAVE_SCHEMA_VERSION);
        expect(migrated.checkpoint).toBeNull();
        expect(migrated.player).toEqual(old.player);
        expect(old).not.toHaveProperty('checkpoint');
    });

    it('recovers legacy map hazard objects without blocking an unknown route', async () => {
        const { Game } = await import('../game.js');
        const old = saveFixture(V2_SAVE, { v: 6, map: { ...V2_SAVE.map, icedEdges: {}, glitchedEdges: {} } });
        const migrated = Game._migrateSave(old);
        expect(migrated.v).toBe(Game.SAVE_SCHEMA_VERSION);
        expect(migrated.map).toEqual({ ...old.map, icedEdges: [], glitchedEdges: [] });
        expect(old.map.icedEdges).toEqual({});
    });
    it('adds an empty reward receipt to v3 checkpoints without inventing a free reward', async () => {
        const { Game } = await import('../game.js');
        const source = { v: 3, sector: 2, player: { classId: 'tactician', hp: 17, maxHp: 30, relics: [] } };
        expect(Game._migrateSave(source)).toEqual({ ...source, v: Game.SAVE_SCHEMA_VERSION, pendingReward: null, lastClassAward: null, runRules: null, checkpoint: null, finale: null, completedNode: null, bankedRerollTokens: 0 });
        expect(source).not.toHaveProperty('pendingReward');
    });

    it('migrates a Sector 5 boss checkpoint without assuming it was a win', async () => {
        const { Game } = await import('../game.js');
        const checkpoint = { kind: 'combat', nodeId: 'fight', type: 'boss', enemyName: 'TESSERACT PRIME' };
        const old = saveFixture(V2_SAVE, { v: 7, sector: 5, checkpoint });
        expect(Game._migrateSave(old)).toMatchObject({ v: Game.SAVE_SCHEMA_VERSION, checkpoint, finale: null });
        expect(old).not.toHaveProperty('finale');
    });

    it('keeps an open v8 Spire fight and its original rules', async () => {
        const { Game } = await import('../game.js');
        const { SaveSync } = await import('../services/save-sync.js');
        const checkpoint = { kind: 'combat', nodeId: 'fight', type: 'combat', enemyName: 'Slag Mech' };
        const old = saveFixture(V2_SAVE, { v: 8, sector: 6, endlessActive: true, checkpoint });
        const migrated = Game._migrateSave(old);
        expect(migrated.v).toBe(Game.SAVE_SCHEMA_VERSION);
        expect(migrated.checkpoint).toEqual({ ...checkpoint, spireModifier: null });
        expect(SaveSync.isValidSave(migrated)).toBe(true);
        expect(old.checkpoint).toEqual(checkpoint);
        const tampered = { ...migrated, checkpoint: { ...checkpoint, spireModifier: 'unknown' } };
        expect(SaveSync.isValidSave(tampered)).toBe(false);
    });

    it('opens a v9 Fabricator with its existing purchases and no prior module trade', async () => {
        const { Game } = await import('../game.js');
        const { SaveSync } = await import('../services/save-sync.js');
        const stock = [{ id: 'nano_shield', type: 'item', cost: 40, purchased: true }];
        const checkpoint = { kind: 'instance', nodeId: 'fight', type: 'shop', shop: { stock, hacked: true } };
        const old = saveFixture(V2_SAVE, { v: 9, checkpoint });
        const migrated = Game._migrateSave(old);
        expect(migrated.v).toBe(Game.SAVE_SCHEMA_VERSION);
        expect(migrated.checkpoint.shop).toEqual({ stock, hacked: true, exchange: null, challenge: { key: 'maze', hard: false } });
        expect(old.checkpoint.shop).not.toHaveProperty('exchange');
        expect(SaveSync.isValidSave(migrated)).toBe(true);
    });

    it('keeps a v10 reward intact without fabricating a previous completed node', async () => {
        const { Game } = await import('../game.js');
        const { SaveSync } = await import('../services/save-sync.js');
        const old = saveFixture(V2_SAVE, { v: 10, checkpoint: null, pendingReward: {
            v: 1, id: 'earned', status: 'offered', payoutState: 'settled', nodeId: 'fight',
            encounterType: 'combat', sector: 1, options: ['hull_plating', 'stim_pack']
        } });
        const migrated = Game._migrateSave(old);
        expect(migrated).toMatchObject({ ...old, v: Game.SAVE_SCHEMA_VERSION, completedNode: null });
        expect(SaveSync.isValidSave(migrated)).toBe(true);
        expect(old).not.toHaveProperty('completedNode');
    });

    it('accepts one playable recovery node belonging to this run and rejects invalid copies', async () => {
        const { Game } = await import('../game.js');
        const { SaveSync } = await import('../services/save-sync.js');
        const save = Game._migrateSave(saveFixture(V2_SAVE, { runStartedAt: 12345 }));
        const node = { ...save, currentIdx: 'start', map: { ...save.map, currentIdx: 'start' } };
        const valid = completedNode => SaveSync.isValidSave({ ...save, completedNode });
        expect(valid(node)).toBe(true);
        for (const change of [
            { completedNode: node }, { currentIdx: 'fight' }, { runStartedAt: 54321 },
            { player: { ...node.player, hp: 0 } }, { player: { ...node.player, classId: 'arcanist' } },
            { map: { nodes: [] } }, { checkpoint: { kind: 'instance', type: 'shop', nodeId: 'start' } },
            { combatRecovery: { outcome: 'death' } }
        ]) expect(valid({ ...node, ...change }), JSON.stringify(change)).toBe(false);
    });

    it('migrates a pre-versioning (no `v`) save to current schema', async () => {
        const { Game } = await import('../game.js');
        const v1Save = {
            sector: 3,
            map: { nodes: [], currentIdx: 'node_5' },
            player: { classId: 'tactician', hp: 22, maxHp: 30 }
            // No `v` — this is a pre-migration-framework save.
        };
        const migrated = Game._migrateSave(v1Save);
        expect(migrated).not.toBeNull();
        expect(migrated.v).toBe(Game.SAVE_SCHEMA_VERSION);
        // Defensive defaults should be filled in.
        expect(Array.isArray(migrated.player.upgrades)).toBe(true);
        expect(Array.isArray(migrated.player.relics)).toBe(true);
        expect(typeof migrated.player.signatureTier).toBe('number');
        // Original fields preserved.
        expect(migrated.sector).toBe(3);
        expect(migrated.player.hp).toBe(22);
    });

    it('does not mutate the input object', async () => {
        const { Game } = await import('../game.js');
        const v1Save = { player: { classId: 'arcanist' } };
        const before = JSON.stringify(v1Save);
        Game._migrateSave(v1Save);
        expect(JSON.stringify(v1Save)).toBe(before);
    });

    it('passes a current-version save through unchanged', async () => {
        const { Game } = await import('../game.js');
        const currentSave = {
            v: Game.SAVE_SCHEMA_VERSION,
            sector: 5,
            player: {
                classId: 'sentinel',
                hp: 40, maxHp: 40,
                relics: [{ id: 'thorn_mail' }],
                upgrades: ['ATTACK'],
                signatureTier: 2
            }
        };
        currentSave.unknownExtension = { enabled: true, values: [1, 2] };
        const complete = Game._migrateSave(currentSave);
        expect(complete).toEqual(currentSave);
        expect(complete).not.toBe(currentSave);
        expect(complete.player).not.toBe(currentSave.player);
    });

    it('preserves unknown fields when inspecting a future-version save', async () => {
        const { Game } = await import('../game.js');
        // Inspection must preserve the original version so loading and
        // writing can recognise that this profile needs a newer build.
        const futureSave = {
            v: 99,
            sector: 1,
            player: { classId: 'tactician', hp: 30, maxHp: 30, relics: [], upgrades: [], signatureTier: 1 },
            futureField: 'unknown-but-harmless'
        };
        const migrated = Game._migrateSave(futureSave);
        expect(migrated).not.toBeNull();
        expect(migrated.v).toBe(99);
        expect(migrated.futureField).toBe('unknown-but-harmless');
    });

    it('returns null for non-object input', async () => {
        const { Game } = await import('../game.js');
        expect(Game._migrateSave(null)).toBeNull();
        expect(Game._migrateSave(undefined)).toBeNull();
        expect(Game._migrateSave('not a save')).toBeNull();
        expect(Game._migrateSave(42)).toBeNull();
    });

    it('survives a migration step that throws — keeps progress to that point', async () => {
        const { Game } = await import('../game.js');
        // Inject a migration after the production schema that throws,
        // then restore the registry. This exercises the inner try/catch
        // without permanently changing schema state for other tests.
        const originalMigrations = Game.SAVE_MIGRATIONS;
        const originalVersion = Game.SAVE_SCHEMA_VERSION;
        Game.SAVE_MIGRATIONS = [
            ...originalMigrations,
            { from: originalVersion, to: originalVersion + 1, migrate() { throw new Error('boom'); } }
        ];
        Game.SAVE_SCHEMA_VERSION = originalVersion + 1;
        try {
            const v1Save = { player: { classId: 'tactician' } };
            const migrated = Game._migrateSave(v1Save);
            // Production defaults survive even when the appended step fails.
            expect(migrated).not.toBeNull();
            expect(Array.isArray(migrated.player.upgrades)).toBe(true);
            expect(migrated.v).toBe(originalVersion + 1);
        } finally {
            Game.SAVE_MIGRATIONS = originalMigrations;
            Game.SAVE_SCHEMA_VERSION = originalVersion;
        }
    });

    it('breaks the chain cleanly if a migration step is missing', async () => {
        const { Game } = await import('../game.js');
        // Remove the newest production step and ask to advance beyond it.
        const originalVersion = Game.SAVE_SCHEMA_VERSION;
        const originalMigrations = Game.SAVE_MIGRATIONS;
        Game.SAVE_MIGRATIONS = originalMigrations.filter(m => m.to < originalVersion);
        Game.SAVE_SCHEMA_VERSION = originalVersion + 1;
        try {
            const v1Save = { player: { classId: 'tactician' } };
            const migrated = Game._migrateSave(v1Save);
            expect(migrated).not.toBeNull();
            // Advanced as far as the chain allowed.
            expect(migrated.v).toBe(originalVersion - 1);
        } finally {
            Game.SAVE_MIGRATIONS = originalMigrations;
            Game.SAVE_SCHEMA_VERSION = originalVersion;
        }
    });

    it('marks a legacy zero-HP snapshot for canonical death recovery', async () => {
        const { Game } = await import('../game.js');
        const dead = Game._migrateSave({ v: 2, player: { hp: 0, relics: [{ id: 'second_life' }] } });
        expect(dead.v).toBe(Game.SAVE_SCHEMA_VERSION);
        expect(dead.combatRecovery.outcome).toBe('death');
        expect(dead.player.hp).toBe(0);
        expect(dead.player.relics).toEqual([{ id: 'second_life' }]);
        const alive = Game._migrateSave({ v: 2, player: { hp: 1 } });
        expect(alive.combatRecovery).toBeNull();
        expect(alive.player.hp).toBe(1);
    });

    it.each([LEGACY_V1_SAVE, V2_SAVE])('preserves frozen historical progress while reaching the current schema %#', async source => {
        const { Game } = await import('../game.js');
        const input = saveFixture(source);
        const before = saveFixture(input);
        const migrated = Game._migrateSave(input);
        expect(migrated.v).toBe(Game.SAVE_SCHEMA_VERSION);
        expect(migrated.player.hp).toBe(17);
        expect(migrated.map).toEqual(source.map);
        expect(migrated.fragments).toBe(37);
        expect(input).toEqual(before);
    });
});
