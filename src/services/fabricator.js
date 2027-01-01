import { gameplayRandom } from './gauntlet-preset.js';
import { validMaze } from '../ui/station.js';

export const challenges = {
    maze: { title: 'Light trail', rule: 'Swipe or use the arrows to reach the gold exit. Hitting a wall ends the attempt.' },
    circuit: { title: 'Circuit link', rule: 'Tap tiles to rotate them clockwise. Connect the green input to the gold exit.' },
    echo: { title: 'Echo code', rule: 'Watch the flashes, then repeat them in order. A wrong symbol ends the attempt.' },
    twins: { title: 'Twin signals', rule: 'Memorise the symbols. Tap two cards at a time to match all six pairs.' }
};
const ids = Object.keys(challenges);
const known = key => typeof key === 'string' && ids.includes(key);
const pick = (array, random) => array[Math.floor(random() * array.length)];
function shuffle(array, random) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

// Draw once per shop, even if the player walks away. The first attempt
// remains normal. Across a bag boundary the previous game stays excluded.
export function drawChallenge(history, random = gameplayRandom) {
    const bag = history?.remaining.length ? history.remaining : ids;
    const key = pick(bag.filter(id => id !== history?.last), random);
    const attempted = !!history?.attempted;
    return {
        challenge: { key, hard: attempted && random() < .25 },
        history: { last: key, remaining: bag.filter(id => id !== key), attempted }
    };
}

export function limit({ key, hard }) {
    if (key === 'twins') return hard ? 10 : 12;
    if (key === 'echo') return hard ? 8000 : 9000;
    if (key === 'circuit') return hard ? 15500 : 18000;
    return hard ? 17500 : 12500;
}

// Each route starts on the left of tile 0 and exits right of tile 8.
// Clockwise ports are up, right, down, left. Rotations keep a solution.
const routes = [
    [0, 1, 4, 3, 6, 7, 8], [0, 3, 4, 1, 2, 5, 8],
    [0, 1, 2, 5, 4, 7, 8], [0, 3, 6, 7, 4, 5, 8],
    [0, 1, 2, 5, 4, 3, 6, 7, 8], [0, 3, 6, 7, 4, 1, 2, 5, 8]
];
const delta = [-3, 1, 3, -1];
const rotate = pair => pair.map(port => (port + 1) % 4);
function layout(route, i) {
    const k = route.indexOf(i);
    return k < 0 ? [0, 1] : [i === 0 ? 3 : delta.indexOf(route[k - 1] - i),
        i === 8 ? 1 : delta.indexOf(route[k + 1] - i)];
}
export function currentPath(tiles) {
    const on = new Set();
    let i = 0, from = 3;
    while (tiles[i]?.includes(from) && !on.has(i)) {
        on.add(i);
        const out = tiles[i].find(p => p !== from);
        if (i === 8 && out === 1) return { on, linked: true };
        const next = i + delta[out];
        if (Math.abs(next % 3 - i % 3) > 1) break;
        i = next;
        from = (out + 2) % 4;
    }
    return { on, linked: false };
}

export function newBoard({ key, hard }, random = gameplayRandom) {
    const board = { key, hard, left: limit({ key, hard }) };
    if (key === 'maze') {
        const n = hard ? 11 : 9;
        const grid = Array.from({ length: n }, () => Array(n).fill(0));
        function carve(r, c) {
            grid[r][c] = 1;
            for (const [dy, dx] of shuffle([[-2,0],[2,0],[0,-2],[0,2]], random)) {
                if (r + dy <= 0 || r + dy >= n - 1 || c + dx <= 0 || c + dx >= n - 1 || grid[r + dy][c + dx]) continue;
                grid[r + dy / 2][c + dx / 2] = 1;
                carve(r + dy, c + dx);
            }
        }
        carve(1, 1);
        return { ...board, grid, r: 1, c: 1 };
    }
    if (key === 'circuit') {
        const route = pick(hard ? routes.slice(4) : routes.slice(0, 4), random);
        // Bound the rotation budget instead of letting random turns make
        // some boards solved on arrival and others prohibitively long.
        const turns = shuffle(hard ? [1,2,2,1,2,1,2,2] : [1,2,1,0,2,1], random);
        const tiles = Array.from({ length: 9 }, (_, i) => {
            let pair = layout(route, i);
            let moves = !i ? 0 : route.includes(i) ? turns.pop() : Math.floor(random() * 4);
            if (moves === 2 && Math.abs(pair[0] - pair[1]) === 2) moves = 1;
            for (let j = 0; j < moves; j++) pair = pair.map(port => (port + 3) % 4);
            return pair;
        });
        return { ...board, tiles };
    }
    if (key === 'echo') {
        const code = [];
        while (code.length < (hard ? 5 : 4)) code.push(pick([0,1,2,3].filter(x => x !== code.at(-1)), random));
        return { ...board, code, progress: 0, preview: true };
    }
    return { ...board, cards: shuffle([0,0,1,1,2,2,3,3,4,4,5,5], random),
        matched: [], flipped: [], preview: true };
}

// Return a verdict only when the round ends. The caller owns persistence,
// the clock and visuals. Ignore taps on hidden, resolved or settling tiles.
export function applyMove(b, i) {
    if (b.preview || !Number.isInteger(i) || i < 0 || i >= (b.cards?.length || b.tiles?.length || 4)) return;
    if (b.left <= 0) return false;
    if (b.key === 'maze') {
        const r = b.r + [-1,0,1,0][i], c = b.c + [0,1,0,-1][i];
        if (!b.grid[r][c]) return false;
        b.r = r; b.c = c;
        if (r === b.grid.length - 2 && c === r) return true;
    } else if (b.key === 'circuit') {
        b.tiles[i] = rotate(b.tiles[i]);
        if (currentPath(b.tiles).linked) return true;
    } else if (b.key === 'echo') {
        if (b.code[b.progress] !== i) return false;
        if (++b.progress === b.code.length) return true;
    } else {
        if (b.flipped.length === 2 || b.flipped.includes(i) || b.matched.includes(i)) return;
        b.flipped.push(i);
        if (b.flipped.length < 2) return;
        b.left--;
        if (b.cards[b.flipped[0]] === b.cards[i]) {
            b.matched.push(...b.flipped);
            b.flipped = [];
        }
        if (b.matched.length === 12) return true;
        if (!b.left) return false;
    }
}

const indices = (arr, n) => Array.isArray(arr) && arr.every(i => Number.isInteger(i) && i >= 0 && i < n);
const unique = a => new Set(a).size === a.length;
function validBoard(b) {
    if (!Number.isFinite(b.left) || b.left < 0 || b.left > limit(b)) return false;
    if (b.key === 'maze') return validMaze(b);
    if (b.key === 'circuit') {
        if (!Array.isArray(b.tiles) || b.tiles.length !== 9 ||
            !b.tiles.every(t => indices(t, 4) && t.length === 2 && unique(t))) return false;
        const straight = t => Math.abs(t[0] - t[1]) === 2;
        return !currentPath(b.tiles).linked && routes.some(route => b.tiles.every((t,i) =>
            straight(t) === straight(layout(route, i))));
    }
    if (typeof b.preview !== 'boolean') return false;
    if (b.key === 'echo') return indices(b.code, 4) && b.code.length === (b.hard ? 5 : 4)
        && Number.isInteger(b.progress) && b.progress >= 0 && b.progress < b.code.length && (!b.preview || !b.progress);
    if (!indices(b.cards, 6) || b.cards.slice().sort().join('') !== '001122334455'
        || !indices(b.matched, 12) || !indices(b.flipped, 12) || !unique([...b.matched, ...b.flipped])
        || b.matched.length % 2 || b.matched.length === 12 || b.flipped.length > 2
        || !Number.isInteger(b.left) || !b.left || b.matched.length / 2 > limit(b) - b.left) return false;
    return b.matched.every((i,k) => b.cards[i] === b.cards[b.matched[k ^ 1]])
        && (b.flipped.length < 2 || b.cards[b.flipped[0]] !== b.cards[b.flipped[1]])
        && (!b.preview || (!b.matched.length && !b.flipped.length && b.left === limit(b)));
}
export function validFabricator(history, shop) {
    if (history != null && (!known(history.last) || typeof history.attempted !== 'boolean'
        || !Array.isArray(history.remaining) || !history.remaining.every(known)
        || !unique([history.last, ...history.remaining]))) return false;
    const game = shop?.challenge, board = shop?.maze;
    if (!game) return board == null || (!history && board.key == null && validMaze(board));
    if (!known(game.key) || typeof game.hard !== 'boolean' || history?.last !== game.key) return false;
    if ((shop.hacked && !history.attempted) || (game.hard && !history.attempted)) return false;
    return board == null || (shop.hacked === true && history.attempted && !shop.outcome &&
        board.key === game.key && board.hard === game.hard && validBoard(board));
}
