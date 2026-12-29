// `deploy-check` — whether the deploy a merged PR started has finished, read from GitHub.
//
// The limit counts from the merge, not from this call: the deploy runs on GitHub while the
// caller does other work, so a caller that comes back later has less left to wait for. It
// never starts, retries or changes anything.
import { str } from '../lib/flags.mjs';
import { ghJson } from '../lib/gh.mjs';
import { asRecord, recordOrEmpty } from '../lib/json.mjs';
import { run as exec, lines, UsageError } from '../lib/proc.mjs';

export const usage = `deploy-check --pr <number> [--limit <seconds>] [--workflow <file>]

Find the GitHub Actions runs a merged PR's merge commit started, wait for the ones that
deploy, and print one \`status\`:

  passed     Every deploy finished and succeeded. \`live\` is true.
  failed     A deploy failed. \`failedStep\` names the job and step.
  replaced   A newer deploy that contains this commit took over. \`by\` names it, and \`live\` is
             true only when it succeeded.
  running    Not finished at the limit, or waiting for a person's approval.
  none       Nothing to wait for. \`reason\` says why: not merged yet, no workflow deploys, or
             this commit started no deploy.
  unknown    GitHub could not be read, so the deploy was not checked.

A run deploys when its workflow, a job or a step is named for it. \`matched\` lists those names.

  --limit      Seconds after the merge to stop waiting. Default 300. 0 reads once.
  --workflow   Treat this workflow file as the deploy, where no name says so.`;

/** Publishing test results, a report or an artifact is not a deploy. */
const DEPLOY =
  /(?<![a-z])(?:re)?(?:deploy(?:s|ed|ing|ments?)?|publish(?![\w ()-]*(?<![a-z])(?:tests?|results?|reports?|coverage|artifacts?)(?![a-z]))|rollout)(?![a-z])/i;
const LIMIT_S = 300;
const POLL_MS = 10_000;
/** How long GitHub may take to start a run after a merge, or after the run it follows. */
const START_MS = 45_000;

/**
 * @typedef {Record<string, unknown>} Row
 * @typedef {object} Verdict
 * @property {'pending' | 'passed' | 'failed' | 'cancelled' | 'skipped'} state
 * @property {string[]} matched
 * @property {string | null} failedStep
 * @property {string | null} alsoFailed  What failed in a run whose deploy succeeded.
 *
 * @typedef {object} Source  Where the facts come from, so a test can answer instead of GitHub.
 *   Each throws `Unread` when GitHub does not answer, so a failed request never reads as a fact.
 * @property {() => Row[]} runs
 * @property {(run: Row) => Row[]} jobs
 * @property {(run: Row) => Row[]} newer
 * @property {(sha: string) => boolean} contains
 * @property {() => number} now
 * @property {(ms: number) => Promise<void>} sleep
 *
 * @typedef {{workflows: Map<string, string> | null, only: string, mergedAt: number}} About
 */

/** GitHub did not answer. The message says for what. */
export class Unread extends Error {}

const text = (/** @type {unknown} */ v) => String(v ?? '');
const rows = (/** @type {unknown} */ v) => (Array.isArray(v) ? v.map(recordOrEmpty) : []);
const file = (/** @type {Row} */ run) => text(run.path).replace(/@.*$/, '');
const FAILED = new Set(['failure', 'timed_out', 'startup_failure']);

/** The first job that failed, with its step. @param {Row[]} jobs */
function failedStepOf(jobs) {
  const job = jobs.find((j) => FAILED.has(text(j.conclusion)));
  if (!job) return null;
  const step = rows(job.steps).find((s) => FAILED.has(text(s.conclusion)));
  return step ? `${job.name} / ${step.name}` : text(job.name);
}

/**
 * What one workflow run says about the deploy, or null when it has none.
 * @param {Row} run @param {Row[]} jobs @param {string} only a workflow file named by the caller
 * @returns {Verdict | null}
 */
export function verdictOf(run, jobs, only) {
  const named = only ? file(run).endsWith(only) : DEPLOY.test(`${run.name} ${file(run).split('/').pop()}`);
  // The deploy itself: whole jobs, or only the steps named for it.
  const parts = jobs.flatMap((job) => {
    if (named || DEPLOY.test(text(job.name))) return [{ name: text(job.name), ended: text(job.conclusion) }];
    return rows(job.steps)
      .filter((s) => DEPLOY.test(text(s.name)) && !text(s.name).startsWith('Post '))
      .map((s) => ({ name: `${job.name} / ${s.name}`, ended: text(s.conclusion) }));
  });
  const base = { matched: named ? [text(run.name)] : parts.map((p) => p.name), failedStep: null, alsoFailed: null };
  if (run.status !== 'completed') return { ...base, state: 'pending' };
  if (!named && !parts.length) return null;
  if (run.conclusion === 'cancelled') return { ...base, state: 'cancelled' };
  const ran = parts.filter((p) => p.ended !== 'skipped');
  const deployed = ran.length > 0 && ran.every((p) => p.ended === 'success');
  const broke = failedStepOf(jobs);
  if (deployed) return { ...base, state: 'passed', alsoFailed: broke };
  // A test that fails before the deploy job leaves that job skipped, and nothing deployed.
  if (ran.length || FAILED.has(text(run.conclusion))) {
    return { ...base, state: 'failed', failedStep: broke ?? `${run.name}: ${run.conclusion}` };
  }
  return { ...base, state: 'skipped' };
}

const brief = (/** @type {Row} */ run) => ({ workflow: run.name, url: run.html_url, sha: run.head_sha });

/**
 * One reading. `wait` is true while a later reading could still change the answer.
 * @param {Source} from @param {About} about
 */
export function read(from, about) {
  try {
    return reading(from, about);
  } catch (error) {
    if (!(error instanceof Unread)) throw error;
    return { wait: true, status: 'unknown', live: false, reason: `GitHub did not answer for ${error.message}` };
  }
}

/** @param {Source} from @param {About} about */
function reading(from, about) {
  const { workflows, only } = about;
  const all = from.runs();
  const judge = (/** @type {Row} */ run) => verdictOf(run, run.status === 'completed' ? from.jobs(run) : [], only);
  const started = all.filter((r) => !text(r.event).startsWith('pull_request'));
  const judged = started.flatMap((run) => {
    // A workflow whose file never mentions a deploy has no job worth asking for.
    const source = workflows?.get(file(run)) ?? text(run.name);
    const could = only ? file(run).endsWith(only) : !workflows || DEPLOY.test(`${source} ${run.name} ${file(run)}`);
    const verdict = could ? judge(run) : null;
    return verdict ? [{ run, ...verdict }] : [];
  });
  const out = {
    matched: [...new Set(judged.flatMap((j) => j.matched))],
    runs: judged.map((j) => ({ ...brief(j.run), state: j.state })),
  };

  const ended = judged.find((j) => j.state === 'failed') ?? judged.find((j) => j.state === 'cancelled');
  if (ended) {
    const later = from
      .newer(ended.run)
      .filter((r) => text(r.created_at) > text(ended.run.created_at) && from.contains(text(r.head_sha)))
      .map((run) => ({ run, verdict: judge(run) }));
    const by =
      later.find((l) => l.verdict?.state === 'passed') ?? later.find((l) => l.verdict?.state === 'pending') ?? null;
    const own =
      ended.state === 'failed'
        ? `this commit's own deploy failed at ${ended.failedStep}`
        : "this commit's own deploy was cancelled";
    if (by) {
      const live = by.verdict?.state === 'passed';
      return {
        ...out,
        wait: !live,
        status: 'replaced',
        live,
        reason: `${own}, and a newer deploy that contains it ${live ? 'passed' : 'is still running'}`,
        failedStep: ended.failedStep,
        by: { ...brief(by.run), state: by.verdict?.state },
      };
    }
    const broken = later.find((l) => l.verdict?.state === 'failed');
    return {
      ...out,
      wait: false,
      status: 'failed',
      live: false,
      reason: `${own}, and ${broken ? 'so did a newer one that contains it' : 'no newer deploy contains it'}`,
      failedStep: ended.failedStep ?? broken?.verdict?.failedStep ?? null,
      url: (ended.failedStep ? ended : (broken ?? ended)).run.html_url,
    };
  }

  const pending = judged.filter((j) => j.state === 'pending');
  if (pending.length) {
    const approval = pending.every((j) => j.run.status === 'waiting');
    const reason = approval ? 'the deploy waits for a person to approve it' : 'the deploy has not finished';
    return { ...out, wait: !approval, status: 'running', live: false, reason };
  }
  if (judged.some((j) => j.state === 'passed')) {
    const alsoFailed = judged.find((j) => j.alsoFailed)?.alsoFailed ?? null;
    return { ...out, wait: false, status: 'passed', live: true, reason: "this commit's deploy succeeded", alsoFailed };
  }

  const busy = started.some((r) => r.status !== 'completed');
  const lastMove = Math.max(about.mergedAt, ...started.map((r) => Date.parse(text(r.updated_at)) || 0));
  if (busy || from.now() - lastMove < START_MS) {
    const reason = 'no deploy has started yet, and one still could';
    return { ...out, wait: true, status: 'running', live: false, reason };
  }
  const names = [...new Set(started.map((r) => text(r.name)))].join(', ');
  const reason = judged.length
    ? 'the deploy was skipped for this commit'
    : `this commit started no deploy${names ? `, only: ${names}` : ''}`;
  return { ...out, wait: false, status: 'none', live: false, reason };
}

/**
 * Read until the answer is final or the limit passes.
 * @param {Source} from @param {About} about @param {number} limitMs counted from the merge
 */
export async function follow(from, about, limitMs) {
  for (;;) {
    const { wait, ...answer } = read(from, about);
    const left = about.mergedAt + limitMs - from.now();
    if (!wait || left <= 0) return { ...answer, atLimit: wait };
    await from.sleep(Math.min(POLL_MS, left));
  }
}

/** The workflow files at a commit, or null when this checkout does not have it. @param {string} cwd @param {string} sha */
function workflowsAt(cwd, sha) {
  const listed = exec('git', ['ls-tree', '-r', '--name-only', '--full-tree', sha, '.github/workflows'], { cwd });
  if (!listed.ok) return null;
  const paths = lines(listed.stdout).filter((path) => /\.ya?ml$/.test(path));
  const source = (/** @type {string} */ path) => exec('git', ['show', `${sha}:${path}`], { cwd }).stdout;
  return new Map(paths.map((path) => [path, source(path).replace(/(^|\s)#.*$/gm, '$1')]));
}

/** @param {import('../cli.mjs').Ctx} ctx */
export async function run(ctx) {
  const pr = str(ctx.flags.pr);
  if (!pr || !/^\d+$/.test(pr)) throw new UsageError('pass --pr <number>');
  const limit = Number(str(ctx.flags.limit) ?? LIMIT_S);
  if (!(limit >= 0)) throw new UsageError('--limit takes a number of seconds');
  const only = str(ctx.flags.workflow)?.split('/').pop() ?? '';
  const { cwd } = ctx;

  const view = asRecord(ghJson(cwd, ['pr', 'view', pr, '--json', 'state,mergeCommit,mergedAt,baseRefName']));
  if (!view) return { pr: Number(pr), status: 'unknown', live: false, reason: 'GitHub did not answer for this PR' };
  const sha = text(recordOrEmpty(view.mergeCommit).oid);
  if (view.state !== 'MERGED' || !sha) {
    return { pr: Number(pr), status: 'none', live: false, reason: 'the PR is not merged yet' };
  }
  const merged = { pr: Number(pr), sha, branch: text(view.baseRefName) };
  const workflows = workflowsAt(cwd, sha);
  if (!only && workflows && ![...workflows].some((entry) => DEPLOY.test(entry.join(' ')))) {
    return { ...merged, status: 'none', live: false, reason: 'no GitHub Actions workflow here deploys' };
  }

  const api = (/** @type {string} */ path, /** @type {string} */ what) => {
    const got = asRecord(ghJson(cwd, ['api', `repos/{owner}/{repo}/${path}`]));
    if (!got) throw new Unread(what);
    return got;
  };
  const onBranch = `branch=${encodeURIComponent(merged.branch)}&per_page=20`;
  /** @type {Map<string, boolean>} */
  const contains = new Map([[sha, true]]);
  /** @type {Source} */
  const github = {
    runs: () => rows(api(`actions/runs?head_sha=${sha}&per_page=100`, 'the runs of this commit').workflow_runs),
    jobs: (r) => rows(api(`actions/runs/${r.id}/jobs?per_page=100`, `the jobs of ${r.name}`).jobs),
    newer: (r) =>
      rows(api(`actions/workflows/${r.workflow_id}/runs?${onBranch}`, `newer runs of ${r.name}`).workflow_runs),
    contains: (head) => {
      if (!contains.has(head)) {
        contains.set(head, api(`compare/${sha}...${head}`, `whether ${head} contains this commit`).status === 'ahead');
      }
      return contains.get(head) ?? false;
    },
    now: Date.now,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  };
  const mergedAt = Date.parse(text(view.mergedAt)) || Date.now();
  return { ...merged, ...(await follow(github, { workflows, only, mergedAt }, limit * 1000)) };
}
