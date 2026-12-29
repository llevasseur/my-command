import assert from 'node:assert/strict';
import { test } from 'node:test';
import { follow, read, Unread, verdictOf } from './deploy-check.mjs';

/** @typedef {import('./deploy-check.mjs').Source} Source */
/** @typedef {Record<string, unknown>} Row */

const MERGED = Date.parse('2026-03-02T10:00:00Z');
const at = (/** @type {number} */ seconds) => new Date(MERGED + seconds * 1000).toISOString();

/** @param {Row} [over] @returns {Row} */
const deployRun = (over = {}) => ({
  id: 1,
  name: 'Deploy',
  path: '.github/workflows/deploy.yml',
  head_sha: 'mine',
  event: 'push',
  status: 'completed',
  conclusion: 'success',
  created_at: at(5),
  updated_at: at(90),
  html_url: 'https://example.test/run/1',
  ...over,
});
/** @param {string} conclusion @param {string} [step] @returns {Row} */
const job = (conclusion, step = 'Upload') => ({ name: 'ship', conclusion, steps: [{ name: step, conclusion }] });

/**
 * A made-up GitHub whose clock moves only when the verb sleeps.
 * @param {(seconds: number) => Row[]} runs @param {Partial<Source> & {start?: number}} [over]
 */
function github(runs, over = {}) {
  let now = MERGED + (over.start ?? 100) * 1000;
  let sleeps = 0;
  /** @type {Source} */
  const from = {
    runs: () => runs((now - MERGED) / 1000),
    jobs: (r) => [job(String(r.conclusion))],
    newer: () => [],
    contains: () => true,
    now: () => now,
    sleep: async (ms) => {
      sleeps += 1;
      now += ms;
    },
    ...over,
  };
  return { from, sleeps: () => sleeps, seconds: () => (now - MERGED) / 1000 };
}
/** @param {Source} from @returns {any} */
const reading = (from) => read(from, about);
const about = { workflows: null, only: '', mergedAt: MERGED };

test('a deploy that succeeded is live', () => {
  const got = reading(github(() => [deployRun()]).from);
  assert.equal(got.status, 'passed');
  assert.equal(got.live, true);
});

test('a failed deploy names the job and the step, and is not live', () => {
  const got = reading(github(() => [deployRun({ conclusion: 'failure' })]).from);
  assert.equal(got.status, 'failed');
  assert.equal(got.live, false);
  assert.equal(got.failedStep, 'ship / Upload');
});

test('a newer deploy replaces a cancelled one only when it contains the commit', () => {
  const mine = () => [deployRun({ conclusion: 'cancelled' })];
  const newer = () => [deployRun({ id: 2, head_sha: 'next', created_at: at(60) })];
  const replaced = reading(github(mine, { newer }).from);
  assert.equal(replaced.status, 'replaced');
  assert.equal(replaced.live, true);
  assert.equal(replaced.by?.sha, 'next');
  const other = reading(github(mine, { newer, contains: () => false }).from);
  assert.equal(other.status, 'failed');
  assert.equal(other.live, false);
});

test('a newer deploy that is still going is not live yet', () => {
  const newer = () => [deployRun({ id: 2, head_sha: 'next', status: 'in_progress', created_at: at(60) })];
  const got = reading(github(() => [deployRun({ conclusion: 'failure' })], { newer }).from);
  assert.equal(got.status, 'replaced');
  assert.equal(got.live, false);
});

test('a commit whose runs do not deploy has no deploy, and says which ran', () => {
  const verify = deployRun({ name: 'Verify', path: '.github/workflows/verify.yml' });
  const from = github(() => [verify], { start: 200, jobs: () => [job('success', 'Test')] }).from;
  const got = reading(from);
  assert.equal(got.status, 'none');
  assert.match(got.reason, /only: Verify/);
});

test('a pull request’s own run is not the deploy of the merge', () => {
  const got = reading(github(() => [deployRun({ event: 'pull_request' })], { start: 200 }).from);
  assert.equal(got.status, 'none');
});

test('any request GitHub does not answer makes the reading unknown, and it is tried again', async () => {
  const down = () => {
    throw new Unread('it');
  };
  const cancelled = () => [deployRun({ conclusion: 'cancelled' })];
  const newer = () => [deployRun({ id: 2, head_sha: 'next', created_at: at(60) })];
  const hubs = [
    github(down),
    github(() => [deployRun()], { jobs: down }),
    github(cancelled, { newer: down }),
    github(cancelled, { newer, contains: down }),
  ];
  for (const hub of hubs) {
    const got = reading(hub.from);
    assert.deepEqual([got.status, got.live, got.wait], ['unknown', false, true]);
  }
  let calls = 0;
  const once = () => {
    calls += 1;
    return calls === 1 ? down() : [job('success')];
  };
  assert.equal((await follow(github(() => [deployRun()], { jobs: once }).from, about, 300_000)).status, 'passed');
});

test('publishing test results or a report is not a deploy, and publishing a package is', () => {
  const run = deployRun({ name: 'CI', path: '.github/workflows/ci.yml' });
  const named = (/** @type {string} */ step) => verdictOf(run, [job('success', step)], '')?.state ?? null;
  for (const step of ['Publish test results', 'Publish Unit Test Results', 'publish-coverage', 'Publish the report']) {
    assert.equal(named(step), null, step);
  }
  assert.equal(named('Publish to npm'), 'passed');
  assert.equal(named('Deploy test site'), 'passed');
});

test('a test that fails before the deploy job means nothing deployed', () => {
  const run = deployRun({ name: 'Main', path: '.github/workflows/main.yml', conclusion: 'failure' });
  const jobs = [
    { name: 'test', conclusion: 'failure', steps: [{ name: 'Unit tests', conclusion: 'failure' }] },
    { name: 'deploy', conclusion: 'skipped', steps: [] },
  ];
  const got = verdictOf(run, jobs, '');
  assert.equal(got?.state, 'failed');
  assert.equal(got?.failedStep, 'test / Unit tests');
});

test('a job that fails beside a good deploy is reported and does not hide it', () => {
  const run = deployRun({ name: 'Main', path: '.github/workflows/main.yml', conclusion: 'failure' });
  const jobs = [
    { name: 'deploy', conclusion: 'success', steps: [] },
    { name: 'notify', conclusion: 'failure', steps: [] },
  ];
  assert.deepEqual([verdictOf(run, jobs, '')?.state, verdictOf(run, jobs, '')?.alsoFailed], ['passed', 'notify']);
});

test('--workflow takes a file no name gives away', () => {
  const run = deployRun({ name: 'Main', path: '.github/workflows/main.yml' });
  assert.equal(verdictOf(run, [job('success')], ''), null);
  assert.equal(verdictOf(run, [job('success')], 'main.yml')?.state, 'passed');
});

test('it waits for a deploy that finishes inside the limit', async () => {
  const hub = github((s) => [s < 150 ? deployRun({ status: 'in_progress', conclusion: null }) : deployRun()]);
  const got = await follow(hub.from, about, 300_000);
  assert.equal(got.status, 'passed');
  assert.equal(got.atLimit, false);
});

test('at the limit it says still running, counted from the merge', async () => {
  const going = () => [deployRun({ status: 'in_progress', conclusion: null })];
  const hub = github(going);
  const got = await follow(hub.from, about, 300_000);
  assert.deepEqual([got.status, got.atLimit, hub.seconds()], ['running', true, 300]);

  const late = github(going, { start: 4000 });
  assert.equal((await follow(late.from, about, 300_000)).status, 'running');
  assert.equal(late.sleeps(), 0, 'a check made after the limit waits for nothing');
});

test('--limit 0 reads once', async () => {
  const hub = github(() => [deployRun({ status: 'queued', conclusion: null })], { start: 1 });
  assert.equal((await follow(hub.from, about, 0)).status, 'running');
  assert.equal(hub.sleeps(), 0);
});

test('a deploy that waits for a person’s approval is not waited on', async () => {
  const hub = github(() => [deployRun({ status: 'waiting', conclusion: null })]);
  const got = await follow(hub.from, about, 300_000);
  assert.match(got.reason, /approve/);
  assert.equal(hub.sleeps(), 0);
});

test('a run GitHub has not started yet is waited for', async () => {
  const hub = github((s) => (s < 20 ? [] : [deployRun()]), { start: 2 });
  assert.equal((await follow(hub.from, about, 300_000)).status, 'passed');
});
