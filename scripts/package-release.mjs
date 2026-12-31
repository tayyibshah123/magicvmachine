import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { verifyEvidence } from './qa-evidence.mjs';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const evidence = process.argv[2];
assert(evidence, 'Provide the passing comprehensive check summary');
const report = JSON.parse(await readFile(evidence, 'utf8'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim(), '');
await verifyEvidence(report,root);
const bundle = report.bundleDir;
execFileSync(process.execPath, [join(root, 'scripts/validate-build.mjs')], {
    cwd:root, stdio:'inherit', env:{ ...process.env, MVM_QA_BUILD_DIR:bundle }
});

const versionSource = await readFile(join(bundle, 'src/version.js'), 'utf8');
const version = versionSource.match(/APP_VERSION = '([^']+)'/)?.[1];
const cachePrefix = versionSource.match(/APP_CACHE_PREFIX = '([^']+)'/)?.[1];
assert(version && cachePrefix);
const output = join(root, 'release-site');
try {
    assert.equal(await realpath(output), output, 'Publication directory must be inside the checkout');
} catch (error) { if (error.code !== 'ENOENT') throw error; }
await rm(output, { recursive: true, force: true });
const files = {};

async function copyDirectory(source, destination, prefix = '') {
    await mkdir(destination, { recursive: true });
    for (const item of await readdir(source, { withFileTypes: true })) {
        assert(!item.isSymbolicLink(), 'Publication must not follow symbolic links');
        const path = prefix + item.name;
        assert(!/(?:^|\/)(?:\.git|\.env|node_modules|__tests__|test-results|tests)(?:\/|$)/.test(path));
        const input = join(source, item.name), target = join(destination, item.name);
        if (item.isDirectory()) await copyDirectory(input, target, path + '/');
        else {
            let bytes = await readFile(input);
            if (/\.(?:html|js|css|json|svg)$/.test(path)) bytes = Buffer.from(bytes.toString('utf8').replaceAll('\r\n', '\n'));
            await writeFile(target, bytes);
            files[path] = createHash('sha256').update(bytes).digest('hex');
        }
    }
}
await copyDirectory(bundle, output);
const manifest = {
    generatedAt: new Date().toISOString(),
    editions: { stable: { version, cachePrefix, commit, bundleFingerprint: report.bundleFingerprint, path: './' } },
    files
};
await writeFile(join(output, '.nojekyll'), '');
await writeFile(join(output, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('Packaged Magic v Machine ' + version + ' with ' + Object.keys(files).length + ' files.');
