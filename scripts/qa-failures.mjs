import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const key = file => createHash('sha256').update(resolve(file)).digest('hex');
const folder = (root, source) => {
  assert(/^[a-f0-9]{64}$/.test(source), 'Invalid source fingerprint');
  return join(root, 'test-results', 'failures', source);
};
const read = async path => JSON.parse(await readFile(path, 'utf8'));
const write = (path, value) => writeFile(path, JSON.stringify(value, null, 2), { flag: 'wx' });

// Preserve the original summary and keep reviews alongside it. Index failures
// locally even when the runner was given a custom evidence directory.
export async function recordFailure(root, file, report) {
  const dir = folder(root, report.sourceFingerprint);
  await mkdir(dir, { recursive: true });
  await write(join(dir, key(file) + '.json'), {
    file: resolve(file), scope: report.scope, finishedAt: report.finishedAt, app: report.app
  });
}

export async function reviewFailure(root, file, category, finding) {
  const report = await read(file);
  const dir = folder(root, report.sourceFingerprint);
  const id = key(file);
  const entry = await read(join(dir, id + '.json'));
  assert(report.passed === false && entry.finishedAt === report.finishedAt && entry.file === resolve(file),
    'Provide the original failed summary');
  assert(['game','test','infrastructure','contention'].includes(category),
    'Choose a category of game, test, infrastructure or contention');
  assert(finding?.trim(), 'Record what failed and how it was investigated');
  await write(join(dir, id + '.review.json'), {
    category, finding: finding.trim(), reviewedAt: new Date().toISOString()
  });
}

export async function reviewedFailures(root, report) {
  const dir = folder(root, report.sourceFingerprint);
  let files;
  try { files = await readdir(dir); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const reviews = [];
  for (const name of files.filter(n => /^[a-f0-9]{64}\.json$/.test(n))) {
    const failure = await read(join(dir, name));
    if (failure.app && !report.app) continue;
    const note = name.replace('.json', '.review.json');
    assert(files.includes(note), 'Investigate and record --review-failure before a release check: ' + failure.file);
    const review = await read(join(dir, note));
    assert(review.finding && review.category && review.reviewedAt <= report.startedAt,
      'This result predates the investigation. Run a new comprehensive check after reviewing ' + failure.file);
    reviews.push({ ...failure, ...review });
  }
  return reviews;
}
