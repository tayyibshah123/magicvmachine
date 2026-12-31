import { spawn, execFileSync } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { resolve, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';
import { TEST_GROUPS, groupFor } from './test-groups.mjs';
import { sourceFingerprint, bundleFingerprint } from './source-fingerprint.mjs';
import { acquireCheckLock } from './qa-lock.mjs';
import { quickSelection, missingScenarios, essentials } from './qa-selection.mjs';
import { browserIdentity, findBrowser } from './qa-browser.mjs';
import { complete, environment, issueCategory, json, readBrowser, verifyEvidence } from './qa-evidence.mjs';
import { freePort } from './campaign/bundle.mjs';
import { recordFailure, reviewFailure, reviewedFailures } from './qa-failures.mjs';
import { auditRoster } from './campaign/audit.mjs';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const bool = { type: 'boolean' }, string = { type: 'string' };
const { values: args } = parseArgs({ options: {
  quick: bool, comprehensive: bool, 'full-campaigns': bool, 'browser-only': bool, list: bool, app: bool,
  'review-failure': string, category: string, finding: string,
  area: string, base: string, classes: string, grep: string, reuse: string
} });
const { area, quick, comprehensive, app = false } = args;
if (args.list) {
  for (const [key, group] of Object.entries(TEST_GROUPS)) console.log(key + ': ' + group.label);
  process.exit();
}
assert([area,quick,comprehensive,args['browser-only']].filter(Boolean).length <= 1, 'Choose one test mode');
if (area !== undefined) assert(Object.hasOwn(TEST_GROUPS, area), 'Choose a test area with --list');
if (args.base || args.classes) assert(quick, '--base and --classes require --quick');
if (args.grep !== undefined) assert(args['browser-only'] && args.grep.trim(), '--grep needs --browser-only and a pattern');
if (args.reuse !== undefined) assert(args.reuse && comprehensive, 'Only comprehensive evidence can be reused');
if (args['full-campaigns']) assert(comprehensive, '--full-campaigns requires --comprehensive');
const campaignTarget = args['full-campaigns'] ? 'victory' : 'sector-1';
if (app) assert(comprehensive && existsSync(join(root,'scripts/qa-native.mjs')), '--app requires the iPhone candidate comprehensive runner');
const git = (...argv) => execFileSync('git', argv, { cwd: root, encoding: 'utf8' }).trim();
acquireCheckLock();
if (args['review-failure']) {
  await reviewFailure(root, args['review-failure'], args.category, args.finding);
  console.log('Investigation recorded. The failed report has been preserved.');
  process.exit();
}
if (args.reuse) {
  const previous = await json(args.reuse);
  if (app) {
    assert.equal(previous.commit, git('rev-parse','HEAD'));
    assert.equal(git('status','--porcelain'), '');
    execFileSync(process.execPath, ['scripts/validate-ios.mjs'], { cwd:root, stdio:'inherit' });
  }
  if (campaignTarget === 'victory') assert.equal(previous.campaignTarget ?? 'victory', 'victory', 'Full campaign evidence required');
  await verifyEvidence(previous, root, app);
  console.log('Verified existing comprehensive results (no new execution): ' + resolve(args.reuse));
  process.exit();
}
const id = new Date().toISOString().replaceAll(':','-').replaceAll('.','-');
const output = resolve(process.env.MVM_CHECK_OUTPUT_DIR || join(root, 'test-results', id));
await mkdir(output, { recursive:true });
assert.equal(await realpath(output), output, 'Use a local evidence directory without links');
assert.equal((await readdir(output)).length, 0, 'Choose a new evidence directory. Earlier results are preserved.');
const mode = area ? 'area' : quick ? 'quick' : comprehensive ? 'comprehensive' : args['browser-only'] ? 'browser' : 'standard';
const report = {
  mode, app, area, campaignTarget: comprehensive ? campaignTarget : undefined, scope: mode + (area ? ' ' + area : ''), commit: git('rev-parse','HEAD'),
  workingTreeChanged: !!git('status','--porcelain'), environment: environment(),
  startedAt: new Date().toISOString(), areas: {}, phases: [], browsers: {}, compatibility: {}, campaigns: {},
  releaseEligible: false, passed: false, issues: [],
  limitations: ['Desktop touch emulation does not verify a physical iPhone or Android device.']
};
const summary = join(output,'summary.json');
let writing = Promise.resolve();
function save() {
  // Campaign workers finish independently, but share this summary.
  const data = JSON.stringify(report, null, 2);
  writing = writing.then(() => writeFile(summary, data));
  return writing;
}
const fail = (name, error) => {
  report.phases.push({ name, status:'failed', message:error.message });
  report.issues.push({ name, category: issueCategory(String(error)), message:error.message });
  console.error(name, error);
};
const timings = [];
const timeCase = (name, durationMs, category, message) => {
  if (Number.isFinite(durationMs)) timings.push({name, durationMs: Math.round(durationMs), category});
  if (message) report.issues.push({ name, category:issueCategory(message), message });
};
const allGreen = () => report.phases.length > 0 && report.phases.every(p => p.status === 'passed')
  && [...Object.values(report.areas), ...Object.values(report.shuffledAreas || {})].every(a => a.passed && !a.failed && !a.unexecuted);
report.sourceFingerprint = await sourceFingerprint(root);
if (comprehensive) report.reviews = await reviewedFailures(root, report);
if (app) assert(!report.workingTreeChanged && git('branch','--show-current') === 'ios-candidate', 'Use a clean, pushed iPhone candidate');
if (quick) report.selection = quickSelection(root, args.base, args.classes?.split(','));
console.log(mode + ' evidence: ' + output);
await save();

let phase = 0;
async function run(name, commandArgs, extraEnv = {}) {
  const began = performance.now();
  console.log('\nChecking ' + name);
  const childEnv = { ...process.env, FORCE_COLOR:'0', MVM_CHECK_PARENT:String(process.pid), ...extraEnv };
  delete childEnv.NO_COLOR;
  for (const key of ['MVM_QA_BUILD_DIR','MVM_TEST_WEB_ROOT','MVM_ROSTER_POINTER','MVM_BROWSER_EXECUTABLE','PLAYWRIGHT_CHANNEL']) {
    if (!extraEnv[key]) delete childEnv[key];
  }
  const logFile = join(output, String(++phase).padStart(2,'0') + '-' + name.toLowerCase().replaceAll(/[^a-z0-9]+/g,'-') + '.log');
  const code = await new Promise(resolveCode => {
    const log = createWriteStream(logFile);
    const child = spawn(process.execPath, commandArgs, { cwd:root, stdio:['inherit','pipe','pipe'], env:childEnv, windowsHide:true });
    child.stdout.on('data', chunk => { process.stdout.write(chunk); log.write(chunk); });
    child.stderr.on('data', chunk => { process.stderr.write(chunk); log.write(chunk); });
    child.on('error', error => { console.error(error.message); log.write(error.message + '\n'); });
    child.on('close', code => log.end(() => resolveCode(code ?? 1)));
  });
  report.phases.push({ name, status:code === 0 ? 'passed' : 'failed', code,
    elapsedMs:Math.round(performance.now() - began), log:logFile });
  if (code !== 0) report.issues.push({ name, category:'phase failed, inspect log', log:logFile });
  await save();
  return code === 0;
}

async function rules() {
  const files = (await readdir(join(root,'src/__tests__'),{recursive:true})).filter(f => f.endsWith('.test.js'));
  const missing = files.filter(f => !groupFor(f));
  if (missing.length) fail('Coverage ownership', Error('Assign these checks to an area: ' + missing.join(', ')));
  const selected = area ? files.filter(f => groupFor(f) === area).map(f => 'src/__tests__/' + f) : [];
  for (const shuffled of comprehensive ? [false,true] : [false]) {
    const name = shuffled ? 'Shuffled order and isolation' : 'Automated rules and integration';
    const result = join(output, shuffled ? 'unit-shuffled.json' : 'unit.json');
    const order = shuffled ? ['--sequence.shuffle','--sequence.seed=20261106'] : [];
    await run(name, ['node_modules/vitest/vitest.mjs','run',...selected,...order,'--reporter=json','--outputFile',result]);
    const groups = shuffled ? report.shuffledAreas = {} : report.areas;
    try {
      const data = await json(result);
      const present = new Set();
      for (const suite of data.testResults) {
        present.add(basename(suite.name));
        const key = groupFor(suite.name) || 'unassigned';
        const a = groups[key] ||= { label: TEST_GROUPS[key]?.label || key, passed:0, failed:0, unexecuted:0, failures:[] };
        if (suite.status === 'failed' && !suite.assertionResults.length) fail(name + ' collection ' + suite.name, Error(suite.message));
        for (const check of suite.assertionResults) {
          timeCase(check.fullName, check.duration, name, check.failureMessages?.join('\n'));
          if (check.status === 'passed') a.passed++;
          else if (check.status === 'failed') {
            a.failed++;
            a.failures.push({file:basename(suite.name), name:check.fullName, messages:check.failureMessages});
          } else a.unexecuted++;
        }
      }
      for (const file of files) if (!area || groupFor(file) === area) assert(present.has(basename(file)), 'Missing test file ' + file);
    } catch (error) { fail(name + ' evidence', error); }
  }
}
async function journeys(key, target, patterns, options = []) {
  const folder = join(output, key);
  const webkit = key === 'webkit';
  const exe = ['chrome','brave'].includes(key) ? findBrowser(key) : webkit ? undefined : process.env.MVM_BROWSER_EXECUTABLE;
  const channel = !exe && !webkit ? process.env.PLAYWRIGHT_CHANNEL : undefined;
  report.browsers[key] = await browserIdentity(webkit ? 'webkit' : 'chromium', exe, channel);
  const command = ['node_modules/@playwright/test/cli.js','test',...options];
  if (patterns?.length) command.push('--grep',patterns.join('|'));
  if (webkit) command.push('--browser=webkit');
  const name = 'Mobile browser journeys and regressions' + (key === 'browser' ? '' : ' ' + key);
  await run(name, command, {
    MVM_BROWSER_OUTPUT_DIR:folder, MVM_TEST_WEB_ROOT:target, MVM_TEST_PORT:String(await freePort()),
    MVM_BROWSER_EXECUTABLE:exe, PLAYWRIGHT_CHANNEL:channel
  });
  const file = join(folder, 'results.json');
  const raw = await json(file);
  const result = readBrowser(raw, file);
  if (raw.stats?.flaky) fail(name, Error('Flaky cases cannot qualify for release'));
  if (key === 'browser' || key === 'chrome') report.browser = result;
  else if (key === 'packaged') report.packaged = result;
  else report.compatibility[key] = result;
  for (const c of result.cases) timeCase(c.name,c.durationMs,key,c.error);
  assert(result.passed > 0 && !result.failed && !result.unexecuted && !result.globalErrors.length,
    key + ' has failed, missing or unexecuted checks');
  if (key !== 'packaged' && !args.grep) {
    const required = quick ? patterns : key === 'brave' || webkit ? ['@quick','Original colours','Night Mode .*360px','Night Mode .*390px'] : essentials;
    const missing = missingScenarios(required, result.cases);
    assert(!missing.length, 'Missing expected checks: ' + missing.join(', '));
  }
}

async function campaign(brand, classes) {
  const pointer = join(output,brand + '-run.txt');
  const command = ['scripts/campaign/run.mjs','--browser',brand,'--jobs','3','--port',String(await freePort())];
  if (classes) command.push('--development','--classes',classes.join(','),'--until','opening');
  else command.push('--summary',join(output,'core.json'),'--until',campaignTarget);
  const stage = classes ? ' opening encounters' : campaignTarget === 'victory' ? ' full campaigns' : ' Sector 1 campaigns';
  const ok = await run(brand + stage, command, { MVM_ROSTER_POINTER:pointer });
  const directory = await readFile(pointer,'utf8');
  const file = join(directory,'roster.json');
  const roster = await json(file);
  report.campaigns[brand] = { file, passed:false, profiles:roster.profiles };
  for (const [id, profile] of Object.entries(roster.profiles)) timeCase(brand + ' ' + id,profile.elapsedMs,'campaign',profile.failure);
  assert(ok && roster.passed && roster.identity.bundleFingerprint === report.bundleFingerprint && roster.identity.sourceFingerprint === report.sourceFingerprint,
    'Campaign failed or belongs to different inputs: ' + file);
  if (classes) {
    assert(classes.every(id => roster.profiles[id]?.outcome === 'checkpoint'));
    report.campaigns[brand].passed = true;
  } else {
    const audit = await auditRoster(file, { ...report, brand });
    assert(audit.classes.every(c => c.browser === report.browsers[brand].version), 'Browser version changed during campaign');
    report.campaigns[brand] = {file, ...audit};
  }
}

async function attempt(name, fn) {
  try { await fn(); } catch (error) { fail(name, error); }
}

async function extended() {
  for (const key of ['brave','webkit']) {
    await attempt(key, () => journeys(key,report.bundleDir,null,['tests/browser/spotlight.spec.js']));
  }
  if (app) {
    const packaged = await run('iPhone build', ['scripts/build-www.mjs','--ios'])
      && await run('iPhone contracts',['scripts/validate-ios.mjs']);
    if (packaged) {
      report.ios = await json(join(root,'test-results/ios/bundle.json'));
      await attempt('iPhone storage and interruption', () => journeys('packaged',join(root,'ios-shell/www'),null,['--config','tests/ios/playwright.config.js']));
    }
  }
  if (!allGreen()) return;
  assert.equal(await sourceFingerprint(root),report.sourceFingerprint,'Source changed before extended checks');
  assert.equal(await bundleFingerprint(report.bundleDir),report.bundleFingerprint,'Bundle changed before extended checks');
  // This intermediate evidence permits frozen campaign snapshots only. It cannot be packaged.
  await writeFile(join(output,'core.json'),JSON.stringify({...report,mode:'core', passed:true}));
  const perfDir = join(output,'performance');
  await attempt('Frame pacing evidence', async () => {
    const cmd = ['scripts/qa-performance.mjs','--root',report.bundleDir,'--output',perfDir];
    if (app) cmd.push('--ios-root',join(root,'ios-shell/www'));
    await run('Extended frame pacing',cmd,{MVM_BROWSER_EXECUTABLE:findBrowser('chrome')});
    const perf = await json(join(perfDir,'report.json'));
    report.performance = { file:join(perfDir,'report.json'), passed:perf.passed, diagnostic:perf.diagnostic,
      windows:perf.windows, passedWindows:perf.samples.filter(s => s.passed).length, errors:perf.errors, browser:perf.browser, worst:perf.worst };
    assert(perf.passed && !perf.diagnostic && perf.windows === (app ? 108 : 36)
      && perf.bundles[0].bundleFingerprint === report.bundleFingerprint && perf.browser.version === report.browsers.chrome.version
      && (!app || perf.bundles[1].bundleFingerprint === report.ios.bundle), 'Incomplete or mismatched performance evidence');
  });
  if (!allGreen()) return;
  // Separate ports, frozen input copies, profiles and output folders. No rules
  // or measurements are running while the two groups play their campaigns.
  await Promise.all(['brave','chrome'].map(key => attempt(key + ' campaign', () => campaign(key))));
  if (app) await attempt('Native evidence', async () => {
    const dir = join(output,'native');
    await run('Native simulator and storage checks',['scripts/qa-native.mjs','--output',dir,'--commit',report.commit]);
    report.native = await json(join(dir,'report.json'));
    assert(report.native.passed && report.native.commit === report.commit);
    assert.equal(git('rev-parse','HEAD'),report.commit);
    assert.equal(git('status','--porcelain'),'');
  });
}

try {
  if (!args['browser-only']) await rules();
  if (!area) {
    report.bundleDir = join(output,'www');
    const env = { MVM_QA_BUILD_DIR: report.bundleDir };
    if (await run('Web bundle',['scripts/build-www.mjs'],env) && await run('Bundle contracts',['scripts/validate-build.mjs'],env)) {
      report.bundleFingerprint = await bundleFingerprint(report.bundleDir);
      const key = comprehensive ? 'chrome' : 'browser';
      await attempt('Browser evidence', () => journeys(key,report.bundleDir,quick ? report.selection.patterns : args.grep ? [args.grep] : null));
      if (quick && report.selection.classes.length) await attempt('Opening encounters', () => campaign('brave',report.selection.classes));
      if (comprehensive && allGreen()) await extended();
    }
  }
  assert.equal(await sourceFingerprint(root), report.sourceFingerprint,'Source or test inputs changed');
  report.phases.push({ name:'Frozen source and test inputs', status:'passed' });
  if (report.bundleFingerprint) {
    assert.equal(await bundleFingerprint(report.bundleDir), report.bundleFingerprint,'Bundle changed');
    report.phases.push({ name:'Frozen tested web bundle', status:'passed' });
  }
} catch (error) { fail('Check execution',error); }

const browserReports = [report.browser,...Object.values(report.compatibility),report.packaged].filter(Boolean);
const cases = browserReports.flatMap(b => b.cases);
report.visualEvidence = cases.flatMap(c => c.attachments || []).filter(a => a.contentType === 'image/png' && a.path).map(a => a.path);
report.counts = {};
function count(name, values) {
  report.counts[name] = Object.fromEntries(['passed','failed','unexecuted'].map(key => [key,values.reduce((n,v) => n+v[key],0)]));
}
count('rules', Object.values(report.areas));
if (report.shuffledAreas) count('shuffled',Object.values(report.shuffledAreas));
count('browser',browserReports);
for (const [brand, result] of Object.entries(report.campaigns)) {
  const rows = result.classes || Object.values(result.profiles || {});
  const passed = result.classes ? result.classes.length : rows.filter(c => c.passed).length;
  const unexecuted = rows.filter(c => ['queued','running'].includes(c.outcome)).length;
  report.counts[brand + ' campaigns'] = {passed, unexecuted, failed:rows.length - passed - unexecuted};
}
if (comprehensive) {
  for (const key of ['brave','chrome']) report.counts[key + ' campaigns'] ||= {passed:0, failed:0, unexecuted:6};
  const expected = app ? 108 : 36;
  const perf = report.performance;
  report.counts.performance = {passed:perf?.passedWindows || 0, failed:(perf?.windows || 0) - (perf?.passedWindows || 0),
    unexecuted:expected - (perf?.windows || 0)};
}
report.slowest = timings.sort((a,b) => b.durationMs - a.durationMs).slice(0,10);
report.finishedAt = new Date().toISOString();
report.elapsedMs = Date.parse(report.finishedAt)-Date.parse(report.startedAt);
report.passed = allGreen() && (area ? !!report.counts.rules.passed : !!report.browser?.passed);
if (comprehensive) {
  report.releaseEligible = complete(report);
  if (!report.releaseEligible) {
    report.passed = false;
    report.issues.push({name:'Release evidence',category:'required checks failed or missing'});
  }
}
await save();
if (!report.passed) await recordFailure(root, summary, report);
console.log('\nCheck summary',report.counts);
for (const phase of report.phases) console.log(phase.name,phase.status,phase.elapsedMs ? Math.round(phase.elapsedMs/1000) + 's' : '');
console.log('Elapsed', Math.round(report.elapsedMs/1000) + 's', 'Passed', report.passed, 'Release eligible', report.releaseEligible);
console.log('Detailed evidence: ' + output);
process.exitCode = report.passed ? 0 : 1;
