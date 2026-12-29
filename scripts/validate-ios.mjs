import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile, stat, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { bundleFingerprint, sourceFingerprint } from './source-fingerprint.mjs';
import { offlineClosure } from './offline-closure.mjs';
import { APP_VERSION } from '../src/version.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const shell = join(root, 'ios-shell');
const dir = join(shell, 'www');
const html = await readFile(join(dir, 'index.html'), 'utf8');
const config = JSON.parse(await readFile(join(shell, 'capacitor.config.json'), 'utf8'));
assert.equal(config.appId, 'uk.co.tayyibshah.magicvmachine');
assert.equal(config.webDir, 'www');
assert(!config.server && !config.ios?.webContentsDebuggingEnabled);
assert.match(html, /src="ios-start.js"/);
assert.match(html, /Content-Security-Policy/);
assert.match(html, /Adaptive Battery Saver/);
assert(html.includes('V' + APP_VERSION));
assert.doesNotMatch(html, /ALPHA V1|sw-update-banner|settings-tab-dev|btn-dev-|chk-godmode|file-import-save|btn-import-save|btn-export-save|btn-offline-audio|fonts\.google/);
const required = await offlineClosure(dir, { localOnly: true });
assert(required.has('/src/services/ios-storage.js') && required.has('/main.js'));
for (const item of required) {
    if (item === '/index.html' || item === '/fonts/local.css') continue;
    const source = item.startsWith('/fonts/') ? 'ios-resources' : item === '/ios-start.js' ? 'scripts' : '';
    assert.deepEqual(await readFile(join(dir, item)), await readFile(join(root, source, item)), item);
}
for (const file of await readdir(dir, { recursive: true })) {
    assert(!/(^|[\\/])(?:\.git|node_modules|__tests__|tests|mockup-|guided|service-worker\.js|manifest\.json|package\.json)|\.test\.js$|^music[\\/].*\.ogg$/i.test(file), file);
}
const fonts = [...required].filter(x => x.endsWith('.woff2'));
assert.equal(fonts.length, 13);
for (const path of fonts) {
    assert.equal((await readFile(join(dir, path))).toString('ascii', 0, 4), 'wOF2', path);
    assert.match(await readFile(join(dir, path.split('-')[0] + '-OFL.txt'), 'utf8'), /SIL OPEN FONT LICENSE/i);
}
const { AudioMgr } = await import(pathToFileURL(join(dir, 'src/audio.js')));
globalThis.document = { createElement: () => ({canPlayType: () => 'probably'}) };
globalThis.window = { Capacitor: {isNativePlatform: () => true, getPlatform: () => 'ios'} };
const sources = [...AudioMgr.musicSources(), ...[...AudioMgr.SFX_IDS].map(id => './sfx/' + id + '.ogg')];
for (const source of sources) {
    const path = AudioMgr._resolveTrackSrc(source);
    assert.match(path, /^\.\/(music|sfx)\/[^/]+\.m4a$/);
    const audio = await readFile(join(dir, path));
    assert.equal(audio.toString('ascii', 4, 8), 'ftyp', path);
    assert.deepEqual(audio, await readFile(join(root, path)));
}
// Include only source files. Exclude Xcode state, generated copies and dependencies.
const files = execFileSync('git', ['ls-files','-co','--exclude-standard','--','ios-shell','ios-resources','.github/workflows'],
    { cwd:root, encoding:'utf8' }).trim().split('\n').filter(Boolean).sort();
for (const key of ['ios-shell/package-lock.json','ios-shell/native/SaveBridge.swift','ios-shell/ios/App/App.xcodeproj/project.pbxproj']) {
    assert(files.includes(key), 'Missing native source ' + key);
}
const shared = await sourceFingerprint(root);
const hash = createHash('sha256').update(shared);
for (const path of files) {
    const data = await readFile(join(root, path));
    hash.update(path).update('\0').update(/\.(?:woff2|png)$/i.test(path) ? data : data.toString('utf8').replaceAll('\r\n', '\n')).update('\0');
}
const report = { version: APP_VERSION, app: config.appId, source: shared, iosSource: hash.digest('hex'),
    commit: execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
    bundle: await bundleFingerprint(dir), nativeInputs: files, dependencies: required.size,
    fonts: fonts.length, audio: sources.length, bytes: 0 };
for (const file of await readdir(dir,{recursive:true})) {
    const s = await stat(join(dir, file));
    if (s.isFile()) report.bytes += s.size;
}
const output = resolve(root, 'test-results/ios');
await mkdir(output, { recursive:true });
await writeFile(join(output, 'bundle.json'), JSON.stringify(report,null,2));
console.log('Validated iPhone assets', report.version, report.dependencies, 'dependencies,', report.audio, 'AAC cues and tracks,', report.fonts, 'fonts.', report.bundle);
