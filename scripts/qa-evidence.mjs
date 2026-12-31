import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import { auditRoster } from './campaign/audit.mjs';
import { browserIdentity, findBrowser } from './qa-browser.mjs';
import { essentials, missingScenarios, roster } from './qa-selection.mjs';
import { sourceFingerprint, bundleFingerprint } from './source-fingerprint.mjs';
import { reviewedFailures } from './qa-failures.mjs';
import { TEST_GROUPS } from './test-groups.mjs';

const require = createRequire(import.meta.url);
export const json = async file => JSON.parse(await readFile(file, 'utf8'));
export function environment() {
  return {
    node: process.version, platform: process.platform, arch: process.arch,
    playwright: require('@playwright/test/package.json').version,
    vitest: require('vitest/package.json').version,
    variables: Object.fromEntries(['MVM_CHECK_UNIT_TEST_TIMEOUT_MS','MVM_BROWSER_EXECUTABLE',
      'PLAYWRIGHT_CHANNEL','MVM_QA_TRACE','PLAYWRIGHT_BROWSERS_PATH','TZ','CI','NODE_OPTIONS']
      .map(key => [key, process.env[key] || null]))
  };
}

export function readBrowser(browser, reportFile) {
  const cases = [];
  function collect(suites) {
    for (const suite of suites || []) {
      for (const spec of suite.specs || []) for (const test of spec.tests || []) {
        const result = test.results?.at(-1);
        cases.push({ file: spec.file, name: spec.title, status: result?.status || 'unexecuted',
          durationMs: result?.duration, error: result?.error?.message, errors: result?.errors,
          attachments: result?.attachments?.map(({ name, path, contentType }) => ({ name, path, contentType })) });
      }
      collect(suite.suites);
    }
  }
  collect(browser.suites);
  const passed = cases.filter(c => c.status === 'passed').length;
  const failed = cases.filter(c => ['failed','timedOut','interrupted'].includes(c.status)).length;
  return { reportFile, passed, failed, unexecuted: cases.length - passed - failed, cases, globalErrors: browser.errors || [] };
}

export function issueCategory(message = '') {
  if (/ENOENT|EADDRINUSE|Cannot find module|browserType\.launch|SyntaxError:|executable doesn't exist/i.test(message)) return 'test infrastructure';
  if (/timeout|timed out|deadline reached/i.test(message)) return 'timeout, investigate load and game state';
  return 'assertion, needs investigation';
}

const clean = x => x?.passed > 0 && x.failed === 0 && x.unexecuted === 0 && !x.globalErrors?.length;
export function complete(report) {
  // Reports created before the selectable checkpoint always required victory.
  const target = report.campaignTarget ?? 'victory';
  if (!['sector-1','victory'].includes(target)) return false;
  const reached = c => target === 'victory' ? c.bossVictories === 5 && c.reopens === 2
    : c.bossVictories === 1 && c.sectorBossPayments === 1 && !!c.checkpoint;
  const sets = [report.areas, report.shuffledAreas];
  return report.mode === 'comprehensive' && report.passed === true && report.phases.length > 0
    && report.phases.every(p => p.status === 'passed')
    && Object.keys(TEST_GROUPS).every(k => sets.every(set => clean(set?.[k])) && sets[0][k].passed === sets[1][k].passed)
    && clean(report.browser) && !missingScenarios([...essentials,'@classes','reroll at 360px','reroll at 428px','all six class controls',
      'first four campaign fights','real worker update refreshes'], report.browser.cases).length
    && [360,390].every(width => report.visualEvidence?.some(path => path.includes('first-attack-' + width)))
    && ['chrome','brave','webkit'].every(key => report.browsers[key]?.version)
    && ['brave','webkit'].every(key => clean(report.compatibility[key]) && report.compatibility[key].passed >= 4)
    && report.performance?.passed === true && report.performance.diagnostic === false
    && report.performance.windows === (report.app ? 108 : 36)
    && ['brave','chrome'].every(key => report.campaigns[key]?.passed === true &&
        roster.every(id => report.campaigns[key].classes?.some(c => c.id === id && reached(c))))
    && (!report.app || (report.native?.passed === true && clean(report.packaged)));
}

export async function verifyEvidence(report, root, app = false) {
  assert(report.releaseEligible && complete(report), 'Only a passing full comprehensive run qualifies');
  assert.deepEqual(await reviewedFailures(root, report), report.reviews, 'Failure history changed');
  assert.equal(Boolean(report.app), app, 'Wrong release target');
  assert.equal(await sourceFingerprint(root), report.sourceFingerprint, 'Source or test inputs changed');
  assert.equal(await bundleFingerprint(report.bundleDir), report.bundleFingerprint, 'Tested bundle changed');
  assert.deepEqual(environment(), report.environment, 'Test environment changed');
  for (const key of ['chrome','brave','webkit']) {
    const now = key === 'webkit' ? await browserIdentity(key) : await browserIdentity('chromium', findBrowser(key));
    assert.deepEqual(now, report.browsers[key], key + ' configuration changed');
  }
  for (const brand of ['brave','chrome']) {
    const audit = await auditRoster(report.campaigns[brand].file, { ...report, brand });
    assert.deepEqual(audit.classes, report.campaigns[brand].classes, 'Campaign evidence changed');
  }
  const performance = await json(report.performance.file);
  assert(performance.passed && !performance.diagnostic && performance.windows === report.performance.windows);
  assert.equal(performance.bundles[0].bundleFingerprint, report.bundleFingerprint);
  for (const path of report.visualEvidence) assert((await stat(path)).size > 0);
  if (app) {
    const bundle = await json(resolve(root,'test-results/ios/bundle.json'));
    assert.equal(bundle.iosSource, report.ios.iosSource);
    assert.equal(await bundleFingerprint(join(root,'ios-shell/www')), report.ios.bundle);
  }
}
