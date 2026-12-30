// `shots record|resolve|read` — what a verification loop did, written beside the screenshots
// it took.
//
// `/verify` ends holding two facts nothing else can derive: the driver tier that ran and
// the verdict it reached. `pr` needs the tier to decide whether a branch's screenshots
// belong in its description, and by then the loop is over. So the loop records it in its own
// run directory in the keep, beside the images that round took, and the record travels with
// the images it describes because it never leaves them.
//
// `record` and `resolve` are two halves of one record, split because they know different
// things at different times. The loop knows which gates went red; it does not know whether
// this branch turned them red, and it never will — that is settled afterwards, by a fix that
// clears the failure or by a look at the default branch. So `record` writes each failure with
// its provenance unset and `resolve` writes the answer onto it later. ADR 0017 carries the
// reasoning; ADR 0007 is why both halves are a verb rather than a classifier question.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve as resolvePath } from 'node:path';
import { bool, list, str } from '../lib/flags.mjs';
import { run as exec, ToolkitError, UsageError } from '../lib/proc.mjs';
import { currentBranch, repoRoot } from '../lib/repo.mjs';
import {
  baselineOf,
  collectShots,
  describeRun,
  findShots,
  KEEP_MAX_AGE_DAYS,
  keepDirFor,
  noteFor,
  openRunDir,
  PROVENANCES,
  parseFailureNote,
  parseSawLines,
  parseShotNote,
  pruneKeep,
  readVerdict,
  resolveFailure,
  runDir,
  runsFor,
  TIERS,
  undescribedIn,
  VERDICT_FILE,
  VERDICTS,
  writeVerdict,
} from '../lib/shots.mjs';

export const usage = `shots dir
shots record --tier <tier> --verdict <verdict> [--dir <path>] [--rounds <n>] [--saw-file <path>] [--shot <note>]... [--gap <text>]... [--failure <note>]...
shots describe [--run <run-N>] [--saw-file <path>] [--shot <note>]...
shots resolve --failure <id> --provenance <provenance> [--note <text>]
shots read
shots prune [--max-age-days <n>] [--dry-run]

  dir     Report the directory to capture into before capturing: this workspace's open run
          directory under ~/.my-command/shots/<repo>/<branch>/, opened if none is. It is
          the same directory \`worktree begin\` reports as \`shotsDir\`, and the one place a
          run with no \`shotsDir\` in hand (\`--here\`, /artifact) asks for it.
  record  Write ${VERDICT_FILE} into this run's directory in the keep —
          ~/.my-command/shots/<repo>/<branch>/run-N/, the one \`worktree begin\` reported
          as \`shotsDir\` — recording the driver tier and verdict a verification loop
          ended on, the commit it ran on (\`HEAD\`, plus \`dirty\` when the checkout had
          uncommitted or untracked files), and what the verifier said it saw in each screenshot. Recording
          closes the run, so the next loop in this workspace opens its own directory
          rather than writing over this one.
          --tier <tier>       ${TIERS.join(' | ')}
          --dir <path>        A directory the screenshots were already saved into. Its
                              images are copied into the run directory before the record
                              is written, so they are counted and published. Refused for
                              an earlier run's directory in the keep.
          --verdict <v>       ${VERDICTS.join(' | ')}
          --rounds <n>        How many rounds the loop took.
          --saw-file <path>   The verifier's reply, or just its lines, saved as a file. Every
                              \`saw: <file> | <label> | <sentence>\` line becomes a shot's
                              read-back and every \`gap: <text>\` line a gap, exactly as
                              written; other lines are ignored. The way to carry a long
                              round's lines through without retyping one.
          --shot <note>       One per screenshot: "<file> | <label> | <one sentence>", the
                              payload of the verifier's own \`saw:\` line. The label names
                              what the shot is and the sentence says what it proves, or
                              that it proves nothing. Repeatable, and wins over a
                              \`--saw-file\` line for the same file.
          --gap <text>        One thing this round could not prove. Repeatable.
          --failure <note>    One per failure this round hit: "<gate> | <what it said>".
                              Each is stored with an id derived from those two parts and a
                              provenance of null — nothing at record time knows whether the
                              branch caused it, so nothing here claims to. Repeatable.
          Refused, with nothing written, while any image in the run has no line: the
          answer lists each one by absolute path under \`undescribed\`. Open each image
          there, write its line from what it shows, and record again.
  describe Add a read-back line to a run that is already recorded, for an image its record
          missed. \`<file>\` is the image's absolute path in the keep, \`run-N/<name>\`, or a
          bare name in \`--run\` (default: the newest recorded run). A line for a file that
          has one replaces it. Reports the images still \`undescribed\` on the branch.
  resolve Give one recorded failure its provenance, once somebody has established it: the
          branch introduced it and fixing the branch cleared it, or the gate was already
          red on the default branch. Every record on this branch carrying that id is
          updated, so a failure that survived four rounds reads the same in all four.
          --failure <id>      The id \`record\` derived, as \`shots read\` reports it.
          --provenance <p>    ${PROVENANCES.join(' | ')}
          --note <text>       Why it was settled that way, in your own words.
  read    Report the recorded verdict and the screenshots found for this branch, across
          every run directory under ~/.my-command/shots/<repo>/<branch>/ and the live
          workspace alike. A screenshot is named for the run it came from.
          \`undescribed\` lists, by absolute path, every image in a recorded run that has
          no label, which is what \`describe\` is waiting on.
          \`runs\` breaks that down one entry per run directory, newest first, each with
          its tier, verdict, every image by absolute path with the label and sentence its
          own run recorded, and the failures it recorded. \`unresolved\` lists the failure
          ids across the branch that nobody has given a provenance yet, which is what
          \`resolve\` is waiting on. \`baseline\` is the newest of those that is not the run
          still open here and did photograph something, or null on a branch nobody has
          verified before. That is what a fresh round is handed to compare against.
  prune   Drop the run directories in ~/.my-command/shots/ whose newest file is older
          than the cutoff, images and verdict file together. The run ages out, not the
          branch, so a stale round goes without taking a fresh one on the same branch
          with it. \`worktree end\` runs this itself, so it rarely needs calling by hand.
          --max-age-days <n>  How old a run's newest file may be. Default ${KEEP_MAX_AGE_DAYS}.
          --dry-run           Report what would go and remove nothing.

\`pr\` embeds a branch's screenshots when this record says a **browser** tier took them, or
the \`http\` tier rendered its exchanges and recorded at least one \`--shot\` read-back —
the verdict itself never gates it, since a red loop's screenshots are the ones a reviewer
most needs. \`pr\` posts no comment while any screenshot in it has no line, and names each
under \`shotsUnlabelled\`. A branch with screenshots and no record attaches none and says so.`;

/**
 * One of `allowed`, or a usage error naming the whole vocabulary. A tier spelled wrong
 * records cleanly and then withholds the screenshots silently.
 * @param {string | undefined} value @param {string} flag @param {string[]} allowed
 * @returns {string}
 */
function oneOf(value, flag, allowed) {
  if (!value) throw new UsageError(`--${flag} is required`, { usage });
  if (!allowed.includes(value)) {
    throw new UsageError(`--${flag} must be one of ${allowed.join(', ')} (got \`${value}\`)`, { usage });
  }
  return value;
}

/** @param {import('../cli.mjs').Ctx} ctx */
export function run(ctx) {
  const action = ctx.positionals[0];

  // `prune` reads the device-wide keep, so it answers from outside a repository too.
  if (action === 'prune') return prune(ctx);
  if (action === 'dir') return dir(repoRoot(ctx.cwd));
  if (action === 'record') return record(ctx, repoRoot(ctx.cwd));
  if (action === 'describe') return describe(ctx, repoRoot(ctx.cwd));
  if (action === 'resolve') return resolve(ctx, repoRoot(ctx.cwd));
  if (action === 'read') return read(repoRoot(ctx.cwd));
  throw new UsageError(action ? `unknown action \`${action}\`` : 'an action is required', { usage });
}

/** @param {import('../cli.mjs').Ctx} ctx */
function prune(ctx) {
  const given = str(ctx.flags['max-age-days']);
  const maxAgeDays = given === undefined ? KEEP_MAX_AGE_DAYS : Number(given);
  if (!Number.isFinite(maxAgeDays) || maxAgeDays < 0) {
    throw new UsageError(`--max-age-days must be a non-negative number (got \`${given}\`)`, { usage });
  }
  return pruneKeep({ maxAgeDays, dryRun: bool(ctx.flags['dry-run']) });
}

/** @param {string} cwd */
function dir(cwd) {
  const branch = currentBranch(cwd);
  const opened = openRunDir(cwd, branch) === null;
  return { branch, shotsDir: runDir(cwd, branch), opened };
}

/** Whether `child` is `parent` or sits under it. @param {string} parent @param {string} child */
function within(parent, child) {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * The `--dir` a caller captured into, resolved and checked, or undefined when none was given.
 *
 * An earlier run's directory is refused: its images were published with that run, and
 * copying them into this one posts them a second time.
 * @param {import('../cli.mjs').Ctx} ctx @param {string} cwd @param {string} branch
 * @returns {string | undefined}
 */
function captureDir(ctx, cwd, branch) {
  const given = str(ctx.flags.dir);
  if (given === undefined) return undefined;
  const from = resolvePath(ctx.cwd, given);
  if (!existsSync(from) || !statSync(from).isDirectory()) {
    throw new UsageError(`--dir must name an existing directory (got \`${given}\`)`, { usage });
  }
  const real = realpathSync(from);
  const open = openRunDir(cwd, branch);
  // Already the run directory, or inside it: those images are counted without a copy.
  if (open && within(realpathSync(open), real)) return undefined;
  const branchDir = keepDirFor(cwd, branch);
  if (existsSync(branchDir) && within(realpathSync(branchDir), real)) {
    throw new UsageError(
      `--dir \`${given}\` is an earlier run's directory in the keep; its images were published with that run`,
      { usage },
    );
  }
  return from;
}

/**
 * The commit a round verified, which is what `pr` ties the published evidence to. Read here
 * because nothing later can: `/clean` commits after the loop, so the PR head has moved on.
 * A new file counts as a change, except the toolkit's own `.my-command/`.
 * @param {string} cwd @returns {{commit?: string, dirty?: boolean}}
 */
function verifiedCommit(cwd) {
  const head = exec('git', ['rev-parse', '--verify', 'HEAD'], { cwd });
  if (!head.ok) return {};
  const changes = exec('git', ['status', '--porcelain', '--', '.', ':(exclude).my-command'], { cwd });
  return changes.ok && changes.stdout ? { commit: head.stdout, dirty: true } : { commit: head.stdout };
}

/** @param {import('../cli.mjs').Ctx} ctx @param {string} cwd */
function record(ctx, cwd) {
  const branch = currentBranch(cwd);
  const from = captureDir(ctx, cwd, branch);
  const rounds = str(ctx.flags.rounds);
  /** @type {import('../lib/shots.mjs').Verdict} */
  const record = {
    tier: oneOf(str(ctx.flags.tier), 'tier', TIERS),
    verdict: oneOf(str(ctx.flags.verdict), 'verdict', VERDICTS),
    branch,
    recordedAt: new Date().toISOString(),
  };
  if (rounds) record.rounds = Number(rounds);
  Object.assign(record, verifiedCommit(cwd));

  const given = givenNotes(ctx);
  const notes = given.notes;
  if (notes.length) record.shots = notes;
  const flagged = list(ctx.flags.gap)
    .map((gap) => gap.trim())
    .filter(Boolean);
  const gaps = [...new Set([...given.gaps, ...flagged])];
  if (gaps.length) record.gaps = gaps;

  // One entry per distinct failure. Two `--failure` values that describe the same failure
  // derive the same id, so a round that reports it twice records it once.
  /** @type {Map<string, import('../lib/shots.mjs').FailureNote>} */
  const byId = new Map();
  for (const value of list(ctx.flags.failure)) {
    const failure = parseFailureNote(value);
    if (!failure) {
      throw new UsageError(`--failure must read "<gate> | <what it said>" (got \`${value}\`)`, { usage });
    }
    byId.set(failure.id, failure);
  }
  const failures = [...byId.values()];
  if (failures.length) record.failures = failures;

  // Refused before the write, since a written record hides the gap until `pr`.
  const check = (/** @type {string} */ dir) => {
    const missing = collectShots(dir).filter((name) => !noteFor(notes, name));
    if (!missing.length) return;
    throw new ToolkitError(
      `${missing.length} screenshot(s) in the run have no "<file> | <label> | <sentence>" line, so nothing was recorded`,
      {
        undescribed: missing.map((name) => resolvePath(dir, name)),
        shotsDir: dir,
        hint: 'carry every saw: line over with --saw-file; for an image still listed, open it at that path, write its label and one sentence from what it shows as --shot, and record again',
      },
    );
  };
  const { file, dir, run, adopted } = writeVerdict(cwd, branch, record, { from, check });
  const shots = collectShots(dir);
  const unmatched = notes.filter((note) => !shots.some((name) => noteFor([note], name))).map((note) => note.name);
  /** @type {Record<string, unknown>} */
  const answer = {
    recorded: file,
    branch,
    run,
    shots: shots.length,
    described: notes.length,
    unmatched,
    adopted,
    // Every one of them unresolved, by construction. Returned so the caller has the ids to
    // hand back to `resolve` without reading the record off disk to find them.
    failures,
    shotsDir: dir,
  };
  // Images saved outside the run directory and recorded without `--dir` count as nothing.
  if (shots.length === 0 && notes.length) {
    answer.hint = `no image in ${dir}; pass --dir <where they were saved>, or capture into \`shots dir\` first`;
  }
  return answer;
}

/**
 * The `saw:` payloads a call carries, as given: the `--saw-file` lines first, then each
 * `--shot`. Raw rather than parsed, because `describe` reads the run off the path in front of
 * the filename and the parse keeps only the basename.
 * @param {import('../cli.mjs').Ctx} ctx @returns {{raws: string[], gaps: string[]}}
 */
function givenLines(ctx) {
  /** @type {string[]} */
  const raws = [];
  /** @type {string[]} */
  let gaps = [];
  const sawFile = str(ctx.flags['saw-file']);
  if (sawFile) {
    const path = resolvePath(ctx.cwd, sawFile);
    if (!existsSync(path))
      throw new UsageError(`--saw-file must name an existing file (got \`${sawFile}\`)`, { usage });
    const parsed = parseSawLines(readFileSync(path, 'utf8'));
    if (parsed.bad.length) {
      throw new UsageError(
        `--saw-file has saw: lines short of "<file> | <label> | <sentence>": ${parsed.bad.join('; ')}`,
        { usage },
      );
    }
    raws.push(...parsed.raws);
    gaps = parsed.gaps;
  }
  raws.push(...list(ctx.flags.shot));
  return { raws, gaps };
}

/**
 * The read-back lines a call carries, one per file, the last line for a file winning: the
 * caller passes the latest round's read-back, and an earlier line for the same shot is
 * superseded.
 * @param {import('../cli.mjs').Ctx} ctx
 * @returns {{notes: import('../lib/shots.mjs').ShotNote[], gaps: string[]}}
 */
function givenNotes(ctx) {
  const { raws, gaps } = givenLines(ctx);
  /** @type {Map<string, import('../lib/shots.mjs').ShotNote>} */
  const byName = new Map();
  for (const raw of raws) {
    const note = parseShotNote(raw);
    if (!note) {
      throw new UsageError(`--shot must read "<file> | <label> | <description>" (got \`${raw}\`)`, { usage });
    }
    byName.delete(note.name);
    byName.set(note.name, note);
  }
  return { notes: [...byName.values()], gaps };
}

/**
 * The run a `describe` line names: the first directory of its path when that is a run in the
 * branch's keep, `fallback` otherwise.
 * @param {string} raw @param {string} branchDir @param {string | undefined} fallback
 * @returns {string | undefined}
 */
function runNamed(raw, branchDir, fallback) {
  const path = raw.split('|')[0].trim();
  const rel = isAbsolute(path) ? relative(branchDir, path) : path;
  const first = rel.split('/')[0];
  return /^run-\d+$/.test(first) ? first : fallback;
}

/** @param {import('../cli.mjs').Ctx} ctx @param {string} cwd */
function describe(ctx, cwd) {
  const branch = currentBranch(cwd);
  const branchDir = keepDirFor(cwd, branch);
  const runs = runsFor(cwd, branch);
  const fallback = str(ctx.flags.run) ?? runs.find((entry) => entry.tier)?.run;
  const { raws } = givenLines(ctx);
  if (!raws.length) throw new UsageError('describe needs at least one --shot or a --saw-file', { usage });

  /** @type {Map<string, import('../lib/shots.mjs').ShotNote[]>} */
  const byRun = new Map();
  for (const raw of raws) {
    const note = parseShotNote(raw);
    if (!note) {
      throw new UsageError(`--shot must read "<file> | <label> | <description>" (got \`${raw}\`)`, { usage });
    }
    const run = runNamed(raw, branchDir, fallback);
    if (!run) throw new UsageError(`no recorded run on ${branch} to describe \`${note.name}\` in`, { usage });
    if (!runs.some((entry) => entry.run === run && entry.tier)) {
      throw new UsageError(`${run} has no record yet; pass the line to \`shots record\` instead`, { usage });
    }
    byRun.set(run, [...(byRun.get(run) ?? []), note]);
  }

  const described = [...byRun.entries()].map(([run, notes]) => describeRun(cwd, branch, run, notes));
  return { branch, described, undescribed: undescribedIn(runsFor(cwd, branch)) };
}

/** @param {import('../cli.mjs').Ctx} ctx @param {string} cwd */
function resolve(ctx, cwd) {
  const branch = currentBranch(cwd);
  const id = str(ctx.flags.failure);
  if (!id) throw new UsageError('--failure is required', { usage });
  const provenance = oneOf(str(ctx.flags.provenance), 'provenance', PROVENANCES);
  const note = str(ctx.flags.note)?.trim();

  const resolved = resolveFailure(cwd, branch, id, provenance, note || undefined);
  if (!resolved.updated.length) {
    const known = resolved.known.length ? resolved.known.join(', ') : 'none — no failure was ever recorded';
    throw new UsageError(`no failure \`${id}\` on ${branch}. Recorded here: ${known}`, { usage });
  }
  return { branch, ...resolved };
}

/** @param {string} cwd */
function read(cwd) {
  const branch = currentBranch(cwd);
  const runs = runsFor(cwd, branch);
  const verdict = readVerdict(cwd, branch);
  return {
    branch,
    verdict,
    // Every image a recorded run left without a label, which `pr` will not publish.
    undescribed: undescribedIn(runs),
    // The run still open here, if one is. A workspace whose loop already recorded has none,
    // and its screenshots are found by branch below rather than by this path.
    shotsDir: openRunDir(cwd, branch),
    // Named for the run each came from, since two runs can hold the same filename.
    shots: findShots(cwd, branch).map((s) => s.name),
    runs,
    // The failures still waiting on somebody to say where they came from. Read off the merged
    // verdict, so a failure resolved in any one run counts as resolved here.
    unresolved: (verdict?.failures ?? []).filter((failure) => !failure.provenance).map((failure) => failure.id),
    // What a fresh round compares itself against.
    baseline: baselineOf(runs),
  };
}
