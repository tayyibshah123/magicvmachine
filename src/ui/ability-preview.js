import { getMastery } from './mastery.js';
import { goalName } from '../services/featured-objective.js';
import { Progress } from '../services/class-progress.js';
import { PLAYER_CLASSES } from '../constants.js';
import { abilityScene, exampleCue, paintExample } from './ability-scenes.js';

let active = null;
export function closeAbilityPreview() {
    if (!active) return false;
    active.close();
    return true;
}

export function showAbilityPreview(container, classId, thresholdXP, reduced = false) {
    const move = Progress.milestones(classId).find(m => m.xp === thresholdXP);
    const scene = abilityScene(classId, thresholdXP);
    if (!move || !scene || !container) return () => {};
    closeAbilityPreview();
    const cls = PLAYER_CLASSES.find(c => c.id === classId);
    const demo = document.createElement('dialog');
    demo.className = 'move-sample';
    demo.dataset.move = classId + '-' + thresholdXP;
    demo.style.setProperty('--move', cls.color);
    demo.setAttribute('aria-labelledby', 'move-title');
    demo.innerHTML = `<div class="move-heading"><small></small><h2 id="move-title"></h2></div>
        <div class="move-stage" aria-hidden="true">
            <canvas width="680" height="272"></canvas><strong></strong>
        </div>
        <div class="move-steps"></div>
        <div class="move-actions"><button type="button">Replay</button><button type="button">Done</button></div>`;
    demo.querySelector('small').textContent = cls.name + ' · ' + thresholdXP.toLocaleString('en-GB') + ' XP';
    demo.querySelector('h2').textContent = move.name;
    const [replay, done] = demo.querySelectorAll('button');
    const steps = demo.querySelector('.move-steps');
    const cue = demo.querySelector('.move-stage strong');
    const canvas = demo.querySelector('canvas');
    const ctx = typeof Path2D !== 'undefined' && canvas.getContext('2d');
    const still = reduced || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !ctx;
    let lastCue;
    const buttons = scene.map(({ text }, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = text;
        button.onclick = () => play(i, false);
        steps.append(button);
        return button;
    });
    const opener = container.parentElement?.querySelector('.watch-move') || document.activeElement;
    let frame, selected = -1;
    function close() {
        if (active?.dialog !== demo) return;
        active = null;
        if (frame != null) cancelAnimationFrame(frame);
        if (demo.open) demo.close?.();
        demo.remove();
        if (opener?.isConnected) opener.focus({preventScroll:true});
    }
    function show(i, t) {
        if (selected !== i) {
            selected = i;
            buttons.forEach((button,n) => button.setAttribute('aria-current', String(n === i)));
            demo.dataset.step = String(i + 1);
            if (steps.scrollHeight > steps.clientHeight) {
                const current = buttons[i];
                const top = current.offsetTop - steps.scrollTop;
                if (top < 0) steps.scrollTop = current.offsetTop;
                else if (top + current.offsetHeight > steps.clientHeight) {
                    steps.scrollTop += top + current.offsetHeight - steps.clientHeight;
                }
            }
        }
        const value = exampleCue(scene[i], t);
        if (value !== lastCue) cue.textContent = lastCue = value;
        if (ctx) paintExample(ctx, classId, scene, i, t, cls.color);
    }
    // Hold each result, and let the player inspect individual steps at will.
    // Bound the delta so a backgrounded page cannot skip the remaining steps.
    function play(start, all) {
        if (frame != null) cancelAnimationFrame(frame);
        if (still) {
            show(start, 1);
            replay.textContent = start === scene.length - 1 ? 'Start over' : 'Next step';
            return;
        }
        const duration = 2450;
        let elapsed = 0, previous;
        const tick = now => {
            if (!demo.isConnected) return close();
            elapsed += previous == null ? 0 : Math.min(100, now - previous);
            previous = now;
            const last = all ? scene.length - 1 : start;
            const i = Math.min(last, start + Math.floor(elapsed / duration));
            const t = Math.min(1, elapsed / duration - (i - start));
            show(i, t);
            frame = t < 1 ? requestAnimationFrame(tick) : null;
        };
        show(start, 0);
        frame = requestAnimationFrame(tick);
    }
    replay.onclick = () => play(still ? (selected + 1) % scene.length : 0, true);
    done.onclick = close;
    demo.oncancel = e => { e.preventDefault(); close(); };
    demo.onclose = close;
    container.append(demo);
    active = {dialog:demo, close};
    if (demo.showModal) demo.showModal();
    else demo.setAttribute('open','');
    const density = Math.min(2, window.devicePixelRatio || 1);
    const pixels = Math.ceil(canvas.getBoundingClientRect().width * density);
    if (pixels > canvas.width) {
        canvas.width = pixels;
        canvas.height = Math.round(pixels * .4);
    }
    play(0, true);
    return close;
}

export function renderClassReward(receipt, award, reduced = false) {
    if (active?.dialog.closest('#class-award')) closeAbilityPreview();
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
    const celebration = [goalName(receipt.featured) && goalName(receipt.featured) + ' complete',
        receipt.firstSparks && 'Keep Sparks for permanent Sanctuary upgrades.'].filter(Boolean);
    if (celebration.length) {
        const note = document.createElement('div');
        note.className = 'reward-goal';
        note.textContent = celebration.join(' · ');
        panel.append(note);
    }
    if (!award) return;
    const cls = PLAYER_CLASSES.find(c => c.id === award.classId);
    const next = Progress.next(award.classId, award.after), goal = next?.xp || (award.before < 1400 ? 1400 : 2800);
    const header = document.createElement('div');
    header.className = 'xp-caption';
    const total = document.createElement('b'), target = document.createElement('span');
    total.textContent = cls.name + ' · ' + award.after.toLocaleString('en-GB') + ' XP';
    target.textContent = next ? next.name + ' at ' + goal.toLocaleString('en-GB') : award.before < 1400 ? 'Mastery trim earned' : award.before < 2800 && award.after >= 2800 ? 'Trail earned' : getMastery(cls.id, award.after).next;
    header.append(total, target);
    const bar = document.createElement('div');
    bar.className = 'xp-meter';
    bar.style.setProperty('--from', Math.min(1, award.before / goal));
    bar.style.setProperty('--to', Math.min(1, award.after / goal));
    bar.style.setProperty('--fill', cls.color);
    panel.append(header);
    if (award.before < 2800) panel.append(bar);
    for (const move of award.unlocks) {
        const row = document.createElement('div'), example = document.createElement('div');
        row.className = 'xp-move';
        const watch = document.createElement('button');
        watch.type = 'button';
        watch.className = 'watch-move';
        const caption = document.createElement('span');
        caption.textContent = move.name + ' unlocked';
        if (move.xp === 100 && Progress.unlockedShared('reroll', award)) {
            caption.append(document.createElement('br'), 'Keep & Reroll unlocked');
        }
        example.append(caption);
        watch.textContent = 'Watch';
        watch.setAttribute('aria-label', 'Watch ' + move.name);
        watch.setAttribute('aria-haspopup', 'dialog');
        watch.onclick = () => {
            if (active?.dialog.parentElement === example) return closeAbilityPreview();
            showAbilityPreview(example, cls.id, move.xp, reduced);
        };
        row.append(example, watch);
        panel.append(row);
    }
}
