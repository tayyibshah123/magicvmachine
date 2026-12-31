import { createServer } from 'node:net';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cp, lstat, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleFingerprint, sourceFingerprint, sourceInputs } from '../source-fingerprint.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const results = join(root, 'test-results');

export function freePort() {
    return new Promise((resolve, reject) => {
        const server = createServer();
        server.once('error', reject).listen(0, '127.0.0.1', () => {
            const { port } = server.address();
            server.close(() => resolve(port));
        });
    });
}

async function ordinaryFile(file) {
    assert(!(await lstat(file)).isSymbolicLink(), 'Linked inputs are not allowed in a test snapshot: ' + file);
    return true;
}

const copy = (src, dest) =>
    cp(src, dest, {
        recursive: true,
        force: false,
        errorOnExist: true,
        filter: ordinaryFile
    });

export async function snapshot(summary) {
    const report = summary && JSON.parse(await readFile(summary, 'utf8'));
    if (summary)
        assert(
            ['core','comprehensive'].includes(report?.mode) && report.passed && report.shuffledAreas && report.browser?.passed,
            'Use a passing comprehensive check summary or --development'
        );
    const bundleDir = report?.bundleDir || join(root, 'www');
    const source = await sourceFingerprint(root);
    if (summary) {
        assert.equal(report.sourceFingerprint, source, 'The release source changed since the comprehensive check');
        assert.equal(
            report.bundleFingerprint,
            await bundleFingerprint(bundleDir),
            'The browser bundle changed since the comprehensive check'
        );
    }
    await mkdir(results, { recursive: true });
    await ordinaryFile(results);
    const output = await mkdtemp(join(results, 'campaign-'));
    const build = join(output, 'snapshot');
    await mkdir(build);
    console.log('Campaign evidence in ' + output);

    // Freeze the test code, the game's inputs and the server. Use the same
    // fingerprint as the check and release commands, including tests.
    for (const file of sourceInputs) await copy(join(root, file), join(build, file));
    assert.equal(await sourceFingerprint(build), source, 'Incomplete or inconsistent source snapshot');

    const www = join(build, 'www');
    const run = (script) =>
        execFileSync(process.execPath, [join(build, 'scripts', script)], {
            cwd: build,
            stdio: 'inherit',
            windowsHide: true,
            timeout: 90000
        });
    if (summary) await copy(bundleDir, www);
    else run('build-www.mjs');
    run('validate-build.mjs');
    const version = (await readFile(join(build, 'src/version.js'), 'utf8')).match(/APP_VERSION = '([^']+)'/)?.[1];
    assert.match(version, /^\d+\.\d+\.\d+$/);
    const bundle = await bundleFingerprint(www);
    if (summary) assert.equal(bundle, report.bundleFingerprint, 'Inconsistent bundle snapshot');
    assert.equal(await sourceFingerprint(root), source, 'Source changed while starting the campaign');

    const identity = {
        version,
        sourceFingerprint: source,
        bundleFingerprint: bundle,
        node: process.version,
        summary: summary ? resolve(summary) : null,
        mode: summary ? 'candidate' : 'development'
    };
    await writeFile(join(output, 'snapshot.json'), JSON.stringify(identity, null, 2));
    return { output, build, www, identity, bundleDir };
}

export async function verifySnapshot({ build, www, identity, bundleDir }) {
    assert.equal(await sourceFingerprint(build), identity.sourceFingerprint, 'Snapshot sources changed');
    assert.equal(await bundleFingerprint(www), identity.bundleFingerprint, 'Tested snapshot changed');
    if (identity.mode === 'candidate') {
        assert.equal(
            await sourceFingerprint(root),
            identity.sourceFingerprint,
            'Release sources changed during the campaign'
        );
        assert.equal(
            await bundleFingerprint(bundleDir),
            identity.bundleFingerprint,
            'Release bundle changed during the campaign'
        );
    }
}

export async function serve({ build, www }, port, onServerExit) {
    const origin = 'http://127.0.0.1:' + port;
    const server = spawn(process.execPath, [join(build, 'scripts/qa-server.mjs')], {
        cwd: build,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'inherit'],
        env: { ...process.env, MVM_TEST_WEB_ROOT: www, MVM_TEST_PORT: String(port) }
    });
    const stop = () => {
        if (server.exitCode === null && !server.killed) server.kill();
    };
    process.once('exit', stop);
    try {
        await new Promise((ready, fail) => {
            const timer = setTimeout(() => fail(new Error('QA server timed out')), 15000);
            server.once('error', fail);
            server.once('exit', () => {
                clearTimeout(timer);
                if (!server.killed) {
                    onServerExit();
                    fail(new Error('QA server stopped. Check port ' + port));
                }
            });
            server.stdout.once('data', (line) => {
                clearTimeout(timer);
                if (line.toString().trim() !== 'QA bundle server: ' + origin)
                    fail(new Error('Unexpected server identity'));
                else ready();
            });
        });
        return { url: origin + '/', stop };
    } catch (error) {
        stop();
        throw error;
    }
}
