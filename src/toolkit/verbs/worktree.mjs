// `worktree begin|end|reap|list` — the isolated-workspace lifecycle.
//
// This verb does not move the caller's working directory: in Claude Code that is
// EnterWorktree/ExitWorktree's job. `begin` prepares the checkout and hands back the
// path to enter; `end` verifies the work is on origin, or in a merged PR, before removing
// the local copy.
// `end` also runs the repo's own `stop` from its run contract, then stops the processes
// still running out of the worktree; `reap` is that second step alone, for the teardowns
// ExitWorktree owns. `list` reports which of them have outlived their branch.
//
// `begin` opens this run's screenshot directory — `<keep>/<repo>/<branch>/run-N/`, outside
// the checkout, so the images outlive a teardown that never reaches `end`. `end` sweeps up
// anything that landed in the checkout instead, into a run directory of its own.
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { bool, str } from '../lib/flags.mjs';
import { ghJson } from '../lib/gh.mjs';
import { resolveHost, worktreesDir } from '../lib/host.mjs';
import { run as exec, lines, must, ToolkitError, UsageError } from '../lib/proc.mjs';
import { defaultBranch, repoRoot, resolveBase } from '../lib/repo.mjs';
import {
  claimRun,
  keepContents,
  keepDirFor,
  keepRoot,
  openedRunDirs,
  pruneEmptyUp,
  pruneKeep,
  runDir,
  shotsIn,
  sweepInTree,
} from '../lib/shots.mjs';
import { runContract } from './app.mjs';
import { DEVICE_IGNORE_PATTERNS } from './doctor.mjs';

export const usage = `worktree begin --branch <name> [--base <ref>] [--existing] [--adopt] [--no-bootstrap] [--host <host>]
worktree end --branch <name> [--force] [--no-stop] [--no-reap] [--drop-shots]
worktree reap [--branch <name> | --path <dir>]
worktree list

  begin   Fetch, then create a worktree for <name> under <host dir>/worktrees/ in the
          repo's main checkout, wherever it is run from.
          --host <host>  claude (.claude/), codex (.codex/) or copilot (.copilot/).
                         Default: $MY_COMMAND_HOST, else claude.
          --base <ref>   Branch off <ref> instead of origin/<default-branch>.
          --existing     Check out an existing branch instead of creating one.
                         Mutually exclusive with --base.
          --adopt        Reuse the worktree that already has <name> checked out,
                         wherever it lives (a T3 Code thread's, for one), instead
                         of creating one. Creates nothing; reports \`adopted\`.
                         Mutually exclusive with --base.
          --no-bootstrap Skip the repo's scripts/bootstrap-worktree.sh, which runs by
                         default when the repo has one. --bootstrap is accepted as a no-op.
          Reports \`shotsDir\` — ~/.my-command/shots/<repo>/<branch>/run-N/, this run's
          own directory in the device-wide keep, created either way, for whatever
          captures the running app. Outside the checkout, so the images survive any
          teardown, \`end\` or not.
  end     Remove the worktree for <name>, refusing when it has uncommitted changes,
          and unless HEAD is on origin or is the final commit of the branch's merged
          PR, which it reports as \`mergedPr\`. Processes rooted in the worktree are
          stopped, except the session that runs this and its own helpers.
          Reports the branch's keep as \`shotsKept\`. Anything a tool still wrote to
          .my-command/shots/ in the checkout is swept into a run directory of its own
          first, reported as \`shotsMigrated\`. Then it ages the keep out and reports
          that as \`shotsPruned\`. See \`shots prune\`. Before the reap it runs the
          \`stop\` command the worktree's run contract declares, inside the worktree,
          and reports it as \`stopped\` — null when the contract declares none.
          --force        Remove even with unpushed commits or a dirty tree.
          --no-stop      Skip the run contract's \`stop\`.
          --no-reap      Leave processes rooted in the worktree running. Skips
                         \`stop\` too, since stopping them is what it is for.
          --drop-shots   Delete this worktree's screenshots instead of keeping them.
  reap    Stop processes rooted in a worktree without removing it — the step
          ExitWorktree does not take. Names it by --branch or by --path.
  list    Report every registered worktree, each marked \`reclaimable\` when its
          branch has already merged into origin/<default-branch>.`;

const BOOTSTRAP = join('scripts', 'bootstrap-worktree.sh');

/** Branch names contain slashes; worktree directories should not. @param {string} branch */
function dirFor(branch) {
  return branch.replace(/[/\\]/g, '-');
}

/**
 * Settle the worktree's screenshots before the checkout goes.
 *
 * This run's own images are already in the keep, so nothing here is what makes them survive.
 * What is left is the sweep, and its strays land in a **fresh** run directory rather than in
 * this run's: they are some other run's images and this run's notes do not describe them.
 *
 * A slashed branch becomes **nested** directories, one per segment, rather than one
 * flattened name: git's ref namespace forbids a branch being both a ref and another
 * branch's directory prefix, so nesting cannot collide where flattening can.
 *
 * `drop` takes this worktree's runs out of the keep as well as the checkout — the flag asks
 * for the screenshots gone, and by now most of them are no longer in the checkout to delete.
 * @param {string} worktreePath @param {string} branch @param {boolean} drop
 * @returns {{shotsKept: string|null, shotsDropped: boolean, shotsMigrated: string|null}}
 */
function keepShots(worktreePath, branch, drop) {
  const from = shotsIn(worktreePath);
  const strays = existsSync(from) ? readdirSync(from) : [];
  const branchDir = keepDirFor(worktreePath, branch);

  if (drop) {
    rmSync(from, { recursive: true, force: true });
    for (const dir of openedRunDirs(worktreePath, branch)) {
      rmSync(dir, { recursive: true, force: true });
      pruneEmptyUp(dir, keepRoot());
    }
    return { shotsKept: null, shotsDropped: true, shotsMigrated: null };
  }

  /** @type {string|null} */
  let migrated = null;
  if (strays.length) {
    const { dir } = claimRun(worktreePath, branch);
    sweepInTree(worktreePath, dir);
    rmSync(from, { recursive: true, force: true });
    migrated = dir;
  }

  const kept = existsSync(branchDir) && keepContents(branchDir).newest !== null ? branchDir : null;
  return { shotsKept: kept, shotsDropped: false, shotsMigrated: migrated };
}

/** @param {string} cwd @returns {{branch: string|null, path: string, head: string}[]} */
function listWorktrees(cwd) {
  const out = must('git', ['worktree', 'list', '--porcelain'], { cwd });
  /** @type {{branch: string|null, path: string, head: string}[]} */
  const trees = [];
  /** @type {{branch: string|null, path: string, head: string}} */
  let current = { branch: null, path: '', head: '' };
  for (const line of lines(out)) {
    if (line.startsWith('worktree ')) current = { branch: null, path: line.slice(9), head: '' };
    else if (line.startsWith('HEAD ')) current.head = line.slice(5);
    else if (line.startsWith('branch ')) current.branch = line.slice(7).replace('refs/heads/', '');
    if (line.startsWith('branch ') || line === 'detached') trees.push(current);
  }
  return trees;
}

/**
 * Whether `branch`'s work is already on the default branch, and so whether the worktree
 * holding it can be removed without losing anything.
 *
 * `null` means "cannot be judged" rather than "no": a detached worktree has no branch
 * whose merge could be read, with no local `origin/<default>` there is nothing to compare
 * against, and a ref git cannot resolve answers neither way. `false` there would read as
 * live work and hide a reclaimable worktree.
 * @param {string} cwd
 * @param {string|null} branch
 * @param {string} fallback  The default branch, which is never its own reclaim candidate.
 * @param {string|null} against  The ref to compare with, or null when it is absent locally.
 * @returns {boolean|null}
 */
function isReclaimable(cwd, branch, fallback, against) {
  // Checked before `against`: the one answer needing no ref, and `requireBranch` already
  // refuses to target the default branch.
  if (branch === fallback) return false;
  if (against === null || branch === null) return null;
  const r = exec('git', ['merge-base', '--is-ancestor', `refs/heads/${branch}`, against], { cwd });
  // git exits 1 for "not an ancestor" but 128 when it cannot resolve the ref at all, so only
  // 1 is a real negative — anything else is another way of failing to judge.
  if (r.code === 0) return true;
  return r.code === 1 ? false : null;
}

/**
 * Every registered worktree, each marked with whether its branch has already merged.
 *
 * Deliberately offline: the comparison reads the remote-tracking ref already on disk rather
 * than fetching, so the answer is only as fresh as the last fetch (`begin` fetches).
 *
 * No size field on purpose: `du` overstates a worktree severalfold on APFS, since pnpm
 * clones package files from its store rather than copying them, so apparent size measures
 * the store rather than what removing the worktree would return.
 * @param {string} cwd
 */
function list(cwd) {
  const fallback = defaultBranch(cwd);
  const ref = `origin/${fallback}`;
  const present = exec('git', ['rev-parse', '--verify', `refs/remotes/${ref}^{commit}`], { cwd }).ok;
  const against = present ? ref : null;
  return {
    root: cwd,
    // null here with null throughout means fetch first, not that every branch is live.
    comparedWith: against,
    worktrees: listWorktrees(cwd).map((w) => ({ ...w, reclaimable: isReclaimable(cwd, w.branch, fallback, against) })),
  };
}

/**
 * Every process whose command line names `dir`, minus the session this runs in.
 * Matches on the command line rather than the working directory: a watcher's reloaded
 * child still carries the worktree path in argv, and `ps` is portable where a cwd scan
 * needs lsof.
 *
 * The session is this process, its ancestors, and any ancestor's process group, which covers
 * T3 Code's watchdog: a child of the agent that names the worktree. This process's own group is
 * not protected, so a server started by the calling script is still found.
 * @param {string} dir @returns {{pid: number, command: string}[]}
 */
function processesUnder(dir) {
  const listing = exec('ps', ['-eo', 'pid=,ppid=,pgid=,command=']);
  if (!listing.ok) return [];
  /** @type {Map<number, {pid: number, ppid: number, pgid: number, command: string}>} */
  const rows = new Map();
  for (const line of lines(listing.stdout)) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/);
    if (m) rows.set(Number(m[1]), { pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]), command: m[4] });
  }
  const own = new Set();
  const groups = new Set();
  for (let pid = process.pid; pid && !own.has(pid); pid = rows.get(pid)?.ppid ?? 0) {
    own.add(pid);
    groups.add(rows.get(pid)?.pgid);
  }
  groups.delete(rows.get(process.pid)?.pgid);
  return [...rows.values()]
    .filter((r) => !own.has(r.pid) && !groups.has(r.pgid) && r.command.includes(dir))
    .map((r) => ({ pid: r.pid, command: r.command }));
}

/** @param {number} pid @returns {boolean} */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Blocking sleep; the verb is synchronous throughout. @param {number} ms */
function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Stop everything still running out of `dir`. SIGTERM first, then SIGKILL after two
 * seconds for whatever ignored it.
 * @param {string} dir @returns {{pid: number, command: string, signal: string}[]}
 */
function reapProcesses(dir) {
  const found = processesUnder(dir);
  /** @type {{pid: number, command: string, signal: string}[]} */
  const reaped = [];
  for (const p of found) {
    try {
      process.kill(p.pid, 'SIGTERM');
      reaped.push({ ...p, signal: 'SIGTERM' });
    } catch {
      // Already gone, or not ours to signal.
    }
  }
  for (let waited = 0; waited < 2000 && reaped.some((p) => alive(p.pid)); waited += 100) sleep(100);
  for (const p of reaped) {
    if (!alive(p.pid)) continue;
    try {
      process.kill(p.pid, 'SIGKILL');
      p.signal = 'SIGKILL';
    } catch {
      // Exited between the liveness check and the signal.
    }
  }
  return reaped;
}

/** @param {import('../cli.mjs').Ctx} ctx */
export function run(ctx) {
  const sub = ctx.positionals[0];
  const cwd = repoRoot(ctx.cwd);
  if (sub === 'begin') return begin(ctx, cwd);
  if (sub === 'end') return end(ctx, cwd);
  if (sub === 'reap') return reap(ctx, cwd);
  if (sub === 'list') return list(cwd);
  throw new UsageError(`unknown subcommand \`${sub ?? ''}\` — expected begin, end, reap, or list`, { usage });
}

/**
 * Reap without removing the checkout — the step ExitWorktree's teardown lacks.
 * Targets `--path`, else the worktree registered for `--branch`.
 * @param {import('../cli.mjs').Ctx} ctx @param {string} cwd
 */
function reap(ctx, cwd) {
  const explicit = str(ctx.flags.path);
  let target = explicit ? resolve(explicit) : null;
  if (!target) {
    const branch = requireBranch(ctx, cwd);
    const tree = listWorktrees(cwd).find((w) => w.branch === branch);
    if (!tree) throw new ToolkitError(`no worktree checked out for branch ${branch}`, { branch });
    target = tree.path;
  }
  return { path: target, reaped: reapProcesses(target) };
}

/**
 * The repo's main checkout, the parent of the shared git dir. Worktrees go there so one
 * begun from inside another worktree never nests in it. A bare repo has no main checkout,
 * so the current root stands in.
 * @param {string} cwd @returns {string}
 */
export function mainCheckout(cwd) {
  const common = exec('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd });
  if (!common.ok || basename(common.stdout) !== '.git') return cwd;
  return dirname(common.stdout);
}

/** @param {import('../cli.mjs').Ctx} ctx @param {string} cwd */
function begin(ctx, cwd) {
  const branch = requireBranch(ctx, cwd);
  const existing = bool(ctx.flags.existing);
  const adopt = bool(ctx.flags.adopt);

  if ((existing || adopt) && str(ctx.flags.base) !== undefined) {
    throw new UsageError('--existing checks out a branch that already has a base; --base cannot apply', { usage });
  }

  // A host that made the checkout itself — T3 Code puts a thread's worktree under
  // ~/.t3/worktrees/ — leaves this run nothing to create, only the shots directory and the
  // bootstrap a fresh worktree would get. Adopting never fetches and never touches git.
  if (adopt) {
    const tree = listWorktrees(cwd).find((w) => w.branch === branch);
    if (!tree) throw new ToolkitError(`no worktree has ${branch} checked out to adopt`, { branch });
    return report(ctx, { path: tree.path, branch, base: null, fetched: false, existing: true, adopted: true });
  }

  // Fetch first: the worktree's base is only as fresh as the remote-tracking ref,
  // and a stale origin/<default> silently plants the branch on old code.
  const fetched = exec('git', ['fetch', 'origin'], { cwd });
  const path = join(mainCheckout(cwd), worktreesDir(resolveHost(str(ctx.flags.host))), dirFor(branch));

  if (existsSync(path)) throw new ToolkitError(`worktree path already exists: ${path}`, { path, branch });

  const hasLocal = exec('git', ['rev-parse', '--verify', `refs/heads/${branch}`], { cwd }).ok;

  if (existing) {
    const hasRemote = exec('git', ['rev-parse', '--verify', `refs/remotes/origin/${branch}`], { cwd }).ok;
    if (!hasLocal && !hasRemote) {
      throw new ToolkitError(`branch does not exist locally or on origin: ${branch}`, { branch });
    }
    // With no local ref, `git worktree add <path> <branch>` creates it from the
    // remote-tracking ref and sets up tracking.
    const added = exec('git', ['worktree', 'add', path, branch], { cwd });
    if (!added.ok) throw new ToolkitError('git worktree add failed', { code: added.code, stderr: added.stderr });
    return report(ctx, { path, branch, base: null, fetched: fetched.ok, existing: true });
  }

  const base = resolveBase(cwd, str(ctx.flags.base));
  if (hasLocal)
    throw new ToolkitError(`branch already exists: ${branch} — pass --existing to check it out`, { branch });

  const added = exec('git', ['worktree', 'add', path, '-b', branch, base.sha], { cwd });
  if (!added.ok) throw new ToolkitError('git worktree add failed', { code: added.code, stderr: added.stderr });
  return report(ctx, { path, branch, base, fetched: fetched.ok, existing: false });
}

/**
 * @param {import('../cli.mjs').Ctx} ctx
 * @param {{path: string, branch: string, base: {ref: string, sha: string} | null, fetched: boolean, existing: boolean, adopted?: boolean}} made
 */
function report(ctx, made) {
  const { path, branch } = made;

  // Both the created and the `--existing` path land here, so both get a run directory.
  const shotsDir = runDir(path, branch);

  // Check the script in the new worktree, which is where it runs. The main checkout can
  // disagree — the branch may add or drop the script relative to whatever is checked out
  // over there.
  const bootstrap = join(path, BOOTSTRAP);
  let bootstrapped = null;
  // On by default: a caller that forgets the flag gets a worktree with no env files linked,
  // which fails later and far from the cause.
  if (!bool(ctx.flags['no-bootstrap']) && existsSync(bootstrap)) {
    const r = exec('bash', [BOOTSTRAP], { cwd: path });
    bootstrapped = { ok: r.ok, code: r.code, output: r.ok ? undefined : [r.stdout, r.stderr].join('\n').slice(-4000) };
  }

  return {
    ...made,
    // The same absolute path as `path`, named for what the caller is supposed to do with it.
    // `path` alone was read as somewhere to *move the session to*: ten recorded runs answered
    // it with `EnterWorktree` and took a refusal that was certain, because a dispatched run's
    // working directory is already a repository root, which that tool declines outright. Every
    // one of them then worked by absolute path and finished fine. Saying so in the result puts
    // the answer where the mistake was made.
    workingRoot: path,
    // Where anything capturing the running app should write: this run's own directory in the
    // device-wide keep, which no teardown of this checkout can take with it.
    shotsDir,
    enterWorktree:
      'not needed — resolve every read, edit, commit and --cwd as an absolute path under ' +
      'workingRoot. EnterWorktree only moves the session, and it is refused outright when the ' +
      'session started at a repository root, which is every dispatched run.',
    // Reported either way so the caller knows whether the repo has its own bootstrap
    // or needs the generic install/env-symlink fallback.
    bootstrapScript: existsSync(bootstrap) ? BOOTSTRAP : null,
    bootstrapped,
  };
}

/**
 * The branch's merged PRs, or null when GitHub could not be read. GitHub keeps a PR's final
 * head commit after the branch is deleted.
 * @param {string} cwd @param {string} branch
 * @returns {{number: number, headRefOid: string}[] | null}
 */
function mergedPrs(cwd, branch) {
  const rows = ghJson(cwd, [
    'pr',
    'list',
    '--head',
    branch,
    '--state',
    'merged',
    '--limit',
    '20',
    '--json',
    'number,headRefOid',
  ]);
  return Array.isArray(rows) ? rows : null;
}

/** @param {import('../cli.mjs').Ctx} ctx @param {string} cwd */
function end(ctx, cwd) {
  const branch = requireBranch(ctx, cwd);
  const tree = listWorktrees(cwd).find((w) => w.branch === branch);
  if (!tree) throw new ToolkitError(`no worktree checked out for branch ${branch}`, { branch });

  const force = bool(ctx.flags.force);
  const remote = exec('git', ['rev-parse', '--verify', `refs/remotes/origin/${branch}`], { cwd });
  const local = exec('git', ['rev-parse', 'HEAD'], { cwd: tree.path });
  const pushed = remote.ok && local.ok && remote.stdout === local.stdout;
  const status = exec('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: tree.path, raw: true });
  // The toolkit's own untracked scratch is nobody's work. A device that ignores it never lists it.
  const changes = lines(status.stdout).filter(
    (l) => !DEVICE_IGNORE_PATTERNS.some((dir) => l.startsWith(`?? ${dir}`) || l.startsWith(`?? "${dir}`)),
  );
  // An unreadable status counts as dirty.
  const dirty = !status.ok || changes.length > 0;

  // GitHub deletes the remote branch at merge, so a merged branch is settled by its PR.
  /** @type {number | null} */
  let mergedPr = null;
  if (!pushed && !force) {
    const prs = mergedPrs(cwd, branch);
    mergedPr = (local.ok && prs?.find((pr) => pr.headRefOid === local.stdout)?.number) || null;
    if (mergedPr === null) {
      const why =
        prs === null
          ? 'its PR could not be read'
          : prs.length
            ? `it is not the final commit of merged PR #${prs[0].number}`
            : 'the branch has no merged PR';
      throw new ToolkitError(`refusing to remove: HEAD is not on origin and ${why} — push first, or pass --force`, {
        branch,
        path: tree.path,
        local: local.stdout,
        remote: remote.ok ? remote.stdout : null,
        mergedPrs: prs,
      });
    }
  }
  if (dirty && !force) {
    throw new ToolkitError('refusing to remove: uncommitted changes — commit them, or pass --force', {
      branch,
      path: tree.path,
      changes,
    });
  }

  const noReap = bool(ctx.flags['no-reap']);
  // Ahead of the reap: the repo's own teardown shuts its processes down in order and
  // releases what argv matching cannot see — ports, registrations, build output.
  const stopped = noReap || bool(ctx.flags['no-stop']) ? null : runStop(tree.path);

  // Before the removal, not after — a survivor outlives the directory silently.
  const reaped = noReap ? [] : reapProcesses(tree.path);

  // After the reap and before the removal: a survivor would race the sweep, and a removed
  // directory has nothing left to sweep. Past the refusals too, so a worktree that survives
  // keeps its screenshots.
  const shots = keepShots(tree.path, branch, bool(ctx.flags['drop-shots']));

  // git refuses to remove a worktree that holds untracked files. `clean` leaves tracked ones.
  exec('git', ['clean', '-fdxq', '--', ...DEVICE_IGNORE_PATTERNS], { cwd: tree.path });
  const args = ['worktree', 'remove', tree.path];
  if (force) args.push('--force');
  const removed = exec('git', args, { cwd });
  if (!removed.ok) throw new ToolkitError('git worktree remove failed', { code: removed.code, stderr: removed.stderr });
  exec('git', ['worktree', 'prune'], { cwd });

  return {
    removed: true,
    branch,
    path: tree.path,
    pushed,
    mergedPr,
    wasDirty: dirty,
    stopped,
    reaped,
    ...shots,
    shotsPruned: sweep(),
  };
}

/** A hung teardown script must not hold the removal hostage. */
const STOP_TIMEOUT_MS = 120_000;

/**
 * Run the `stop` command the worktree's own run contract declares, from inside it. Read
 * from the worktree rather than the main checkout, since the branch may add or change it.
 * A failure is reported, not thrown; the reap still runs after it.
 * @param {string} path
 * @returns {{command: string, ok: boolean, code: number, output?: string} | null}
 */
function runStop(path) {
  const command = String(runContract(path)?.stop ?? '').trim();
  if (!command) return null;
  const r = exec('bash', ['-c', command], { cwd: path, timeout: STOP_TIMEOUT_MS });
  return {
    command,
    ok: r.ok,
    code: r.code,
    output: r.ok ? undefined : [r.stdout, r.stderr].join('\n').slice(-4000),
  };
}

/**
 * Age the keep out, right after this teardown added to it — here rather than on a timer,
 * which would be device configuration somebody has to install. A prune that throws is
 * reported and swallowed, since failing a teardown over housekeeping strands the checkout.
 * @returns {object}
 */
function sweep() {
  try {
    const { removedCount, bytes, kept, maxAgeDays } = pruneKeep();
    return { removed: removedCount, bytes, kept, maxAgeDays };
  } catch (error) {
    return { removed: 0, error: error instanceof Error ? error.message : String(error) };
  }
}

/** @param {import('../cli.mjs').Ctx} ctx @param {string} cwd @returns {string} */
function requireBranch(ctx, cwd) {
  // `str` answers with the branch name or nothing: bare and absent both arrive undefined.
  const branch = str(ctx.flags.branch);
  if (!branch?.trim()) throw new UsageError('--branch is required', { usage });
  if (branch === defaultBranch(cwd)) throw new ToolkitError('refusing to target the default branch', { branch });
  return branch;
}
