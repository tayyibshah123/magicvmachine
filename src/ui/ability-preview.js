import { Progress } from '../services/class-progress.js';
import { PLAYER_CLASSES } from '../constants.js';

// A demonstration is local to its host. No timers, rolls or entities are shared with combat.
export function showAbilityPreview(container, classId, thresholdXP) {
    const move = Progress.milestones(classId).find(m => m.xp === thresholdXP);
    if (!move || !container) return () => {};
    const demo = document.createElement('div');
    demo.className = 'move-sample';
    demo.dataset.move = classId + '-' + thresholdXP;
    demo.style.setProperty('--move', PLAYER_CLASSES.find(c => c.id === classId)?.color || '#43faff');
    const name = document.createElement('b');
    name.textContent = move.name;
    const outcome = document.createElement('span');
    outcome.textContent = move.description;
    const attack = thresholdXP === 100 && classId !== 'summoner' || /Fire|Counter|Overload|Boost|Grand|Major/.test(move.name);
    const glyph = /reroll|Volley|Tribute|Lightning|Pawn/.test(move.name) ? '↻' : /Wisp|Spark/.test(move.name) ? '◆'
        : /Spirit|Grove|Apex|Pack|Call/.test(move.name) ? '✧' : /Guard|Bash|Aegis|Ice|Fortress/.test(move.name) ? '⬡' : '✦';
    demo.innerHTML = '<svg aria-hidden="true" viewBox="0 0 64 56"><path fill="var(--move)" d="M0 29 12 17 22 29 12 40Z"/>' +
        (attack ? '<circle fill="#fff" class="move-bolt" cx="14" cy="28" r="4"/><rect x="44" y="21" width="16" height="15" rx="3" fill="#fc456d"/>' :
            '<path stroke="var(--move)" fill="none" d="M9 12L29 3 49 12V36L29 52 9 36Z"/>') +
        '<text class="outcome" x="22" y="33" font-size="24" fill="#f6ffda">' + glyph + '</text></svg>';
    demo.append(name, outcome);
    container.replaceChildren(demo);
    return () => demo.remove();
}

export function renderClassReward(receipt, award) {
    document.getElementById('class-award')?.remove();
    const label = document.getElementById('reward-instruction');
    if (!receipt || !label) return;
    const panel = document.createElement('section');
    panel.id = 'class-award';
    panel.setAttribute('role', 'status');
    label.before(panel);
    const loot = receipt.loot || {};
    if (receipt.options?.length && receipt.status !== 'committed') {
        const options = document.getElementById('reward-options');
        if (options) options.setAttribute('aria-label', 'Choose one upgrade for this run');
    }
    const earned = document.createElement('div');
    earned.className = 'earned-loot';
    earned.textContent = [[loot.frags, 'Fragments'], [loot.sparks, 'Sparks'], [loot.files, 'File'], [loot.intel, 'Intel'], [award?.amount, 'XP']]
        .filter(([n]) => n > 0).map(([n, unit]) => '+' + n + ' ' + (unit === 'Sparks' && n === 1 ? 'Spark' : unit)).join(' · ');
    if (!earned.textContent && !award && !receipt.forge) { panel.remove(); return; }
    if (earned.textContent) panel.append(earned);
    if (receipt.forge) {
        const tier = document.createElement('div');
        tier.textContent = 'Signature Forge · Tier ' + receipt.forge + ' this run';
        panel.append(tier);
    }
    if (!award || award.before >= 1400) return;
    const cls = PLAYER_CLASSES.find(c => c.id === award.classId);
    const next = Progress.next(award.classId, award.after), goal = next?.xp || 1400;
    const header = document.createElement('div');
    header.className = 'xp-caption';
    const total = document.createElement('b'), target = document.createElement('span');
    total.textContent = cls.name + ' · ' + award.after.toLocaleString('en-GB') + ' XP';
    target.textContent = next ? next.name + ' at ' + goal.toLocaleString('en-GB') : 'All abilities earned';
    header.append(total, target);
    const bar = document.createElement('div');
    bar.className = 'xp-meter';
    bar.style.setProperty('--from', award.before / goal);
    bar.style.setProperty('--to', Math.min(1, award.after / goal));
    bar.style.setProperty('--fill', cls.color);
    panel.append(header, bar);
    for (const move of award.unlocks) {
        const row = document.createElement('div'), example = document.createElement('div');
        row.className = 'xp-move';
        const watch = document.createElement('button');
        watch.type = 'button';
        watch.className = 'watch-move';
        // The screen rejects transparent taps. A button must be operable as
        // soon as it appears, including on the slowest transition frames.
        const screen = panel.closest('#screen-reward');
        if (screen && (screen.classList.contains('screen-preparing') || !screen.classList.contains('active'))) {
            watch.disabled = true;
            const reveal = () => {
                if (!watch.isConnected || screen.classList.contains('hidden')) return;
                if (screen.classList.contains('active') && Number(getComputedStyle(screen).opacity) > 0
                    && Number(getComputedStyle(panel).opacity) > 0) watch.disabled = false;
                else requestAnimationFrame(reveal);
            };
            requestAnimationFrame(reveal);
        }
        const preview = document.createElement('div');
        const caption = document.createElement('span');
        caption.textContent = move.name + ' unlocked';
        example.append(caption, preview);
        // Reserve both layouts before the cards can receive a tap.
        showAbilityPreview(preview, cls.id, move.xp);
        let playing = false;
        const reset = () => {
            playing = false;
            preview.classList.add('preview-hidden');
            preview.setAttribute('aria-hidden', 'true');
            caption.classList.remove('preview-hidden');
            watch.textContent = 'Watch';
            watch.setAttribute('aria-label', 'Watch ' + move.name);
        };
        reset();
        watch.onclick = () => {
            if (playing) return reset();
            playing = true;
            caption.classList.add('preview-hidden');
            preview.classList.remove('preview-hidden');
            preview.removeAttribute('aria-hidden');
            watch.textContent = 'Close';
            watch.setAttribute('aria-label', 'Close example');
            example.onanimationend = event => {
                if (playing && event.animationName === 'moveOutcome') watch.textContent = 'Done';
            };
        };
        row.append(example, watch);
        panel.append(row);
    }
}
