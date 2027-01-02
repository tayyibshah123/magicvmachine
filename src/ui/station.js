// Keep fixed-price, irreversible choices out of the live underlying controls.
import { getMastery } from './mastery.js';

export function confirmAction({ id, title, body, action, danger = false, accept, cancel = 'Back' }) {
    if (document.getElementById(id)) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'checkpoint-dialog station-question';
    dialog.id = id;
    dialog.setAttribute('aria-labelledby', id + '-title');
    const heading = document.createElement('h2');
    heading.id = id + '-title';
    heading.textContent = title;
    const copy = document.createElement('p');
    copy.textContent = body;
    dialog.append(heading, copy);
    const previous = document.activeElement;
    const close = () => {
        if (!dialog.isConnected) return;
        dialog.close?.();
        dialog.remove();
        if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
    const button = (label, tone, fn) => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'btn ' + tone;
        el.textContent = label;
        el.onclick = event => {
            event.stopPropagation();
            if (!dialog.isConnected) return;
            close();
            fn?.();
        };
        dialog.append(el);
        return el;
    };
    if (accept) button(action, danger ? 'danger' : 'primary', accept).id = id + '-confirm';
    button(cancel, 'secondary').autofocus = true;
    dialog.oncancel = dialog.onclose = close;
    document.body.append(dialog);
    if (dialog.showModal) dialog.showModal();
    else dialog.open = true;
}

// An interrupted hack always resumes on the same traversable board.
export function validMaze(maze) {
    if (!maze || typeof maze.hard !== 'boolean') return false;
    const n = maze.hard ? 11 : 9;
    const { grid, r, c, left } = maze;
    if (!Array.isArray(grid) || grid.length !== n || !grid.every((row, y) =>
        Array.isArray(row) && row.length === n && row.every((cell, x) =>
            cell === 0 || (cell === 1 && x > 0 && x < n - 1 && y > 0 && y < n - 1)))) return false;
    if (!Number.isInteger(r) || !Number.isInteger(c) || !grid[r]?.[c] || !grid[1][1]
        || !Number.isFinite(left) || left < 0 || left > (maze.hard ? 17500 : 12500)) return false;
    const found = new Set([n + 1]);
    for (const cell of found) {
        for (const step of [1, -1, n, -n]) {
            const target = cell + step;
            if (grid[Math.floor(target / n)]?.[target % n]) found.add(target);
        }
    }
    return found.has(r * n + c) && found.has((n - 2) * n + n - 2);
}

export function recovery(player, fraction, amount = Math.floor(player.maxHp * fraction)) {
    const { currentHp: before, maxHp } = player;
    const reduced = player.hasEffect?.('constrict');
    const after = player.hasEffect?.('reality_shift') && amount > 0
        ? Math.max(0, before - amount)
        : Math.min(maxHp, before + (reduced ? Math.floor(amount * reduced.val) : amount));
    return { before, after, text: before + ' → ' + after + ' / ' + maxHp + ' HP' };
}

export function classStanding(progress, cls, target, earned) {
    if (!target || !cls) return;
    const xp = progress.xp(cls.id);
    const next = progress.next(cls.id);
    const delta = earned?.classId === cls.id && earned.after === xp && earned.amount;
    target.replaceChildren();
    const total = document.createElement('strong');
    total.textContent = (delta ? '+' + delta + ' XP  ·  ' : '') + xp.toLocaleString() + ' XP';
    const meter = document.createElement('progress');
    const mastery = getMastery(cls.id, xp);
    meter.max = next?.xp || 2800;
    meter.value = Math.min(meter.max, xp);
    meter.style.accentColor = cls.color;
    meter.setAttribute('aria-label', cls.name + ' XP');
    const label = document.createElement('span');
    label.textContent = next ? 'Next · ' + next.name + ' at ' + next.xp.toLocaleString() + ' XP' : 'All abilities unlocked';
    if (!next) label.textContent = mastery.next;
    target.append(total, meter, label);
    if (mastery.crest) {
        const badge = document.createElement('span');
        badge.className = 'ending-crest';
        badge.textContent = '✦ ' + cls.name + ' crest · Sanctuary restored';
        target.append(badge);
    }
}
