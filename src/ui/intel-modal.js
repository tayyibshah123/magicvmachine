// Intel Codex modal. Replaces the tooltip that the Cipher grid
// previously used (TooltipMgr.show) with a dedicated reading
// experience. Reads the structured entries from
// src/data/intel-codex.js and renders them with format-specific
// styling (cipher fragments get redacted blocks, audio transcripts
// get monospace + timestamp highlighting, schematics get a parts
// list, etc.).
//
// Entry points:
//   IntelModal.init()         once on boot. Wires DOM listeners.
//   IntelModal.open(id)       open by 1-based file number.
//   IntelModal.close()        close.
//   IntelModal.next() / prev  step through unlocked entries.
//
// Hash routing: a URL fragment of the form #/intel/<id> opens that
// entry on page load. Closing the modal strips the fragment so the
// back button returns the player to wherever they were.

import { INTEL_ENTRIES, INTEL_FORMATS, INTEL_CHAPTERS, getIntelEntry } from '../data/intel-codex.js';
import { AudioMgr } from '../audio.js';
import { STATE } from '../constants.js';

let opener = null;

// File IDs start at 1. Existing story saves use zero-based indexes,
// while hidden records and unread markers already use file IDs.
const chapterRewards = {
    THE_FALL: 'Dawn Sanctuary', THE_NEW_WORLD: 'Prism dice',
    THE_RESISTANCE: 'Starlight victory', THE_CLASSES: 'Halo aura',
    THE_TRUTH: 'Final transmission', HIDDEN: 'Archive crest + Midnight title'
};
// Only revealed after the player has earned the corresponding secret.
const recoveredBy = {
    no_death_run: 'You finished a run without dying.',
    endless_s20: 'You reached Sector 20 in Endless.',
    five_full_blocks_win: 'You won a campaign and blocked five attacks in full.',
    all_bosses_no_minion_loss: 'You won without losing a minion in a boss fight.',
    all_other_lore_decrypted: 'You recovered every other file.',
    low_hp_killing_blow: 'You defeated a boss with less than 10% HP.',
    cumulative_kills_1000: 'You defeated 1,000 enemies.'
};
const pad = n => String(n).padStart(2, '0');
const format = entry => INTEL_FORMATS[entry.format]?.label || entry.format;
function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
}

function renderLibrary(game, makeTile) {
    const view = document.getElementById('intel-files');
    if (!view) return;
    const byId = id => document.getElementById(id);
    const opened = new Set((game.unlockedLore || []).map(n => n + 1));
    const hidden = new Set(game.unlockedHiddenLore || []);
    const read = new Set(game.readLore || []);
    const stories = INTEL_ENTRIES.filter(e => e.unlockCondition === 'breach_default');
    const next = stories.find(e => !opened.has(e.id));
    const bank = game.encryptedFiles || 0;
    const available = stories.filter(e => opened.has(e.id));
    const featured = bank && next ? next : available.find(e => !read.has(e.id)) || available.at(-1) || next;
    const chapters = Object.values(INTEL_CHAPTERS).map(meta => {
        const secret = meta.id === 'HIDDEN';
        const files = INTEL_ENTRIES.filter(e => e.chapter === meta.id);
        const records = files.filter(e => (secret ? hidden : opened).has(e.id));
        return { ...meta, files, records, secret };
    });
    const active = chapters.find(ch => ch.id === featured.chapter);
    byId('intel-current-chapter').textContent = active.title;
    byId('intel-cipher-progress').textContent = active.records.length + ' / ' + active.files.length + ' opened';
    byId('intel-file-progress').replaceChildren(...active.files.map(e => element('i', opened.has(e.id) ? 'lit' : '', '')));
    const extra = bank && !next;
    const sealed = !bank && !available.length;
    const canRead = !bank && !sealed;
    const feature = view.querySelector('.archive-feature');
    illustrate(feature.querySelector('.archive-art'), featured, 'cover');
    byId('intel-format').textContent = extra ? 'All stories open' : 'File ' + pad(featured.id) + ' · ' + format(featured);
    const bonus = canRead && game._canBreachFile(featured.id);
    byId('intel-inventory').textContent = bank ? bank + (extra ? ' spare' : ' to open')
        : sealed ? 'Locked' : bonus ? 'Bonus +8 ✦' : read.has(featured.id) ? 'Opened' : 'New';
    byId('intel-feature-title').textContent = extra ? 'Bonus challenge' : sealed ? 'Find a file' : featured.shortTitle;
    byId('intel-teaser').textContent = extra ? 'Use a spare file for Hex Breach. Win 8 Sparks or retry for free.'
        : sealed ? 'Bosses drop files. Elites sometimes carry one too.' : featured.legacyEpigram.replace(/^\d+\.\s*/, '');
    const decrypt = byId('btn-decrypt');
    decrypt.hidden = !bank;
    decrypt.disabled = !bank;
    decrypt.textContent = extra ? 'Breach for 8 Sparks' : 'Open file ' + pad(featured.id);
    const reread = byId('btn-read-feature');
    reread.hidden = !canRead;
    reread.textContent = read.has(featured.id) ? 'Read again' : 'Read file ' + pad(featured.id);
    reread.onclick = () => game._readIntelFile(featured.id);
    const list = byId('intel-cipher-chapters');
    list.replaceChildren();
    // Only list files the player owns. The chapter bars show remaining
    // progress without revealing locked titles or secret conditions.
    const secrets = chapters.filter(ch => ch.secret && ch.records.length);
    const fresh = secrets.some(ch => ch.records.some(e => !read.has(e.id)));
    const order = [
        ...(fresh ? secrets : []),
        active,
        ...(fresh ? [] : secrets),
        ...chapters.filter(ch => !ch.secret && ch !== active && ch.records.length),
        ...chapters.filter(ch => !ch.secret && ch !== active && !ch.records.length)
    ];
    for (const ch of order) {
        const section = element('section', 'archive-chapter', '');
        const heading = element('div', 'archive-heading', '');
        const completed = ch.secret ? ch.records.length === ch.files.length
            : stories.filter(e => e.id <= ch.files.at(-1).id).every(e => opened.has(e.id));
        heading.append(element('h4', '', ch === active ? 'Chapter reward' : ch.secret ? 'Hidden files' : ch.title),
            element('span', '', completed ? 'Complete' : ch.records.length + ' / ' + ch.files.length));
        const reward = element('p', 'archive-caption', (completed ? 'Unlocked · ' : 'Unlocks · ') + chapterRewards[ch.id]);
        section.append(heading, reward);
        for (const entry of [...ch.records].reverse()) {
            const id = entry.id;
            if (canRead && id === featured.id) continue;
            const tile = makeTile(id, true, !read.has(id), n => game._readIntelFile(n));
            tile.dataset.fileId = id;
            const state = tile.querySelector('.file-state');
            if (game._canBreachFile(id)) {
                state.classList.add('bonus-ready');
                state.textContent = (read.has(id) ? '' : 'New · ') + '+8 ✦';
                state.setAttribute('aria-label', 'Optional challenge for 8 Sparks');
            } else if (read.has(id)) state.textContent = '›';
            section.appendChild(tile);
        }
        list.append(section);
    }
}

// Tiny, self-contained vector landscapes. The two hosts coexist, so
// gradient IDs must be unique. No combat RNG or animation loop is used.
function illustrate(target, entry, scope) {
    if (target.dataset.fileId === String(entry.id)) return;
    target.dataset.fileId = entry.id;
    const colours = {
        THE_FALL: ['#435a9c','#f38e86','#ffe2a5'],
        THE_NEW_WORLD: ['#196382','#69eadf','#cbfff1'],
        THE_RESISTANCE: ['#2d5d76','#7febac','#ffe08f'],
        THE_CLASSES: ['#633b9d','#ff78bb','#ffe1c6'],
        THE_TRUTH: ['#a75264','#ffb355','#fff9cb'],
        HIDDEN: ['#51468f','#ab94fb','#ddf5ff']
    };
    const [sky, haze, sun] = colours[entry.chapter];
    const x = 285 + entry.id * 7 % 43;
    const shape = (n, fn) => Array.from({length:n}, (_, i) => fn(i)).join('');
    const skyline = shape(46, i => {
        const y = 92 + (i * i + i * 3 + entry.id * i) % 29;
        return `<path fill="#293867" d="M${i*10} ${y}h11v33h-11Z"/><path d="M${i*10+2} ${y+4}h4" stroke="${haze}"/>`;
    });
    const stars = shape(48, i => `<circle cx="${(i*59)%417}" cy="${(i*i+entry.id*3)%95}" r=".7" fill="#ecf4ff" opacity=".65"/>`);
    const tower = (x,y,k) => `<g transform="translate(${x} ${y}) scale(${k})">
        <path d="M-6 60 0 0 6 60M-4 46l8-10-7-9 5-6-4-5M-6 24H6M-7 25l5 3m9-3-5 3" stroke="#20234c" stroke-width="1.4" fill="none"/>
        <circle r="6" fill="url(#${scope}-led)" class="archive-blink"/><circle r="1.4" fill="#ffb482"/></g>`;
    const cave = entry.format === 'personal_log' || entry.chapter === 'HIDDEN';
    target.innerHTML = `<svg viewBox="0 0 420 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs><linearGradient id="${scope}-sky" x2="0" y2="1">
            <stop stop-color="#0b1036"/><stop offset=".3" stop-color="${sky}"/><stop offset=".56" stop-color="${haze}"/><stop offset=".75" stop-color="${sky}"/><stop offset="1" stop-color="#241a50"/>
        </linearGradient><radialGradient id="${scope}-led"><stop stop-color="#ffc38a"/><stop offset="1" stop-color="#ff6251" stop-opacity="0"/></radialGradient></defs>
        <path fill="url(#${scope}-sky)" d="M0 0H420V200H0z"/>${stars}
        <circle cx="${x}" cy="82" r="36" fill="${sun}"/>
        <path d="M${x-36} 78h72m-72 6h72m-72 7h72m-70 8h68" stroke="${haze}" stroke-width="2.3"/>
        <path class="archive-clouds" fill="#fff4ef" opacity=".49" d="M182 65l56-3 51 1-22 2zM349 54l30-2 41 2zM241 78l61-3 43 2zM307 88l98-6-12 5z"/>
        <path fill="#594275" d="M0 94l29-21 37 18 20-5 48 12 27-9 27 9 19-5 26-12 17 10 5-1 30 16 21-7 7-6 7 4 38-19 53 17v51H0z"/>
        ${skyline}${tower(246,50,.94)}${tower(339,73,.55)}${tower(181,74,.75)}
        <path fill="#202452" d="M0 70l116 36 29-9 24-3 24 10 16-3 34 9 22 2 18 10 21-3 19-8 22-4 17-14 67 4v41H0z"/>
        <path fill="url(#${scope}-sky)" d="M0 122h420v78H0z" opacity=".8"/>
        <path fill="#0e193a" d="M0 90l166 21 55 10 19 7 38 6-13 3-71 6H0zM420 114l-40 1-16 8-42 6 38 2-51 12h111z"/>
        ${cave ? '<path fill="#0c122e" d="M0 0h420v200H0zM87 145l25-40 52-58 44-24 41 6 12-12 41-5 17 18 12-1 22 29-3 17 13 12 2 33-12 25-62 22-58-10-27 9-61-20z" fill-rule="evenodd"/><path d="m183 47 34-18 34 4 13-13 36-5 16 19 13-2 20 27-5 15 14 17 3 24-31 39" fill="none" stroke="#64cff9" stroke-width="2" opacity=".42"/><path fill="#172444" d="m370 66-20-44-26-9 17 26-7-5 17 23 3 18 12 12 2 31-22 30 33-32zM157 67l38-14 46-20-38-4zM0 0h196l-52 20-43 70-6 54L0 170z"/>' : ''}
        <path fill="#070e20" d="M0 200v-21l143-29 48-7 14 5 8-3 20-16 20 10 15-2 6 7 34 6 28-13 56-17 28 19v71z"/>
        <path d="m194 153 39-24 19 11 16-3 8 7 29 5" stroke="#759fee" opacity=".6" fill="none"/>
        <path fill="#070d1b" d="m283 151 1-9 1-4-1-4 2-5-1-4 2-3 3 1 1 2-1 4 4 4 1 8-3 3-1 9z"/>
        <path d="m291 125-1 4 4 4 1 8" stroke="${sun}" fill="none"/>
        <circle cx="319" cy="139" r="17" fill="url(#${scope}-led)" class="archive-blink"/><path d="M315 141l4-13 4 12-4-4z" fill="${sun}"/>
    </svg>`;
}

let host = null;
let card = null;
let currentId = null;
let unlockedSet = new Set(); // ids of entries the player has decrypted
let touchStartX = 0;
let touchStartY = 0;
let touchActive = false;

// Unlocked-set is rebuilt every time the modal opens, so the prev/next
// nav reflects the latest player state without needing a subscription
// on Game state changes.
function refreshUnlockedSet() {
    const G = (typeof window !== 'undefined') ? window.Game : null;
    unlockedSet = new Set();
    if (!G) return;
    // Standard breach unlocks. Stored as 0-based indices into the
    // legacy LORE_DATABASE; entry ids are 1-based, so add 1.
    if (Array.isArray(G.unlockedLore)) {
        for (const idx of G.unlockedLore) {
            if (getIntelEntry(idx + 1)?.unlockCondition === 'breach_default') unlockedSet.add(idx + 1);
        }
    }
    // Hidden entries unlock through Game.unlockedHiddenLore (v1.9.8).
    // Each id 34 through 40 is added to the set as it unlocks so the
    // prev/next nav steps through them after the breach-default tail.
    if (Array.isArray(G.unlockedHiddenLore)) {
        for (const id of G.unlockedHiddenLore) {
            if (getIntelEntry(id)?.unlockCondition === 'rare') unlockedSet.add(id);
        }
    }
}

function navigableIds() {
    // Entries the player can step through with prev/next. Ordered by
    // chapter then by id so the read flow matches the cipher grid.
    return INTEL_ENTRIES
        .filter(e => unlockedSet.has(e.id))
        .map(e => e.id);
}

function setText(selector, value) {
    const el = card && card.querySelector(selector);
    if (el) el.textContent = value;
}

function renderRedactedText(text) {
    // Replace [REDACTED] tokens with span elements so CSS can style
    // them as solid blocks. Other escapes pass through untouched.
    // The token can also carry an optional line count, e.g.
    // [REDACTED:3] means three lines of redaction. The renderer
    // ignores the count for now and renders a single block; the
    // count is preserved as a data attribute for any future polish.
    const out = document.createDocumentFragment();
    const re = /\[REDACTED(?::(\d+))?\]/g;
    let last = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
        if (m.index > last) {
            out.appendChild(document.createTextNode(text.slice(last, m.index)));
        }
        const span = document.createElement('span');
        span.className = 'intel-redacted';
        span.setAttribute('aria-label', 'Redacted');
        if (m[1]) span.dataset.lines = m[1];
        out.appendChild(span);
        last = m.index + m[0].length;
    }
    if (last < text.length) {
        out.appendChild(document.createTextNode(text.slice(last)));
    }
    return out;
}

function renderAudioLine(line) {
    // Audio transcripts use [HH:MM] and [STATIC]/[BOOM] tokens. The
    // timestamp gets its own class so it can be coloured. Speaker
    // labels (e.g. "Speaker A:") get bolded by capturing them at the
    // start of the line. Anything inside [SQUARE BRACKETS] that
    // isn't a timestamp is treated as an environment descriptor.
    const div = document.createElement('p');
    div.className = 'intel-audio-line';
    const tsRe = /^\[(\d{1,2}:\d{2})\]\s*/;
    const tsMatch = line.match(tsRe);
    if (tsMatch) {
        const tsSpan = document.createElement('span');
        tsSpan.className = 'intel-audio-ts';
        tsSpan.textContent = '[' + tsMatch[1] + ']';
        div.appendChild(tsSpan);
        div.appendChild(document.createTextNode(' '));
        line = line.slice(tsMatch[0].length);
    }
    // Speaker label "X:" at start, single capital word.
    const spkRe = /^([A-Z][A-Z\s]{0,20}):\s*/;
    const spkMatch = line.match(spkRe);
    if (spkMatch) {
        const spkSpan = document.createElement('span');
        spkSpan.className = 'intel-audio-speaker';
        spkSpan.textContent = spkMatch[1] + ':';
        div.appendChild(spkSpan);
        div.appendChild(document.createTextNode(' '));
        line = line.slice(spkMatch[0].length);
    }
    // Inline environment descriptors like [STATIC].
    const envRe = /\[([A-Z][A-Z\s]+)\]/g;
    let last = 0;
    let m;
    while ((m = envRe.exec(line)) !== null) {
        if (m.index > last) {
            div.appendChild(document.createTextNode(line.slice(last, m.index)));
        }
        const env = document.createElement('span');
        env.className = 'intel-audio-env';
        env.textContent = '[' + m[1] + ']';
        div.appendChild(env);
        last = m.index + m[0].length;
    }
    if (last < line.length) {
        div.appendChild(document.createTextNode(line.slice(last)));
    }
    return div;
}

function renderBody(entry, isFirstOpen) {
    const bodyEl = card.querySelector('[data-bind="body"]');
    if (!bodyEl) return;
    bodyEl.innerHTML = '';
    let className = 'intel-modal-body intel-body-' + entry.format;
    // v1.9.7 polish: typewriter cascade on first open of an entry.
    // Each paragraph fades and slides in with a stagger so the body
    // reads like a teletype rolling out a recovered file. Skipped
    // on subsequent opens (the player has already read this) and
    // when the user has prefers-reduced-motion enabled.
    const reduced = (typeof document !== 'undefined' && document.body && document.body.classList.contains('reduced-motion'))
        || (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const animate = isFirstOpen && !reduced;
    if (animate) className += ' intel-typewriter';
    bodyEl.className = className;
    if (!Array.isArray(entry.body) || entry.body.length === 0) {
        const p = document.createElement('p');
        p.className = 'intel-body-pending';
        p.textContent = 'Body pending. Decryption ongoing.';
        bodyEl.appendChild(p);
        return;
    }
    entry.body.forEach((para, i) => {
        let p;
        if (entry.format === 'audio_transcript') {
            p = renderAudioLine(para);
        } else if (entry.format === 'cipher_fragment') {
            p = document.createElement('p');
            p.appendChild(renderRedactedText(para));
        } else {
            p = document.createElement('p');
            p.textContent = para;
        }
        if (animate) {
            // Stagger by paragraph index. Cap delay so a long body
            // doesn't take forever to start; the tail still cascades
            // once the early paragraphs land.
            const delay = Math.min(i * 80, 1600);
            p.style.animationDelay = delay + 'ms';
        }
        bodyEl.appendChild(p);
    });
    if (!bodyEl.dataset.shownAt) {
        bodyEl.dataset.shownAt = String(Date.now());
    }
}

function markRead(id) {
    // v1.9.7. First open of an entry marks it as read and persists
    // the new read-set to localStorage. Subsequent opens are silent.
    // Returns true on the first open (used to gate the typewriter
    // animation).
    const G = (typeof window !== 'undefined') ? window.Game : null;
    if (!G) return true;
    if (!Array.isArray(G.readLore)) G.readLore = [];
    if (G.readLore.includes(id)) return false;
    G.readLore.push(id);
    try {
        const previous = JSON.parse(localStorage.getItem('mvm_read_lore') || '[]');
        if (Array.isArray(previous)) G.readLore = [...new Set([...G.readLore,
            ...previous.filter(n => Number.isInteger(n) && n >= 1 && n <= INTEL_ENTRIES.length)])];
        localStorage.setItem('mvm_read_lore', JSON.stringify(G.readLore));
    } catch (_) {}
    // Refresh the unread badge if the cipher screen is currently
    // mounted. The render call is idempotent and cheap.
    if (G.currentState === STATE.INTEL) G._renderIntelCipher();
    return true;
}

function renderEntry(id) {
    const entry = getIntelEntry(id);
    if (!entry || !card || !unlockedSet.has(id)) return false;
    const chapter = INTEL_CHAPTERS[entry.chapter];
    setText('[data-bind="filenum"]', 'File ' + pad(id));
    setText('[data-bind="classification"]', entry.classification);
    const date = /^(\d\d)\.(\d\d)\.(\d{4})$/.exec(entry.decryptDate);
    setText('[data-bind="decryptDate"]', date && Number(date[3]) ?
        new Date(+date[3], +date[1] - 1, +date[2]).toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' }) : entry.decryptDate);
    setText('[data-bind="format"]', format(entry));
    setText('[data-bind="title"]', entry.shortTitle);
    setText('[data-bind="chapterLabel"]', entry.chapter === 'HIDDEN' ? 'Hidden files' : chapter.title);
    illustrate(card.querySelector('.archive-art'), entry, 'reader');
    card.dataset.chapter = entry.chapter;
    card.dataset.format = entry.format;
    renderBody(entry, markRead(entry.id));
    const owned = new Set((window.Game?.unlockedLore || []).map(index => index + 1));
    const complete = entry.rareUnlock ? window.Game?.unlockedHiddenLore?.length === 7
        : INTEL_ENTRIES.filter(e => e.chapter === entry.chapter).every(e => owned.has(e.id));
    const reason = [recoveredBy[entry.rareUnlock?.type], complete && 'Unlocked · ' + chapterRewards[entry.chapter]]
        .filter(Boolean).join(' ');
    if (reason) card.querySelector('[data-bind="body"]').prepend(element('p', 'archive-source', reason));
    const game = window.Game;
    const inLibrary = game?.currentState === STATE.INTEL;
    card.querySelector('.archive-bonus').hidden = !inLibrary || !game._canBreachFile(id);
    card.querySelector('.intel-modal-close').textContent = inLibrary ? '‹ Files' : 'Close';
    const ids = navigableIds();
    const pos = ids.indexOf(entry.id);
    card.querySelector('.intel-modal-prev').disabled = pos <= 0;
    card.querySelector('.intel-modal-next').disabled = pos >= ids.length - 1;
    currentId = entry.id;
    return true;
}

function positionReader() {
    const paper = card.querySelector('.archive-paper');
    const pct = Math.min(100, 100 * (paper.scrollTop + paper.clientHeight) / (paper.scrollHeight || 1));
    card.style.setProperty('--scroll-pct', pct.toFixed(1));
}

function syncHash(id) {
    if (typeof history === 'undefined' || !history.replaceState) return;
    const newHash = id ? '#/intel/' + id : '';
    if (newHash !== window.location.hash) {
        try {
            history.replaceState(null, '', window.location.pathname + window.location.search + newHash);
        } catch (_) { /* ignore environments where replaceState throws */ }
    }
}

function onKey(e) {
    if (!host || host.classList.contains('hidden')) return;
    if (e.key === 'Tab') {
        const stops = [...card.querySelectorAll('button:enabled, [tabindex="0"]')].filter(el => el.getClientRects().length);
        if (e.shiftKey && document.activeElement === stops[0]) { e.preventDefault(); stops.at(-1).focus(); }
        else if (!e.shiftKey && document.activeElement === stops.at(-1)) { e.preventDefault(); stops[0].focus(); }
    } else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
}

function onTouchStart(e) {
    if (!host || host.classList.contains('hidden')) return;
    if (!e.touches || e.touches.length !== 1) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    touchActive = true;
}

function onTouchEnd(e) {
    if (!touchActive) return;
    touchActive = false;
    if (!e.changedTouches || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    // Horizontal swipe with at least 60px and dominantly horizontal.
    if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0) next();
        else        prev();
    }
}

export function open(id) {
    refreshUnlockedSet();
    host = host || document.getElementById('intel-modal');
    card = card || host?.querySelector('.intel-modal-card');
    if (!host || !card || !unlockedSet.has(id)) return false;
    const first = host.classList.contains('hidden');
    if (first) opener = document.activeElement;
    if (!renderEntry(id)) return false;
    host.classList.remove('hidden');
    host.setAttribute('aria-hidden', 'false');
    card.querySelector('.archive-paper').scrollTop = 0;
    positionReader();
    if (first || document.activeElement?.disabled || document.activeElement?.closest('[hidden]')) card.querySelector('.intel-modal-close').focus({ preventScroll: true });
    syncHash(id);
    AudioMgr.playSound('click', { volume: 0.6 });
    return true;
}

export function close() {
    if (!host || host.classList.contains('hidden')) return;
    host.classList.add('hidden');
    host.setAttribute('aria-hidden', 'true');
    const restore = opener?.isConnected && opener !== document.body && !opener.hidden
        ? opener : document.querySelector('[data-file-id="' + currentId + '"]') || document.getElementById('intel-files-tab');
    currentId = null;
    syncHash(null);
    opener = null;
    restore?.focus({ preventScroll: true });
}

export function next() {
    const ids = navigableIds();
    if (!ids.length) return;
    const i = ids.indexOf(currentId);
    if (i < 0 || i >= ids.length - 1) return;
    open(ids[i + 1]);
}

export function prev() {
    const ids = navigableIds();
    if (!ids.length) return;
    const i = ids.indexOf(currentId);
    if (i <= 0) return;
    open(ids[i - 1]);
}

function onClick(e) {
    const action = e.target && e.target.dataset && e.target.dataset.action;
    if (!action) return;
    if (action === 'close') close();
    else if (action === 'prev') prev();
    else if (action === 'next') next();
    else if (action === 'breach') {
        const game = window.Game;
        const fileId = currentId;
        if (game?.currentState !== STATE.INTEL || !game._canBreachFile(fileId)) return;
        close();
        game.startHexBreach({ fileId });
    }
}

export function init() {
    if (typeof document === 'undefined') return;
    host = document.getElementById('intel-modal');
    if (!host) return;
    card = host.querySelector('.intel-modal-card');
    if (!card) return;
    host.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    card.addEventListener('touchstart', onTouchStart, { passive: true });
    card.addEventListener('touchend', onTouchEnd, { passive: true });
    const paper = card.querySelector('.archive-paper');
    paper.addEventListener('scroll', positionReader, { passive:true });
    if (typeof ResizeObserver === 'function') {
        const observer = new ResizeObserver(() => { if (currentId) positionReader(); });
        observer.observe(paper);
        observer.observe(paper.querySelector('article'));
    }
    // Hash route on first load.
    if (typeof window !== 'undefined' && window.location && window.location.hash) {
        const m = window.location.hash.match(/^#\/intel\/(\d+)$/);
        if (m) {
            const id = parseInt(m[1], 10);
            // Defer one tick so Game.unlockedLore is restored from
            // localStorage before we check unlock state.
            setTimeout(() => open(id), 0);
        }
    }
}

export const IntelModal = { init, open, close, next, prev, renderLibrary };
