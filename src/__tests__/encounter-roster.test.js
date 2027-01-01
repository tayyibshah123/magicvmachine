import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENEMIES, getSpireSector } from '../constants.js';
import { drawEncounter } from '../services/encounter-roster.js';
import * as rolls from '../services/gauntlet-preset.js';
import { abandonSession, warmSession } from './helpers/session-fixture.js';

let session;
afterEach(() => {
    if (session) {
        abandonSession(session);
        session = null;
        vi.clearAllTimers();
        vi.useRealTimers();
        localStorage.clear();
    }
    vi.restoreAllMocks();
});

describe('encounter rosters', () => {
    it('reaches every distinct patrol and elite with one gameplay roll per draw', () => {
        const roll = vi.spyOn(rolls, 'gameplayRandom');
        const names = new Set();
        for (let sector = 1; sector <= 5; ++sector) {
            for (const elite of [false, true]) {
                const count = elite ? 3 : 15;
                for (let i = 0; i < count; i++) {
                    roll.mockReturnValue((i + 0.5) / count);
                    const enemy = drawEncounter(sector, elite);
                    expect(enemy.sector).toBe(sector);
                    expect(!!enemy.elite).toBe(elite);
                    names.add(enemy.name);
                }
            }
        }
        expect(names.size).toBe(90);
        expect(names).toEqual(new Set(ENEMIES.map(e => e.name)));
        expect(roll).toHaveBeenCalledTimes(90);
    });

    it('keeps the hand-picked Spire rosters in their original draw order', () => {
        const roll = vi.spyOn(rolls, 'gameplayRandom');
        for (let sector = 6; sector <= 10; ++sector) {
            const spire = getSpireSector(sector);
            for (const elite of [false, true]) {
                const names = elite ? spire.elite : spire.regular;
                const expected = ENEMIES.filter(e => names.includes(e.name));
                expect(expected).toHaveLength(names.length);
                expected.forEach((enemy, i) => {
                    roll.mockReturnValue((i + 0.5) / expected.length);
                    expect(drawEncounter(sector, elite, spire)).toBe(enemy);
                });
            }
        }
    });

    it('can enter combat and generate a move for every design', async () => {
        vi.useFakeTimers();
        session = await warmSession();
        const { Game, Enemy } = session;
        for (const template of ENEMIES) {
            Game.sector = template.sector;
            Game.enemy = new Enemy(template, template.elite ? 2 : 1, !!template.elite);
            Game.enemy.decideTurn();
            expect(Game.enemy.nextIntents[0]?.type, template.name).toBeTruthy();
            expect(Game.enemy.affixes, template.name).toHaveLength(template.elite ? 1 : 0);
            expect(Game._classifyEnemyForDossier(template.name).kind).toBe(template.elite ? 'elite' : 'mob');
        }
    });

    it.each([null, 'Cyber Arachnid'])('preserves a fresh or legacy elite and its affix (prior %s)', async prior => {
        vi.useFakeTimers();
        localStorage.clear();
        session = await warmSession();
        const { Game, STATE } = session;
        Game.currentState = STATE.MAP;
        Game.map.nodes[1].type = 'elite';
        const roll = vi.spyOn(rolls, 'gameplayRandom').mockReturnValue(0);
        vi.spyOn(Game, 'sleep').mockResolvedValue();
        vi.spyOn(Game, 'startTurn').mockResolvedValue();
        vi.spyOn(Game, '_showCombatBriefing').mockImplementation(() => {});
        vi.spyOn(Game, 'changeState').mockImplementation(state => { Game.currentState = state; });
        const start = vi.spyOn(Game, 'startCombat');
        if (prior) {
            Game._resumeEnemyName = prior;
            await Game.startCombat('elite');
        } else {
            Game.map.currentIdx = 'start';
            Game.visitNode(Game.map.nodes[1]);
            expect(start).toHaveBeenCalledTimes(1);
            await start.mock.results[0].value;
        }
        const checkpoint = JSON.parse(Game._readSaveRaw()).checkpoint;
        expect(checkpoint.enemyName).toBe(prior || 'High Constable');
        expect(checkpoint.eliteAffix).toBeTruthy();
        expect(Game.enemy.isElite).toBe(true);
        expect(Game.enemy.affixes).toEqual([checkpoint.eliteAffix]);
        roll.mockReturnValue(0.9);
        expect(Game.loadGame()).toBe(true);
        expect(start).toHaveBeenCalledTimes(2);
        await start.mock.results.at(-1).value;
        expect(Game.enemy.name).toBe(checkpoint.enemyName);
        expect(Game.enemy.isElite).toBe(true);
        expect(Game.enemy.affixes).toEqual([checkpoint.eliteAffix]);
    });
});
