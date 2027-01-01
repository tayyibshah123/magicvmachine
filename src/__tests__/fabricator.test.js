import { describe, expect, it } from 'vitest';
import { applyMove, currentPath, drawChallenge, limit, newBoard, validFabricator } from '../services/fabricator.js';

function randomFrom(seed) {
    return () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 0x100000000);
}

const valid = board => validFabricator({ last: board.key, attempted: true, remaining: [] },
    { challenge: { key: board.key, hard: board.hard }, maze: board, hacked: true });

// Solve by exploring actual tile ports. Never use the generator's solution.
function solveCircuit(tiles, at = 0, incoming = 3, visited = []) {
    if (!tiles[at] || visited.includes(at)) return;
    const moves = [];
    for (let i = 0; i < 4; i++) {
        const pair = tiles[at].map(p => (p + i) % 4);
        if (pair.includes(incoming)) {
            const out = pair.find(p => p !== incoming);
            if (at === 8 && out === 1) return moves;
            const next = at + [-3,1,3,-1][out];
            if (Math.abs(next % 3 - at % 3) <= 1) {
                const suffix = solveCircuit(tiles, next, (out + 2) % 4, [...visited, at]);
                if (suffix) return [...moves, ...suffix];
            }
        }
        moves.push(at);
    }
}

describe('Fabricator rotation and challenge rules', () => {
    it('allows each game from shop one, cycles the bag and avoids repeats after restoring progress', () => {
        const first = new Set();
        for (const n of [0,.25,.5,.75]) {
            let history;
            for (let round = 0; round < 5; round++) {
                const seen = new Set();
                for (let i = 0; i < 4; i++) {
                    const result = drawChallenge(history, () => n);
                    expect(result.challenge.key).not.toBe(history?.last);
                    expect(result.challenge.hard).toBe(!!history && n < .25);
                    if (!history) first.add(result.challenge.key);
                    seen.add(result.challenge.key);
                    history = JSON.parse(JSON.stringify({ ...result.history, attempted: true }));
                }
                expect(seen.size).toBe(4);
            }
        }
        expect(first.size).toBe(4);
        const skipped = drawChallenge(null, () => 0);
        expect(drawChallenge(skipped.history, () => 0).challenge.hard).toBe(false);
    });

    for (const hard of [false,true]) {
        it('keeps the original maze size, timer and collision rules, hard=' + hard, () => {
            const b = newBoard({key:'maze',hard}, randomFrom(8));
            expect(b.grid).toHaveLength(hard ? 11 : 9);
            expect(b.left).toBe(hard ? 17500 : 12500);
            expect(valid(b)).toBe(true);
            expect(applyMove(b, 0)).toBe(false);
        });
        it('always offers a solvable, unfinished circuit with bounded turns, hard=' + hard, () => {
            const rand = randomFrom(10);
            for (let seed = 0; seed < 100; seed++) {
                const b = newBoard({key:'circuit',hard}, rand);
                const solution = solveCircuit(b.tiles);
                expect(solution.length).toBeGreaterThan(0);
                expect(solution.length).toBeLessThanOrEqual(hard ? 13 : 7);
                for (const move of solution) {
                    expect(valid(b)).toBe(true);
                    expect(currentPath(b.tiles).linked).toBe(false);
                    applyMove(b,move);
                }
                expect(currentPath(b.tiles).linked).toBe(true);
            }
        });
        it('guards playback and validates repeated inputs on Echo code, hard=' + hard, () => {
            const b = newBoard({key:'echo',hard}, randomFrom(2));
            expect(b.code).toHaveLength(hard ? 5 : 4);
            applyMove(b,b.code[0]);
            expect(b.progress).toBe(0);
            b.preview = false;
            expect(applyMove({...b}, (b.code[0]+1)%4)).toBe(false);
            for (const i of b.code) {
                expect(valid(b)).toBe(true);
                const verdict = applyMove(b,i);
                expect(verdict).toBe(b.progress === b.code.length ? true : undefined);
            }
        });
        it('uses one turn per pair, ignores double taps, and accepts a final pair on the last turn, hard=' + hard, () => {
            const b = newBoard({key:'twins',hard}, randomFrom(30));
            b.preview = false;
            applyMove(b,0);
            applyMove(b,0);
            expect(b.flipped).toEqual([0]);
            const wrong = b.cards.findIndex(x => x !== b.cards[0]);
            applyMove(b,wrong);
            applyMove(b,2);
            expect(b.left).toBe(limit(b)-1);
            expect(valid(b)).toBe(true);
            expect(b.flipped).toEqual([0,wrong]);
            b.flipped = [];
            b.left = 6;
            for (let i=0;i<6;i++) {
                applyMove(b,b.cards.indexOf(i));
                expect(valid(b)).toBe(true);
                const verdict = applyMove(b,b.cards.lastIndexOf(i));
                expect(verdict).toBe(i === 5 ? true : undefined);
            }
        });
    }
    it('rejects invalid boards, histories and attempts with settled prices', () => {
        for (const key of ['circuit','echo','twins','maze']) {
            const b = newBoard({key,hard:false});
            expect(valid({...b,left:Infinity})).toBe(false);
            expect(validFabricator({last:key,attempted:true,remaining:[key]},null)).toBe(false);
            expect(validFabricator({last:key,attempted:true,remaining:[]},
                {challenge:{key,hard:false},maze:b,hacked:true,outcome:'hack-win'})).toBe(false);
        }
        expect(valid({...newBoard({key:'circuit',hard:false}),tiles:Array(9).fill([3,3])})).toBe(false);
        expect(valid({...newBoard({key:'twins',hard:false}),cards:Array(12).fill(0)})).toBe(false);
        expect(valid({...newBoard({key:'echo',hard:false}),progress:9})).toBe(false);
    });
});
