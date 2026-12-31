// Build a browser bundle by default, or a compact Capacitor bundle with --native.
//
// Capacitor's `webDir` points at a single folder that gets copied into
// the native APK. We don't want to ship node_modules, tests, dev docs,
// or .git, so this script writes a clean ./www/ each time:
//   1. Wipe ./www
//   2. Copy whitelisted top-level files
//   3. Copy whitelisted directories recursively
//   4. Prune __tests__ folders, *.test.js, and *.md from the copy
//
// Run before `npx cap sync android`. The npm script `android:sync`
// chains the two together.

import {
    rmSync, mkdirSync, cpSync, existsSync,
    readdirSync, statSync, copyFileSync,
    readFileSync, writeFileSync, realpathSync as fsRealpath
} from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const ios = process.argv.includes('--ios');
// The QA runner always supplies a fresh directory. Never clean a caller-supplied path.
const isolated = process.env.MVM_QA_BUILD_DIR;
const OUT = isolated ? resolve(isolated) : join(ROOT, ios ? 'ios-shell' : '', 'www');

const COPY_FILES = [
    'index.html',
    'main.js',
    'style.css',
    'manifest.json',
    'service-worker.js',
    'icon.svg',
    'icon-maskable.svg',
    'intro.png',
    // Standalone design mockups for menu redesign review. Static HTML,
    // no JS dependencies; reachable at /mockup-menu.html. Cheap to ship.
    'mockup-menu.html',
    'mockup-menu-a1.html',
    'mockup-menu-a2.html',
    'mockup-menu-a3.html',
    'mockup-menu-a4.html',
];

const COPY_DIRS = [
    'src',
    'music',
    'sfx',
];

// Drop the heavier OGG variants from the APK build when M4A versions
// exist alongside (compress-music.mjs produces them). Saves ~50% of
// the music payload on Android. The web build still ships both since
// the audio loader picks its codec at runtime.
const STRIP_OGG_IF_M4A_PRESENT = ios || process.argv.includes('--native');
if (ios && process.argv.includes('--native')) throw Error('Choose one native target');
for (const argument of process.argv.slice(2)) {
    if (!['--native', '--ios'].includes(argument)) throw new Error('Unknown build option: ' + argument);
}

// Pruned from copied dirs: dev-only files that have no business in the APK.
const PRUNE = [
    /[\\/]__tests__[\\/]/,
    /\.test\.js$/,
    /\.md$/,
    /\.map$/,
];

function pruneRecursive(dir) {
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        const st = statSync(full);
        if (st.isDirectory()) {
            pruneRecursive(full);
            // Drop now-empty directories that only contained pruned files.
            try {
                if (readdirSync(full).length === 0) rmSync(full, { recursive: true });
            } catch (_) {}
            continue;
        }
        if (PRUNE.some(rx => rx.test(full))) {
            rmSync(full);
        }
    }
}

if (fsRealpath(dirname(OUT)) !== dirname(OUT) || (existsSync(OUT) && fsRealpath(OUT) !== OUT)) throw Error('Build output must be inside the checkout');
if (isolated) {
    mkdirSync(OUT);
} else {
    console.log('build-www: cleaning', OUT);
    rmSync(OUT, { recursive: true, force: true });
    mkdirSync(OUT, { recursive: true });
}

if (!STRIP_OGG_IF_M4A_PRESENT) cpSync(join(ROOT, 'publication', 'guided'), join(OUT, 'guided'), { recursive: true });

let copiedFiles = 0;
for (const f of COPY_FILES) {
    if (ios && (f.startsWith('mockup-') || ['service-worker.js', 'manifest.json'].includes(f))) continue;
    const src = join(ROOT, f);
    if (!existsSync(src)) {
        console.warn(`build-www: missing ${f}, skipping`);
        continue;
    }
    copyFileSync(src, join(OUT, f));
    copiedFiles++;
}

let copiedDirs = 0;
for (const d of COPY_DIRS) {
    const src = join(ROOT, d);
    if (!existsSync(src)) {
        console.warn(`build-www: missing ${d}/, skipping`);
        continue;
    }
    cpSync(src, join(OUT, d), { recursive: true });
    copiedDirs++;
}

pruneRecursive(OUT);
if (ios) {
    const { packageIOS } = await import('./ios-assets.mjs');
    packageIOS(ROOT, OUT);
} else {
    for (const filename of readdirSync(join(OUT, 'src/services'))) {
        if (/^ios-.*\.js$/.test(filename)) rmSync(join(OUT, 'src/services', filename));
    }
}

// Drop OGG variants whose M4A sibling exists — Android prefers M4A,
// no need to ship both inside the APK. After stripping, we also
// rewrite the service-worker's SHELL_ASSETS so its precache list
// references the M4A URLs instead of stale OGG paths (otherwise the
// SW would Promise.all-and-catch each .ogg and end up with no music
// in the offline cache).
if (STRIP_OGG_IF_M4A_PRESENT) {
    const musicOut = join(OUT, 'music');
    const stripped = [];
    if (existsSync(musicOut)) {
        for (const entry of readdirSync(musicOut)) {
            if (!entry.toLowerCase().endsWith('.ogg')) continue;
            const m4a = entry.replace(/\.ogg$/i, '.m4a');
            if (existsSync(join(musicOut, m4a))) {
                rmSync(join(musicOut, entry));
                stripped.push(entry);
            }
        }
    }
    if (stripped.length > 0) {
        const swPath = join(OUT, 'service-worker.js');
        if (existsSync(swPath)) {
            let sw = readFileSync(swPath, 'utf8');
            for (const ogg of stripped) {
                const oggUrl = `./music/${ogg}`;
                const m4aUrl = `./music/${ogg.replace(/\.ogg$/i, '.m4a')}`;
                // Match exact ./music/<name>.ogg occurrences, escape the dot.
                const rx = new RegExp(oggUrl.replace(/[.]/g, '\\.'), 'g');
                sw = sw.replace(rx, m4aUrl);
            }
            // Browser workers list both codecs. Native URL replacements
            // must not turn that into duplicate cache downloads.
            sw = sw.replace(/const (SHELL_ASSETS|MUSIC_ASSETS) = \[([\s\S]*?)\];/g, (whole, name, body) => {
                const urls = [...new Set([...body.matchAll(/'([^']+)'/g)].map(match => match[1]))];
                return 'const ' + name + ' = [\n' + urls.map(url => "    '" + url + "'").join(',\n') + '\n];';
            });
            writeFileSync(swPath, sw);
            console.log(`build-www: rewrote ${stripped.length} OGG → M4A URL(s) in service-worker.js`);
        }
    }
}

console.log(`build-www: ${copiedFiles} files + ${copiedDirs} dirs → ${OUT}`);
