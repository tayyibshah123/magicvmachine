// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { reviewFailure, recordFailure, reviewedFailures } from '../../scripts/qa-failures.mjs';
import { it, expect } from 'vitest';
import { essentials, select, roster, missingScenarios } from '../../scripts/qa-selection.mjs';
import { complete, readBrowser, verifyEvidence, issueCategory } from '../../scripts/qa-evidence.mjs';
import { TEST_GROUPS } from '../../scripts/test-groups.mjs';

it('keeps critical checks and routes only the affected opening encounters', () => {
  const css = select(['style.css','service-worker.js']);
  expect(css.classes).toEqual([]);
  expect(css.patterns).toEqual(expect.arrayContaining([...essentials,'combat phase text .*360px','real worker update refreshes']));
  expect(select(['src/constants.js'], '+ BLD_ATTACK').classes).toEqual(['bloodstalker']);
  expect(select(['src/ui/class-ability.js'], "case 'arcanist':").classes).toEqual(['arcanist']);
  expect(select(['src/ui/class-ability.js']).classes).toEqual(roster);
  expect(select(['src/audio.js','src/services/save.js']).patterns).toEqual(expect.arrayContaining(['three zero volume','class choice survives reload']));
  expect(() => select([], '', ['unknown'])).toThrow();
  expect(missingScenarios(['@quick','missing'],[{name:'control @quick'}])).toEqual(['missing']);
});

it('counts interrupted and missing browser cases and keeps timeouts separate from assertions', () => {
  const tests = ['passed','interrupted','skipped',null].map(status => ({results:status ? [{status}] : []}));
  const result = readBrowser({suites:[{suites:[{specs:[{title:'trial',tests}]}]}]}, 'report.json');
  expect(result).toMatchObject({passed:1,failed:1,unexecuted:2});
  expect(issueCategory('Timeout 5000ms')).toContain('timeout');
  expect(issueCategory('EADDRINUSE')).toBe('test infrastructure');
  expect(issueCategory('unexpected payment')).toContain('investigation');
});

it('rejects quick, incomplete and mismatched release evidence even when the cases that ran were green', async () => {
  const clean = {passed:4,failed:0,unexecuted:0};
  const groups = Object.fromEntries(Object.keys(TEST_GROUPS).map(k => [k,clean]));
  const cases = [...essentials,'@classes','reroll at 360px','reroll at 428px','all six class controls','first four campaign fights','real worker update refreshes']
    .map(name => ({name:name.replace('.*','')}));
  const campaign = {passed:true,classes:roster.map(id => ({id,bossVictories:5,reopens:2}))};
  const report = {mode:'comprehensive',passed:true,phases:[{status:'passed'}],areas:groups,shuffledAreas:groups,
    browser:{...clean,cases},compatibility:{brave:clean,webkit:clean},performance:{passed:true,diagnostic:false,windows:36},
    visualEvidence:['first-attack-360.png','first-attack-390.png'],campaigns:{brave:campaign,chrome:campaign},
    browsers:{brave:{version:'1'},chrome:{version:'1'},webkit:{version:'1'}}};
  expect(complete(report)).toBe(true);
  const sector = { passed:true, classes:roster.map(id => ({ id, bossVictories:1, sectorBossPayments:1, checkpoint:'sector-2-map.png' })) };
  const shorter = { ...report, campaignTarget:'sector-1', campaigns:{ brave:sector, chrome:sector } };
  expect(complete(shorter)).toBe(true);
  expect(complete({...shorter, campaignTarget:'victory'})).toBe(false);
  expect(complete({...shorter, campaignTarget:'opening'})).toBe(false);
  for (const absent of [{checkpoint:null},{sectorBossPayments:0},{bossVictories:0},{id:'duplicate'}]) {
    const chrome = structuredClone(sector);
    Object.assign(chrome.classes[0], absent);
    expect(complete({...shorter, campaigns:{brave:sector, chrome}})).toBe(false);
  }
  for (const override of [{mode:'quick'},{mode:'core'},{mode:'standard'},{app:true},{passed:false},
    {shuffledAreas:{}},{visualEvidence:[]},{campaigns:{brave:campaign}},{compatibility:{brave:clean}},
    {performance:{passed:true,diagnostic:true,windows:36}},{phases:[{status:'failed'}]}]) {
    expect(complete({...report,...override})).toBeFalsy();
  }
  await expect(verifyEvidence({...report,mode:'quick',releaseEligible:true},'.')).rejects.toThrow('comprehensive');
});

it('keeps failures, requires investigation and prevents reusing a pass from before the failure', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mvm-check-review-'));
  try {
    const file = join(dir, 'summary.json');
    const failed = { sourceFingerprint:'1'.repeat(64), scope:'quick', passed:false, app:false,
      finishedAt:'2025-01-02T00:00:00Z' };
    const next = { ...failed, startedAt:'2099-01-01T00:00:00Z' };
    await writeFile(file, JSON.stringify(failed));
    await recordFailure(dir, file, failed);
    await expect(reviewedFailures(dir, next)).rejects.toThrow('Investigate');
    await expect(reviewFailure(dir, file, 'test', '')).rejects.toThrow('Record');
    await reviewFailure(dir, file, 'contention', 'Found another active browser simulation in the log');
    await expect(reviewedFailures(dir, next)).resolves.toMatchObject([{file,category:'contention'}]);
    await expect(reviewedFailures(dir, { ...next, startedAt:'2025-01-01T00:00:00Z' })).rejects.toThrow('predates');
    await expect(reviewedFailures(dir, { ...next, sourceFingerprint:'2'.repeat(64) })).resolves.toEqual([]);
  } finally { await rm(dir, { recursive:true, force:true }); }
});
