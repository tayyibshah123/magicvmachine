// Use "node scripts/campaign/run.mjs --help" for options and examples.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { serve, snapshot, verifySnapshot } from './bundle.mjs';
import { runProfile } from './profile.mjs';

const roster = ['tactician', 'annihilator', 'bloodstalker', 'sentinel', 'arcanist', 'summoner'];
const help = `Operator campaign checks with a fresh browser profile per class

  node scripts/campaign/run.mjs --development --classes tactician --until opening --rematches 1
  node scripts/campaign/run.mjs --development --classes arcanist,summoner --until sector-1
  node scripts/campaign/run.mjs --summary PATH_TO_COMPREHENSIVE_SUMMARY --jobs 3
  node scripts/campaign/run.mjs --status PATH_TO_CAMPAIGN_DIRECTORY

Exactly one of --development or --summary is required to play. Both create
a new test-results/campaign-* folder, with an isolated local browser build.
Development builds use the current source. A summary requires the exact
source and www bundle from that passing comprehensive check.

  --classes LIST   Comma-separated IDs, default all six
                   ${roster.join(', ')}
  --until STAGE    handoff (first class and map), opening (first reward),
                   sector-1, sector-3 (reach Sector 4) or victory (default)
  --rematches N    Intentionally lose the opening N times via End Turn,
                   then win. Only for --classes tactician --until opening
  --browser NAME   brave (default) or chrome
  --executable P   Path to the installed browser binary if needed
  --jobs N         Parallel profiles, 1 to 3 (default 2)
  --port N         Loopback server port (default 4650)
  --attempts N     Class attempts per profile, 1 to 25 (default 12)
  --minutes N      Time limit per profile, 1 to 480 (default 240)
  --width N        360 or 390 CSS pixels (default alternates 390, 360)
  --dpr N          Device scale factor, 1 or 2 (default 1)

The automated player completes all lessons and picks its class before
Sector 1. It retries the opening with the same class and uses only earned
Sparks after campaign defeats. It fails on any timing prompt.
These runs emulate phone input using installed desktop browsers. They do
not establish phone frame rates or how a new player learns the game.

Create an empty STOP file in the campaign directory for a graceful stop.
roster.json records the overall verdict. Each class folder has the browser
observations, attempts, screenshots, saves, events and individual result.
A checkpoint pass does not count as a campaign victory.`;

const string = { type: 'string' };
const { values } = parseArgs({
    options: {
        help: { type: 'boolean', short: 'h' },
        development: { type: 'boolean' },
        summary: string,
        status: string,
        classes: string,
        until: string,
        rematches: string,
        browser: string,
        executable: string,
        jobs: string,
        port: string,
        attempts: string,
        minutes: string,
        width: string,
        dpr: string
    }
});

function number(key, fallback, min, max) {
    if (values[key] === undefined) return fallback;
    const n = Number(values[key]);
    assert(
        /^\d+$/.test(values[key]) && Number.isInteger(n) && min <= n && n <= max,
        'Expected --' + key + ' between ' + min + ' and ' + max
    );
    return n;
}

function findBrowser(brand) {
    if (values.executable) {
        const file = resolve(values.executable);
        assert(existsSync(file), 'Cannot find browser ' + file);
        return file;
    }
    const brave = brand === 'brave';
    const windows = brave
        ? 'BraveSoftware/Brave-Browser/Application/brave.exe'
        : 'Google/Chrome/Application/chrome.exe';
    const mac = brave ? 'Brave Browser' : 'Google Chrome';
    const paths = [
        ...[process.env.ProgramFiles, process.env.LOCALAPPDATA, process.env['ProgramFiles(x86)']]
            .filter(Boolean)
            .map((dir) => join(dir, windows)),
        '/Applications/' + mac + '.app/Contents/MacOS/' + mac,
        brave ? '/usr/bin/brave-browser' : '/usr/bin/google-chrome'
    ];
    const path = paths.find(existsSync);
    assert(path, 'Provide --executable with the installed ' + brand + ' binary');
    return path;
}

function options() {
    assert(
        Boolean(values.development) !== Boolean(values.summary),
        'Choose --development or --summary PATH. See --help.'
    );
    const classes = values.classes?.split(',') ?? roster;
    assert(
        classes.every((c) => roster.includes(c)) && new Set(classes).size === classes.length,
        'Use unique class IDs from ' + roster.join(', ')
    );
    const brand = values.browser ?? 'brave';
    assert(['brave', 'chrome'].includes(brand), 'Expected --browser brave or chrome');
    const stopAt = values.until ?? 'victory';
    assert(['opening', 'handoff', 'sector-1', 'sector-3', 'victory'].includes(stopAt), 'Unknown --until checkpoint');
    const rematchProbe = number('rematches', 0, 0, 3);
    // A passive class such as Summoner can win even if the player passes.
    assert(
        !rematchProbe || (stopAt === 'opening' && classes.join() === 'tactician'),
        'Use --classes tactician --until opening for intentional rematches'
    );
    const width = number('width', undefined, 360, 390);
    assert(!width || [360, 390].includes(width), 'Expected --width 360 or 390');
    return {
        classes,
        brand,
        stopAt,
        rematchProbe,
        width,
        executablePath: findBrowser(brand),
        jobs: number('jobs', 2, 1, 3),
        port: number('port', 4650, 1024, 65535),
        dpr: number('dpr', 1, 1, 2),
        minutes: number('minutes', 240, 1, 480),
        maxAttempts: number('attempts', 12, 1, 25)
    };
}

function status(directory) {
    const { profiles, identity, passed, finished, error } = JSON.parse(
        readFileSync(join(directory, 'roster.json'), 'utf8')
    );
    console.log(identity.mode, identity.version, finished ? (passed ? 'passed' : 'failed') : 'pending', error || '');
    for (const [name, result] of Object.entries(profiles)) {
        const path = join(directory, name, 'steps.jsonl');
        if (result.outcome !== 'running' || !existsSync(path)) {
            console.log(name, result.outcome, result.failure || '');
            continue;
        }
        const lines = readFileSync(path, 'utf8').split('\n');
        const line = lines.at(-2); // Ignore a possible in-progress append.
        if (!line) continue;
        const { time, state, attempt, sector, node, turn, hp, enemy, enemyHp } = JSON.parse(line);
        console.log(name, { time, state, attempt, sector, node, turn, hp, enemy, enemyHp });
    }
}

async function main(config) {
    const site = await snapshot(values.summary);
    const { output, identity } = site;
    const { classes, jobs, port } = config;
    const profiles = Object.fromEntries(classes.map((id) => [id, { outcome: 'queued' }]));
    const report = { started: new Date().toISOString(), identity, config, profiles, passed: false };
    const save = () => writeFileSync(join(output, 'roster.json'), JSON.stringify(report, null, 2));
    save();
    let next = 0,
        stopping = false;
    const stop = () => {
        stopping = true;
    };
    const shouldStop = () => stopping || existsSync(join(output, 'STOP'));
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    let server;
    async function worker() {
        while (next < classes.length && !shouldStop()) {
            const i = next++;
            const requestedClass = classes[i];
            const base = join(output, requestedClass);
            const width = config.width ?? (i % 2 ? 360 : 390);
            profiles[requestedClass] = { outcome: 'running', width };
            save();
            try {
                profiles[requestedClass] = await runProfile({
                    ...config,
                    base,
                    width,
                    requestedClass,
                    url: server.url,
                    snapshot: identity,
                    shouldStop
                });
            } catch (error) {
                profiles[requestedClass] = { passed: false, outcome: 'runner-error', failure: error.stack };
            }
            const { outcome, failure } = profiles[requestedClass];
            console.log(requestedClass, outcome, failure || '');
            save();
        }
    }
    try {
        server = await serve(site, port, () => {
            report.error = 'QA server stopped unexpectedly';
            stop();
        });
        const workers = await Promise.allSettled(Array.from({ length: Math.min(jobs, classes.length) }, worker));
        const failed = workers.find((w) => w.status === 'rejected');
        if (failed) throw failed.reason;
        await verifySnapshot(site);
        report.passed = !shouldStop() && Object.values(profiles).every((p) => p.passed);
    } catch (error) {
        report.error = error.stack;
        console.error(report.error);
    } finally {
        report.finished = new Date().toISOString();
        report.allSixWon =
            report.passed &&
            classes.length === roster.length &&
            Object.values(profiles).every((p) => p.outcome === 'victory');
        server?.stop();
        save();
    }
    console.log('Campaign result', { passed: report.passed, allSixWon: report.allSixWon, output });
    if (!report.passed) process.exitCode = 1;
}

if (values.help) console.log(help);
else if (values.status) status(values.status);
else await main(options());
