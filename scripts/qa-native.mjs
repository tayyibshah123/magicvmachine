/* Explicit app gate. A clean, published ios-candidate is the only source.
 * --dry-run checks the local contract without contacting GitHub or pushing.
 * Same-commit retries observe the existing push, including manual job reruns.
 */
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const repo = 'tayyibshah123/magicvmachine';
const source = 'ios-candidate', branch = 'qa/ios-candidate';
const target = 'refs/heads/' + branch;
const url = 'https://github.com/' + repo + '/actions/runs/';
const options = { output: { type: 'string' }, commit: { type: 'string' }, 'dry-run': { type: 'boolean' } };
const { values } = parseArgs({ options });
if (!values.output) throw Error('Use node scripts/qa-native.mjs --output <dir> [--commit <full SHA>] [--dry-run]');
const output = resolve(values.output);
const report = {
  startedAt: new Date().toISOString(), status: 'running', passed: false,
  dryRun: !!values['dry-run'], repo, source, branch, workflows: []
};
const standard = ['Capture a clean unsigned launch before UI automation',
  'Capture first iPhone checkpoints and verify cold resume',
  'Install higher numbered build and verify boss reward', 'Standard iPhone touch journeys'];
const files = {
  'android-regression.yml': { android: ['Test the installed app on a clean Android emulator'] },
  'ios-storage.yml': { storage: ['Build and exercise the production disk store'] },
  'ios-simulator.yml': {
    'iOS 26 compatibility / standard (Xcode 26.6)': standard,
    'iOS 27 / standard (Xcode 27.2)': standard,
    'iOS 26 compatibility / large (Xcode 26.6)': ['Large iPhone touch journeys and release launch'],
    'iOS 27 / large (Xcode 27.2)': ['Large iPhone touch journeys and release launch'],
    'iOS 26 recording / movie (Xcode 26.6)': ['Record a separate cold launch on the large iPhone']
  }
};

async function save() {
  report.updatedAt = new Date().toISOString();
  await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}

// Suppress Git's raw output on errors. A user-configured remote can contain credentials.
function git(...args) {
  const result = spawnSync('git', args, { cwd: root, timeout: 90000, encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, windowsHide: true });
  if (result.status !== 0) {
    if (args[0] === 'merge-base') throw Error('Cannot verify a fast-forward of the QA branch. Fetch its history and check ancestry.');
    throw Error('Git ' + args[0] + ' failed. Check branch history, connectivity and Git access.');
  }
  return result.stdout.trim();
}

function checkLocal() {
  assert(git('branch', '--show-current') === source, 'Run from the ios-candidate branch.');
  assert(git('rev-parse', 'HEAD') === report.commit, 'The local commit changed during the checks.');
  assert(!git('status', '--porcelain', '--untracked-files=all'), 'Commit and publish all changes first. Keep reports in an ignored or external directory.');
  const allowed = ['https://github.com/', 'git@github.com:', 'ssh://git@github.com/'].map(prefix => prefix + repo);
  for (const flags of [[], ['--push']]) {
    const remote = git('remote', 'get-url', ...flags, '--all', 'origin').replace(/\.git$/, '');
    assert(allowed.includes(remote), 'Expected a single GitHub origin for ' + repo);
  }
}

function remoteTip() {
  const refs = new Map(git('ls-remote', '--heads', 'origin', 'refs/heads/' + source, target)
    .split('\n').map(line => line.trim().split(/\s+/).reverse()));
  assert(refs.get('refs/heads/' + source) === report.commit, 'origin/ios-candidate must already point to the tested commit.');
  return refs.get(target);
}

async function start() {
  checkLocal();
  const repository = await get('');
  assert(repository.full_name === repo && repository.private === false, 'Only the public game repository can run the app gate.');
  const previous = remoteTip();
  report.previous = previous ?? null;
  if (previous === report.commit) {
    report.action = 'reuse';
    return;
  }
  if (previous) {
    assert(/^[a-f0-9]{40}$/.test(previous));
    git('merge-base', '--is-ancestor', previous, report.commit);
  }
  report.action = previous ? 'fast-forward' : 'create';
  // Pin the exact object. No force, branch deletion, extra refs or auto-followed tags.
  checkLocal();
  git('push', '--no-follow-tags', '--recurse-submodules=no', 'origin', report.commit + ':' + target);
  assert(remoteTip() === report.commit, 'The published QA branch changed while starting the checks.');
}

async function get(path) {
  const response = await fetch('https://api.github.com/repos/' + repo + path, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'mvm-native-qa' },
    redirect: 'error', signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw Error('Public GitHub API returned HTTP ' + response.status + '. Resume with the same command.');
  return response.json();
}

function findRuns(runs, commit) {
  return Object.keys(files).map(file => {
    const run = runs.filter(r => r.head_sha === commit && r.event === 'push' && r.head_branch === branch
      && r.path === '.github/workflows/' + file).sort((a, b) => b.id - a.id)[0];
    if (!run) return { file, status: 'missing', jobs: [] };
    assert(Number.isSafeInteger(run.id) && Number.isSafeInteger(run.run_attempt), 'Invalid GitHub run identifier.');
    return { file, id: run.id, attempt: run.run_attempt, url: url + run.id, status: run.status,
      conclusion: run.conclusion, jobs: [] };
  });
}

function inspectJobs(run, jobs, commit) {
  const expected = files[run.file];
  run.jobs = jobs.map(job => {
    const required = Object.hasOwn(expected, job.name) ? expected[job.name] : [];
    const missingSteps = required.filter(name => !job.steps?.some(step => step.name === name && step.conclusion === 'success'));
    const passed = Number.isSafeInteger(job.id) && job.head_sha === commit && job.run_id === run.id
      && job.status === 'completed' && job.conclusion === 'success' && missingSteps.length === 0;
    return { name: job.name, id: job.id, url: run.url + '/job/' + job.id, status: job.status,
      conclusion: job.conclusion, missingSteps, passed };
  });
  run.missing = Object.keys(expected).filter(name => run.jobs.filter(j => j.name === name).length !== 1);
  run.passed = run.status === 'completed' && run.conclusion === 'success' && run.missing.length === 0
    && run.jobs.every(job => job.passed);
}

async function monitor() {
  const query = new URLSearchParams({ head_sha: report.commit, event: 'push', branch, per_page: '100' });
  const since = Date.now();
  let last = '';
  for (;;) {
    const data = await get('/actions/runs?' + query);
    assert(data.total_count === data.workflow_runs.length, 'Incomplete workflow listing.');
    const runs = findRuns(data.workflow_runs, report.commit);
    const elapsed = Date.now() - since;
    const missing = runs.filter(run => run.status === 'missing');
    const done = runs.every(run => run.status === 'completed');
    const timeout = !done && (elapsed >= 8 * 60 * 60000 || (missing.length > 0 && elapsed >= 5 * 60000));
    const line = runs.map(r => [r.file, r.conclusion || r.status, r.url].join(' ')).join('\n');
    if (line !== last) console.log(line);
    last = line;
    for (const run of runs) {
      if (!run.id) continue;
      const prior = report.workflows.find(p => p.id === run.id && p.attempt === run.attempt);
      if (prior && prior.status === run.status && !done && !timeout) Object.assign(run, prior);
      else {
        const data = await get('/actions/runs/' + run.id + '/jobs?filter=latest&per_page=100');
        assert(data.total_count === data.jobs.length, 'Incomplete GitHub job listing.');
        inspectJobs(run, data.jobs, report.commit);
      }
    }
    report.workflows = runs;
    await save();
    if (done || timeout) {
      for (const run of runs) for (const job of run.jobs) console.log(job.name, job.conclusion || job.status, job.url);
      assert(!missing.length, 'Missing workflows for this push: ' + missing.map(r => r.file).join(', '));
      assert(!timeout, 'Timed out waiting for hosted app checks. Resume with the same command.');
      assert(runs.every(run => run.passed), 'Hosted app checks failed or are incomplete. See report.json for job links.');
      return;
    }
    // One public run listing per two minutes. Fetch jobs on changes and at the end.
    await sleep(elapsed < 30000 ? 15000 : 120000);
  }
}

async function localContract() {
  for (const [file, jobs] of Object.entries(files)) {
    const body = await readFile(join(root, '.github/workflows', file), 'utf8');
    assert.match(body, /^  push:\r?\n    branches: \[qa\/ios-candidate\]\r?$/m);
    assert.match(body, /^  workflow_dispatch:\r?$/m);
    for (const steps of Object.values(jobs)) {
      for (const name of steps) assert(body.includes('- name: ' + name), file + ' missing ' + name);
    }
  }
}

// Run the real matching and gate logic against offline examples, including
// a previous success on another branch and a successful but skipped step.
function verifyGate() {
  const head = report.commit;
  const success = { status: 'completed', conclusion: 'success', head_sha: head };
  const completed = Object.keys(files).map((file, i) => ({ ...success, id: i + 1, run_attempt: 1,
    path: '.github/workflows/' + file, event: 'push', head_branch: branch }));
  const unrelated = [{ head_sha: 'different' }, { head_branch: source }, { event: 'workflow_dispatch' }]
    .map(fields => ({ ...completed[0], ...fields, id: 99 }));
  assert(findRuns(unrelated, head).every(run => run.status === 'missing'));
  for (const run of findRuns([...completed, ...unrelated], head)) {
    const jobs = Object.entries(files[run.file]).map(([name, steps], i) => ({
      ...success, id: i + 10, run_id: run.id, name, steps: steps.map(name => ({ name, conclusion: 'success' }))
    }));
    inspectJobs(run, jobs, head);
    assert(run.passed && run.id !== 99);
    const reject = bad => {
      inspectJobs(run, bad, head);
      assert(!run.passed);
    };
    reject(jobs.slice(1));
    reject([...jobs, jobs[0]]);
    for (const change of [{ head_sha: 'different' }, { run_id: 99 }, { conclusion: 'failure' },
      { status: 'queued' }, { steps: jobs[0].steps.map(step => ({ ...step, conclusion: 'skipped' })) }]) {
      reject([{ ...jobs[0], ...change }, ...jobs.slice(1)]);
    }
  }
}

await mkdir(output, { recursive: true });
try {
  report.commit = git('rev-parse', 'HEAD');
  if (values.commit !== undefined) assert(report.commit === values.commit, 'HEAD differs from the commit used for local app checks.');
  await save();
  await localContract();
  if (report.dryRun) {
    verifyGate();
    report.status = 'dry-run';
    report.expected = files;
    console.log('Validated local workflow triggers, job steps and offline gate examples. No remote checks were run.');
  } else {
    await start();
    await monitor();
    checkLocal();
    assert(remoteTip() === report.commit, 'The published QA branch changed during the checks.');
    report.status = 'passed';
    report.passed = true;
  }
} catch (error) {
  report.status = 'failed';
  report.error = error.message;
  console.error(report.error);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await save();
}
