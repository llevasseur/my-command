// End-to-end verb tests against a throwaway git repo, so the guards that matter
// (never commit on the default branch, never stage the whole tree) are proven rather
// than assumed.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { flagsFrom } from '../lib/flags.mjs';
import { porcelain } from '../lib/repo.mjs';
import { keepDirFor, noteFor, shotCell, writeVerdict } from '../lib/shots.mjs';
import { run as abDiff } from './ab-diff.mjs';
import { run as cleanup } from './cleanup.mjs';
import { run as commit, usage as commitUsage } from './commit.mjs';
import { run as concepts, line as conceptsLine } from './concepts.mjs';
import { run as evidenceVerb } from './evidence.mjs';
import { abGuard, bodyWarnings, run as pr, usage as prUsage } from './pr.mjs';
import { run as scope } from './scope.mjs';
import { usage as shotsUsage, run as shotsVerb } from './shots.mjs';
import { run as state } from './state.mjs';
import { run as verify } from './verify.mjs';
import { mainCheckout, run as worktree } from './worktree.mjs';

/** @type {string[]} */
const made = [];

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'mct-'));
  made.push(dir);
  const git = (/** @type {string[]} */ args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'user.name', 'Test']);
  // A throwaway repo must not inherit the developer's commit signing: a hardware or
  // agent-backed key blocks on a prompt that never comes in a test run, and the commit
  // then fails outright.
  git(['config', 'commit.gpgsign', 'false']);
  git(['config', 'tag.gpgsign', 'false']);
  writeFileSync(join(dir, 'a.ts'), 'export const a = 1;\n');
  git(['add', 'a.ts']);
  git(['commit', '-qm', 'init']);
  return { dir, git };
}

/** @param {string} cwd @param {string[]} positionals @param {Record<string, string | true | string[]>} flags */
const ctx = (cwd, positionals = [], flags = {}) =>
  /** @type {never} */ ({ verb: '', cwd, positionals, flags: flagsFrom(flags) });

after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

test('state reports no work on a clean default branch', () => {
  const { dir } = repo();
  const s = state(ctx(dir, [], { base: 'HEAD' }));
  assert.equal(s.branch, 'main');
  assert.equal(s.onDefaultBranch, true);
  assert.equal(s.hasWork, false);
});

test('state separates tracked edits from untracked strays', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/x']);
  writeFileSync(join(dir, 'a.ts'), 'export const a = 2;\n');
  writeFileSync(join(dir, 'stray.log'), 'carried over\n');

  const s = state(ctx(dir, [], { base: 'main' }));
  assert.deepEqual(
    s.changes.tracked.map((c) => c.path),
    ['a.ts'],
  );
  assert.deepEqual(s.changes.untracked, ['stray.log']);
  assert.equal(s.hasWork, true);
});

test('commit refuses the default branch', () => {
  const { dir } = repo();
  writeFileSync(join(dir, 'a.ts'), 'export const a = 3;\n');
  assert.throws(() => commit(ctx(dir, ['a.ts'], { message: 'nope' })), /default branch/);
});

test('commit refuses whole-tree staging', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/x']);
  assert.throws(() => commit(ctx(dir, ['.'], { message: 'nope' })), /whole-tree/);
});

test('commit stages only the listed paths', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/x']);
  writeFileSync(join(dir, 'a.ts'), 'export const a = 4;\n');
  writeFileSync(join(dir, 'stray.log'), 'carried over\n');

  const r = commit(ctx(dir, ['a.ts'], { message: 'feat: bump a' }));
  assert.equal(r.committed, true);
  assert.deepEqual(r.files, ['a.ts']);
  // The stray was never this run's work, so it is still sitting there untracked.
  assert.deepEqual(r.remaining, ['stray.log']);
});

test('commit leaves pre-staged carryover out of the commit', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/x']);
  writeFileSync(join(dir, 'mine.ts'), 'export const mine = 1;\n');
  writeFileSync(join(dir, 'theirs.ts'), 'export const theirs = 1;\n');
  // Someone else's work, already sitting in the index before this run starts.
  git(['add', 'theirs.ts']);

  const r = commit(ctx(dir, ['mine.ts'], { message: 'feat: mine' }));
  assert.equal(r.committed, true);
  assert.deepEqual(r.files, ['mine.ts']);

  const committed = execFileSync('git', ['show', '--name-only', '--format=', 'HEAD'], { cwd: dir, encoding: 'utf8' });
  assert.deepEqual(committed.split('\n').filter(Boolean), ['mine.ts']);
  // Still staged, untouched — the whole point of the explicit path list.
  const staged = execFileSync('git', ['diff', '--cached', '--name-only'], { cwd: dir, encoding: 'utf8' });
  assert.deepEqual(staged.split('\n').filter(Boolean), ['theirs.ts']);
});

test('commit takes a multi-line message from --message-file', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/x']);
  writeFileSync(join(dir, 'a.ts'), 'export const a = 5;\n');
  const msgFile = join(dir, 'msg.txt');
  // The shape this flag exists for: prose too long for a shell argument, handed over as a
  // path rather than composed into a heredoc, which is refused outright inside a worktree.
  writeFileSync(msgFile, 'feat: bump a\n\nA second paragraph, and a third line.\n');

  const r = commit(ctx(dir, ['a.ts'], { 'message-file': msgFile }));
  assert.equal(r.committed, true);
  const subject = execFileSync('git', ['log', '-1', '--format=%B'], { cwd: dir, encoding: 'utf8' });
  assert.match(subject, /^feat: bump a\n\nA second paragraph, and a third line\./);
});

test('commit refuses --message together with --message-file, and an unreadable file', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/x']);
  writeFileSync(join(dir, 'a.ts'), 'export const a = 6;\n');
  const msgFile = join(dir, 'msg.txt');
  writeFileSync(msgFile, 'feat: one way only\n');

  assert.throws(() => commit(ctx(dir, ['a.ts'], { message: 'inline', 'message-file': msgFile })), /mutually exclusive/);
  assert.throws(() => commit(ctx(dir, ['a.ts'], { 'message-file': join(dir, 'absent.txt') })), /absent\.txt/);
});

test('pr refuses --body together with --body-file', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/x']);
  const bodyFile = join(dir, 'body.md');
  writeFileSync(bodyFile, '## Summary\n\nOne way only.\n');

  assert.throws(() => pr(ctx(dir, [], { body: 'inline', 'body-file': bodyFile })), /mutually exclusive/);
});

test('the usage strings do not prescribe the stdin form the gate refuses', () => {
  // The usage text is the prose an agent reads to find the flag, so where it mentions the
  // stdin form at all it has to say the gate refuses it, in the same breath.
  for (const [usage, flag] of [
    [prUsage, '--body -'],
    [commitUsage, '--message -'],
  ]) {
    for (const line of usage.split('\n')) {
      if (!line.includes(flag)) continue;
      const sentence = usage.slice(usage.indexOf(line));
      assert.match(sentence, /refuses/, `${flag} is offered without saying the gate refuses it`);
    }
  }
  assert.match(prUsage, /--body-file/);
  assert.match(commitUsage, /--message-file/);
});

test('a rename is one entry, not a phantom second file', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/x']);
  git(['mv', 'a.ts', 'renamed.ts']);

  const entries = porcelain(dir);
  assert.deepEqual(
    entries.map((e) => e.path),
    ['renamed.ts'],
  );
  assert.equal(entries[0].status[0], 'R');
});

test('commit reports a no-op instead of failing when nothing is staged', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/x']);
  const r = commit(ctx(dir, ['a.ts'], { message: 'nothing changed' }));
  assert.equal(r.committed, false);
});

test('commit takes a multi-line message from --message-file', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/x']);
  writeFileSync(join(dir, 'a.ts'), 'export const a = 2;\n');

  const msgPath = join(dir, 'msg.txt');
  writeFileSync(msgPath, 'feat: land the thing\n\nA body paragraph the shell would need a heredoc for.\n');

  const r = commit(ctx(dir, ['a.ts'], { 'message-file': msgPath }));
  assert.equal(r.committed, true);
  assert.equal(r.subject, 'feat: land the thing');
  assert.match(git(['log', '-1', '--format=%B']), /A body paragraph/);
});

test('commit refuses --message with --message-file, and an unreadable file', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/x']);
  writeFileSync(join(dir, 'a.ts'), 'export const a = 3;\n');

  assert.throws(
    () => commit(ctx(dir, ['a.ts'], { message: 'one', 'message-file': '/nope.txt' })),
    /mutually exclusive/,
  );
  assert.throws(() => commit(ctx(dir, ['a.ts'], { 'message-file': '/nope/definitely-not.txt' })), /could not read/);
  // Present as a bare switch is a usage error, not a silent fall through to stdin.
  assert.throws(() => commit(ctx(dir, ['a.ts'], { 'message-file': true })), /needs a path/);
});

test('worktree begin --existing checks out a branch instead of creating one', () => {
  const { dir, git } = repo();
  git(['branch', 'feat/existing']);
  writeFileSync(join(dir, 'a.ts'), 'export const a = 9;\n');
  git(['add', 'a.ts']);
  git(['commit', '-qm', 'main moves on']);

  // `run` returns the union of every subverb's shape; the positional picks the branch one.
  const r = /** @type {{ existing: boolean; branch: string; path: string }} */ (
    worktree(ctx(dir, ['begin'], { branch: 'feat/existing', existing: true }))
  );
  assert.equal(r.existing, true);
  assert.equal(r.branch, 'feat/existing');
  // The checkout is the branch's own tip, not main's.
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: r.path, encoding: 'utf8' }).trim();
  assert.equal(head, execFileSync('git', ['rev-parse', 'feat/existing'], { cwd: dir, encoding: 'utf8' }).trim());
});

test('worktree begin --adopt reuses a checkout another tool made, and creates nothing', () => {
  const { dir, git } = repo();
  // A checkout outside any host directory, the way T3 Code places a thread's worktree.
  const elsewhere = mkdtempSync(join(tmpdir(), 'adopt-'));
  const made = join(elsewhere, 'thread-tree');
  git(['worktree', 'add', '-q', made, '-b', 'feat/adopted']);
  const before = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: dir, encoding: 'utf8' });

  const r = /** @type {{ adopted: boolean; existing: boolean; path: string; shotsDir: string }} */ (
    worktree(ctx(dir, ['begin'], { branch: 'feat/adopted', adopt: true }))
  );
  assert.equal(r.adopted, true);
  assert.equal(r.existing, true);
  assert.equal(realpathSync(r.path), realpathSync(made));
  assert.ok(r.shotsDir);
  assert.equal(execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: dir, encoding: 'utf8' }), before);

  // Nothing to adopt is a failure naming the branch, never a silent create.
  assert.throws(() => worktree(ctx(dir, ['begin'], { branch: 'feat/nowhere', adopt: true })), /feat\/nowhere/);
  assert.throws(
    () => worktree(ctx(dir, ['begin'], { branch: 'feat/adopted', adopt: true, base: 'main' })),
    /--base cannot apply/,
  );
});

test('worktree begin places the checkout under the named host’s directory', () => {
  const { dir } = repo();
  const begin = (/** @type {Record<string, string>} */ flags) =>
    /** @type {{ path: string }} */ (worktree(ctx(dir, ['begin'], flags))).path;

  // The verb resolves the repo root, which on macOS is the /private-prefixed spelling of `dir`.
  assert.ok(begin({ branch: 'feat/claude' }).endsWith(join('.claude', 'worktrees', 'feat-claude')));
  assert.ok(begin({ branch: 'feat/copilot', host: 'copilot' }).endsWith(join('.copilot', 'worktrees', 'feat-copilot')));
  assert.throws(() => begin({ branch: 'feat/nope', host: 'vim' }), /unknown host: vim/);
});

test('worktree begin places a worktree under the main checkout even when run from another worktree', () => {
  const { dir } = repo();
  const root = realpathSync(dir);
  const outer = /** @type {{ path: string }} */ (worktree(ctx(dir, ['begin'], { branch: 'feat/outer' }))).path;
  assert.equal(outer, join(root, '.claude', 'worktrees', 'feat-outer'));

  const inner = /** @type {{ path: string }} */ (worktree(ctx(outer, ['begin'], { branch: 'feat/inner' }))).path;
  assert.equal(inner, join(root, '.claude', 'worktrees', 'feat-inner'));
  assert.ok(!inner.startsWith(outer));

  // Teardown still finds it by branch through `git worktree list`, from either checkout.
  const removed = /** @type {{ removed: boolean }} */ (
    /** @type {unknown} */ (worktree(ctx(outer, ['end'], { branch: 'feat/inner', force: true, 'no-reap': true })))
  );
  assert.equal(removed.removed, true);
  assert.equal(existsSync(inner), false);
});

test('mainCheckout falls back to the given root for a bare repo', () => {
  const bare = realpathSync(mkdtempSync(join(tmpdir(), 'bare-')));
  made.push(bare);
  execFileSync('git', ['init', '-q', '--bare', bare]);
  assert.equal(mainCheckout(bare), bare);
});

test('worktree begin runs the repo bootstrap unless --no-bootstrap', () => {
  const { dir, git } = repo();
  mkdirSync(join(dir, 'scripts'));
  writeFileSync(join(dir, 'scripts', 'bootstrap-worktree.sh'), 'touch bootstrapped\n');
  git(['add', 'scripts']);
  git(['commit', '-qm', 'bootstrap']);
  const begin = (/** @type {Record<string, string | true>} */ flags) =>
    /** @type {{ path: string; bootstrapped: { ok: boolean } | null }} */ (worktree(ctx(dir, ['begin'], flags)));

  const ran = begin({ branch: 'feat/default' });
  assert.equal(ran.bootstrapped?.ok, true);
  assert.equal(existsSync(join(ran.path, 'bootstrapped')), true);

  const skipped = begin({ branch: 'feat/skipped', 'no-bootstrap': true });
  assert.equal(skipped.bootstrapped, null);
  assert.equal(existsSync(join(skipped.path, 'bootstrapped')), false);
});

/**
 * A process carrying `marker` in its argv, orphaned rather than spawned as a child:
 * a reaped child of the test run would linger as a zombie and still read back alive.
 * @param {string} marker @returns {number} pid
 */
function stray(marker) {
  const script = `${process.execPath} -e 'setTimeout(() => {}, 60000)' "$1" >/dev/null 2>&1 & echo $!`;
  const pid = Number(execFileSync('sh', ['-c', script, 'sh', marker], { encoding: 'utf8' }).trim());
  strays.push(pid);
  for (let waited = 0; waited < 5000; waited += 50) {
    if (execFileSync('ps', ['-eo', 'command='], { encoding: 'utf8' }).includes(marker)) return pid;
    execFileSync('sleep', ['0.05']);
  }
  throw new Error(`stray carrying ${marker} never appeared in ps`);
}

/** @type {number[]} */
const strays = [];

/** @param {number} pid @returns {boolean} */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

after(() => {
  for (const pid of strays) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Already reaped by the test that was meant to reap it.
    }
  }
});

test('worktree reap stops a process still rooted in the worktree', () => {
  const { dir, git } = repo();
  git(['branch', 'feat/stale']);
  const tree = /** @type {{ path: string }} */ (
    worktree(ctx(dir, ['begin'], { branch: 'feat/stale', existing: true }))
  );
  const pid = stray(tree.path);

  const r = /** @type {{ path: string; reaped: { pid: number }[] }} */ (
    worktree(ctx(dir, ['reap'], { branch: 'feat/stale' }))
  );
  assert.equal(r.path, tree.path);
  assert.deepEqual(
    r.reaped.map((p) => p.pid),
    [pid],
  );
  assert.equal(alive(pid), false);
  // Reaping does not remove the checkout — that is `end`'s job.
  assert.equal(existsSync(tree.path), true);
});

test('worktree reap leaves processes rooted elsewhere alone', () => {
  const { dir, git } = repo();
  git(['branch', 'feat/stale']);
  const tree = /** @type {{ path: string }} */ (
    worktree(ctx(dir, ['begin'], { branch: 'feat/stale', existing: true }))
  );
  const bystander = stray(join(dir, 'some-other-place'));

  const r = /** @type {{ reaped: { pid: number }[] }} */ (worktree(ctx(dir, ['reap'], { path: tree.path })));
  assert.deepEqual(r.reaped, []);
  assert.equal(alive(bystander), true);
});

test('worktree end reaps by default and --no-reap opts out', () => {
  const { dir, git } = repo();
  git(['branch', 'feat/kept']);
  const kept = /** @type {{ path: string }} */ (worktree(ctx(dir, ['begin'], { branch: 'feat/kept', existing: true })));
  const survivor = stray(kept.path);
  worktree(ctx(dir, ['end'], { branch: 'feat/kept', force: true, 'no-reap': true }));
  assert.equal(alive(survivor), true);

  git(['branch', 'feat/reaped']);
  const gone = /** @type {{ path: string }} */ (
    worktree(ctx(dir, ['begin'], { branch: 'feat/reaped', existing: true }))
  );
  const doomed = stray(gone.path);
  const r = /** @type {{ reaped: { pid: number }[] }} */ (
    worktree(ctx(dir, ['end'], { branch: 'feat/reaped', force: true }))
  );
  assert.deepEqual(
    r.reaped.map((p) => p.pid),
    [doomed],
  );
  assert.equal(alive(doomed), false);
});

test('worktree end spares the session it runs in and still stops a server that session started', () => {
  const { dir, git } = repo();
  git(['branch', 'feat/session']);
  const tree = /** @type {{ path: string }} */ (
    worktree(ctx(dir, ['begin'], { branch: 'feat/session', existing: true }))
  );
  // The shape T3 Code gives a session: an agent, a watchdog in its process
  // group which names the worktree and is the agent's child, and one group for each shell call.
  const agent = `
    const { spawn, spawnSync } = require('node:child_process');
    const [cli, tree] = process.argv.slice(1);
    const idle = ['-e', 'setTimeout(() => {}, 60000)', tree];
    const watchdog = spawn(process.execPath, idle, { stdio: 'ignore' });
    const server = spawn(process.execPath, idle, { stdio: 'ignore', detached: true });
    const listed = () => spawnSync('ps', ['-eo', 'pid=,command='], { encoding: 'utf8' }).stdout;
    const shown = (pid) => listed().split('\\n').some((l) => l.trim().startsWith(pid + ' ') && l.includes(tree));
    while (!shown(watchdog.pid) || !shown(server.pid)) spawnSync('sleep', ['0.05']);
    const call = spawn(process.execPath, [cli, 'worktree', 'end', '--branch', 'feat/session', '--force'], {
      detached: true, stdio: ['ignore', 'pipe', 'inherit'],
    });
    let out = '';
    call.stdout.on('data', (d) => { out += d; });
    call.on('close', () => {
      const { removed, reaped } = JSON.parse(out);
      const spared = watchdog.exitCode === null && watchdog.signalCode === null;
      watchdog.kill('SIGKILL');
      console.log(JSON.stringify({ removed, reaped: reaped.map((p) => p.pid), server: server.pid, spared }));
      process.exit(0);
    });
  `;
  const cli = new URL('../cli.mjs', import.meta.url).pathname;
  const r = spawnSync(process.execPath, ['-e', agent, cli, tree.path], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
  });
  assert.equal(r.status, 0, r.stderr);
  const seen = JSON.parse(r.stdout);
  assert.equal(seen.removed, true);
  assert.equal(seen.spared, true);
  assert.deepEqual(seen.reaped, [seen.server]);
});

/**
 * A repo whose `branch` carries a bootstrap declaring `stop`. `stop` is given the path of a
 * marker file outside the repo, so what it writes outlives the removed worktree.
 * @param {string} branch @param {(marker: string) => string} stop
 */
function withStop(branch, stop) {
  const { dir, git } = repo();
  const marker = join(mkdtempSync(join(tmpdir(), 'mct-stop-')), 'stopped');
  made.push(dirname(marker));
  git(['checkout', '-qb', branch]);
  mkdirSync(join(dir, 'scripts'));
  writeFileSync(
    join(dir, 'scripts', 'bootstrap-worktree.sh'),
    `#!/usr/bin/env bash\n[ "\${1:-}" = "--print-verify-contract" ] && cat <<'JSON'\n${JSON.stringify({ boot: 'true', stop: stop(marker) })}\nJSON\nexit 0\n`,
  );
  git(['add', 'scripts']);
  git(['commit', '-qm', 'contract']);
  git(['checkout', '-q', 'main']);
  return { dir, marker };
}

/** @param {unknown} r @returns {{stopped: {command: string, ok: boolean, code: number, output?: string} | null, removed: boolean}} */
const stopResult = (r) => /** @type {never} */ (r);

test('worktree end runs the contract’s stop inside the worktree before removing it', () => {
  const { dir, marker } = withStop('feat/stops', (m) => `pwd -P > ${m}`);
  const tree = /** @type {{ path: string }} */ (
    worktree(ctx(dir, ['begin'], { branch: 'feat/stops', existing: true }))
  );
  const ranIn = realpathSync(tree.path);
  const r = stopResult(worktree(ctx(dir, ['end'], { branch: 'feat/stops', force: true })));
  assert.equal(r.stopped?.ok, true);
  assert.equal(r.stopped?.command, `pwd -P > ${marker}`);
  assert.equal(r.removed, true);
  assert.equal(readFileSync(marker, 'utf8').trim(), ranIn);
});

test('worktree end skips stop under --no-stop and --no-reap, and removes past a failing one', () => {
  for (const flag of ['no-stop', 'no-reap']) {
    const { dir, marker } = withStop('feat/skip', (m) => `touch ${m}`);
    worktree(ctx(dir, ['begin'], { branch: 'feat/skip', existing: true }));
    const r = stopResult(worktree(ctx(dir, ['end'], { branch: 'feat/skip', force: true, [flag]: true })));
    assert.equal(r.stopped, null, flag);
    assert.equal(existsSync(marker), false, flag);
  }

  const { dir } = withStop('feat/fails', () => 'echo nope >&2; exit 3');
  worktree(ctx(dir, ['begin'], { branch: 'feat/fails', existing: true }));
  const r = stopResult(worktree(ctx(dir, ['end'], { branch: 'feat/fails', force: true })));
  assert.ok(r.stopped);
  assert.deepEqual([r.stopped.ok, r.stopped.code, r.removed], [false, 3, true]);
  assert.match(r.stopped.output ?? '', /nope/);
});

/**
 * A throwaway stand-in for `~/.my-command/shots`, so the keep is exercised for real without
 * a test writing into the developer's home directory.
 * @returns {string}
 */
function keep() {
  const dir = mkdtempSync(join(tmpdir(), 'mct-shots-'));
  made.push(dir);
  process.env.MY_COMMAND_SHOTS_DIR = dir;
  return dir;
}

after(() => {
  delete process.env.MY_COMMAND_SHOTS_DIR;
});

/** @param {unknown} r @returns {{path: string, branch: string, shotsDir: string}} */
const begun = (r) => /** @type {never} */ (r);

/** @param {unknown} r @returns {{shotsKept: string|null, shotsDropped: boolean, shotsMigrated: string|null}} */
const ended = (r) => /** @type {never} */ (r);

/** The in-tree directory a tool that has not moved to the keep still writes into. */
const inTree = (/** @type {string} */ path) => join(path, '.my-command', 'shots');

test('worktree begin opens this run’s directory in the keep, created branch or existing', () => {
  const root = keep();
  const { dir, git } = repo();
  const fresh = begun(worktree(ctx(dir, ['begin'], { branch: 'feat/fresh' })));
  assert.equal(fresh.shotsDir, join(root, basename(dir), 'feat', 'fresh', 'run-1'));
  assert.equal(existsSync(fresh.shotsDir), true);
  // Outside the checkout, which is what lets a screenshot outlive any teardown.
  assert.equal(existsSync(inTree(fresh.path)), false);

  git(['branch', 'feat/already']);
  const existing = begun(worktree(ctx(dir, ['begin'], { branch: 'feat/already', existing: true })));
  assert.equal(existing.shotsDir, join(root, basename(dir), 'feat', 'already', 'run-1'));
  assert.equal(existsSync(existing.shotsDir), true);
});

test('a second worktree on one branch gets its own run directory', () => {
  const root = keep();
  const { dir } = repo();
  const first = begun(worktree(ctx(dir, ['begin'], { branch: 'feat/again' })));
  writeFileSync(join(first.shotsDir, 'home.png'), 'run one\n');
  worktree(ctx(dir, ['end'], { branch: 'feat/again', force: true }));

  const second = begun(worktree(ctx(dir, ['begin'], { branch: 'feat/again', existing: true })));
  writeFileSync(join(second.shotsDir, 'home.png'), 'run two\n');
  worktree(ctx(dir, ['end'], { branch: 'feat/again', force: true }));

  const branchDir = join(root, basename(dir), 'feat', 'again');
  assert.equal(readFileSync(join(branchDir, 'run-1', 'home.png'), 'utf8'), 'run one\n');
  assert.equal(readFileSync(join(branchDir, 'run-2', 'home.png'), 'utf8'), 'run two\n');
});

test('a screenshot in the keep survives a worktree removed without worktree end', () => {
  const root = keep();
  const { dir } = repo();
  const tree = begun(worktree(ctx(dir, ['begin'], { branch: 'feat/torn/down' })));
  writeFileSync(join(tree.shotsDir, 'home.png'), 'pixels\n');

  // What ExitWorktree with discard_changes leaves behind: the checkout, gone, and nothing
  // given the chance to preserve anything out of it.
  execFileSync('git', ['worktree', 'remove', '--force', tree.path], { cwd: dir });
  assert.equal(existsSync(tree.path), false);
  assert.equal(
    readFileSync(join(root, basename(dir), 'feat', 'torn', 'down', 'run-1', 'home.png'), 'utf8'),
    'pixels\n',
  );
});

test('worktree end sweeps an in-tree capture into a run directory of its own', () => {
  const root = keep();
  const { dir } = repo();
  const tree = begun(worktree(ctx(dir, ['begin'], { branch: 'feat/shots/deep' })));
  writeFileSync(join(tree.shotsDir, 'kept.png'), 'this run\n');
  // A run that started before the keep held run directories, or a tool that still writes
  // in-tree: its images are some other run's, so they land beside this run's, not in it.
  mkdirSync(join(inTree(tree.path), 'round-2'), { recursive: true });
  writeFileSync(join(inTree(tree.path), 'home.png'), 'pixels\n');
  writeFileSync(join(inTree(tree.path), 'round-2', 'detail.png'), 'more pixels\n');

  const r = ended(worktree(ctx(dir, ['end'], { branch: 'feat/shots/deep', force: true })));
  // A slashed branch nests, one directory per segment.
  const branchDir = join(root, basename(dir), 'feat', 'shots', 'deep');
  assert.equal(r.shotsKept, branchDir);
  assert.equal(r.shotsDropped, false);
  assert.equal(r.shotsMigrated, join(branchDir, 'run-2'));
  assert.equal(readFileSync(join(branchDir, 'run-1', 'kept.png'), 'utf8'), 'this run\n');
  assert.equal(readFileSync(join(branchDir, 'run-2', 'home.png'), 'utf8'), 'pixels\n');
  assert.equal(readFileSync(join(branchDir, 'run-2', 'round-2', 'detail.png'), 'utf8'), 'more pixels\n');
  // The sweep happened first: the checkout really is gone.
  assert.equal(existsSync(tree.path), false);
});

test('worktree end reports no destination when there is nothing to keep', () => {
  keep();
  const { dir } = repo();
  const tree = begun(worktree(ctx(dir, ['begin'], { branch: 'feat/quiet' })));
  // An empty run directory reads the same way as a branch nobody ever photographed.
  assert.equal(existsSync(inTree(tree.path)), false);

  const r = ended(worktree(ctx(dir, ['end'], { branch: 'feat/quiet', force: true })));
  assert.equal(r.shotsKept, null);
  assert.equal(r.shotsDropped, false);
  assert.equal(r.shotsMigrated, null);
});

test('worktree end --drop-shots deletes the screenshots instead of keeping them', () => {
  const root = keep();
  const { dir } = repo();
  const tree = begun(worktree(ctx(dir, ['begin'], { branch: 'feat/throwaway' })));
  writeFileSync(join(tree.shotsDir, 'home.png'), 'not worth keeping\n');
  mkdirSync(inTree(tree.path), { recursive: true });
  writeFileSync(join(inTree(tree.path), 'stray.png'), 'nor this\n');

  const r = ended(worktree(ctx(dir, ['end'], { branch: 'feat/throwaway', force: true, 'drop-shots': true })));
  assert.equal(r.shotsDropped, true);
  assert.equal(r.shotsKept, null);
  // The keep is where they were, so dropping has to reach in there and not just the checkout.
  assert.equal(existsSync(join(root, basename(dir), 'feat', 'throwaway')), false);
});

test('worktree end leaves the screenshots in place when it refuses to remove', () => {
  keep();
  const { dir, git } = repoWithOrigin();
  git(['branch', 'feat/unpushed']);
  const tree = begun(worktree(ctx(dir, ['begin'], { branch: 'feat/unpushed', existing: true })));
  execFileSync('git', ['commit', '-qm', 'unpushed', '--allow-empty'], { cwd: tree.path });
  writeFileSync(join(tree.shotsDir, 'home.png'), 'still being worked on\n');

  assert.throws(() => worktree(ctx(dir, ['end'], { branch: 'feat/unpushed' })), /not on origin/);
  assert.equal(readFileSync(join(tree.shotsDir, 'home.png'), 'utf8'), 'still being worked on\n');
});

/**
 * A worktree as a squash merge leaves it: its commit was pushed, and GitHub has since deleted
 * the remote branch.
 */
function mergedWorktree() {
  keep();
  const { dir, git } = repoWithOrigin();
  // Ignore the device's excludes file, which may hide the toolkit's scratch.
  git(['config', 'core.excludesFile', '/dev/null']);
  git(['branch', 'feat/landed']);
  const tree = begun(worktree(ctx(dir, ['begin'], { branch: 'feat/landed', existing: true })));
  const inTreeGit = (/** @type {string[]} */ args) =>
    execFileSync('git', args, { cwd: tree.path, encoding: 'utf8' }).trim();
  writeFileSync(join(tree.path, 'landed.ts'), 'export const landed = 1;\n');
  inTreeGit(['add', 'landed.ts']);
  inTreeGit(['commit', '-qm', 'landed']);
  inTreeGit(['push', '-q', 'origin', 'HEAD']);
  git(['push', '-q', 'origin', '--delete', 'feat/landed']);
  const end = () =>
    /** @type {{removed: boolean, pushed: boolean, mergedPr: number | null}} */ (
      /** @type {unknown} */ (worktree(ctx(dir, ['end'], { branch: 'feat/landed' })))
    );
  return { tree, inTreeGit, end, head: inTreeGit(['rev-parse', 'HEAD']) };
}

/** What `gh pr list --json number,headRefOid` prints. @param {string[]} heads */
const mergedWith = (...heads) => JSON.stringify(heads.map((headRefOid, i) => ({ number: 236 - i, headRefOid })));

test('worktree end removes a merged branch GitHub already deleted, on the PR’s final commit', () => {
  const { tree, end, head } = mergedWorktree();
  withGh(mergedWith('0'.repeat(40), head), () => {
    const r = end();
    assert.deepEqual([r.removed, r.pushed, r.mergedPr], [true, false, 235]);
  });
  assert.equal(existsSync(tree.path), false);
});

test('worktree end refuses a commit made after the merge', () => {
  const { tree, inTreeGit, end, head } = mergedWorktree();
  inTreeGit(['commit', '-qm', 'later', '--allow-empty']);
  withGh(mergedWith(head), () => assert.throws(end, /not on origin and it is not the final commit of merged PR #236/));
  assert.equal(existsSync(tree.path), true);
});

test('worktree end refuses when the PR is not merged or cannot be read', () => {
  const { tree, end } = mergedWorktree();
  withGh('[]', () => assert.throws(end, /the branch has no merged PR/));
  withGh('HTTP 502', () => assert.throws(end, /its PR could not be read/));
  assert.equal(existsSync(tree.path), true);
});

test('worktree end refuses uncommitted changes, whether the branch is merged or pushed', () => {
  const { tree, inTreeGit, end, head } = mergedWorktree();
  writeFileSync(join(tree.path, 'notes.md'), 'not committed\n');
  withGh(mergedWith(head), () => assert.throws(end, /uncommitted changes/));
  inTreeGit(['push', '-q', 'origin', 'HEAD']);
  withGh('[]', () => assert.throws(end, /uncommitted changes/));
  assert.equal(readFileSync(join(tree.path, 'notes.md'), 'utf8'), 'not committed\n');
});

test('worktree end does not take the toolkit’s own scratch for an uncommitted change', () => {
  const { tree, end, head } = mergedWorktree();
  assert.equal(existsSync(join(tree.path, '.my-command', 'run.json')), true);
  mkdirSync(inTree(tree.path), { recursive: true });
  writeFileSync(join(inTree(tree.path), 'home.png'), 'png\n');
  mkdirSync(join(tree.path, '.playwright-cli'));
  writeFileSync(join(tree.path, '.playwright-cli', 'page.yml'), 'page\n');
  withGh(mergedWith(head), () => assert.equal(end().removed, true));
});

/** A repo whose `main` is pushed to a real bare `origin`, still checked out on `main`. */
function repoWithOrigin() {
  const { dir, git } = repo();
  const remote = mkdtempSync(join(tmpdir(), 'mct-origin-'));
  made.push(remote);
  execFileSync('git', ['init', '-q', '--bare', remote]);
  git(['remote', 'add', 'origin', remote]);
  git(['push', '-q', '-u', 'origin', 'main']);
  return { dir, git };
}

/** @param {unknown} r @returns {{comparedWith: string|null, worktrees: {branch: string|null, reclaimable: boolean|null}[]}} */
const listed = (r) => /** @type {never} */ (r);

test('worktree list marks a merged branch reclaimable and leaves live work alone', () => {
  const { dir, git } = repoWithOrigin();
  // Never moved off main's tip, so already an ancestor of origin/main.
  git(['branch', 'feat/merged']);
  // Carries a commit origin/main has never seen.
  git(['checkout', '-qb', 'feat/live']);
  writeFileSync(join(dir, 'b.ts'), 'export const b = 1;\n');
  git(['add', 'b.ts']);
  git(['commit', '-qm', 'work in progress']);
  git(['checkout', '-q', 'main']);

  worktree(ctx(dir, ['begin'], { branch: 'feat/merged', existing: true }));
  worktree(ctx(dir, ['begin'], { branch: 'feat/live', existing: true }));

  const r = listed(worktree(ctx(dir, ['list'])));
  assert.equal(r.comparedWith, 'origin/main');
  const by = new Map(r.worktrees.map((w) => [w.branch, w.reclaimable]));
  assert.equal(by.get('feat/merged'), true);
  assert.equal(by.get('feat/live'), false);
});

test('worktree list never marks the default branch reclaimable', () => {
  const { dir } = repoWithOrigin();
  // `main` sits exactly on origin/main, so it is trivially its own ancestor.
  const r = listed(worktree(ctx(dir, ['list'])));
  assert.equal(r.worktrees.find((w) => w.branch === 'main')?.reclaimable, false);
});

test('worktree list cannot judge a detached worktree', () => {
  const { dir, git } = repoWithOrigin();
  git(['worktree', 'add', '-q', '--detach', join(dir, '.claude', 'worktrees', 'loose'), 'HEAD']);

  const r = listed(worktree(ctx(dir, ['list'])));
  // No branch means no merge to read — null, not a `false` that would read as live work.
  assert.equal(r.worktrees.find((w) => w.branch === null)?.reclaimable, null);
});

test('worktree list cannot judge a branch ref git can no longer resolve', () => {
  const { dir, git } = repoWithOrigin();
  git(['branch', 'feat/gone']);
  worktree(ctx(dir, ['begin'], { branch: 'feat/gone', existing: true }));
  // The worktree outlives its ref: git still lists the branch, but merge-base exits 128
  // instead of answering, and 128 is not a "no".
  git(['update-ref', '-d', 'refs/heads/feat/gone']);

  const r = listed(worktree(ctx(dir, ['list'])));
  assert.equal(r.worktrees.find((w) => w.branch === 'feat/gone')?.reclaimable, null);
});

test('worktree list says it could not compare rather than claiming nothing is reclaimable', () => {
  const { dir, git } = repo();
  git(['branch', 'feat/x']);
  worktree(ctx(dir, ['begin'], { branch: 'feat/x', existing: true }));

  const r = listed(worktree(ctx(dir, ['list'])));
  // With no origin/main on disk the answer is "unknown — fetch first", not `false`.
  assert.equal(r.comparedWith, null);
  assert.equal(r.worktrees.find((w) => w.branch === 'feat/x')?.reclaimable, null);
  // The default branch still needs no ref to judge.
  assert.equal(r.worktrees.find((w) => w.branch === 'main')?.reclaimable, false);
});

/** The comment URL the stub `gh` prints when it accepts `pr comment`. */
const COMMENT_URL = 'https://github.test/o/r/pull/9#issuecomment-77';

/**
 * A repo with a real `origin` to push to, plus a stub `gh` on PATH that answers
 * `pr view` with `json` and records every invocation. Returns the log reader, so a
 * test can assert on what the verb did *not* call as well as what it did.
 *
 * `commentFails` makes `gh pr comment` refuse. The comment's `--body-file` is captured,
 * since the body is the only place the attachment references can be checked against what
 * `--attach` was handed. `createUrl` is what `gh pr create` prints. `gh api` on the comments
 * list answers with the `comments` file, already in the `--jq` shape the verb asks for, one
 * JSON array per line.
 *
 * `artifacts` installs a stand-in for the `gh pr-artifact` extension, which keeps its state in
 * a file the way GitHub does. `artifactFails` makes every publish fail, and `videoRejected`
 * uploads the images and refuses the recording.
 * @param {Record<string, unknown>} json  What `gh pr view --json ...` should report.
 * @param {{commentFails?: boolean, createUrl?: string, attachMismatch?: boolean, artifacts?: boolean,
 *   artifactFails?: boolean, videoRejected?: boolean, lookupFails?: boolean, editFails?: boolean,
 *   headFails?: boolean, staleHead?: string}} [options]
 */
function repoWithFakeGh(json, options = {}) {
  const { dir, git } = repoWithOrigin();
  git(['checkout', '-qb', 'feat/x']);

  const bin = join(dir, '.fakebin');
  mkdirSync(bin);
  // The stand-in's own files are not changes anybody verified.
  const scratch = ['.fakebin/', 'gh.log', 'pr-view.json', 'comment*', 'artifacts.json'];
  writeFileSync(join(dir, '.git', 'info', 'exclude'), `${scratch.join('\n')}\n`);
  const log = join(dir, 'gh.log');
  const view = join(dir, 'pr-view.json');
  const posted = join(dir, 'comment-body.md');
  const comments = join(dir, 'comments.jsonl');
  writeFileSync(view, `${JSON.stringify(json)}\n`);
  // What `gh` does with `--attach`: upload each file, then rewrite the body reference that
  // matches its path byte for byte. `rendered` is what GitHub then holds.
  const rendered = join(dir, 'comment-rendered.md');
  const comment = options.commentFails
    ? '    echo "gh: HTTP 422 (attachment rejected)" >&2\n    exit 1'
    : `    prev=''
    for a in "$@"; do
      if [ "$prev" = '--body-file' ]; then
        cat "$a" >> ${JSON.stringify(posted)}
        cp "$a" ${JSON.stringify(rendered)}
      fi
      prev="$a"
    done
${
  options.attachMismatch
    ? // What a path mismatch leaves behind: the images are appended and the body's own
      // reference stays pointing at the author's machine.
      `    echo '' >> ${JSON.stringify(rendered)}
    echo '![image](https://github.com/user-attachments/assets/1)' >> ${JSON.stringify(rendered)}`
    : `    n=0
    prev=''
    for a in "$@"; do
      if [ "$prev" = '--attach' ]; then
        n=$((n + 1))
        sed "s|](\${a})|](https://github.com/user-attachments/assets/\${n})|" ${JSON.stringify(rendered)} > ${JSON.stringify(`${rendered}.tmp`)}
        mv ${JSON.stringify(`${rendered}.tmp`)} ${JSON.stringify(rendered)}
      fi
      prev="$a"
    done`
}
    echo ${JSON.stringify(COMMENT_URL)}`;
  const store = join(dir, 'artifacts.json');
  const artifactStub = join(bin, 'artifact-stub.mjs');
  writeFileSync(artifactStub, fakeArtifacts(store, options));
  writeFileSync(
    join(bin, 'gh'),
    `#!/bin/sh
echo "$@" >> ${JSON.stringify(log)}
case "$1 $*" in
  'extension '*|'pr-artifact '*|'api '*/artifacts*|'api '*/git/ref/*|'api '*/compare/*|'api '*'/pulls/9 --jq'*)
    exec ${JSON.stringify(process.execPath)} ${JSON.stringify(artifactStub)} "$@" ;;
esac
case "$1 $2" in
  'pr view') cat ${JSON.stringify(view)} ;;
  'pr create') echo ${JSON.stringify(options.createUrl ?? '')} ;;
  'pr comment')
${comment}
    ;;
  'api --paginate') cat ${JSON.stringify(comments)} 2>/dev/null ;;
  'api repos/'*) cat ${JSON.stringify(rendered)} 2>/dev/null ;;
esac
exit 0
`,
  );
  chmodSync(join(bin, 'gh'), 0o755);

  const previous = process.env.PATH;
  process.env.PATH = `${bin}:${previous}`;
  // The reference half of the render check runs against the fake's own output; the request
  // half would reach GitHub's CDN, and a unit suite makes no network calls.
  const probing = process.env.MY_COMMAND_SHOTS_PROBE;
  process.env.MY_COMMAND_SHOTS_PROBE = '0';
  const restore = () => {
    process.env.PATH = previous;
    if (probing === undefined) delete process.env.MY_COMMAND_SHOTS_PROBE;
    else process.env.MY_COMMAND_SHOTS_PROBE = probing;
  };
  const calls = () => readFileSync(log, 'utf8');
  const commentBody = () => (existsSync(posted) ? readFileSync(posted, 'utf8') : '');
  /** @param {{id: number, url: string, body: string}[]} list */
  const setComments = (list) =>
    writeFileSync(comments, list.map((c) => `${JSON.stringify([c.id, c.url, c.body])}\n`).join(''));
  /** @returns {{body: string, commit: string}[]} every version published, oldest first */
  const versions = () => (existsSync(store) ? JSON.parse(readFileSync(store, 'utf8')) : []);
  const setView = (/** @type {Record<string, unknown>} */ next) => writeFileSync(view, `${JSON.stringify(next)}\n`);
  /** Change how the artifact endpoints behave from here on. @param {Parameters<typeof fakeArtifacts>[1]} next */
  const setArtifacts = (next) => writeFileSync(artifactStub, fakeArtifacts(store, next));
  return { dir, git, calls, commentBody, setComments, versions, setView, setArtifacts, restore };
}

/**
 * The source of a stand-in for `gh pr-artifact` and the artifacts endpoints: one artifact,
 * number 3, whose versions are the entries of `store`.
 * @param {string} store
 *
 * Like GitHub, it lists a version for an older commit only under `commit_oid=all`, filters by the
 * name it was published under, and answers `HTTP 502` to a listing under `lookupFails`.
 *
 * The PR's head is what the test's real `origin` holds, never what the checkout holds. `staleHead`
 * is a head the PR still reports after the branch moved on, and `headFails` refuses to give one.
 * @param {{artifacts?: boolean, artifactFails?: boolean, videoRejected?: boolean, lookupFails?: boolean,
 *   editFails?: boolean, headFails?: boolean, staleHead?: string}} options
 */
function fakeArtifacts(store, options) {
  return `import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const tip = () => git('ls-remote', 'origin', 'refs/heads/feat/x').split('\\t')[0];
const store = ${JSON.stringify(store)};
const options = ${JSON.stringify(options)};
const args = process.argv.slice(2);
const versions = existsSync(store) ? JSON.parse(readFileSync(store, 'utf8')) : [];
const after = (flag) => args.flatMap((arg, i) => (args[i - 1] === flag ? [arg] : []));
if (args[0] === 'extension') {
  if (options.artifacts) console.log('gh pr-artifact\\tgithub/gh-pr-artifact\\tv0.5.1');
} else if (args[0] === 'api' && args[1].endsWith('/pulls/9')) {
  if (options.headFails) {
    console.error('gh: HTTP 503');
    process.exit(1);
  }
  console.log(JSON.stringify([options.staleHead ?? tip(), 'feat/x', 'o/r']));
} else if (args[0] === 'api' && args[1].includes('/git/ref/heads/')) {
  console.log(tip());
} else if (args[0] === 'api' && args[1].includes('/compare/')) {
  const [base, head] = args[1].split('/').pop().split('...');
  const [behind, ahead] = git('rev-list', '--left-right', '--count', base + '...' + head).split('\\t').map(Number);
  console.log(JSON.stringify([ahead && behind ? 'diverged' : ahead ? 'ahead' : behind ? 'behind' : 'identical', ahead]));
} else if (args[0] === 'api') {
  const last = versions[versions.length - 1];
  if (!args.includes('--paginate')) {
    console.log(JSON.stringify([last.body, ...versions.map((version) => version.body)]));
  } else if (options.lookupFails) {
    console.error('gh: HTTP 502');
    process.exit(1);
  } else if (last && args[2].includes('commit_oid=all') && after('--jq')[0].includes(JSON.stringify(last.name))) {
    console.log(JSON.stringify([3, last.body, last.commit]));
  }
} else if (args[1] === 'edit' && options.editFails) {
  console.error('gh: HTTP 500');
  process.exit(1);
} else if (options.artifactFails) {
  console.log('failed\\t\\tverification\\t\\tHTTP 422: artifacts are not enabled');
  process.exit(1);
} else {
  let body = readFileSync(after('--body-file')[0], 'utf8');
  let reason = '';
  for (const [i, path] of after('--attach').entries()) {
    const url = 'https://github.com/user-attachments/assets/v' + versions.length + '-' + i;
    if (!/\\.(mp4|webm)$/.test(path)) body = body.replaceAll('](' + path + ')', '](' + url + ')');
    else if (options.videoRejected) reason = 'video too large';
    else body = body.replace(new RegExp('!\\\\[[^\\\\]]*\\\\]\\\\(' + path + '\\\\)'), url);
  }
  const commit = after('--commit')[0] ?? versions[versions.length - 1]?.commit;
  const name = after('--name')[0] ?? versions[versions.length - 1]?.name;
  writeFileSync(store, JSON.stringify([...versions, { body, commit, name }]));
  console.log([versions.length ? 'updated' : 'created', 3, 'verification', '', reason].join('\\t'));
  if (reason) process.exit(1);
}
`;
}

test('pr leaves an existing draft as a draft', () => {
  const { dir, calls, restore } = repoWithFakeGh({
    number: 7,
    url: 'https://example.test/pr/7',
    isDraft: true,
    title: 'Existing',
    state: 'OPEN',
  });
  try {
    const r = pr(ctx(dir, [], { title: 'New title', body: 'body' }));
    assert.equal(r.action, 'updated');
    assert.equal(r.draft, true);
    // The whole point: updating a draft never promotes it to ready for review.
    assert.doesNotMatch(calls(), /pr ready/);
    // And a title is only rewritten on request.
    assert.doesNotMatch(calls(), /--title/);
  } finally {
    restore();
  }
});

test('pr --draft converts a non-draft PR toward draft', () => {
  const { dir, calls, restore } = repoWithFakeGh({
    number: 8,
    url: 'https://example.test/pr/8',
    isDraft: false,
    title: 'Existing',
    state: 'OPEN',
  });
  try {
    const r = pr(ctx(dir, [], { title: 'New title', body: 'body', draft: true }));
    assert.equal(r.draft, true);
    assert.match(calls(), /pr ready 8 --undo/);
  } finally {
    restore();
  }
});

test('pr takes its title from the first commit when --title is absent', () => {
  const { dir, git, calls, restore } = repoWithFakeGh({
    number: 11,
    url: 'https://example.test/pr/11',
    isDraft: false,
    title: 'Existing',
    state: 'OPEN',
  });
  try {
    writeFileSync(join(dir, 'b.ts'), 'export const b = 1;\n');
    git(['add', 'b.ts']);
    git(['commit', '-qm', 'fix: stop losing the closing turn']);
    writeFileSync(join(dir, 'c.ts'), 'export const c = 1;\n');
    git(['add', 'c.ts']);
    git(['commit', '-qm', 'a later commit nobody titles a PR after']);

    const r = pr(ctx(dir, [], { body: 'body', retitle: true }));
    assert.equal(r.action, 'updated');
    assert.match(calls(), /--title fix: stop losing the closing turn/);
  } finally {
    restore();
  }
});

test('pr still refuses when there is no commit to take a title from', () => {
  const { dir, restore } = repoWithFakeGh({
    number: 12,
    url: 'https://example.test/pr/12',
    isDraft: false,
    title: 'Existing',
    state: 'OPEN',
  });
  try {
    assert.throws(() => pr(ctx(dir, [], { body: 'body' })), /--title is required/);
  } finally {
    restore();
  }
});

const SHOT = 'https://github.com/user-attachments/assets/1111-2222';
const CLIP = 'https://github.com/user-attachments/assets/3333-4444';

/** @param {Record<string, unknown>} extra */
const openPr = (extra) => ({
  number: 9,
  url: 'https://example.test/pr/9',
  isDraft: false,
  title: 'T',
  state: 'OPEN',
  ...extra,
});

test("pr carries an existing description's assets into the rewritten body", () => {
  const { dir, calls, restore } = repoWithFakeGh(
    openPr({ body: `Old prose\n\n![screenshot](${SHOT})\n\n<video src="${CLIP}"></video>\n` }),
  );
  try {
    const r = pr(ctx(dir, [], { title: 'T', body: '- rewrote the thing' }));
    assert.equal(r.assetsPreserved, 2);
    const log = calls();
    assert.match(log, /- rewrote the thing/);
    assert.match(log, /## Assets/);
    assert.ok(log.includes(`![screenshot](${SHOT})`));
    assert.ok(log.includes(`<video src="${CLIP}"></video>`));
    assert.doesNotMatch(log, /Old prose/);
  } finally {
    restore();
  }
});

test('pr does not re-append an asset the new body already carries', () => {
  const { dir, calls, restore } = repoWithFakeGh(openPr({ body: `![shot](${SHOT})` }));
  try {
    const r = pr(ctx(dir, [], { title: 'T', body: `- new prose\n\n![shot](${SHOT})` }));
    assert.equal(r.assetsPreserved, 0);
    assert.doesNotMatch(calls(), /## Assets/);
  } finally {
    restore();
  }
});

test('pr treats a bare attachment link as an asset and keeps one heading across updates', () => {
  // Second pass: the previous body already has the heading, plus a new bare URL.
  const { dir, calls, restore } = repoWithFakeGh(
    openPr({ body: `Prose\n\n## Assets\n\n![shot](${SHOT})\n\n${CLIP}\n` }),
  );
  try {
    const r = pr(ctx(dir, [], { title: 'T', body: `- prose\n\n## Assets\n\n![shot](${SHOT})` }));
    assert.equal(r.assetsPreserved, 1);
    const log = calls();
    assert.ok(log.includes(CLIP));
    assert.equal(log.match(/## Assets/g)?.length, 1);
  } finally {
    restore();
  }
});

test('pr does not preserve a media tag that carries no source', () => {
  // Prose about `<img>` tags, which is what this repo's own description carried.
  const { dir, calls, restore } = repoWithFakeGh(
    openPr({ body: 'The section embeds `<img>` elements, and a `<video>` is prose too.' }),
  );
  try {
    const r = pr(ctx(dir, [], { title: 'T', body: '- new prose' }));
    assert.equal(r.assetsPreserved, 0);
    assert.doesNotMatch(calls(), /## Assets/);
  } finally {
    restore();
  }
});

test('pr preserves a media element by src, srcset, or poster', () => {
  const { dir, calls, restore } = repoWithFakeGh(
    openPr({ body: `<video poster="${SHOT}"></video>\n\n<img srcset="${CLIP}">` }),
  );
  try {
    const r = pr(ctx(dir, [], { title: 'T', body: '- new prose' }));
    assert.equal(r.assetsPreserved, 2);
    assert.match(calls(), /## Assets/);
  } finally {
    restore();
  }
});

test('pr adds nothing when the previous description had no assets', () => {
  const { dir, calls, restore } = repoWithFakeGh(
    openPr({ body: 'Just prose, and a [plain link](https://example.test/docs).' }),
  );
  try {
    const r = pr(ctx(dir, [], { title: 'T', body: '- new prose' }));
    assert.equal(r.assetsPreserved, 0);
    assert.doesNotMatch(calls(), /## Assets/);
  } finally {
    restore();
  }
});

/**
 * A branch with screenshots and a recorded verdict, which is what `pr` gates on. Each shot
 * gets a read-back note unless `notes` says otherwise.
 * @param {string} dir @param {string} tier @param {string[]} names
 * @param {{notes?: string[] | false, gaps?: string[], verdict?: string}} [extra]
 */
function captured(dir, tier, names, extra = {}) {
  const shots = join(dir, '.my-command', 'shots');
  mkdirSync(shots, { recursive: true });
  names.map((name) => writeFileSync(join(shots, name), `pixels for ${name}`));
  /** @type {Record<string, string | true | string[]>} */
  const flags = { tier, verdict: extra.verdict ?? 'red', rounds: '2' };
  if (extra.notes !== false) {
    flags.shot =
      extra.notes ?? names.map((name) => `${name} | View of ${name.replace(/\.png$/, '')} | It shows ${name}.`);
  }
  if (extra.gaps) flags.gap = extra.gaps;
  // `shots record` refuses an unlabelled image, so a record missing its lines is written the
  // way an older toolkit left one on disk.
  if (extra.notes === false) {
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
    writeVerdict(dir, branch, { tier, verdict: 'red', rounds: 2 });
    return;
  }
  shotsVerb(ctx(dir, ['record'], flags));
}

test('pr attaches nothing when no browser tier took the screenshots and no http read-back vouches for them', () => {
  const { dir, git, calls, restore } = repoWithFakeGh(openPr({ body: '' }));
  try {
    mkdirSync(join(dir, 'pages'), { recursive: true });
    writeFileSync(join(dir, 'pages', 'index.html'), '<p>hi</p>\n');
    git(['add', 'pages/index.html']);
    git(['commit', '-qm', 'feat: page']);
    // A frontend diff nobody drove a browser at, which the old path gate would have
    // attached anyway.
    captured(dir, 'http', ['home.png'], { notes: false });

    const r = pr(ctx(dir, [], { title: 'T', body: '- added the page' }));
    assert.equal(/** @type {{screenshots?: unknown}} */ (r).screenshots, undefined);
    assert.equal(/** @type {{shotsWarning?: unknown}} */ (r).shotsWarning, undefined);
    assert.doesNotMatch(calls(), /## Screenshots/);
  } finally {
    restore();
  }
});

test('pr warns about screenshots that carry no recorded verdict', () => {
  const { dir, git, calls, restore } = repoWithFakeGh(openPr({ body: '' }));
  try {
    writeFileSync(join(dir, 'notes.md'), '# notes\n');
    git(['add', 'notes.md']);
    git(['commit', '-qm', 'docs: notes']);
    mkdirSync(join(dir, '.my-command', 'shots'), { recursive: true });
    writeFileSync(join(dir, '.my-command', 'shots', 'home.png'), 'pixels');

    const r = pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));
    assert.match(/** @type {{shotsWarning: string}} */ (r).shotsWarning, /no recorded verdict/);
    assert.doesNotMatch(calls(), /## Screenshots/);
  } finally {
    restore();
  }
});

test('pr says nothing about screenshots for a branch that captured none', () => {
  const { dir, git, calls, restore } = repoWithFakeGh(openPr({ body: '' }));
  try {
    writeFileSync(join(dir, 'notes.md'), '# notes\n');
    git(['add', 'notes.md']);
    git(['commit', '-qm', 'docs: notes']);

    const r = pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));
    assert.equal(/** @type {{screenshots?: unknown}} */ (r).screenshots, undefined);
    assert.equal(/** @type {{shotsWarning?: unknown}} */ (r).shotsWarning, undefined);
    assert.doesNotMatch(calls(), /## Screenshots/);
  } finally {
    restore();
  }
});

test("pr --no-shots leaves a verified branch's screenshots off the body", () => {
  const { dir, git, calls, restore } = repoWithFakeGh(openPr({ body: '' }));
  try {
    writeFileSync(join(dir, 'notes.md'), '# notes\n');
    git(['add', 'notes.md']);
    git(['commit', '-qm', 'docs: notes']);
    captured(dir, 'playwright', ['home.png']);

    const r = pr(ctx(dir, [], { title: 'T', body: '- wrote notes', 'no-shots': true }));
    assert.equal(/** @type {{screenshots?: unknown}} */ (r).screenshots, undefined);
    assert.doesNotMatch(calls(), /## Screenshots/);
  } finally {
    restore();
  }
});

/**
 * @param {unknown} r
 * @returns {{count: number, via: string, tier: string, verdict: string, comment: string,
 *            rendered: number, failed: number, earlier?: string}}
 */
const asComment = (r) => /** @type {never} */ (/** @type {{screenshots?: unknown}} */ (r).screenshots);

test('pr publishes the screenshots a browser tier took, whatever the diff changed', () => {
  const { dir, git, calls, commentBody, restore } = repoWithFakeGh(openPr({ body: '' }));
  try {
    // A backend-only change: no markup, no stylesheet, no UI directory anywhere in it.
    writeFileSync(join(dir, 'orders.sql'), 'alter table orders add column total int;\n');
    git(['add', 'orders.sql']);
    git(['commit', '-qm', 'feat: widen orders']);
    captured(dir, 'playwright', ['panel-before.png', 'panel-after.png', 'nav.png'], {
      notes: [
        'panel-before.png | Orders panel before the change | The total column is absent.',
        'panel-after.png | Orders panel after the change | The total column renders — populated for every row.',
        'nav.png | Top navigation | Framing shot of the nav bar; it proves nothing about the orders change.',
      ],
      gaps: ['Sorting by the new column was not exercised.'],
    });

    const r = pr(ctx(dir, [], { title: 'T', body: '- widened the table' }));
    const published = asComment(r);
    assert.equal(published.via, 'comment');
    assert.equal(published.count, 3);
    assert.equal(published.tier, 'playwright');
    // A red verdict still publishes: the tier gates, the verdict does not.
    assert.equal(published.verdict, 'red');
    assert.equal(published.comment, COMMENT_URL);
    assert.equal(published.rendered, 3);
    assert.equal(published.failed, 0);
    assert.equal(/** @type {{shotsWarning?: unknown}} */ (r).shotsWarning, undefined);
    assert.match(calls(), /^api repos\/\S+\/issues\/comments\/77 --jq \.body$/m);

    const log = calls();
    // One comment per run, whatever the image count.
    assert.equal(log.match(/^pr comment 9 /gm)?.length, 1);
    // Nothing went into the body, and the checkout is untouched.
    assert.doesNotMatch(log, /## Screenshots/);
    assert.equal(
      execFileSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' }).includes('.sql'),
      false,
    );

    const body = commentBody();
    assert.match(body, /^## Screenshots$/m);
    assert.match(body, /`playwright` tier; verification ended `red` after 2 rounds\./);
    assert.match(body, /\| View \| Before \| After \|/);
    // Every cell keeps the one order: bold label, image, sentence. The label is never the file.
    assert.match(
      body,
      /^\| panel \| \*\*Orders panel before the change\*\*<br>!\[run-1\/panel-before\.png\]\(\S+\)<br>The total column is absent\. \| \*\*Orders panel after the change\*\*<br>!\[run-1\/panel-after\.png\]\(\S+\)<br>The total column renders, populated for every row\. \|$/m,
    );
    // A lone unpaired shot still sits in a table: one column, header and rule included.
    assert.match(
      body,
      /^\| \|\n\| --- \|\n\| \*\*Top navigation\*\*<br>!\[run-1\/nav\.png\]\(\S+\)<br>Framing shot of the nav bar; it proves nothing about the orders change\. \|$/m,
    );
    assert.doesNotMatch(body, /^!\[/m);
    assert.doesNotMatch(body, /—/);
    assert.match(body, /^### What these shots do not prove\n\n- Sorting by the new column was not exercised\.$/m);
    // The gaps section closes the comment; only the marker follows it.
    assert.match(body, /not exercised\.\n\n<!-- my-command-shots [0-9a-f]{64} runs=run-1 -->\n$/);

    // The mechanic the whole fallback rests on: gh rewrites a body reference in place only
    // where it is byte-for-byte the string `--attach` was given.
    const attached = [...log.matchAll(/--attach (\S+)/g)].map((m) => m[1]);
    assert.equal(attached.length, 3);
    for (const path of attached) assert.ok(body.includes(`](${path})`), `body does not reference ${path}`);
    // Staged copies, not the repo's own paths: nothing under the checkout reaches the comment.
    for (const path of attached) assert.ok(!path.startsWith(dir), `${path} is a checkout path`);
    assert.doesNotMatch(body, new RegExp(dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(body, /<!-- my-command-shots [0-9a-f]{64} runs=run-1 -->/);
  } finally {
    restore();
  }
});

test('pr publishes an http run that read its evidence back, captioned as no browser', () => {
  const { dir, git, commentBody, restore } = repoWithFakeGh(openPr({ body: '' }));
  try {
    writeFileSync(join(dir, 'orders.sql'), 'alter table orders add column total int;\n');
    git(['add', 'orders.sql']);
    git(['commit', '-qm', 'feat: widen orders']);
    captured(dir, 'http', ['exchanges.png'], {
      notes: [
        'exchanges.png | GET /orders exchange | The 200 response carries a total on every row; 3 of 3 assertions pass.',
      ],
      gaps: ['The suite never posts an order.'],
    });

    const r = pr(ctx(dir, [], { title: 'T', body: '- widened the table' }));
    const published = asComment(r);
    assert.equal(published.count, 1);
    assert.equal(published.tier, 'http');
    const body = commentBody();
    assert.match(body, /rendered from recorded HTTP exchanges and were not loaded in a browser/);
    assert.match(body, /`http` tier; verification ended `red` after 2 rounds\./);
    assert.match(body, /\*\*GET \/orders exchange\*\*/);
    assert.match(body, /^- The suite never posts an order\.$/m);
  } finally {
    restore();
  }
});

test('pr reports a comment whose images gh left as dead links, and still opens the PR', () => {
  const { dir, git, restore } = repoWithFakeGh(openPr({ body: '' }), { attachMismatch: true });
  try {
    writeFileSync(join(dir, 'notes.md'), '# notes\n');
    git(['add', 'notes.md']);
    git(['commit', '-qm', 'docs: notes']);
    captured(dir, 'playwright', ['home.png']);

    const r = pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));
    // The PR is untouched by the check: it was already updated before the comment went up.
    assert.equal(r.action, 'updated');
    assert.equal(asComment(r).rendered, 0);
    assert.equal(asComment(r).failed, 1);
    assert.match(/** @type {{shotsWarning: string}} */ (r).shotsWarning, /1 of 1 screenshot\(s\) do not render/);
    assert.match(/** @type {{shotsWarning: string}} */ (r).shotsWarning, /matched no --attach path/);
  } finally {
    restore();
  }
});

test('pr posts the screenshot comment on a PR it just created, even when the lookup misses', () => {
  const { dir, git, calls, restore } = repoWithFakeGh(openPr({ state: 'MERGED' }), {
    createUrl: 'https://github.test/o/r/pull/13',
  });
  try {
    writeFileSync(join(dir, 'notes.md'), '# notes\n');
    git(['add', 'notes.md']);
    git(['commit', '-qm', 'docs: notes']);
    captured(dir, 'playwright', ['home.png']);

    const r = pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));
    assert.equal(r.action, 'created');
    assert.equal(r.number, 13);
    assert.equal(asComment(r).comment, COMMENT_URL);
    assert.match(calls(), /^pr comment 13 /m);
  } finally {
    restore();
  }
});

test('pr reuses the screenshot comment it already posted when the images are unchanged', () => {
  const { dir, git, calls, commentBody, setComments, restore } = repoWithFakeGh(openPr({ body: '' }));
  try {
    writeFileSync(join(dir, 'notes.md'), '# notes\n');
    git(['add', 'notes.md']);
    git(['commit', '-qm', 'docs: notes']);
    captured(dir, 'playwright', ['home.png']);

    pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));
    const earlier = 'https://github.test/o/r/pull/9#issuecomment-1';
    setComments([{ id: 1, url: earlier, body: commentBody() }]);

    const again = pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));
    assert.equal(asComment(again).comment, earlier);
    assert.equal(calls().match(/^pr comment 9 /gm)?.length, 1);
    assert.doesNotMatch(calls(), /--method DELETE/);
  } finally {
    restore();
  }
});

test('pr replaces its earlier screenshot comment when the images changed', () => {
  const { dir, git, calls, setComments, restore } = repoWithFakeGh(openPr({ body: '' }));
  try {
    writeFileSync(join(dir, 'notes.md'), '# notes\n');
    git(['add', 'notes.md']);
    git(['commit', '-qm', 'docs: notes']);
    captured(dir, 'playwright', ['home.png']);
    setComments([
      {
        id: 4,
        url: 'https://github.test/o/r/pull/9#issuecomment-4',
        body: `stale\n\n<!-- my-command-shots ${'0'.repeat(64)} runs=run-1 -->\n`,
      },
    ]);

    const r = pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));
    assert.equal(asComment(r).comment, COMMENT_URL);
    assert.equal(asComment(r).earlier, undefined);
    assert.match(calls(), /^pr comment 9 /m);
    assert.match(calls(), /^api --method DELETE repos\/\S+\/issues\/comments\/4$/m);
  } finally {
    restore();
  }
});

test('pr keeps a screenshot comment that names no runs and links it as earlier', () => {
  const { dir, git, calls, commentBody, setComments, restore } = repoWithFakeGh(openPr({ body: '' }));
  try {
    writeFileSync(join(dir, 'notes.md'), '# notes\n');
    git(['add', 'notes.md']);
    git(['commit', '-qm', 'docs: notes']);
    captured(dir, 'playwright', ['home.png']);
    const earlier = 'https://github.test/o/r/pull/9#issuecomment-4';
    setComments([{ id: 4, url: earlier, body: `old\n\n<!-- my-command-shots ${'0'.repeat(64)} -->\n` }]);

    const r = pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));
    assert.equal(asComment(r).earlier, earlier);
    assert.doesNotMatch(calls(), /--method DELETE/);
    assert.match(commentBody(), /^Earlier captures: /m);
  } finally {
    restore();
  }
});

test('pr reports a screenshot comment gh refused rather than claiming it published', () => {
  const { dir, git, restore } = repoWithFakeGh(openPr({ body: '' }), { commentFails: true });
  try {
    writeFileSync(join(dir, 'notes.md'), '# notes\n');
    git(['add', 'notes.md']);
    git(['commit', '-qm', 'docs: notes']);
    captured(dir, 'playwright', ['home.png']);

    const r = pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));
    assert.equal(/** @type {{screenshots?: unknown}} */ (r).screenshots, undefined);
    assert.match(/** @type {{shotsWarning: string}} */ (r).shotsWarning, /could not post the screenshot comment/);
  } finally {
    restore();
  }
});

test('pr attaches what one comment holds and warns about the rest', () => {
  const { dir, git, calls, restore } = repoWithFakeGh(openPr({ body: '' }));
  try {
    writeFileSync(join(dir, 'notes.md'), '# notes\n');
    git(['add', 'notes.md']);
    git(['commit', '-qm', 'docs: notes']);
    const many = Array.from({ length: 51 }, (_, i) => `view-${String(i).padStart(2, '0')}.png`);
    captured(dir, 'playwright', many);

    const r = pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));
    assert.equal(asComment(r).count, 50);
    assert.match(/** @type {{shotsWarning: string}} */ (r).shotsWarning, /1 screenshot\(s\) past the 50-file limit/);
    assert.equal(calls().match(/--attach /g)?.length, 50);
  } finally {
    restore();
  }
});

test('pr withholds the screenshot comment while a shot is unlabelled, and names it', () => {
  const { dir, git, calls, commentBody, restore } = repoWithFakeGh(openPr({ body: '' }));
  try {
    writeFileSync(join(dir, 'notes.md'), '# notes\n');
    git(['add', 'notes.md']);
    git(['commit', '-qm', 'docs: notes']);
    captured(dir, 'playwright', ['home.png'], { notes: false });

    const r = /** @type {{screenshots?: unknown, shotsWarning: string, shotsUnlabelled: string[]}} */ (
      pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }))
    );
    assert.equal(r.screenshots, undefined);
    assert.match(r.shotsWarning, /1 of 1 screenshot\(s\) have no label or sentence, so no screenshots were published/);
    assert.equal(r.shotsUnlabelled.length, 1);
    assert.match(r.shotsUnlabelled[0], /\/run-1\/home\.png$/);
    assert.doesNotMatch(calls(), /^pr comment 9 /m);

    // The labelling pass: describe the image where it sits in the keep, then publish.
    const described = /** @type {{undescribed: string[]}} */ (
      shotsVerb(ctx(dir, ['describe'], { shot: `${r.shotsUnlabelled[0]} | Home page | The hero renders.` }))
    );
    assert.deepEqual(described.undescribed, []);
    const again = pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));
    assert.equal(asComment(again).count, 1);
    assert.match(commentBody(), /^\| \*\*Home page\*\*<br>!\[run-1\/home\.png\]\(\S+\)<br>The hero renders\. \|$/m);
  } finally {
    restore();
  }
});

test('shots record refuses an unlabelled image, writes nothing, and records once every one has a line', () => {
  const { dir, git } = repoWithOrigin();
  git(['checkout', '-qb', 'feat/every-shot']);
  const shots = join(dir, '.my-command', 'shots');
  mkdirSync(shots, { recursive: true });
  writeFileSync(join(shots, 'home.png'), 'pixels');
  writeFileSync(join(shots, 'stray.png'), 'pixels');

  /** @type {unknown} */
  let refusal;
  try {
    shotsVerb(ctx(dir, ['record'], { tier: 'playwright', verdict: 'green', shot: 'home.png | Home | It renders.' }));
  } catch (error) {
    refusal = error;
  }
  const { message, detail } = /** @type {{message: string, detail: {undescribed: string[], shotsDir: string}}} */ (
    refusal
  );
  assert.match(message, /1 screenshot\(s\) in the run have no/);
  assert.equal(detail.undescribed.length, 1);
  assert.match(detail.undescribed[0], /\/run-1\/stray\.png$/);
  assert.equal(existsSync(join(detail.shotsDir, 'verdict.json')), false);

  // The same run stays open, so recording again lands beside the same images.
  const r = /** @type {{run: string, shots: number}} */ (
    shotsVerb(
      ctx(dir, ['record'], {
        tier: 'playwright',
        verdict: 'green',
        shot: ['home.png | Home | It renders.', 'stray.png | Empty state | Nothing is listed yet.'],
      }),
    )
  );
  assert.equal(r.run, 'run-1');
  assert.equal(r.shots, 2);
});

test('shots record --saw-file carries a verifier reply through unchanged', () => {
  const { dir, git } = repoWithOrigin();
  git(['checkout', '-qb', 'feat/saw-file']);
  const shots = join(dir, '.my-command', 'shots');
  mkdirSync(shots, { recursive: true });
  writeFileSync(join(shots, 'home.png'), 'pixels');
  writeFileSync(join(shots, 'list.png'), 'pixels');
  const reply = join(dir, 'reply.txt');
  writeFileSync(
    reply,
    [
      'saw: home.png | Home page | The hero renders | with the new copy.',
      '- saw: list.png | Order list | Three orders are listed.',
      'gap: Checkout was not reached.',
      'verdict: green',
      'exercised: /orders',
    ].join('\n'),
  );

  const r = /** @type {{described: number}} */ (
    shotsVerb(ctx(dir, ['record'], { tier: 'playwright', verdict: 'green', 'saw-file': reply }))
  );
  assert.equal(r.described, 2);
  const record = /** @type {{shots: {name: string, description: string}[], gaps: string[]}} */ (
    /** @type {{verdict: unknown}} */ (shotsVerb(ctx(dir, ['read'], {}))).verdict
  );
  assert.deepEqual(
    record.shots.find((note) => note.name === 'run-1/home.png')?.description,
    'The hero renders | with the new copy.',
  );
  assert.deepEqual(record.gaps, ['Checkout was not reached.']);

  writeFileSync(reply, 'saw: home.png | no sentence\n');
  assert.throws(
    () => shotsVerb(ctx(dir, ['record'], { tier: 'playwright', verdict: 'green', 'saw-file': reply })),
    /--saw-file has saw: lines short of/,
  );
});

test('shots describe labels an image a recorded run missed, and refuses a run with no record', () => {
  const { dir, git } = repoWithOrigin();
  git(['checkout', '-qb', 'feat/describe']);
  captured(dir, 'playwright', ['home.png', 'list.png'], { notes: false });

  const read = /** @type {{undescribed: string[]}} */ (shotsVerb(ctx(dir, ['read'], {})));
  assert.equal(read.undescribed.length, 2);

  const r = /** @type {{described: {run: string, described: string[]}[], undescribed: string[]}} */ (
    shotsVerb(
      ctx(dir, ['describe'], {
        shot: [`${read.undescribed[0]} | Home | The hero renders.`, 'run-1/list.png | List | Two rows.'],
      }),
    )
  );
  assert.deepEqual(
    r.described.map((entry) => [entry.run, entry.described]),
    [['run-1', ['home.png', 'list.png']]],
  );
  assert.deepEqual(r.undescribed, []);

  // A later line replaces the earlier one rather than adding a second.
  shotsVerb(ctx(dir, ['describe'], { shot: 'list.png | List | Three rows.' }));
  const after = /** @type {{runs: {shots: {description: string | null}[]}[]}} */ (shotsVerb(ctx(dir, ['read'], {})));
  assert.deepEqual(
    after.runs[0].shots.map((shot) => shot.description),
    ['The hero renders.', 'Three rows.'],
  );

  assert.throws(() => shotsVerb(ctx(dir, ['describe'], {})), /describe needs at least one --shot/);
  assert.throws(
    () => shotsVerb(ctx(dir, ['describe'], { run: 'run-9', shot: 'home.png | Home | It renders.' })),
    /run-9 has no record yet/,
  );
});

test('shots record keeps each --shot and --gap, and names what they miss', () => {
  const { dir, git } = repoWithOrigin();
  git(['checkout', '-qb', 'feat/notes']);
  const shots = join(dir, '.my-command', 'shots');
  mkdirSync(join(shots, 'round-2'), { recursive: true });
  writeFileSync(join(shots, 'home.png'), 'pixels');
  writeFileSync(join(shots, 'round-2', 'detail.png'), 'pixels');

  const r = /** @type {{described: number, unmatched: string[]}} */ (
    shotsVerb(
      ctx(dir, ['record'], {
        tier: 'playwright',
        verdict: 'green',
        shot: [
          'home.png | Home page | The hero renders with the old copy.',
          // A path is accepted and reduced to its basename; a sentence may carry the separator.
          '/abs/shots/detail.png | Order detail | Totals match | tax included.',
          'ghost.png | Nothing | Describes a file that was never saved.',
          // A later line for the same file supersedes the earlier one.
          'home.png | Home page | The hero renders with the new copy.',
        ],
        gap: ['Checkout was not reached.', '  '],
      }),
    )
  );
  assert.equal(r.described, 3);
  assert.deepEqual(r.unmatched, ['ghost.png']);

  const record = /** @type {{shots: {name: string, label: string, description: string}[], gaps: string[]}} */ (
    /** @type {{verdict: unknown}} */ (shotsVerb(ctx(dir, ['read'], {}))).verdict
  );
  assert.deepEqual(record.shots[0], {
    name: 'run-1/detail.png',
    label: 'Order detail',
    description: 'Totals match | tax included.',
  });
  assert.equal(record.shots.length, 3);
  assert.equal(record.shots[2].description, 'The hero renders with the new copy.');
  assert.deepEqual(record.gaps, ['Checkout was not reached.']);

  assert.throws(
    () => shotsVerb(ctx(dir, ['record'], { tier: 'playwright', verdict: 'green', shot: 'home.png | no sentence' })),
    /--shot must read "<file> \| <label> \| <description>"/,
  );
});

test('pr publishes only the latest run and links the comment an earlier run posted', () => {
  const { dir, git, calls, commentBody, setComments, restore } = repoWithFakeGh(openPr({ body: '' }));
  try {
    writeFileSync(join(dir, 'notes.md'), '# notes\n');
    git(['add', 'notes.md']);
    git(['commit', '-qm', 'docs: notes']);
    captured(dir, 'playwright', ['home.png', 'nav.png']);
    pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));
    const earlier = 'https://github.test/o/r/pull/9#issuecomment-1';
    const first = commentBody();
    setComments([{ id: 1, url: earlier, body: first }]);

    // A second verification loop lands in run-2.
    captured(dir, 'playwright', ['home.png'], { notes: ['home.png | Home | The hero renders.'] });
    const again = pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));
    assert.equal(asComment(again).comment, COMMENT_URL);
    assert.equal(asComment(again).earlier, earlier);
    assert.equal(asComment(again).count, 1);
    // The earlier comment stays: it is the only place run-1's images are published.
    assert.doesNotMatch(calls(), /--method DELETE/);

    const second = commentBody().slice(first.length);
    assert.match(second, new RegExp(`^Earlier captures: ${earlier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
    assert.match(second, /!\[run-2\/home\.png\]/);
    assert.doesNotMatch(second, /run-1\//);
    assert.match(second, /<!-- my-command-shots [0-9a-f]{64} runs=run-2 -->/);
    const lastPost =
      calls()
        .split('\n')
        .filter((line) => line.startsWith('pr comment 9 '))
        .pop() ?? '';
    assert.equal(lastPost.match(/--attach /g)?.length, 1);
  } finally {
    restore();
  }
});

test('pr merges every run into one comment when no earlier comment exists', () => {
  const { dir, git, calls, commentBody, restore } = repoWithFakeGh(openPr({ body: '' }));
  try {
    writeFileSync(join(dir, 'notes.md'), '# notes\n');
    git(['add', 'notes.md']);
    git(['commit', '-qm', 'docs: notes']);
    captured(dir, 'playwright', ['nav.png']);
    captured(dir, 'playwright', ['home.png']);

    const r = pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));
    assert.equal(asComment(r).count, 2);
    assert.equal(asComment(r).earlier, undefined);
    assert.equal(calls().match(/--attach /g)?.length, 2);
    const body = commentBody();
    assert.doesNotMatch(body, /Earlier captures/);
    assert.match(body, /<!-- my-command-shots [0-9a-f]{64} runs=run-1,run-2 -->/);
  } finally {
    restore();
  }
});

test('a shot cell escapes pipes and drops em dashes, and finds the note its own run wrote', () => {
  assert.equal(
    shotCell('a.png', 'a', { name: 'a.png', label: '— Edge —', description: 'Trailing —' }),
    '**Edge**<br>![a.png](a)<br>Trailing',
  );
  const notes = [{ name: 'run-1/home.png', label: 'Home — hero', description: 'Copy | reads fine\nacross two lines.' }];
  assert.equal(
    shotCell('run-1/round-2/home.png', '/tmp/home.png', noteFor(notes, 'run-1/round-2/home.png')),
    '**Home, hero**<br>![run-1/round-2/home.png](/tmp/home.png)<br>Copy \\| reads fine across two lines.',
  );
  // A second run's copy of the same view is not this note's to caption.
  assert.equal(noteFor(notes, 'run-2/home.png'), undefined);
  assert.equal(noteFor(notes, 'other.png'), undefined);
});

test('shots dir reports the run directory to capture into, and record counts what lands there', () => {
  const root = keep();
  const { dir, git } = repoWithOrigin();
  git(['checkout', '-qb', 'feat/ask-first']);

  const first = /** @type {{shotsDir: string, opened: boolean}} */ (shotsVerb(ctx(dir, ['dir'], {})));
  assert.equal(first.shotsDir, join(root, basename(dir), 'feat', 'ask-first', 'run-1'));
  assert.equal(first.opened, true);
  // Asking again returns the same open run rather than opening another.
  const again = /** @type {{shotsDir: string, opened: boolean}} */ (shotsVerb(ctx(dir, ['dir'], {})));
  assert.equal(again.shotsDir, first.shotsDir);
  assert.equal(again.opened, false);

  writeFileSync(join(first.shotsDir, 'page.png'), 'pixels');
  const r = /** @type {{shots: number, run: string}} */ (
    shotsVerb(ctx(dir, ['record'], { tier: 'playwright', verdict: 'green', shot: 'page.png | Page | It renders.' }))
  );
  assert.equal(r.shots, 1);
  assert.equal(r.run, 'run-1');
});

test('shots record --dir copies shots saved elsewhere into the run, and refuses an earlier run', () => {
  keep();
  const { dir, git } = repoWithOrigin();
  git(['checkout', '-qb', 'feat/own-dir']);
  const mine = mkdtempSync(join(tmpdir(), 'mct-own-shots-'));
  made.push(mine);
  mkdirSync(join(mine, 'narrow'));
  writeFileSync(join(mine, 'wide.png'), 'pixels');
  writeFileSync(join(mine, 'narrow', 'phone.png'), 'pixels');
  writeFileSync(join(mine, 'notes.txt'), 'not an image');

  // Without --dir the caller's images count as nothing, and the result says what to do.
  const missed = /** @type {{shots: number, hint?: string}} */ (
    shotsVerb(ctx(dir, ['record'], { tier: 'playwright', verdict: 'green', shot: 'wide.png | Wide | It renders.' }))
  );
  assert.equal(missed.shots, 0);
  assert.match(String(missed.hint), /--dir/);

  const r = /** @type {{shots: number, adopted: string[], shotsDir: string, run: string}} */ (
    shotsVerb(
      ctx(dir, ['record'], {
        tier: 'playwright',
        verdict: 'green',
        dir: mine,
        shot: ['wide.png | Wide | It renders.', 'phone.png | Phone | Nothing scrolls sideways.'],
      }),
    )
  );
  assert.equal(r.run, 'run-2');
  assert.equal(r.shots, 2);
  assert.deepEqual(r.adopted, ['narrow/phone.png', 'wide.png']);
  // A copy: the caller's directory is theirs and keeps its files.
  assert.equal(existsSync(join(mine, 'wide.png')), true);

  assert.throws(
    () => shotsVerb(ctx(dir, ['record'], { tier: 'playwright', verdict: 'green', dir: r.shotsDir })),
    /earlier run's directory/,
  );
  assert.throws(
    () => shotsVerb(ctx(dir, ['record'], { tier: 'playwright', verdict: 'green', dir: join(mine, 'absent') })),
    /--dir must name an existing directory/,
  );
});

test('shots record refuses a tier or verdict outside the vocabulary', () => {
  const { dir } = repoWithOrigin();
  assert.throws(() => shotsVerb(ctx(dir, ['record'], { tier: 'browser', verdict: 'green' })), /--tier must be one of/);
  assert.throws(
    () => shotsVerb(ctx(dir, ['record'], { tier: 'playwright', verdict: 'passed' })),
    /--verdict must be one of/,
  );
  assert.throws(() => shotsVerb(ctx(dir, ['record'], { verdict: 'green' })), /--tier is required/);
  assert.throws(() => shotsVerb(ctx(dir, ['nope'], {})), /unknown action/);
  assert.match(shotsUsage, /shots record --tier/);
});

test('shots read reports the record and the images beside it', () => {
  const { dir, git } = repoWithOrigin();
  git(['checkout', '-qb', 'feat/read']);
  captured(dir, 'playwright', ['home.png', 'settings.png']);

  const r = /** @type {{branch: string, verdict: {tier: string, rounds: number}, shots: string[]}} */ (
    shotsVerb(ctx(dir, ['read'], {}))
  );
  assert.equal(r.branch, 'feat/read');
  assert.equal(r.verdict.tier, 'playwright');
  assert.equal(r.verdict.rounds, 2);
  assert.deepEqual(r.shots, ['run-1/home.png', 'run-1/settings.png']);
});

test('shots read breaks the branch down by run and names the one to compare against', () => {
  const { dir, git } = repoWithOrigin();
  git(['checkout', '-qb', 'feat/baseline']);
  captured(dir, 'playwright', ['home.png'], { notes: ['home.png | Home | The banner is amber.'] });
  captured(dir, 'playwright', ['home.png'], { notes: ['home.png | Home | The banner is white.'] });

  const r =
    /** @type {{runs: {run: string, open: boolean, shots: {name: string, path: string, description: string|null}[]}[], baseline: {run: string, shots: {description: string|null}[]}|null}} */ (
      shotsVerb(ctx(dir, ['read'], {}))
    );
  assert.deepEqual(
    r.runs.map((entry) => entry.run),
    ['run-2', 'run-1'],
  );
  // Each round's `home.png` kept the sentence its own round wrote.
  assert.deepEqual(
    r.runs.map((entry) => entry.shots.map((shot) => shot.description)),
    [['The banner is white.'], ['The banner is amber.']],
  );
  assert.equal(
    r.runs.every((entry) => entry.open),
    false,
  );
  assert.equal(existsSync(String(r.runs[0].shots[0].path)), true);
  // Both rounds recorded, so neither is still open and the newest is the one to compare against.
  assert.equal(r.baseline?.run, 'run-2');
  assert.deepEqual(
    r.baseline?.shots.map((shot) => shot.description),
    ['The banner is white.'],
  );
});

test('pr reports no bodyWarnings for a short bulleted description', () => {
  const { dir, restore } = repoWithFakeGh(openPr({}));
  try {
    const r = pr(ctx(dir, [], { title: 'T', body: '## What changed\n\n- tightened the shape rule\n' }));
    assert.equal(r.bodyWarnings, undefined);
  } finally {
    restore();
  }
});

test('pr warns about a body with no bullets, and still publishes it', () => {
  const { dir, restore } = repoWithFakeGh(openPr({}));
  try {
    const r = pr(ctx(dir, [], { title: 'T', body: 'This PR does a thing, at length, in prose.' }));
    assert.equal(r.action, 'updated');
    assert.match((r.bodyWarnings ?? []).join('\n'), /no bullets/);
  } finally {
    restore();
  }
});

test('pr warns about a body past the word budget', () => {
  const { dir, restore } = repoWithFakeGh(openPr({}));
  try {
    const long = `- ${'word '.repeat(450)}`;
    const r = pr(ctx(dir, [], { title: 'T', body: long }));
    assert.match((r.bodyWarnings ?? []).join('\n'), /over the 400-word target/);
  } finally {
    restore();
  }
});

test('pr escalates the warning past the hard limit', () => {
  const { dir, restore } = repoWithFakeGh(openPr({}));
  try {
    const long = `- ${'word '.repeat(700)}`;
    const r = pr(ctx(dir, [], { title: 'T', body: long }));
    assert.match((r.bodyWarnings ?? []).join('\n'), /past the 600-word limit/);
  } finally {
    restore();
  }
});

test('bodyWarnings ignores bullets inside a fenced code block', () => {
  const pasted = ['Some prose about the change.', '', '```diff', '- const a = 1;', '+ const a = 2;', '```', ''].join(
    '\n',
  );
  assert.match(bodyWarnings(pasted).join('\n'), /no bullets/);
  assert.deepEqual(bodyWarnings('## H\n\n- a real bullet\n'), []);
});

test('pr reports bodyWarnings on the created path too', () => {
  // Anything but OPEN reads as no existing PR, which is the create branch of the verb.
  const { dir, restore } = repoWithFakeGh(openPr({ state: 'CLOSED' }));
  try {
    const r = pr(ctx(dir, [], { title: 'T', body: 'Prose with no bullet anywhere in it.' }));
    assert.equal(r.action, 'created');
    assert.match((r.bodyWarnings ?? []).join('\n'), /no bullets/);
  } finally {
    restore();
  }
});

test('pr --dry-run on a branch never pushed previews a create and calls neither push nor gh', () => {
  const { dir, git, restore } = repoWithFakeGh(openPr({}));
  try {
    const r = pr(ctx(dir, [], { title: 'T', body: '- one change\n', 'dry-run': true }));
    assert.equal(r.dryRun, true);
    assert.equal(r.action, 'create');
    assert.equal(r.body, '- one change\n');
    assert.equal(existsSync(join(dir, 'gh.log')), false);
    assert.equal(git(['ls-remote', '--heads', 'origin', 'feat/x']).trim(), '');
    const saved = JSON.parse(readFileSync(String(r.preview), 'utf8'));
    assert.equal(saved.title, 'T');
  } finally {
    restore();
  }
});

test('pr --dry-run on a pushed branch previews the update it would write, assets kept', () => {
  const { dir, git, calls, restore } = repoWithFakeGh(
    openPr({ body: 'old\n\n![shot](https://github.com/user-attachments/assets/abc)\n' }),
  );
  try {
    git(['push', '-q', '-u', 'origin', 'HEAD']);
    const r = pr(ctx(dir, [], { title: 'T', body: '- new\n', 'dry-run': true }));
    assert.equal(r.action, 'update');
    assert.match(String(r.body), /user-attachments\/assets\/abc/);
    assert.doesNotMatch(calls(), /pr (edit|create|comment)/);
  } finally {
    restore();
  }
});

test('pr previews an ab/ branch even without --dry-run', () => {
  const { dir, git, restore } = repoWithFakeGh(openPr({}));
  try {
    git(['checkout', '-qb', 'ab/trial-a']);
    const r = pr(ctx(dir, [], { title: 'T', body: '- x\n' }));
    assert.equal(r.dryRun, true);
    assert.equal(git(['ls-remote', '--heads', 'origin', 'ab/trial-a']).trim(), '');
  } finally {
    restore();
  }
});

test('pr publishes an ab/ branch in a repo under the sandbox root', () => {
  const { dir, git, calls, restore } = repoWithFakeGh(openPr({ state: 'CLOSED' }), {
    createUrl: 'https://github.test/o/r/pull/3',
  });
  const saved = process.env.MY_COMMAND_SANDBOX_ROOT;
  // The repo's own parent stands in for ~/.my-command/ab/sandboxes.
  process.env.MY_COMMAND_SANDBOX_ROOT = join(dir, '..');
  try {
    git(['checkout', '-qb', 'ab/trial-a']);
    const r = pr(ctx(dir, [], { title: 'T', body: '- x\n' }));
    assert.equal(r.dryRun, undefined);
    assert.equal(r.action, 'created');
    assert.notEqual(git(['ls-remote', '--heads', 'origin', 'ab/trial-a']).trim(), '');
    assert.match(calls(), /pr create/);
  } finally {
    if (saved === undefined) delete process.env.MY_COMMAND_SANDBOX_ROOT;
    else process.env.MY_COMMAND_SANDBOX_ROOT = saved;
    restore();
  }
});

test('abGuard holds outside the sandbox root, and --dry-run still previews inside it', () => {
  const { dir, git, restore } = repoWithFakeGh(openPr({}));
  const saved = process.env.MY_COMMAND_SANDBOX_ROOT;
  try {
    git(['checkout', '-qb', 'ab/trial-b']);
    process.env.MY_COMMAND_SANDBOX_ROOT = mkdtempSync(join(tmpdir(), 'mct-sandbox-root-'));
    made.push(process.env.MY_COMMAND_SANDBOX_ROOT);
    assert.equal(abGuard(dir, 'ab/trial-b'), true);
    assert.equal(abGuard(dir, 'feat/x'), false);
    process.env.MY_COMMAND_SANDBOX_ROOT = join(dir, '..');
    assert.equal(abGuard(dir, 'ab/trial-b'), false);
    const r = pr(ctx(dir, [], { title: 'T', body: '- x\n', 'dry-run': true }));
    assert.equal(r.dryRun, true);
    assert.equal(git(['ls-remote', '--heads', 'origin', 'ab/trial-b']).trim(), '');
  } finally {
    if (saved === undefined) delete process.env.MY_COMMAND_SANDBOX_ROOT;
    else process.env.MY_COMMAND_SANDBOX_ROOT = saved;
    restore();
  }
});

test('ab-diff joins ranges without a/ b/ prefixes and redacts the names it is given', () => {
  const { dir, git } = repo();
  const base = git(['rev-parse', 'HEAD']).trim();
  git(['checkout', '-qb', 'ab/trial-a']);
  writeFileSync(join(dir, 'note.md'), 'made in my-command-ab-a by ab/trial-a\n');
  git(['add', 'note.md']);
  git(['commit', '-qm', 'note']);
  const r = /** @type {any} */ (
    abDiff(ctx(dir, [], { range: [`${base}...HEAD`, `${base}...HEAD`], redact: ['my-command-ab-a', 'ab/trial-a'] }))
  );
  assert.match(r.diff, /^# part 1 of 2/m);
  assert.match(r.diff, /^\+\+\+ note\.md$/m);
  assert.doesNotMatch(r.diff, /^\+\+\+ b\//m);
  assert.doesNotMatch(r.diff, /my-command-ab-a|ab\/trial-a/);
  assert.equal(r.redactions, 4);
  assert.equal(r.files.length, 2);
  assert.throws(() => abDiff(ctx(dir, [], { range: 'HEAD..main' })), /<from>\.\.\.<to>/);
});

test('ab-diff --out writes the diff and reports its path', () => {
  const { dir, git } = repo();
  const base = git(['rev-parse', 'HEAD']).trim();
  writeFileSync(join(dir, 'x.md'), 'x\n');
  git(['add', 'x.md']);
  git(['commit', '-qm', 'x']);
  const out = join(dir, '..', `${basename(dir)}-output-1.diff`);
  made.push(out);
  const r = /** @type {any} */ (abDiff(ctx(dir, [], { range: `${base}...HEAD`, out })));
  assert.equal(r.path, out);
  assert.equal(r.diff, undefined);
  assert.match(readFileSync(out, 'utf8'), /\+\+\+ x\.md/);
});

test('worktree begin --existing refuses a branch that does not exist', () => {
  const { dir } = repo();
  assert.throws(() => worktree(ctx(dir, ['begin'], { branch: 'feat/nope', existing: true })), /does not exist/);
});

test('worktree begin points at --existing when the branch is already there', () => {
  const { dir, git } = repo();
  git(['branch', 'feat/existing']);
  assert.throws(() => worktree(ctx(dir, ['begin'], { branch: 'feat/existing' })), /pass --existing/);
});

test('worktree begin rejects --base together with --existing', () => {
  const { dir, git } = repo();
  git(['branch', 'feat/existing']);
  assert.throws(
    () => worktree(ctx(dir, ['begin'], { branch: 'feat/existing', existing: true, base: 'main' })),
    /--base cannot apply/,
  );
});

test('commit retries an unapproved signing prompt exactly once', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/signed']);
  writeFileSync(join(dir, 'a.ts'), 'export const a = 11;\n');

  // A signer that always fails the way an unapproved 1Password prompt does, counting its
  // invocations so the retry is proven bounded rather than merely present.
  const attempts = join(dir, 'sign-attempts');
  const signer = join(dir, 'fake-gpg');
  writeFileSync(
    signer,
    `#!/bin/sh\necho x >> ${JSON.stringify(attempts)}\necho "1Password: failed to fill whole buffer" >&2\nexit 1\n`,
  );
  chmodSync(signer, 0o755);
  git(['config', 'commit.gpgsign', 'true']);
  // The format is pinned because the developer's global config may select ssh signing,
  // which would route around `gpg.program` and never reach the stub.
  git(['config', 'gpg.format', 'openpgp']);
  git(['config', 'gpg.program', signer]);
  git(['config', 'user.signingkey', 'ABCD1234']);

  assert.throws(() => commit(ctx(dir, ['a.ts'], { message: 'feat: signed' })), /twice on an unapproved signing prompt/);
  // Two attempts, never three: a third would only stack another prompt.
  assert.equal(readFileSync(attempts, 'utf8').split('\n').filter(Boolean).length, 2);
  // The failed attempts wrote nothing, so the tree is exactly as it was.
  assert.equal(
    execFileSync('git', ['log', '--oneline'], { cwd: dir, encoding: 'utf8' }).split('\n').filter(Boolean).length,
    1,
  );
});

test('commit does not retry an ordinary failure', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/x']);
  writeFileSync(join(dir, 'a.ts'), 'export const a = 12;\n');
  const r = commit(ctx(dir, ['a.ts'], { message: 'feat: fine' }));
  assert.equal(r.committed, true);
  assert.equal(r.signingRetried, false);
});

test('scope reports a branch’s own commits and files without checking anything out', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/scoped']);
  writeFileSync(join(dir, 'b.ts'), 'export const b = 1;\n');
  git(['add', 'b.ts']);
  git(['commit', '-qm', 'feat: add b']);
  writeFileSync(join(dir, 'c.ts'), 'export const c = 1;\n');

  const s = scope(ctx(dir, [], { base: 'main' }));
  assert.equal(s.branch, 'feat/scoped');
  assert.equal(s.isCurrentBranch, true);
  assert.deepEqual(
    s.commits.map((c) => c.subject),
    ['feat: add b'],
  );
  assert.deepEqual(
    s.files.map((f) => f.path),
    ['b.ts'],
  );
  // One ref to hand a single `git diff`, rather than a merge-base captured into a
  // command substitution.
  assert.match(s.diffRef, /^[0-9a-f]{40}\.\.\.feat\/scoped$/);
  // The current branch also has a working tree, and it is reported apart from the commits.
  assert.equal(s.workingTree, true);
  const stillOnMain = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  assert.equal(stillOnMain, 'feat/scoped');
});

test('scope --diff returns the whole branch diff, hunk-annotated, in that one call', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/diffed']);
  writeFileSync(join(dir, 'b.ts'), 'export const b = 1;\n// a comment\nexport const c = 2;\n');
  git(['add', 'b.ts']);
  git(['commit', '-qm', 'feat: add b']);
  writeFileSync(join(dir, 'b.ts'), 'export const b = 1;\n// a comment\nexport const c = 3;\n');

  const s = scope(ctx(dir, [], { base: 'main', diff: true }));
  assert.ok(s.diff, '--diff should return diff content');

  // The committed half: the branch's own work, with content rather than a file list.
  const committed = s.diff.committed.find((/** @type {{path: string}} */ f) => f.path === 'b.ts');
  assert.ok(committed, 'b.ts should be in the committed diff');
  assert.equal(committed.hunks.length, 1);
  assert.match(committed.hunks[0].header, /^@@ /);
  assert.equal(committed.hunks[0].newStart, 1);
  // Every line carries its own line number, so an edit needs no counting pass over the file.
  assert.deepEqual(committed.hunks[0].lines, [
    '+1\texport const b = 1;',
    '+2\t// a comment',
    '+3\texport const c = 2;',
  ]);

  // The uncommitted half is reported apart from it, and only for the current branch.
  const pending = s.diff.workingTree.find((/** @type {{path: string}} */ f) => f.path === 'b.ts');
  assert.ok(pending, 'the uncommitted edit should be in the working-tree diff');
  assert.ok(pending.hunks[0].lines.includes('-3\texport const c = 2;'));
  assert.ok(pending.hunks[0].lines.includes('+3\texport const c = 3;'));
  assert.ok(pending.hunks[0].lines.includes(' 1\texport const b = 1;'), 'context lines are numbered too');

  assert.equal(s.diff.truncated, false);
  assert.deepEqual(s.diff.omitted, []);
  assert.equal(s.diff.limit, 200_000);

  // Still read-only: no checkout, no switch.
  const still = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  assert.equal(still, 'feat/diffed');
});

test('scope --diff is bounded, and says which files it dropped', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/big']);
  for (const name of ['one.ts', 'two.ts', 'three.ts']) {
    writeFileSync(join(dir, name), `export const x = '${'y'.repeat(200)}';\n`);
    git(['add', name]);
  }
  git(['commit', '-qm', 'feat: three files']);

  const s = scope(ctx(dir, [], { base: 'main', diff: true, 'diff-limit': '150' }));
  assert.ok(s.diff, '--diff should return diff content');

  assert.equal(s.diff.truncated, true);
  assert.ok(s.diff.omitted.length > 0, 'the dropped files are named');
  // Dropped whole, never mid-hunk: a half-written hunk reads as a complete one.
  assert.equal(s.diff.committed.length + s.diff.omitted.length, 3);
  assert.ok(s.diff.committed.every((/** @type {{hunks: {lines: string[]}[]}} */ f) => f.hunks[0].lines.length > 0));
});

test('scope without --diff carries no diff content at all', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/quiet']);
  writeFileSync(join(dir, 'b.ts'), 'export const b = 1;\n');
  git(['add', 'b.ts']);
  git(['commit', '-qm', 'feat: add b']);

  assert.equal(scope(ctx(dir, [], { base: 'main' })).diff, undefined);
});

test('scope refuses a branch that is not there', () => {
  const { dir } = repo();
  assert.throws(() => scope(ctx(dir, [], { branch: 'feat/nope' })), /no such branch/);
});

test('pr resolves a wrong-identity rejection itself instead of returning it', () => {
  const { dir, git } = repo();
  const remote = mkdtempSync(join(tmpdir(), 'mct-origin-'));
  made.push(remote);
  execFileSync('git', ['init', '-q', '--bare', remote]);
  git(['remote', 'add', 'origin', remote]);
  git(['push', '-q', '-u', 'origin', 'main']);
  git(['checkout', '-qb', 'feat/identity']);

  // GraphQL refuses the active account, no owner login exists on the device, and REST
  // accepts the same credential — the recorded shape of this failure.
  const bin = join(dir, '.fakebin');
  mkdirSync(bin);
  const log = join(dir, 'gh.log');
  writeFileSync(
    join(bin, 'gh'),
    [
      '#!/bin/sh',
      `echo "$@" >> ${JSON.stringify(log)}`,
      'case "$1 $2" in',
      '  "pr view") exit 1 ;;',
      '  "auth token") exit 1 ;;',
      '  "pr create")',
      '    echo "pull request create failed: GraphQL: must be a collaborator" >&2; exit 1 ;;',
      '  "api --method")',
      '    echo \'{"number": 42, "html_url": "https://example.test/pr/42"}\'; exit 0 ;;',
      'esac',
      'exit 0',
    ].join('\n'),
  );
  chmodSync(join(bin, 'gh'), 0o755);

  const previous = process.env.PATH;
  process.env.PATH = `${bin}:${previous}`;
  try {
    const r = pr(ctx(dir, [], { title: 'T', body: '- body' }));
    assert.equal(r.action, 'created');
    // Resolved, and it says how — the condition never reaches the caller as an error.
    assert.equal(r.identity, 'REST');
    const calls = readFileSync(log, 'utf8');
    assert.match(calls, /pr create/);
    assert.match(calls, /api --method POST/);
  } finally {
    process.env.PATH = previous;
  }
});

// --- concepts ---------------------------------------------------------------

/** The four variables the verb resolves the store from, cleared and restored per test. */
const STORE_ENV = ['IDEAS_URL', 'IDEAS_TOKEN', 'CONCEPTS_URL', 'CONCEPTS_TOKEN'];

/**
 * One `concepts` call against a stubbed store. `routes` maps a substring of the request URL
 * to the answer for it; an unmatched probe 404s the way an empty corpus does. A `POST` is
 * answered `201` and its parsed body is collected in `posted`, so a write can be asserted on
 * field by field.
 * @param {string[]} positionals
 * @param {{env?: Record<string, string>, routes?: Record<string, {status?: number, body?: unknown}>, flags?: Record<string, string | true | string[]>}} [opts]
 */
async function conceptsRun(positionals, opts = {}) {
  const env = opts.env ?? { CONCEPTS_URL: 'https://store.test', CONCEPTS_TOKEN: 'secret' };
  const routes = opts.routes ?? {};
  /** @type {Record<string, string | undefined>} */
  const before = {};
  for (const key of STORE_ENV) {
    before[key] = process.env[key];
    delete process.env[key];
  }
  Object.assign(process.env, env);

  /** @type {any[]} */
  const posted = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = /** @type {typeof fetch} */ (
    /** @type {unknown} */ (
      async (/** @type {unknown} */ url, /** @type {any} */ init) => {
        if (init?.method === 'POST') {
          posted.push(JSON.parse(String(init.body)));
          return new Response(JSON.stringify({ ok: true }), { status: 201 });
        }
        const key = Object.keys(routes).find((k) => String(url).includes(k));
        const answer = key === undefined ? { status: 404, body: {} } : routes[key];
        return new Response(JSON.stringify(answer.body ?? {}), {
          status: answer.status ?? 200,
          headers: { 'content-type': 'application/json' },
        });
      }
    )
  );

  try {
    const result = await concepts(ctx(process.cwd(), positionals, opts.flags ?? {}));
    return { result: /** @type {any} */ (result), line: conceptsLine(result), posted };
  } finally {
    globalThis.fetch = realFetch;
    for (const key of STORE_ENV) {
      if (before[key] === undefined) delete process.env[key];
      else process.env[key] = before[key];
    }
  }
}

test('concepts lookup answers a term hit with the stored sentence unmodified', async () => {
  const { result, line } = await conceptsRun(['lookup', 'scrim'], {
    routes: {
      '/api/concepts/concept': {
        body: {
          concept: { term: 'scrim', field: 'UI motion', sentence: 'The dimmed layer behind a modal.' },
          versions: [1, 2],
        },
      },
    },
  });
  assert.equal(result.outcome, 'term hit');
  assert.equal(
    line,
    'term hit: scrim [UI motion] (2 versions, newest shown)\nsentence: The dimmed layer behind a modal.',
  );
});

test('concepts lookup promotes an exact search match, trimmed and case-insensitively', async () => {
  // The dedicated term endpoint misses on case; a search row whose term *is* the query is
  // still a hit rather than a neighbour.
  const { result, line } = await conceptsRun(['lookup', '  Scrim '], {
    routes: {
      '/api/concepts/search': {
        body: { results: [{ term: 'scrim', field: 'UI motion', sentence: 'The dimmed layer behind a modal.' }] },
      },
    },
  });
  assert.equal(result.outcome, 'term hit');
  assert.match(line, /^term hit: scrim \[UI motion\]\nsentence: The dimmed layer behind a modal\.$/);
});

test('concepts lookup reports neighbours as a field hit, never as a term hit', async () => {
  const { result, line } = await conceptsRun(['lookup', 'scrim'], {
    routes: {
      '/api/concepts/search': {
        body: { results: [{ term: 'backdrop', field: 'UI motion', sentence: 'The layer a scrim dims.' }] },
      },
    },
  });
  assert.equal(result.outcome, 'field hit');
  assert.equal(result.concept, null);
  assert.match(line, /^field hit: /);
  assert.match(line, /^- backdrop \[UI motion\] The layer a scrim dims\.$/m);
});

test('concepts lookup misses on an empty corpus and names the term', async () => {
  const { result, line } = await conceptsRun(['lookup', 'orchestrator agent']);
  assert.equal(result.outcome, 'miss');
  assert.match(line, /^miss: .*"orchestrator agent"/);
});

test('concepts lookup misses with the cause when CONCEPTS_URL is unset', async () => {
  const { result, line } = await conceptsRun(['lookup', 'scrim'], { env: {} });
  assert.equal(result.outcome, 'miss');
  assert.equal(line, 'miss: CONCEPTS_URL is not set, so the corpus was not read');
});

test('concepts lookup misses with the cause when CONCEPTS_TOKEN is unset', async () => {
  const { result, line } = await conceptsRun(['lookup', 'scrim'], { env: { CONCEPTS_URL: 'https://store.test' } });
  assert.equal(result.outcome, 'miss');
  assert.equal(line, 'miss: CONCEPTS_TOKEN is not set, so the corpus was not read');
});

test('concepts lookup promotes an exact match found only in the field listing', async () => {
  const { result, line } = await conceptsRun(['lookup', 'scrim'], {
    flags: { field: 'UI motion' },
    routes: {
      '/api/concepts?field=': {
        body: {
          concepts: [
            { term: 'backdrop', field: 'UI motion', sentence: 'The layer a scrim dims.' },
            { term: 'Scrim', field: 'UI motion', sentence: 'The dimmed layer behind a modal.' },
          ],
        },
      },
    },
  });
  assert.equal(result.outcome, 'term hit');
  assert.match(line, /^term hit: Scrim \[UI motion\]\nsentence: The dimmed layer behind a modal\.$/);
});

test('concepts save reads the record from --record-file and keeps it off the command line', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'concepts-record-'));
  const recordFile = join(dir, 'concept.json');
  writeFileSync(
    recordFile,
    JSON.stringify({
      term: 'scrim',
      field: 'UI motion',
      sentence: 'A sentence with "quotes", a \\backslash, and\na newline.',
      skills: ['teach'],
    }),
  );

  /** @type {any[]} */
  const seen = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      seen.push(JSON.parse(raw));
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());

  const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
  try {
    const child = spawn(process.execPath, [cli, 'concepts', 'save', '--record-file', recordFile], {
      env: {
        ...process.env,
        IDEAS_URL: '',
        IDEAS_TOKEN: '',
        CONCEPTS_URL: `http://127.0.0.1:${port}`,
        CONCEPTS_TOKEN: 'secret',
      },
    });
    child.stdin.end();
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    const code = await new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    });
    assert.equal(code, 0);
    assert.match(out, /^saved: 201 \(new\)$/m);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }

  assert.equal(seen.length, 1);
  assert.equal(seen[0].sentence, 'A sentence with "quotes", a \\backslash, and\na newline.');
});

test('concepts count carries the stored optionals forward onto the new version', async () => {
  const stored = {
    term: 'scrim',
    field: 'UI motion',
    sentence: 'The dimmed layer behind a modal.',
    skills: ['teach'],
    notes: 'Named for the theatre gauze.',
    tips: ['Dim, never blur.'],
    sources: ['https://example.test/scrim'],
    surfacedSkills: ['apple-design'],
    savedAt: '2026-01-01T00:00:00.000Z',
  };
  const { result, line, posted } = await conceptsRun(['count', 'scrim', 'learn'], {
    routes: { '/api/concepts/concept': { body: { concept: stored } } },
  });
  assert.equal(result.outcome, 'counted');
  assert.match(line, /^counted: 201 — learn on scrim$/);

  assert.equal(posted.length, 1);
  const rec = posted[0];
  assert.deepEqual(rec.skills, ['teach', 'learn']);
  assert.equal(rec.notes, stored.notes);
  assert.deepEqual(rec.tips, stored.tips);
  assert.deepEqual(rec.sources, stored.sources);
  assert.deepEqual(rec.surfacedSkills, stored.surfacedSkills);
  assert.equal(rec.sentence, stored.sentence);
  assert.equal(rec.field, stored.field);
  // A new version, not the stored one replayed.
  assert.notEqual(rec.savedAt, stored.savedAt);
});

test('concepts count omits an optional the stored record never had', async () => {
  const { posted } = await conceptsRun(['count', 'scrim', 'learn'], {
    routes: {
      '/api/concepts/concept': {
        body: {
          concept: { term: 'scrim', field: 'UI motion', sentence: 'The dimmed layer.', skills: [], notes: '  ' },
        },
      },
    },
  });
  assert.equal('notes' in posted[0], false);
  assert.equal('tips' in posted[0], false);
  assert.equal('sources' in posted[0], false);
  assert.equal('surfacedSkills' in posted[0], false);
});

test('concepts count refuses to record find-skills as an applied skill', async () => {
  const { result, line } = await conceptsRun(['count', 'scrim', 'find-skills']);
  assert.equal(result.outcome, 'not counted');
  assert.match(line, /^not counted: find-skills is never recorded/);
});

test('concepts save reads the record on stdin and omits the optionals left empty', async () => {
  /** @type {{path: string, auth: string | undefined, body: any}[]} */
  const seen = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      seen.push({ path: req.url ?? '', auth: req.headers.authorization, body: JSON.parse(raw) });
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());

  // Through the CLI, not the module: the proof that the record travels on stdin and the
  // token on the environment, so neither ever reaches a command line.
  const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
  const args = [cli, 'concepts', 'save'];
  try {
    // Spawned, never `execFileSync`: the server answering this child runs on this same
    // event loop, so a synchronous wait here deadlocks the pair.
    const child = spawn(process.execPath, args, {
      env: {
        ...process.env,
        IDEAS_URL: '',
        IDEAS_TOKEN: '',
        CONCEPTS_URL: `http://127.0.0.1:${port}`,
        CONCEPTS_TOKEN: 'secret',
      },
    });
    child.stdin.end(
      JSON.stringify({
        term: 'scrim',
        field: 'UI motion',
        sentence: 'The dimmed layer behind a modal.',
        notes: '',
        tips: [],
        skills: ['teach', 'find-skills'],
      }),
    );
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    const code = await new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    });
    assert.equal(code, 0);
    assert.match(out, /^saved: 201 \(new\)$/m);
  } finally {
    server.close();
  }

  assert.equal(seen.length, 1);
  const call = seen[0];
  assert.equal(call.path, '/api/concepts');
  assert.equal(call.auth, 'Bearer secret');
  assert.equal(call.body.term, 'scrim');
  assert.equal(call.body.sentence, 'The dimmed layer behind a modal.');
  // find-skills is the finder, never an applied skill.
  assert.deepEqual(call.body.skills, ['teach']);
  // Empty optionals are omitted outright rather than stored as blanks.
  assert.equal('notes' in call.body, false);
  assert.equal('tips' in call.body, false);
  assert.equal('sources' in call.body, false);
  // The secret is on the environment and the header; it is not an argument.
  assert.equal(
    args.some((a) => a.includes('secret')),
    false,
  );
});

// ── cleanup: the two post-merge states, answered from the PR rather than from git ─────

/**
 * Put a fake `gh` first on PATH for the duration of `fn`, so the merged-PR lookup can be
 * driven without a network or an account. `answer` is what `gh pr list --json …` prints.
 * @param {string} answer @param {() => void} fn
 */
function withGh(answer, fn) {
  const bin = mkdtempSync(join(tmpdir(), 'mct-gh-'));
  made.push(bin);
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\ncat <<'JSON'\n${answer}\nJSON\n`);
  chmodSync(join(bin, 'gh'), 0o755);
  const saved = process.env.PATH;
  process.env.PATH = `${bin}:${saved}`;
  try {
    fn();
  } finally {
    process.env.PATH = saved;
  }
}

/** @param {unknown} r @returns {{pass: boolean, cleaned: {local: {deleted: boolean, reason: string, pr: number, detail: string}, remote: {deleted: boolean, reason: string, detail: string}}[]}} */
const cleaned = (r) => /** @type {never} */ (r);

test('cleanup deletes a branch git can see is merged', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/done']);
  writeFileSync(join(dir, 'b.ts'), 'export const b = 1;\n');
  git(['add', 'b.ts']);
  git(['commit', '-qm', 'b']);
  git(['checkout', '-q', 'main']);
  git(['merge', '-q', '--no-edit', 'feat/done']);

  const r = cleaned(cleanup(ctx(dir, [], { branch: 'feat/done', 'keep-remote': true })));
  assert.equal(r.cleaned[0].local.reason, 'merged');
  assert.equal(r.cleaned[0].local.deleted, true);
  assert.equal(r.pass, true);
});

test('cleanup forces a squash-merged branch on the PR, not on the refusal', () => {
  // The exact recorded failure: the work landed as one squash commit, so `git branch -d`
  // reports the branch unmerged and a hand-run `-D` is the only way past. The verb reaches
  // for `-D` because the PR says MERGED, and reports why.
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/squashed']);
  writeFileSync(join(dir, 'c.ts'), 'export const c = 1;\n');
  git(['add', 'c.ts']);
  git(['commit', '-qm', 'c']);
  git(['checkout', '-q', 'main']);
  git(['merge', '-q', '--squash', 'feat/squashed']);
  git(['commit', '-qm', 'squashed c']);

  withGh('[{"number":42,"state":"MERGED","mergedAt":"2026-08-01T00:00:00Z","mergeCommit":{"oid":"deadbeef"}}]', () => {
    const r = cleaned(cleanup(ctx(dir, [], { branch: 'feat/squashed', 'keep-remote': true })));
    assert.equal(r.cleaned[0].local.deleted, true);
    assert.equal(r.cleaned[0].local.reason, 'squash-merged');
    assert.equal(r.cleaned[0].local.pr, 42);
    assert.equal(r.pass, true);
  });
});

test('cleanup deletes an empty branch cut from a remote default the local one is behind', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'chore/empty']);
  writeFileSync(join(dir, 'e.ts'), 'export const e = 1;\n');
  git(['add', 'e.ts']);
  git(['commit', '-qm', 'e']);
  git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  git(['checkout', '-q', 'main']);

  withGh('[]', () => {
    const r = cleaned(cleanup(ctx(dir, [], { branch: 'chore/empty', 'keep-remote': true })));
    assert.equal(r.cleaned[0].local.deleted, true);
    assert.equal(r.cleaned[0].local.reason, 'merged');
    assert.equal(r.pass, true);
  });
});

test('cleanup deletes an empty branch cut from another base only when --base names it', () => {
  const { dir, git } = repo();
  git(['checkout', '-qb', 'chore/empty']);
  writeFileSync(join(dir, 'r.ts'), 'export const r = 1;\n');
  git(['add', 'r.ts']);
  git(['commit', '-qm', 'r']);
  git(['update-ref', 'refs/remotes/origin/release/2.0', 'HEAD']);
  git(['checkout', '-q', 'main']);
  git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);

  withGh('[]', () => {
    const refused = cleaned(cleanup(ctx(dir, [], { branch: 'chore/empty', 'keep-remote': true })));
    assert.equal(refused.cleaned[0].local.reason, 'not-merged');
    const r = cleaned(
      cleanup(ctx(dir, [], { branch: 'chore/empty', base: 'origin/release/2.0', 'keep-remote': true })),
    );
    assert.equal(r.cleaned[0].local.reason, 'merged');
    assert.equal(r.pass, true);
  });
});

test('cleanup refuses a branch whose work landed nowhere', () => {
  // Without a merged PR the refusal is the right answer: those commits exist only here.
  const { dir, git } = repo();
  git(['checkout', '-qb', 'feat/orphan']);
  writeFileSync(join(dir, 'd.ts'), 'export const d = 1;\n');
  git(['add', 'd.ts']);
  git(['commit', '-qm', 'd']);
  git(['checkout', '-q', 'main']);

  withGh('[]', () => {
    const r = cleaned(cleanup(ctx(dir, [], { branch: 'feat/orphan', 'keep-remote': true })));
    assert.equal(r.cleaned[0].local.deleted, false);
    assert.equal(r.cleaned[0].local.reason, 'not-merged');
    assert.equal(r.pass, false);
  });
  // And it really did not delete it.
  assert.match(
    execFileSync('git', ['branch', '--list', 'feat/orphan'], { cwd: dir, encoding: 'utf8' }),
    /feat\/orphan/,
  );
});

test('cleanup reports an already-auto-deleted remote ref as an outcome, not a failure', () => {
  const { dir, git } = repo();
  const remote = mkdtempSync(join(tmpdir(), 'mct-remote-'));
  made.push(remote);
  execFileSync('git', ['init', '-q', '--bare', remote]);
  git(['remote', 'add', 'origin', remote]);
  git(['push', '-q', 'origin', 'main']);
  git(['checkout', '-qb', 'feat/gone']);
  git(['checkout', '-q', 'main']);
  git(['merge', '-q', '--no-edit', 'feat/gone']);

  const r = cleaned(cleanup(ctx(dir, [], { branch: 'feat/gone' })));
  assert.equal(r.cleaned[0].remote.reason, 'already-absent');
  assert.equal(r.cleaned[0].remote.deleted, false);
  assert.equal(r.pass, true);
});

test('cleanup refuses a branch a worktree still holds, naming the path', () => {
  const { dir } = repo();
  const r = cleaned(cleanup(ctx(dir, [], { branch: 'main', 'keep-remote': true })));
  assert.equal(r.cleaned[0].local.reason, 'checked-out');
  // macOS resolves the tmpdir through a /private prefix, so compare the tail, not the string.
  assert.equal(r.cleaned[0].local.detail.endsWith(dir.replace(/^\/private/, '')), true);
});

// ── verify --background: the wait the watched-condition gates were refusing without ───

/** @param {unknown} r @returns {{background: boolean, verdict: string, result: string, wait: {tool: string, next: string, input: {run_in_background: boolean, command: string}}}} */
const backgrounded = (r) => /** @type {never} */ (r);

test('verify --background hands back one ready-to-send wait and a verdict', async () => {
  const { dir } = repo();
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'bg', scripts: { test: 'node -e "process.exit(0)"' } }, null, 2),
  );
  const started = backgrounded(verify(ctx(dir, [], { background: true, only: 'test' })));

  assert.equal(started.background, true);
  assert.equal(started.wait.tool, 'Bash');
  // The whole point: one call, backgrounded, that ends by itself. A foreground wait is
  // refused by the harness and a poll is refused by the gate.
  assert.equal(started.wait.input.run_in_background, true);
  assert.match(started.wait.input.command, /until \[ -s /);
  assert.match(started.wait.next, /Read\(\{file_path/);

  // The detached run writes its JSON result before the verdict, so a waiter that sees the
  // verdict can read a complete result rather than a half-written one.
  const deadline = Date.now() + 60_000;
  while (!existsSync(started.verdict) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(existsSync(started.verdict), true);
  assert.match(readFileSync(started.verdict, 'utf8'), /^PASS /);
  assert.equal(JSON.parse(readFileSync(started.result, 'utf8')).pass, true);
});

// ── verify --wait: the call that *is* the wait ────────────────────────────────────────
//
// `--background` alone hands back a *notified* wait — three calls and a watch to arm — and a
// run with nothing else to do read the report instead: twenty times in one recorded session,
// fifteen in another, two sessions ending inside the loop. One blocking call ends that.

/** @param {unknown} r @returns {any} */
const anyResult = (r) => /** @type {never} */ (r);

test('verify --background offers the blocking wait as a ready-to-send call', () => {
  const { dir } = repo();
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'bg2', scripts: { test: 'node -e "process.exit(0)"' } }, null, 2),
  );
  const started = anyResult(verify(ctx(dir, [], { background: true, only: 'test' })));

  assert.match(started.wait.blocking, /my-command-tools verify --wait /);
  assert.equal(started.wait.blockingCall.tool, 'Bash');
  // Foreground, and with a timeout inside the Bash tool's ceiling: the whole answer arrives in
  // this call's own result, so there is nothing to read afterwards.
  assert.equal(started.wait.blockingCall.input.run_in_background, undefined);
  assert.equal(started.wait.blockingCall.input.timeout, 600_000);
  // The report is written atomically at exit, which is what makes an early read provably
  // useless rather than merely wasteful. The note has to say so or the poll stays tempting.
  assert.match(started.note, /atomic/i);
});

test('verify --wait blocks until the detached run finishes and returns its whole report', () => {
  const { dir } = repo();
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'bg3', scripts: { test: 'node -e "process.exit(0)"' } }, null, 2),
  );
  const started = anyResult(verify(ctx(dir, [], { background: true, only: 'test' })));

  const waited = anyResult(verify(ctx(dir, [], { wait: started.verdict })));
  assert.equal(waited.pass, true);
  assert.equal(waited.waited.timedOut, false);
  assert.equal(waited.waited.verdict, started.verdict);
  // The report itself, not a pointer to it: the wait and the answer are one call.
  assert.ok(Array.isArray(waited.ran));
  assert.deepEqual(
    waited.ran.map((/** @type {any} */ g) => g.script),
    ['test'],
  );
});

test('verify --wait times out without killing the run', () => {
  const { dir } = repo();
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'bg4', scripts: { test: 'node -e "setTimeout(() => process.exit(0), 5000)"' } }, null, 2),
  );
  const started = anyResult(verify(ctx(dir, [], { background: true, only: 'test' })));

  const waited = anyResult(verify(ctx(dir, [], { wait: started.verdict, 'wait-timeout': '1' })));
  assert.equal(waited.pass, false);
  assert.equal(waited.waited.timedOut, true);
  assert.match(waited.reason, /still/i);
});

test('verify --wait says so when there is no detached run to wait on', () => {
  const { dir } = repo();
  const before = process.env.MY_COMMAND_VERIFY_DIR;
  process.env.MY_COMMAND_VERIFY_DIR = join(dir, 'empty');
  try {
    // A bare `--wait` means "the most recent detached run". With none, the error names the
    // command that starts one rather than blocking on a file that will never appear.
    assert.throws(() => verify(ctx(dir, [], { wait: true })), /no detached verify run/);
  } finally {
    if (before === undefined) delete process.env.MY_COMMAND_VERIFY_DIR;
    else process.env.MY_COMMAND_VERIFY_DIR = before;
  }
});

/** @param {unknown} r @returns {{failures: {id: string, gate: string, provenance: string | null}[]}} */
const recorded = (r) => /** @type {never} */ (r);

/**
 * @param {unknown} r
 * @returns {{unresolved: string[], verdict: {failures?: {id: string, provenance: string | null, note?: string}[]}}}
 */
const readBack = (r) => /** @type {never} */ (r);

test('a failure is recorded with no provenance and given one afterwards', () => {
  keep();
  const { dir, git } = repoWithOrigin();
  git(['checkout', '-qb', 'fix/gates']);

  const written = recorded(
    shotsVerb(
      ctx(dir, ['record'], {
        tier: 'static',
        verdict: 'red',
        failure: [
          'pnpm test | Expected 3 to equal 4',
          'pnpm lint | Unused import `join`',
          // The same failure reported twice in one round is one failure.
          'PNPM TEST | expected 3 to equal 4',
        ],
      }),
    ),
  );
  assert.equal(written.failures.length, 2);
  assert.deepEqual(
    written.failures.map((entry) => entry.provenance),
    [null, null],
  );

  const [drift, unused] = written.failures;
  assert.deepEqual(readBack(shotsVerb(ctx(dir, ['read'], {}))).unresolved, [drift.id, unused.id]);

  shotsVerb(ctx(dir, ['resolve'], { failure: drift.id, provenance: 'pre-existing', note: 'Already red on main.' }));

  const after = readBack(shotsVerb(ctx(dir, ['read'], {})));
  // Only the one nobody has settled is still waiting.
  assert.deepEqual(after.unresolved, [unused.id]);
  const entry = after.verdict.failures?.find((failure) => failure.id === drift.id);
  assert.equal(entry?.provenance, 'pre-existing');
  assert.equal(entry?.note, 'Already red on main.');
});

test('shots resolve refuses a provenance, a failure, or an id it cannot stand behind', () => {
  keep();
  const { dir, git } = repoWithOrigin();
  git(['checkout', '-qb', 'fix/refusals']);

  assert.throws(
    () => shotsVerb(ctx(dir, ['resolve'], { failure: 'f-000000000000', provenance: 'flaky' })),
    /--provenance must be one of regression, pre-existing/,
  );
  assert.throws(() => shotsVerb(ctx(dir, ['resolve'], { provenance: 'regression' })), /--failure is required/);
  // An id nobody recorded is a typo, not a failure to file away silently.
  assert.throws(
    () => shotsVerb(ctx(dir, ['resolve'], { failure: 'f-000000000000', provenance: 'regression' })),
    /no failure `f-000000000000` on fix\/refusals/,
  );
  assert.throws(
    () => shotsVerb(ctx(dir, ['record'], { tier: 'static', verdict: 'red', failure: 'no separator here' })),
    /--failure must read "<gate> \| <what it said>"/,
  );
  assert.match(shotsUsage, /shots resolve --failure <id> --provenance <provenance>/);
});

/** A branch with one commit past the default, ready for `captured`. @param {ReturnType<typeof repoWithFakeGh>} repo */
function withNotes({ dir, git }) {
  writeFileSync(join(dir, 'notes.md'), '# notes\n');
  git(['add', 'notes.md']);
  git(['commit', '-qm', 'docs: notes']);
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
}

/** @param {unknown} r @returns {Record<string, unknown>} */
const shotsOf = (r) => /** @type {never} */ (/** @type {{screenshots?: unknown}} */ (r).screenshots);
const headOf = (/** @type {string} */ dir) =>
  execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
const LINE = /^\*\*Verification:\*\* .*<!-- my-command-verification -->$/gm;
const runPr = (/** @type {string} */ dir) => pr(ctx(dir, [], { title: 'T', body: '- wrote notes' }));

test('pr publishes the evidence as one artifact on the head, names the verified commit, and links it', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, git, calls, versions, restore } = repo;
  try {
    const verified = withNotes(repo);
    const shots = join(dir, '.my-command', 'shots');
    mkdirSync(shots, { recursive: true });
    writeFileSync(join(shots, 'clean-pass.mp4'), 'frames');
    for (const name of ['home-before.png', 'home-after.png']) writeFileSync(join(shots, name), name);
    shotsVerb(
      ctx(dir, ['record'], {
        tier: 't3-preview',
        verdict: 'green',
        rounds: '2',
        shot: ['home-before.png | Old home | The old copy.', 'home-after.png | New home | The new copy.'],
        gap: 'Checkout was not reached.',
        failure: 'console | TypeError on load',
      }),
    );
    // `/clean` commits after the loop, so the PR head is not what was verified.
    git(['commit', '-q', '--allow-empty', '-m', 'chore: later']);

    const r = runPr(dir);
    const head = headOf(dir);
    const position = `1 commit before the head (${head.slice(0, 7)})`;
    assert.deepEqual(shotsOf(r), {
      count: 2,
      via: 'artifact',
      tier: 't3-preview',
      verdict: 'green',
      artifact: `${openPr({}).url}/artifacts/3`,
      commit: verified,
      head,
      position,
      status: 'created',
      rendered: 2,
      failed: 0,
      recording: 'published',
    });
    assert.equal(/** @type {{shotsWarning?: string}} */ (r).shotsWarning, undefined);
    assert.equal(versions().length, 1);
    const [{ body, commit }] = versions();
    assert.equal(commit, head);
    assert.ok(body.includes(`**Verified at ${verified.slice(0, 7)}, ${position}.** Nothing committed after`));
    assert.match(body, new RegExp(`^\\| \`green\` \\| \`t3-preview\` \\| 2 \\| ${verified} \\|$`, 'm'));
    assert.match(body, /^- \*\*console\*\*: TypeError on load \(cause not established\)$/m);
    assert.match(
      body,
      /\*\*Old home\*\*<br>!\[run-1\/home-before\.png\]\(https:\/\/github\.com\/\S+\)<br>The old copy\./,
    );
    assert.match(body, /### What these shots do not prove\n\n- Checkout was not reached\./);
    assert.match(body, /## Recording\n\nhttps:\/\/github\.com\/user-attachments\/assets\/\S+\n/);
    assert.doesNotMatch(calls(), /^pr comment/m);
    const edits = calls().match(LINE);
    assert.equal(edits?.length, 1);
    const said = `\`green\` on the \`t3-preview\` tier after 2 rounds, verified at commit ${verified.slice(0, 7)}, ${position}. [`;
    assert.ok(edits?.[0].includes(said));
    // A hint for one symptom, not a finding about this PR.
    assert.match(edits?.[0] ?? '', /If the link only opens this PR page, turn on GitHub's artifacts preview/);
  } finally {
    restore();
  }
});

test('pr publishes nothing on an unchanged re-run, and a new version with one body line after another', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, calls, versions, setView, restore } = repo;
  try {
    withNotes(repo);
    captured(dir, 'playwright', ['home.png']);
    runPr(dir);
    const line = calls().match(LINE)?.[0];
    setView(openPr({ body: `- wrote notes\n\n${line}\n` }));

    const edits = () => calls().match(/^pr edit /gm)?.length ?? 0;
    const before = edits();
    assert.equal(shotsOf(runPr(dir)).status, 'unchanged');
    assert.equal(versions().length, 1);
    // The line survives the rewrite in the one edit, so nothing is left to correct.
    assert.equal(edits(), before + 1);

    captured(dir, 'playwright', ['home.png'], { notes: ['home.png | Home | The hero renders.'] });
    const again = runPr(dir);
    assert.equal(shotsOf(again).status, 'updated');
    assert.equal(shotsOf(again).leftOut, undefined);
    assert.equal(versions().length, 2);
    assert.match(versions()[1].body, /run-2\/home\.png/);
    assert.doesNotMatch(versions()[1].body, /run-1\/|Earlier captures/);
  } finally {
    restore();
  }
});

test('pr replaces a stale verification line rather than adding a second one', () => {
  const stale = '**Verification:** `green` on an older run. <!-- my-command-verification -->';
  const repo = repoWithFakeGh(openPr({ body: `- old\n\n${stale}\n` }), { artifacts: true });
  const { dir, calls, restore } = repo;
  try {
    withNotes(repo);
    captured(dir, 'playwright', ['home.png']);
    runPr(dir);
    const last =
      calls()
        .split(/^pr edit /m)
        .pop() ?? '';
    assert.equal(last.match(LINE)?.length, 1);
    assert.doesNotMatch(last, /older run/);
  } finally {
    restore();
  }
});

test('pr falls back to the comment when the artifact cannot be published, and says why', () => {
  for (const [options, why] of /** @type {[{artifacts?: boolean, artifactFails?: boolean}, RegExp][]} */ ([
    [{}, /not installed; `gh extension install github\/gh-pr-artifact`/],
    [{ artifacts: true, artifactFails: true }, /publishing failed: HTTP 422/],
  ])) {
    const stale = '**Verification:** `green` on an older run. <!-- my-command-verification -->';
    const repo = repoWithFakeGh(openPr({ body: `- old\n\n${stale}\n` }), options);
    const { dir, calls, versions, restore } = repo;
    try {
      withNotes(repo);
      captured(dir, 'playwright', ['home.png']);
      const r = shotsOf(runPr(dir));
      assert.equal(r.via, 'comment');
      assert.equal(r.comment, COMMENT_URL);
      assert.match(String(r.fallback), why);
      assert.equal(versions().length, 0);
      assert.doesNotMatch(calls(), /^extension install/m);
      // The comment now carries the evidence, so the older run's verdict leaves the body.
      assert.doesNotMatch(
        calls()
          .split(/^pr edit /m)
          .pop() ?? '',
        /Verification:/,
      );
    } finally {
      restore();
    }
  }
});

test('pr posts no comment for evidence an artifact already carries, even with the extension gone', () => {
  /** @type {{artifacts?: boolean}} */
  const options = { artifacts: true };
  const repo = repoWithFakeGh(openPr({ body: '' }), options);
  const { dir, calls, restore } = repo;
  try {
    withNotes(repo);
    captured(dir, 'playwright', ['home.png']);
    runPr(dir);
    writeFileSync(join(dir, '.fakebin', 'artifact-stub.mjs'), fakeArtifacts(join(dir, 'artifacts.json'), {}));
    const r = shotsOf(runPr(dir));
    assert.equal(r.via, 'artifact');
    assert.equal(r.status, 'unchanged');
    assert.doesNotMatch(calls(), /^pr comment/m);
  } finally {
    restore();
  }
});

test('pr removes the fallback comment for a run once its artifact is up, and keeps an earlier run\u2019s', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, calls, setComments, restore } = repo;
  try {
    withNotes(repo);
    captured(dir, 'playwright', ['home.png']);
    const at = (/** @type {number} */ id) => `https://github.test/o/r/pull/9#issuecomment-${id}`;
    const body = (/** @type {string} */ run) => `<!-- my-command-shots ${'0'.repeat(64)} runs=${run} -->`;
    setComments([
      { id: 4, url: at(4), body: body('run-1') },
      { id: 5, url: at(5), body: body('run-0') },
    ]);
    runPr(dir);
    assert.deepEqual(
      calls()
        .match(/--method DELETE .*comments\/\d+/g)
        ?.map((call) => call.split('/').pop()),
      ['4'],
    );
  } finally {
    restore();
  }
});

test('pr withholds the artifact while a shot is unlabelled', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, git, calls, versions, restore } = repo;
  try {
    const commit = withNotes(repo);
    mkdirSync(join(dir, '.my-command', 'shots'), { recursive: true });
    writeFileSync(join(dir, '.my-command', 'shots', 'home.png'), 'pixels');
    writeVerdict(dir, 'feat/x', { tier: 'playwright', verdict: 'green', commit });
    git(['status']);
    const r = /** @type {{screenshots?: unknown, shotsUnlabelled: string[]}} */ (runPr(dir));
    assert.equal(r.screenshots, undefined);
    assert.match(r.shotsUnlabelled[0], /\/run-1\/home\.png$/);
    assert.equal(versions().length, 0);
    assert.doesNotMatch(calls(), /^pr comment/m);
  } finally {
    restore();
  }
});

test('pr uses the comment for a record that names no commit', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, versions, restore } = repo;
  try {
    withNotes(repo);
    mkdirSync(join(dir, '.my-command', 'shots'), { recursive: true });
    writeFileSync(join(dir, '.my-command', 'shots', 'home.png'), 'pixels');
    const shots = [{ name: 'home.png', label: 'Home', description: 'It renders.' }];
    writeVerdict(dir, 'feat/x', { tier: 'playwright', verdict: 'green', shots });
    assert.match(String(shotsOf(runPr(dir)).fallback), /names no commit/);
    assert.equal(versions().length, 0);
  } finally {
    restore();
  }
});

test('pr publishes the clean pass and no other video, whichever is newest', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, calls, versions, restore } = repo;
  try {
    withNotes(repo);
    const shots = join(dir, '.my-command', 'shots');
    mkdirSync(shots, { recursive: true });
    writeFileSync(join(shots, 'clean-pass.webm'), 'the whole feature');
    utimesSync(join(shots, 'clean-pass.webm'), 1, 1);
    writeFileSync(join(shots, 'home-round-3.webm'), 'a re-check');
    captured(dir, 'playwright', ['home.png'], { verdict: 'green' });

    assert.equal(shotsOf(runPr(dir)).recording, 'published');
    assert.match(calls(), /--attach \S*clean-pass\.webm/);
    assert.doesNotMatch(calls(), /home-round-3/);
    assert.match(versions()[0].body, /## Recording\n\nhttps:/);
  } finally {
    restore();
  }
});

for (const [why, video, verdict] of [
  ['a green run holds only another video', 'home-round-1.webm', 'green'],
  ['the run did not end green', 'clean-pass.webm', 'red'],
]) {
  test(`pr publishes the screenshots with no recording when ${why}`, () => {
    const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
    const { dir, versions, restore } = repo;
    try {
      withNotes(repo);
      const shots = join(dir, '.my-command', 'shots');
      mkdirSync(shots, { recursive: true });
      writeFileSync(join(shots, video), 'frames');
      captured(dir, 'playwright', ['home.png'], { verdict });
      const report = shotsOf(runPr(dir));
      assert.equal(report.rendered, 1);
      assert.equal('recording' in report, false);
      assert.doesNotMatch(versions()[0].body, /## Recording/);
    } finally {
      restore();
    }
  });
}

test('pr does not show an earlier green video beside a newer red verdict', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, versions, restore } = repo;
  try {
    withNotes(repo);
    mkdirSync(join(dir, '.my-command', 'shots'), { recursive: true });
    writeFileSync(join(dir, '.my-command', 'shots', 'clean-pass.webm'), 'frames');
    captured(dir, 'playwright', ['home.png'], { verdict: 'green' });
    shotsVerb(ctx(dir, ['record'], { tier: 'playwright', verdict: 'red' }));
    const report = shotsOf(runPr(dir));
    assert.equal(report.verdict, 'red');
    assert.equal(report.rendered, 1);
    assert.equal('recording' in report, false);
    assert.doesNotMatch(versions()[0].body, /## Recording/);
  } finally {
    restore();
  }
});

test('pr leaves no local path in the artifact when GitHub refuses the recording', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true, videoRejected: true });
  const { dir, versions, restore } = repo;
  try {
    withNotes(repo);
    mkdirSync(join(dir, '.my-command', 'shots'), { recursive: true });
    writeFileSync(join(dir, '.my-command', 'shots', 'clean-pass.mp4'), 'frames');
    captured(dir, 'playwright', ['home.png'], { verdict: 'green' });
    const r = runPr(dir);
    assert.equal(shotsOf(r).recording, 'failed');
    assert.equal(shotsOf(r).rendered, 1);
    assert.match(/** @type {{shotsWarning: string}} */ (r).shotsWarning, /recording .* did not upload/);
    const { body } = versions()[versions().length - 1];
    assert.match(body, /GitHub did not accept the recording\./);
    assert.doesNotMatch(body, /\.mp4\)/);
    // The digest survives the repair, so the refusal is not retried on every run.
    const count = versions().length;
    assert.equal(shotsOf(runPr(dir)).status, 'unchanged');
    assert.equal(versions().length, count);
  } finally {
    restore();
  }
});

test('shots record writes the commit it ran on, and says when the checkout had other changes', () => {
  const { dir, git } = repoWithOrigin();
  git(['checkout', '-qb', 'feat/commit']);
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  const record = () => {
    const { recorded } = /** @type {{recorded: string}} */ (
      shotsVerb(ctx(dir, ['record'], { tier: 'static', verdict: 'green' }))
    );
    const { commit, dirty } = JSON.parse(readFileSync(recorded, 'utf8'));
    return { commit, dirty };
  };
  assert.deepEqual(record(), { commit: head, dirty: undefined });
  writeFileSync(join(dir, 'new-page.html'), '<p>new</p>\n');
  assert.deepEqual(record(), { commit: head, dirty: true });
  rmSync(join(dir, 'new-page.html'));
  const tracked = execFileSync('git', ['ls-files'], { cwd: dir, encoding: 'utf8' }).split('\n')[0];
  writeFileSync(join(dir, tracked), 'changed\n');
  assert.deepEqual(record(), { commit: head, dirty: true });
});

/** Put the line `pr` last wrote into the body GitHub reports. @param {ReturnType<typeof repoWithFakeGh>} repo */
function keepLine({ calls, setView }) {
  const line = calls().match(LINE)?.pop();
  setView(openPr({ body: `- wrote notes\n\n${line}\n` }));
  return String(line);
}

test('pr posts no comment while GitHub cannot say whether the artifact is up', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, calls, setArtifacts, restore } = repo;
  try {
    withNotes(repo);
    captured(dir, 'playwright', ['home.png']);
    runPr(dir);
    const line = keepLine(repo);
    for (const options of [{ artifacts: true, lookupFails: true }, { lookupFails: true }]) {
      setArtifacts(options);
      const r = /** @type {{screenshots?: unknown, shotsWarning: string}} */ (runPr(dir));
      assert.equal(r.screenshots, undefined);
      assert.match(r.shotsWarning, /HTTP 502; no comment was posted.* Run `pr` again/);
      const last = calls().split(/^pr edit /m);
      assert.ok(last.pop()?.includes(line));
    }
    assert.doesNotMatch(calls(), /^pr comment/m);
  } finally {
    restore();
  }
});

test('pr falls back on a failed lookup when nothing suggests an artifact is up', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true, lookupFails: true });
  try {
    withNotes(repo);
    captured(repo.dir, 'playwright', ['home.png']);
    const r = shotsOf(runPr(repo.dir));
    assert.equal(r.via, 'comment');
    assert.match(String(r.fallback), /could not list the PR's artifacts: gh: HTTP 502/);
  } finally {
    repo.restore();
  }
});

test('pr finds its artifact by name once the verified commit is no longer the head', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, calls, versions, restore } = repo;
  try {
    withNotes(repo);
    captured(dir, 'playwright', ['home.png']);
    runPr(dir);
    assert.match(calls(), /artifacts\?commit_oid=all/);
    assert.match(calls(), /^pr-artifact publish .*--name verification /m);
    assert.equal(shotsOf(runPr(dir)).status, 'unchanged');
    assert.equal(versions().length, 1);
  } finally {
    restore();
  }
});

test('pr says on the body line and in its result that uncommitted changes were verified', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, calls, versions, restore } = repo;
  try {
    const commit = withNotes(repo);
    captured(dir, 'playwright', ['home.png']);
    const shots = [{ name: 'home.png', label: 'Home', description: 'It renders.' }];
    const failures = [{ id: 'f-1', gate: 'a11y', summary: 'expected <dialog> open <!-- x', provenance: null }];
    const file = join(keepDirFor(dir, 'feat/x'), 'run-1', 'verdict.json');
    writeFileSync(
      file,
      JSON.stringify({ tier: 'playwright', verdict: 'green', commit, dirty: true, shots, failures, gaps: ['`<nav>`'] }),
    );
    assert.equal(shotsOf(runPr(dir)).dirty, true);
    assert.match(calls().match(LINE)?.[0] ?? '', /at commit [0-9a-f]{7} plus uncommitted changes\. /);
    const [{ body }] = versions();
    assert.match(body, /The checkout had uncommitted changes when this ran/);
    // Shown as text, so a tag is not lost and an open comment hides nothing after it.
    assert.match(body, /expected &lt;dialog> open &lt;!-- x/);
    assert.match(body, /^- `<nav>`$/m);
  } finally {
    restore();
  }
});

test('pr publishes a provenance that only an earlier run recorded', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, versions, restore } = repo;
  try {
    withNotes(repo);
    const failure = 'lint | unused import';
    const shot = 'home.png | Home | It renders.';
    const shots = join(dir, '.my-command', 'shots');
    const take = () => {
      mkdirSync(shots, { recursive: true });
      writeFileSync(join(shots, 'home.png'), 'pixels');
      return /** @type {{failures: {id: string}[]}} */ (
        shotsVerb(ctx(dir, ['record'], { tier: 'playwright', verdict: 'red', failure, shot }))
      );
    };
    const [{ id }] = take().failures;
    shotsVerb(ctx(dir, ['resolve'], { failure: id, provenance: 'pre-existing' }));
    take();
    runPr(dir);
    assert.match(versions()[0].body, /unused import \(already failing on the default branch\)/);
  } finally {
    restore();
  }
});

test('pr removes a merged fallback comment, and names the older run that went with it', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, calls, setComments, restore } = repo;
  try {
    withNotes(repo);
    captured(dir, 'playwright', ['home.png']);
    captured(dir, 'playwright', ['home.png']);
    const url = 'https://github.test/o/r/pull/9#issuecomment-4';
    setComments([{ id: 4, url, body: `<!-- my-command-shots ${'0'.repeat(64)} runs=run-1,run-2 -->` }]);
    const r = shotsOf(runPr(dir));
    assert.match(calls(), /--method DELETE .*comments\/4/);
    assert.deepEqual(r.leftOut, ['run-1']);
  } finally {
    restore();
  }
});

test('pr names a run no version and no comment carries, on an update as well', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, setComments, restore } = repo;
  try {
    withNotes(repo);
    captured(dir, 'playwright', ['home.png']);
    runPr(dir);
    captured(dir, 'playwright', ['home.png']);
    captured(dir, 'playwright', ['home.png']);
    const r = shotsOf(runPr(dir));
    assert.equal(r.status, 'updated');
    assert.deepEqual(r.leftOut, ['run-2']);

    const url = 'https://github.test/o/r/pull/9#issuecomment-4';
    setComments([{ id: 4, url, body: `<!-- my-command-shots ${'0'.repeat(64)} runs=run-2 -->` }]);
    assert.equal(shotsOf(runPr(dir)).leftOut, undefined);
  } finally {
    restore();
  }
});

test('pr puts only the latest run in a fallback comment once an artifact is up', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, commentBody, setArtifacts, restore } = repo;
  try {
    withNotes(repo);
    captured(dir, 'playwright', ['home.png']);
    runPr(dir);
    keepLine(repo);
    setArtifacts({});
    captured(dir, 'playwright', ['home.png']);
    assert.equal(shotsOf(runPr(dir)).via, 'comment');
    assert.match(commentBody(), /runs=run-2 -->/);
    assert.doesNotMatch(commentBody(), /run-1\//);
  } finally {
    restore();
  }
});

test('pr reports a recording path it could not take out, and tries again on the next run', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true, videoRejected: true, editFails: true });
  const { dir, versions, setArtifacts, restore } = repo;
  try {
    withNotes(repo);
    mkdirSync(join(dir, '.my-command', 'shots'), { recursive: true });
    writeFileSync(join(dir, '.my-command', 'shots', 'clean-pass.mp4'), 'frames');
    captured(dir, 'playwright', ['home.png'], { verdict: 'green' });
    const { shotsWarning } = /** @type {{shotsWarning: string}} */ (runPr(dir));
    assert.match(shotsWarning, /local path is still in the artifact, run `pr` again: gh: HTTP 500/);
    assert.match(versions()[0].body, /\.mp4\)/);

    setArtifacts({ artifacts: true, videoRejected: true });
    assert.equal(shotsOf(runPr(dir)).recording, 'failed');
    assert.doesNotMatch(versions().pop()?.body ?? '', /\.mp4\)/);
  } finally {
    restore();
  }
});

test('pr keeps a line of the description that only quotes the verification marker', () => {
  const quoted = '- The line ends with `<!-- my-command-verification -->`.';
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, calls, restore } = repo;
  try {
    withNotes(repo);
    captured(dir, 'playwright', ['home.png']);
    pr(ctx(dir, [], { title: 'T', body: quoted }));
    const last =
      calls()
        .split(/^pr edit /m)
        .pop() ?? '';
    assert.ok(last.includes(quoted));
    assert.equal(last.match(LINE)?.length, 1);
  } finally {
    restore();
  }
});

/**
 * A PR whose evidence is up on the commit that was verified, with the body line `pr` wrote.
 * @param {ReturnType<typeof repoWithFakeGh>} repo
 */
function withEvidence(repo) {
  const verified = withNotes(repo);
  captured(repo.dir, 'playwright', ['home.png']);
  runPr(repo.dir);
  keepLine(repo);
  return verified;
}

/** Commit and push without `pr`, the way `/mc` does. @param {ReturnType<typeof repoWithFakeGh>} repo */
function pushLater({ dir, git }, message = 'chore: later') {
  git(['commit', '-q', '--allow-empty', '-m', message]);
  git(['push', '-q', 'origin', 'HEAD']);
  return headOf(dir);
}

const follow = (/** @type {string} */ dir) => evidenceVerb(ctx(dir, ['9']));
const edits = (/** @type {string} */ log) => (log.match(/^pr-artifact edit .*$/gm) ?? []).map(String);

test('pr says nothing about a later head when the head is the verified commit', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, calls, versions, restore } = repo;
  try {
    const verified = withNotes(repo);
    captured(dir, 'playwright', ['home.png']);
    const r = shotsOf(runPr(dir));
    assert.equal(r.commit, verified);
    assert.equal(r.head, verified);
    assert.equal(r.position, undefined);
    assert.equal(versions()[0].commit, verified);
    assert.doesNotMatch(versions()[0].body, /Verified at/);
    assert.match(calls().match(LINE)?.[0] ?? '', /, verified at commit [0-9a-f]{7}\. \[/);
  } finally {
    restore();
  }
});

test('pr moves unchanged evidence to the new head without uploading it again', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, git, calls, versions, restore } = repo;
  try {
    const verified = withEvidence(repo);
    git(['commit', '-q', '--allow-empty', '-m', 'fix: review']);
    git(['commit', '-q', '--allow-empty', '-m', 'fix: review again']);
    const r = shotsOf(runPr(dir));
    const head = headOf(dir);
    assert.equal(r.status, 'moved');
    assert.equal(r.commit, verified);
    assert.equal(r.head, head);
    assert.equal(r.rendered, 1);

    assert.equal(calls().match(/^pr-artifact publish /gm)?.length, 1);
    assert.equal(edits(calls()).length, 1);
    assert.match(edits(calls())[0], new RegExp(`^pr-artifact edit 9 3 --commit ${head} `));
    assert.doesNotMatch(edits(calls())[0], /--attach/);

    const [first, second] = versions();
    const url = /https:\/\/github\.com\/user-attachments\/\S+?(?=\))/;
    assert.equal(second.commit, head);
    assert.equal(second.body.match(url)?.[0], first.body.match(url)?.[0]);
    const said = `${verified.slice(0, 7)}, 2 commits before the head (${head.slice(0, 7)})`;
    assert.ok(second.body.includes(`**Verified at ${said}.**`));
    assert.ok(calls().match(LINE)?.pop()?.includes(`verified at commit ${said}. [`));
  } finally {
    restore();
  }
});

test('evidence writes nothing when the artifact is on the head already', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, calls, versions, restore } = repo;
  try {
    const verified = withEvidence(repo);
    const writes = () => calls().match(/^(pr edit|pr comment|pr-artifact) .*$/gm)?.length;
    const before = writes();
    const r = follow(dir);
    assert.deepEqual([r.status, r.commit, r.head, r.position], ['unchanged', verified, verified, null]);

    pushLater(repo);
    assert.equal(follow(dir).status, 'moved');
    keepLine(repo);
    const moved = writes();
    assert.notEqual(moved, before);
    assert.equal(follow(dir).status, 'unchanged');
    assert.equal(writes(), moved);
    assert.equal(versions().length, 2);
  } finally {
    restore();
  }
});

test('evidence restates one sentence and one line as commits keep landing', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, calls, versions, restore } = repo;
  try {
    const verified = withEvidence(repo);
    const original = versions()[0].body;
    for (const count of [1, 2]) {
      const head = pushLater(repo);
      const r = follow(dir);
      const plural = count === 1 ? '' : 's';
      assert.equal(r.position, `${count} commit${plural} before the head (${head.slice(0, 7)})`);
      assert.equal(r.commit, verified);
      const latest = versions()[count];
      assert.equal(latest.commit, head);
      // Everything but the one sentence is what was published.
      assert.equal(latest.body.match(/Verified at/g)?.length, 1);
      assert.equal(latest.body.replace(/^\*\*Verified at .*\n\n/m, ''), original);
      const line = keepLine(repo);
      assert.equal(line.match(/before the head/g)?.length, 1);
      assert.ok(line.includes(String(r.position)));
    }
    assert.equal(calls().match(/^pr-artifact publish /gm)?.length, 1);
  } finally {
    restore();
  }
});

test('evidence takes the head from GitHub when the checkout is ahead, and from the branch when the PR lags', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, git, versions, setArtifacts, restore } = repo;
  try {
    const verified = withEvidence(repo);
    const pushed = pushLater(repo);
    git(['commit', '-q', '--allow-empty', '-m', 'wip: not pushed']);
    setArtifacts({ artifacts: true, staleHead: verified });
    assert.equal(follow(dir).head, pushed);
    assert.equal(versions()[1].commit, pushed);
  } finally {
    restore();
  }
});

test('evidence does not count commits from a verified commit a rebase took away', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, git, restore } = repo;
  try {
    withEvidence(repo);
    git(['commit', '-q', '--amend', '-m', 'docs: notes, reworded']);
    git(['push', '-q', '--force', 'origin', 'HEAD']);
    const said = `which is not in the history of the head (${headOf(dir).slice(0, 7)})`;
    assert.equal(follow(dir).position, said);
  } finally {
    restore();
  }
});

test('a failed move is a warning, and never a second copy of the evidence', () => {
  for (const [options, why] of /** @type {[Parameters<typeof fakeArtifacts>[1], RegExp][]} */ ([
    [{ artifacts: true, editFails: true }, /was not moved to the PR's head: gh: HTTP 500/],
    [{ artifacts: true, headFails: true }, /was not moved .* the head could not be read: gh: HTTP 503/],
    [{}, /was not moved .*not installed; `gh extension install/],
    [{ artifacts: true, lookupFails: true }, /could not list the PR's artifacts: gh: HTTP 502/],
  ])) {
    const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
    const { dir, calls, versions, setArtifacts, restore } = repo;
    try {
      const verified = withEvidence(repo);
      pushLater(repo);
      setArtifacts(options);
      const r = follow(dir);
      assert.equal(r.status, 'failed');
      assert.match(String(r.warning), why);
      assert.equal(r.head, undefined);

      const p = /** @type {{action: string, shotsWarning: string}} */ (runPr(dir));
      assert.equal(p.action, 'updated');
      assert.match(p.shotsWarning, options.lookupFails ? /HTTP 502/ : why);
      assert.deepEqual(
        versions().map((version) => version.commit),
        [verified],
      );
      assert.doesNotMatch(calls(), /^pr comment/m);
    } finally {
      restore();
    }
  }
});

test('pr publishes on the verified commit, with a warning, when the head cannot be read', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true, headFails: true });
  const { dir, git, versions, calls, restore } = repo;
  try {
    const verified = withNotes(repo);
    captured(dir, 'playwright', ['home.png']);
    git(['commit', '-q', '--allow-empty', '-m', 'chore: later']);
    const r = runPr(dir);
    assert.equal(shotsOf(r).status, 'created');
    assert.equal(shotsOf(r).head, undefined);
    assert.equal(versions()[0].commit, verified);
    assert.match(
      String(/** @type {{shotsWarning?: string}} */ (r).shotsWarning),
      /head could not be read: gh: HTTP 503/,
    );
    assert.doesNotMatch(calls(), /^pr comment/m);
  } finally {
    restore();
  }
});

test('pr moves the artifact the body links when it has no evidence of its own to publish', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, git, versions, restore } = repo;
  try {
    const commit = withEvidence(repo);
    git(['commit', '-q', '--allow-empty', '-m', 'fix: review']);
    const r = pr(ctx(dir, [], { title: 'T', body: '- wrote notes', 'no-shots': true }));
    const { screenshots, evidenceMoved } = /** @type {{screenshots?: unknown, evidenceMoved?: unknown}} */ (r);
    assert.equal(screenshots, undefined);
    assert.deepEqual(evidenceMoved, { artifact: `${openPr({}).url}/artifacts/3`, commit, head: headOf(dir) });
    assert.equal(versions()[1].commit, headOf(dir));
  } finally {
    restore();
  }
});

test('evidence leaves an artifact alone once a comment has replaced it', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, calls, versions, setView, setArtifacts, restore } = repo;
  try {
    const verified = withEvidence(repo);
    captured(dir, 'playwright', ['home.png'], { verdict: 'red' });
    setArtifacts({ artifacts: true, artifactFails: true });
    assert.equal(shotsOf(runPr(dir)).via, 'comment');
    const body =
      calls()
        .split(/^pr edit .*--body /m)
        .pop() ?? '';
    assert.doesNotMatch(body, /Verification:/);

    setView(openPr({ body: '- wrote notes' }));
    setArtifacts({ artifacts: true });
    pushLater(repo);
    assert.equal(follow(dir).status, 'none');
    assert.deepEqual(
      versions().map((version) => version.commit),
      [verified],
    );
  } finally {
    restore();
  }
});

test('evidence does not take a PR number from another repository\u2019s URL', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, versions, restore } = repo;
  try {
    withEvidence(repo);
    pushLater(repo);
    const r = evidenceVerb(ctx(dir, ['https://github.com/other/repo/pull/9']));
    assert.equal(r.status, 'none');
    assert.match(String(r.reason), /the PR is in other\/repo/);
    assert.equal(versions().length, 1);
  } finally {
    restore();
  }
});

test('evidence has nothing to move without an artifact or an open PR', () => {
  const repo = repoWithFakeGh(openPr({ body: '' }), { artifacts: true });
  const { dir, calls, setView, restore } = repo;
  try {
    withNotes(repo);
    const none = { status: 'none', reason: 'the PR body links no verification artifact' };
    assert.deepEqual(follow(dir), none);
    setView(openPr({ body: '', state: 'MERGED' }));
    assert.deepEqual(follow(dir), { status: 'none', reason: 'the PR is merged' });
    assert.doesNotMatch(calls(), /^pr-artifact |^pr edit /m);
  } finally {
    restore();
  }
});
