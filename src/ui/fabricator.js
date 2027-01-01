import { challenges, limit, currentPath, newBoard, applyMove } from '../services/fabricator.js';
import { icon } from './icons.js';

const symbols = ['glyphLightning','metaLife','defend','mana','glyphFire','grovePlotBloom'];
const labels = ['Lightning','Heart','Shield','Crystal','Fire','Bloom'];
const colours = ['#77f7ff','#ff92b5','#ffd585','#cbabff','#ffac6b','#84ffbc'];
const dirs = ['up','right','down','left'];

function paintMaze(canvas, b, trail) {
    const ctx = canvas.getContext('2d'), step = canvas.width / b.grid.length;
    ctx.save();
    ctx.scale(step, step);
    ctx.fillStyle = '#08162a';
    ctx.fillRect(0, 0, b.grid.length, b.grid.length);
    for (const [y,row] of b.grid.entries()) {
        for (const [x,open] of row.entries()) {
            if (open) {
                ctx.fillStyle = '#468ca6';
                ctx.fillRect(x + .47, y + .47, .06, .06);
                ctx.strokeStyle = '#266780';
                ctx.lineWidth = .05;
                ctx.strokeRect(x - .02, y - .02, 1.04, 1.04);
            } else {
                ctx.fillStyle = '#1e3959';
                ctx.fillRect(x + .04, y + .04, .92, .92);
                ctx.fillStyle = '#142640';
                ctx.fillRect(x + .08, y + .1, .84, .82);
            }
        }
    }
    // Connect neighbouring open cells, so walls are distinct even without colour.
    for (const [y,row] of b.grid.entries()) for (const [x,open] of row.entries()) {
        if (!open) continue;
        ctx.fillStyle = '#08162a';
        if (row[x+1]) ctx.fillRect(x+.91,y+.01,.18,.98);
        if (b.grid[y+1][x]) ctx.fillRect(x+.01,y+.91,.98,.18);
    }
    trail.forEach(([x,y],i) => {
        ctx.fillStyle = 'rgba(76,243,255,' + ((i + 1) / 8) + ')';
        ctx.fillRect(x+.41,y+.41,.18,.18);
    });
    ctx.save();
    ctx.translate(b.grid.length - 1.5, b.grid.length - 1.5);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = ctx.fillStyle = ctx.shadowColor = '#ffd274';
    ctx.lineWidth = .06;
    ctx.shadowBlur = 13;
    ctx.strokeRect(-.29,-.29,.58,.58);
    ctx.fillRect(-.16,-.16,.32,.32);
    ctx.restore();
    ctx.translate(b.c + .5, b.r + .5);
    ctx.strokeStyle = ctx.fillStyle = ctx.shadowColor = '#7ffaff';
    ctx.shadowBlur = 15;
    ctx.lineWidth = .055;
    ctx.beginPath(); ctx.arc(0,0,.4,0,2*Math.PI); ctx.stroke();
    ctx.beginPath(); ctx.arc(0,0,.24,0,2*Math.PI); ctx.fill();
    ctx.restore();
    canvas.setAttribute('aria-label', `Row ${b.r}, column ${b.c}. Exit at row and column ${b.grid.length-2}.`);
}

function tileFace(tile, b, i, lit, powered) {
    if (b.key === 'circuit') {
        const ends = [[50,0],[100,50],[50,100],[0,50]];
        const [a,z] = b.tiles[i];
        const path = 'M' + ends[a].join(' ') + ' L50 50 L' + ends[z].join(' ');
        tile.classList.toggle('powered',powered.has(i));
        tile.setAttribute('aria-label', `Tile ${i+1}, ${dirs[a]} to ${dirs[z]}. Rotate clockwise`);
        tile.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true" stroke="currentColor" fill="none" stroke-linejoin="round">
            <path d="${path}" stroke-width="23" opacity=".25"/><path d="${path}" stroke-width="8"/>
            <circle cx="50" cy="50" r="10" fill="#12223b" stroke-width="3"/><circle cx="50" cy="50" r="4" fill="currentColor"/></svg>`;
        return;
    }
    const echo = b.key === 'echo', matched = !echo && b.matched.includes(i);
    const show = echo || b.preview || matched || b.flipped.includes(i);
    const id = echo ? i : b.cards[i];
    tile.style.setProperty('--symbol', show ? colours[id] : '#8298b9');
    tile.classList.toggle('flashing',lit === i);
    tile.classList.toggle('matched',matched);
    tile.setAttribute('aria-label', (matched ? 'Matched ' : '') + (show ? labels[id] : 'Reveal card ' + (i+1)));
    tile.innerHTML = icon(show ? symbols[id] : 'metaDataCache');
    tile.disabled = b.preview || (!echo && show);
}

// One clock, save and pause boundary for every challenge. Save each move,
// commit the result before the brief reveal, never replay a completed round.
export function playFabricator(game, audio) {
    return new Promise(resolve => {
        const root = document.getElementById('hack-minigame-overlay');
        const query = selector => root.querySelector(selector);
        const maze = query('#hack-maze'), tiles = query('#hack-tiles'), pad = query('.hack-joypad');
        const status = query('#hack-result'), bar = query('.hack-timer'), value = query('#hack-timer-value');
        const shop = document.getElementById('screen-shop');
        const saved = game._shopMaze;
        const board = game._shopMaze = saved || newBoard(game._shopChallenge);
        const { key, hard } = board, isMaze = key === 'maze', twins = key === 'twins';
        const total = limit(board), trail = [];
        const controller = new AbortController();
        const listen = (el, name, handler) => el.addEventListener(name, handler, { signal: controller.signal });
        const pieceCount = board.tiles?.length ?? board.cards?.length ?? (key === 'echo' ? 4 : 0);
        const pieces = Array.from({length:pieceCount}, (_, i) => {
            const button = document.createElement('button');
            button.type = 'button';
            listen(button, 'click', () => move(i));
            return button;
        });
        let frozen = !!saved, done = false, last = performance.now(), lit = -1;
        let pointer = null, phase = 0, elapsed = 0, interval;
        root.dataset.challenge = key;
        root.classList.remove('hidden');
        root.removeAttribute('data-verdict');
        shop.inert = true;
        query('#hack-title').textContent = challenges[key].title;
        query('.hack-brand').textContent = hard ? 'Fabricator · Hard' : 'Fabricator';
        query('#hack-subtitle').textContent = challenges[key].rule;
        maze.hidden = pad.hidden = !isMaze;
        tiles.hidden = isMaze;
        tiles.replaceChildren(...pieces);
        if (isMaze) maze.width = maze.height = board.grid.length * 64;
        const waiting = () => twins && board.flipped.length === 2;
        function meter() {
            value.textContent = twins ? board.left + ' turns' : (Math.ceil(board.left / 100) / 10).toFixed(1) + 's';
            bar.style.setProperty('--remaining',board.left / total);
            bar.classList.toggle('low',board.left <= total / 4);
        }
        function draw() {
            meter();
            if (isMaze) paintMaze(maze, board, trail);
            else {
                const on = board.tiles && currentPath(board.tiles).on;
                pieces.forEach((piece,i) => tileFace(piece, board, i, lit, on));
            }
            status.textContent = {
                maze: 'Reach the gold diamond',
                circuit: 'Green input  →  Gold exit',
                echo: board.preview ? (lit < 0 ? 'Watch the sequence' : (phase + 1) + ' · ' + labels[lit])
                    : 'Your turn · ' + board.progress + ' / ' + board.code?.length,
                twins: board.preview ? 'Remember the pairs' : board.matched?.length / 2 + ' / 6 pairs'
            }[key];
        }
        function focusBoard() {
            const first = isMaze ? pad.querySelector('button') : pieces.find(p => !p.disabled);
            (first || query('#hack-pause')).focus({preventScroll:true});
        }
        function sample() {
            const now = performance.now();
            const dt = now - last;
            last = now;
            if (frozen || done) return;
            if (board.preview || waiting()) elapsed += dt;
            else if (!twins) board.left = Math.max(0, board.left - dt);
        }
        function save() {
            if (game.saveGame() !== false) return;
            game._freezeMaze();
            game._afterSaveRetry(() => {
                if (!game.paused && !document.hidden && game._shopMaze === board) game._resumeMaze();
            });
        }
        function finish(win) {
            if (done) return;
            done = true;
            controller.abort();
            clearInterval(interval);
            draw();
            root.dataset.verdict = win ? 'win' : 'loss';
            status.textContent = win ? 'Success · 25% off' : 'Locked out · Prices doubled';
            resolve(win);
            setTimeout(() => {
                if (game._shopMaze && game._shopMaze !== board) return;
                root.classList.add('hidden');
                shop.inert = false;
                if (shop.classList.contains('active')) document.getElementById('btn-leave-shop')?.focus({preventScroll:true});
            }, 900);
        }
        function blocked() {
            return done || frozen || game.paused || document.hidden || game._saveProblem;
        }
        function move(i) {
            if (blocked() || board.preview || waiting()) return;
            sample();
            if (!board.left) return finish(false);
            if (isMaze) {
                trail.push([board.c,board.r]);
                if (trail.length > 6) trail.shift();
            }
            const verdict = applyMove(board, i);
            if (verdict !== undefined) return finish(verdict);
            if (waiting()) elapsed = 0;
            audio.playSound('click');
            draw();
            if (twins && !waiting() && !tiles.contains(document.activeElement)) focusBoard();
            save();
        }
        function update() {
            if (blocked()) return;
            sample();
            if (!board.left) return finish(false);
            if (!board.preview && !waiting()) {
                if (!twins) meter();
                return;
            }
            if (waiting()) {
                if (elapsed < 650) return;
                board.flipped = [];
            } else if (twins) {
                if (elapsed < (hard ? 2000 : 2600)) return;
                board.preview = false;
            } else {
                if (elapsed < (lit < 0 ? phase ? 240 : 480 : hard ? 460 : 560)) return;
                if (lit >= 0) { lit = -1; phase++; }
                else if (phase < board.code.length) { lit = board.code[phase]; audio.playSound('click'); }
                else board.preview = false;
            }
            elapsed = 0;
            draw();
            if (!board.preview) {
                save();
                if (!game._saveProblem) focusBoard();
            }
        }
        game._freezeMaze = () => { sample(); frozen = true; pointer = null; };
        game._resumeMaze = () => {
            if (!frozen || done) return;
            last = performance.now();
            frozen = false;
            focusBoard();
        };
        game._abortMaze = () => { if (!blocked()) finish(false); };
        listen(query('#hack-pause'), 'click', () => {
            if (blocked()) return;
            game._suspendScene();
            game._showPauseOverlay();
            save();
        });
        if (isMaze) {
            for (const button of pad.querySelectorAll('.hack-dpad')) {
                listen(button,'click',() => move(dirs.indexOf(button.dataset.dir)));
            }
            listen(document, 'keydown', e => {
                const i = ['arrowup','arrowright','arrowdown','arrowleft','w','d','s','a'].indexOf(e.key.toLowerCase());
                if (i < 0 || blocked()) return;
                e.preventDefault();
                if (!e.repeat) move(i % 4);
            });
            listen(maze,'pointerdown',e => {
                if (!e.isPrimary || blocked()) return;
                pointer = e;
                maze.setPointerCapture(e.pointerId);
            });
            listen(maze,'pointercancel',() => { pointer = null; });
            listen(maze,'pointerup',e => {
                if (pointer?.pointerId !== e.pointerId) return;
                const x = e.clientX - pointer.clientX, y = e.clientY - pointer.clientY;
                pointer = null;
                if (Math.max(Math.abs(x),Math.abs(y)) < 14) return;
                move(Math.abs(x) > Math.abs(y) ? x > 0 ? 1 : 3 : y > 0 ? 2 : 0);
            });
        }
        draw();
        if (saved) { game._suspendScene(); game._showPauseOverlay(); }
        else {
            save();
            if (!game._saveProblem) focusBoard();
            last = performance.now();
        }
        interval = setInterval(update, 50);
    });
}
