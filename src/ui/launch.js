// Custom title lettering stays identical before web fonts load and offline.
const letters = {
    M: 'M0 24V0H5L14 14L23 0H28V24H23V8L15 20H13L5 8V24Z',
    A: 'M0 24V4L4 0H21L25 4V24H20V16H5V24ZM5 11H20V5H5Z',
    G: 'M25 7H20V5H5V19H20V15H12V10H25V20L21 24H4L0 20V4L4 0H21L25 4Z',
    I: 'M0 0H5V24H0Z',
    C: 'M25 7H20V5H5V19H20V17H25V20L21 24H4L0 20V4L4 0H21L25 4Z',
    H: 'M0 0H5V10H20V0H25V24H20V15H5V24H0Z',
    N: 'M0 24V0H5L20 16V0H25V24H20L5 8V24Z',
    E: 'M0 0H24V5H5V10H21V14H5V19H24V24H0Z'
};

function word(text) {
    let x = 0, paths = '';
    for (const char of text) {
        paths += `<path transform="translate(${x} 0)" fill-rule="evenodd" d="${letters[char]}"/>`;
        x += ({M: 28, I: 5, E: 24}[char] || 25) + 3;
    }
    return `<svg aria-hidden="true" viewBox="0 0 ${x - 3} 24" fill="currentColor">${paths}</svg>`;
}

export function wordmark() {
    return word('MAGIC') + `<svg aria-hidden="true" viewBox="0 0 34 26">
        <path fill="#ff6187" d="M0 0H9L21 21L17 26H14Z"/>
        <path fill="#61f2ff" d="M25 0H34L18 26H14L12 22Z"/>
        <path fill="#fff" d="M15 15L17 18L21 12L17 22L13 18Z"/>
    </svg>` + word('MACHINE');
}

// A single static paint. CSS handles the camera move and the existing
// portrait clock handles the character. Never consume the campaign RNG.
export function skyline(canvas) {
    if (!canvas) return;
    const density = Math.min(window.devicePixelRatio || 1, 2);
    const width = document.getElementById('game-container')?.getBoundingClientRect().width || 390;
    const scale = Math.min(4, Math.max(2, width * density / 390));
    if (canvas.dataset.painted && canvas.width >= Math.ceil(390 * scale)) return;
    const ctx = canvas.getContext('2d');
    if (!ctx?.createLinearGradient || !ctx.createRadialGradient || !ctx.setTransform) return;
    canvas.width = Math.ceil(390 * scale);
    canvas.height = Math.ceil(694 * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const gradient = (y, h, colours) => {
        const fill = ctx.createLinearGradient(0, y, 0, y + h);
        colours.forEach((c, i) => fill.addColorStop(i / (colours.length - 1), c));
        return fill;
    };
    const rect = (x, y, w, h, fill) => {
        ctx.fillStyle = fill;
        ctx.fillRect(x, y, w, h);
    };
    let seed = 47;
    const sample = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    rect(0, 0, 390, 694, '#070b1b');
    const sky = ctx.createRadialGradient(195, 330, 5, 195, 330, 340);
    ['#ff9472', '#95415c', '#302043', '#091120'].forEach((c, i) => sky.addColorStop(i / 3, c));
    rect(0, 0, 390, 455, sky);
    for (let n = 0; n < 130; n++) rect(sample()*390, sample()*340, 1, 1, '#ffedd263');
    ctx.save();
    ctx.beginPath();
    ctx.arc(195, 325, 110, 0, Math.PI * 2);
    ctx.clip();
    rect(85, 215, 220, 220, gradient(215, 220, ['#fff5cc', '#ff946e', '#f34183', '#711b71']));
    for (let i = 0; i < 15; i++) rect(85, 294 + i*10, 220, 1 + i*.5, '#331a4880');
    ctx.restore();
    for (const [depth, colour] of ['#35234d', '#151837', '#0b1027'].entries()) {
        for (let x = -14; x < 390;) {
            const width = 11 + sample()*13;
            const y = 356 + depth*29 - 42*sample() - ((x-195)/195)**2 * 51;
            rect(x, y, width, 455-y, colour);
            rect(x, y, 1.5, Math.min(98, 455-y), '#ff946e17');
            if (sample() < .5) {
                rect(x+4, y-18, 1, 21, colour);
                rect(x+3.7, y-19, 1.6, 1.6, '#ff5377');
            }
            for (let i = 0; i < 11 && y+6+i*6 < 454; i++) {
                if (sample() > .37) rect(x+3, y+6+i*6, 2+5*sample(), 1, i%3 ? '#ff946e60' : '#64e7ff59');
            }
            x += width - 1;
        }
    }
    rect(0, 377, 390, 78, gradient(377, 78, ['#a1287f00', '#a1287f2f', '#070b1b']));
    ctx.beginPath();
    for (let i = -9; i <= 9; i++) {
        ctx.moveTo(195+i*10, 455);
        ctx.lineTo(195+i*85, 638);
    }
    for (let i = 0; i < 9; i++) {
        ctx.moveTo(0, 455 + i*i*2.9);
        ctx.lineTo(390, 455 + i*i*2.9);
    }
    ctx.strokeStyle = '#61f2ff30';
    ctx.lineWidth = .8;
    ctx.stroke();
    rect(0, 455, 390, 192, gradient(455, 183, ['#070b1b00', '#070b1b']));
    canvas.dataset.painted = '1';
}

function destination(save) {
    if (save?.opening?.pending) return ['Rematch', 'Returning to your first fight'];
    if (save?.finale) return ['Finale', 'Restoring ending'];
    if (save?.combatRecovery?.outcome === 'breakout') return ['Prison', 'Resuming escape'];
    if (save?.combatRecovery?.outcome === 'revive') return ['Revive', 'Restoring fight'];
    if (save?.combatRecovery?.outcome === 'death' || save?.player?.hp <= 0) return ['Defeat', 'Restoring result'];
    if (save?.pendingReward) return ['Reward', 'Restoring reward'];
    const point = save?.checkpoint;
    if (point?.kind === 'combat') return [point.type === 'boss' ? 'Boss' : 'Battle', 'Restarting fight'];
    switch (point?.type) {
        case 'shop': return point.shop?.maze ? ['Fabricator', 'Restoring hack'] : ['Shop', 'Returning to shop'];
        case 'rest': return ['Rest', 'Opening System Restore'];
        case 'pact': return ['Pact', 'Opening pact'];
        case 'event': return ['Event', 'Resuming event'];
        default: return ['Map', 'Opening map'];
    }
}

export function showLaunch({ save, summary, resume, fresh, lesson, chooseClass, roomIndex }) {
    const auto = resume || lesson;
    const delay = auto ? 1050 : 0;
    const root = document.getElementById('intro-overlay');
    const button = document.getElementById('btn-intro-continue');
    if (!root || !button) return delay;
    const title = document.getElementById('launch-brand');
    root.classList.add('launch');
    root.classList.toggle('launch-resume', auto);
    if (title) {
        title.innerHTML = wordmark();
        title.classList.toggle('mvm-stacked', !auto);
    }
    if (!auto) {
        skyline(document.getElementById('launch-city'));
        button.textContent = fresh ? 'Play' : 'Continue';
        return 0;
    }
    const [area, action] = lesson
        ? [chooseClass ? 'Escape complete' : roomIndex === 1 ? 'Watch Drone' : 'Break the lock',
            chooseClass ? 'Opening class selection' : 'Resuming escape']
        : destination(save);
    const sector = lesson ? 0 : summary ? Math.min(5, Math.max(1, save.sector)) : 1;
    root.style.setProperty('--window-tile', (sector % 3 * 50) + '% ' + Math.floor(sector / 3) * 100 + '%');
    root.style.setProperty('--launch-delay', delay + 'ms');
    document.getElementById('launch-title').textContent = summary
        ? 'Sector ' + (save.archiveMode ? 'X' : save.sector) + ' · ' + area : area;
    document.getElementById('launch-sub').textContent = summary
        ? summary.cls.name + ' · ' + summary.place : lesson ? 'Prison' : 'Campaign';
    button.textContent = action;
    return delay;
}
