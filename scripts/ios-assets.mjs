import { copyFileSync, cpSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_VERSION } from '../src/version.js';

// Keep the public HTML, worker and browser backup controls unchanged.
export function packageIOS(root, out) {
    const fonts = join(out, 'fonts');
    cpSync(join(root, 'ios-resources/fonts'), fonts, { recursive: true });
    // Preserve each licence while making the packaged bytes independent
    // of Git's Windows checkout line endings.
    for (const file of readdirSync(fonts).filter(name => name.endsWith('-OFL.txt'))) {
        const path = join(fonts, file);
        writeFileSync(path, readFileSync(path, 'utf8').replaceAll('\r\n', '\n'));
    }
    const families = { orbitron: 'Orbitron', saira: 'Saira', rajdhani: 'Rajdhani', audiowide: 'Audiowide' };
    const css = readdirSync(fonts).filter(f => f.endsWith('.woff2')).sort().map(file => {
        const [, name, weight, style] = file.match(/^(\w+)-latin-(\d+)-(\w+)\.woff2$/);
        if (!families[name]) throw Error('Unknown font ' + file);
        return '@font-face{font-family:' + families[name] + ';font-style:' + style + ';font-weight:' +
            weight + ';font-display:swap;src:url(./' + file + ') format("woff2")}';
    });
    writeFileSync(join(fonts, 'local.css'), css.join('\n'));
    copyFileSync(join(root, 'scripts/ios-start.js'), join(out, 'ios-start.js'));
    const entry = join(out, 'index.html');
    const transform = (source, from, to) => {
        const result = source.replace(from, to);
        if (result === source) throw Error('iOS template no longer matches ' + from);
        return result;
    };
    let html = readFileSync(entry, 'utf8');
    const patch = (from, to = '') => { html = transform(html, from, to); };
    patch(/<meta property="og:[^>]+>/g);
    patch(/<link rel="manifest"[^>]+>/);
    patch(/<div id="sw-update-banner"[\s\S]*?<\/div>/);
    patch(/<!-- Google Fonts[\s\S]*?<link href="https:\/\/fonts\.googleapis\.com[^>]+>/,
        '<link rel="stylesheet" href="fonts/local.css">');
    // No remote scripts, frames, fonts, network data or media on this origin.
    patch('<meta charset="UTF-8">', '<meta charset="UTF-8">\n    <meta http-equiv="Content-Security-Policy" content="' +
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; " +
        "img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'none'" + '">');
    patch(/<div class="settings-section-label">Offline soundtrack[\s\S]*?id="offline-audio-status"[^>]*>.*?<\/p>/,
        '<p class="setting-help">All music is included for offline play.</p>');
    patch(/(<h4>Saved progress<\/h4>)[\s\S]*?(?=<div id="reset-progress-row")/,
        '$1<p class="setting-help">Progress is saved on this iPhone. Deleting the app can erase it.</p>');
    patch(/<button[^>]*id="backup-before-reset"[^>]*>.*?<\/button>/);
    patch('from this browser.', 'from this iPhone.');
    patch('ALPHA V1', 'V' + APP_VERSION);
    patch(/<button id="settings-tab-dev"[\s\S]*?<\/button>/);
    patch(/<!-- DEV TAB -->[\s\S]*?(?=<section class="settings-pod" id="session-actions")/);
    patch('src="main.js"', 'src="ios-start.js"');
    patch('<div class="settings-section-label">Motion and graphics</div>', '$&' +
        '<div class="setting-row setting-select"><label for="sel-power-mode">Frame rate</label>' +
        '<select id="sel-power-mode" aria-describedby="power-help"><option value="premium">Premium</option>' +
        '<option value="adaptive">Adaptive Battery Saver</option></select></div>' +
        '<p id="power-help" class="setting-help">Premium targets 60 FPS. Adaptive slows to 30 while you think and returns to 60 as you play.</p>');
    patch(/<select id="sel-perf-tier"[^>]*>[\s\S]*?<\/select>/,
        '<select id="sel-perf-tier"><option value="high">High</option><option value="mid">Balanced</option><option value="low">Low</option></select>');
    patch(/Graphics quality <span class="setting-hint">.*?<\/span>/, 'Graphics quality');
    writeFileSync(entry, html);
}
