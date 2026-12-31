// A branch's verification evidence as a GitHub pull request artifact.
//
// An artifact is a Markdown document on the PR's Artifacts tab, versioned by name and attached
// to a commit. `pr` publishes one named `verification`, through the `gh pr-artifact` extension,
// which uploads each `--attach` file and rewrites the body's reference to it. The screenshot
// comment in `shots.mjs` is the fallback. ADR 0037 and ADR 0038 carry the reasoning.
//
// GitHub's default list hides an artifact whose commit is not the PR head. So the artifact is
// attached to the head, and `evidence` moves it there after a later push. The commit that was
// verified is a separate fact, and the document and the PR body line state it in words: which
// commit, and where it stands from a head they name by id, so the sentence is still true once
// that head is an old one. A move rewrites that sentence and keeps the uploaded files' URLs.
//
// Two more facts about the API were measured rather than documented. It accepts any commit id.
// And every upload mints a new URL, so an unchanged run is recognised by a digest in the
// document, never by comparing bodies.
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { ghWrite, isWrongIdentity, ownerToken, restCall } from './gh.mjs';
import { run as exec } from './proc.mjs';
import {
  cellText,
  findShots,
  groupShots,
  isPublishable,
  keepDirFor,
  noteFor,
  probeAttachment,
  provenanceOf,
  readVerdict,
  readVerdicts,
  renderShots,
  runOf,
  stageFiles,
  VIDEO_EXT,
  verifyRendered,
} from './shots.mjs';

/** The artifact's name on the PR. Publishing under it again adds a version. */
export const ARTIFACT_NAME = 'verification';

/** The one command that installs the extension. Printed, never run. */
export const EXTENSION_INSTALL_HINT = 'gh extension install github/gh-pr-artifact';

/** How many files one publish accepts, and how large its one video may be. */
const ATTACH_LIMIT = 50;
const VIDEO_LIMIT_BYTES = 100 * 1024 * 1024;

const MARKER_RE = /<!-- my-command-verification ([0-9a-f]+) -->/;
const COMMIT_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const ATTACHMENT_LINE = /^https:\/\/github\.com\/user-attachments\/assets\/\S+$/m;
const RECORDING_HEADING = '\n## Recording\n';
const RECORDING_REFUSED = 'GitHub did not accept the recording.';

/** Ends the document's sentence on where the verified commit stands from the head. */
const POSITION_MARKER = '<!-- my-command-verified-at -->';
const POSITION_LINE = /^\*\*Verified at [0-9a-f]{7}, (.+ \(([0-9a-f]{7})\))\.\*\* .*<!-- my-command-verified-at -->$/m;
const FAILURES_HEADING = '## Recorded failures';
/** The document's first table row, whose last cell is the full id of the verified commit. */
const VERIFIED_ROW = /^\| `[^`]*` \| `[^`]*` \| [^|]* \| ([0-9a-f]{40}|[0-9a-f]{64}) \|$/m;

/**
 * Whether the `gh pr-artifact` extension is on this device. Read from `gh extension list`,
 * which is local and never offers to install anything.
 * @param {(args: string[]) => {ok: boolean, stdout: string}} [gh]
 * @returns {{installed: boolean, version: string | null, hint: string | null}}
 */
export function prArtifactExtension(gh = (args) => exec('gh', args)) {
  const listed = gh(['extension', 'list']);
  const row = listed.ok
    ? listed.stdout.split('\n').find((line) => /^(?:gh )?pr-artifact$/.test(line.split('\t')[0].trim()))
    : undefined;
  if (row === undefined) return { installed: false, version: null, hint: EXTENSION_INSTALL_HINT };
  return { installed: true, version: row.split('\t')[2]?.trim() || null, hint: null };
}

/**
 * @typedef {object} ArtifactPlan
 * @property {{name: string, path: string}[]} files  The screenshots, in document order.
 * @property {{name: string, path: string} | null} recording  The clean pass, when the newest run is green and it has one.
 * @property {{name: string, path: string}[]} unlabelled  Files no record describes.
 * @property {string[]} runs         The run the images came from, as a comment marker names it.
 * @property {string[]} leftOut      Other recorded runs whose images this document does not carry.
 * @property {string} tier
 * @property {string} verdict
 * @property {number} [rounds]
 * @property {string | null} commit  The full id of the commit that was verified.
 * @property {boolean} dirty        The checkout held uncommitted changes, so the commit is not all of it.
 * @property {string} digest
 * @property {(url: (name: string) => string) => string} render  The document, given where each file is.
 * @property {string} [warning]
 */

/** The verifier's one video of the whole feature, which it saves once a round is green. */
const CLEAN_PASS = 'clean-pass';

/** The clean pass recording in a run directory, or null. @param {string} dir @param {string} run */
function cleanPass(dir, run) {
  if (!existsSync(dir)) return null;
  const found = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => {
      const ext = extname(entry.name);
      return entry.isFile() && VIDEO_EXT.has(ext.toLowerCase()) && basename(entry.name, ext) === CLEAN_PASS;
    })
    .map((entry) => ({ name: entry.name, path: join(dir, entry.name), at: statSync(join(dir, entry.name)).mtimeMs }))
    .sort((a, b) => b.at - a.at || b.name.localeCompare(a.name))[0];
  return found ? { name: run ? `${run}/${found.name}` : found.name, path: found.path } : null;
}

/** What a failure's provenance says to a reviewer. @param {string | null} provenance */
function provenanceText(provenance) {
  if (provenance === 'regression') return 'this branch caused it';
  if (provenance === 'pre-existing') return 'already failing on the default branch';
  return 'cause not established';
}

/**
 * What the branch's evidence looks like as one artifact, or null when nothing is publishable.
 *
 * The verdict, tier, rounds, failures and commit are the newest run's. So are the images,
 * unless that run took none: then they are the newest run's that did, and the document says
 * so. Earlier runs are left to GitHub's version history.
 * @param {string} cwd @param {string} branch @returns {ArtifactPlan | null}
 */
export function artifactPlan(cwd, branch) {
  const merged = readVerdict(cwd, branch);
  if (!merged || !isPublishable(merged)) return null;

  const records = readVerdicts(cwd, branch);
  const shots = findShots(cwd, branch);
  const shotsOf = (/** @type {string} */ run) => shots.filter((shot) => runOf(shot.name) === run);
  const latest = records[0];
  const source = records.find((entry) => shotsOf(entry.run).length > 0);
  if (!source) return null;

  const { record } = latest;
  const own = shotsOf(source.run);
  const dir = source.run ? join(keepDirFor(cwd, branch), source.run) : '';
  /** @type {string[]} */
  const warnings = [];
  // An older green run's video beside a newer red verdict would show the feature working.
  const green = record.verdict === 'green' && source.record.verdict === 'green';
  let recording = dir && green ? cleanPass(dir, source.run) : null;
  if (recording && statSync(recording.path).size > VIDEO_LIMIT_BYTES) {
    warnings.push(`${recording.name} is over GitHub's 100 MB video limit, so it was left out`);
    recording = null;
  }
  const files = own.slice(0, ATTACH_LIMIT - (recording ? 1 : 0));
  if (files.length < own.length) {
    warnings.push(`${own.length - files.length} screenshot(s) past the ${ATTACH_LIMIT}-file limit of one artifact`);
  }

  const notes = source.record.shots ?? [];
  const gaps = [...new Set([...(record.gaps ?? []), ...(source.record.gaps ?? [])])];
  const commit = record.commit && COMMIT_RE.test(record.commit) ? record.commit : null;
  // `shots resolve` may have settled a failure in an older record only, and the fold carries that.
  const settled = new Map((merged.failures ?? []).map((failure) => [failure.id, failure]));
  const failures = (record.failures ?? []).map((failure) => settled.get(failure.id) ?? failure);

  const render = (/** @type {(name: string) => string} */ url) => {
    const lines = [
      '# Verification',
      '',
      '| Verdict | Tier | Rounds | Commit |',
      '| --- | --- | --- | --- |',
      `| \`${record.verdict}\` | \`${record.tier}\` | ${record.rounds ?? 'not recorded'} | ${commit ?? 'not recorded'} |`,
      '',
    ];
    if (record.dirty)
      lines.push(
        'The checkout had uncommitted changes when this ran, so the commit is not the whole of what was verified.',
        '',
      );
    lines.push(FAILURES_HEADING, '');
    if (failures.length) {
      for (const failure of failures) {
        const why = failure.note ? `. ${cellText(failure.note)}` : '';
        lines.push(
          `- **${cellText(failure.gate)}**: ${cellText(failure.summary)} (${provenanceText(failure.provenance)}${why})`,
        );
      }
    } else {
      lines.push('None were recorded.');
    }
    const older =
      source === latest
        ? ''
        : ` The latest run took no screenshots, so these are from an earlier run${source.record.commit ? ` at ${source.record.commit}` : ''}.`;
    lines.push(
      '',
      renderShots({
        groups: groupShots(files.map((shot) => shot.name)),
        url,
        notes,
        gaps,
        caption: `${provenanceOf(source.record.tier)}.${older}`,
      }),
    );
    if (recording) lines.push('## Recording', '', `![${recording.name}](${url(recording.name)})`, '');
    return lines.join('\n');
  };

  const hash = createHash('sha256').update(render((name) => name));
  for (const file of recording ? [...files, recording] : files) hash.update('\0').update(readFileSync(file.path));

  /** @type {ArtifactPlan} */
  const plan = {
    files,
    recording,
    unlabelled: files.filter((shot) => !noteFor(notes, shot.name)),
    runs: [source.run],
    leftOut: [...new Set(records.map((entry) => entry.run))].filter((run) => run !== source.run && shotsOf(run).length),
    tier: record.tier,
    verdict: record.verdict,
    commit,
    dirty: Boolean(record.dirty),
    digest: hash.digest('hex'),
    render,
  };
  if (record.rounds) plan.rounds = record.rounds;
  if (warnings.length) plan.warning = warnings.join('; ');
  return plan;
}

/** @typedef {{owner: string, repo: string}} Slug */
/** @typedef {{number: number, body: string, commit: string | null}} FoundArtifact  `commit` is the one it is attached to. */

const firstLine = (/** @type {string} */ text) => text.split('\n').find(Boolean);

/**
 * Every `verification` artifact on the PR at its newest version, or why nobody can tell.
 * @param {string} cwd @param {Slug} slug @param {number} number
 * @returns {{found: FoundArtifact[], error?: string}}
 */
function findArtifacts(cwd, slug, number) {
  const path = `repos/${slug.owner}/${slug.repo}/pulls/${number}/artifacts?commit_oid=all&per_page=100`;
  const jq = `.[] | select(.name == "${ARTIFACT_NAME}") | [.number, .body, .commit_oid] | @json`;
  const r = exec('gh', ['api', '--paginate', path, '--jq', jq], { cwd });
  if (!r.ok) return { found: [], error: firstLine(r.stderr) ?? `exit ${r.code}` };
  /** @type {FoundArtifact[]} */
  const found = [];
  for (const line of r.stdout.split('\n').filter(Boolean)) {
    try {
      const [id, body, commit] = JSON.parse(line);
      if (Number.isInteger(id)) found.push({ number: id, body: String(body ?? ''), commit: commit ?? null });
    } catch {
      // Not an artifact row.
    }
  }
  return { found };
}

/**
 * @typedef {object} PublishedArtifact
 * @property {number} number
 * @property {'created' | 'updated' | 'moved' | 'unchanged'} status  `moved` changed only the commit it is attached to.
 * @property {string} [head]             The PR head it is attached to. Absent when it is not on the head.
 * @property {string | null} [position]  Where the verified commit stands from the head, or null when it is the head.
 * @property {number} rendered
 * @property {number} failed
 * @property {'published' | 'failed'} [recording]
 * @property {string[]} [carried]  Every run some version shows images of. Absent when it could not be read.
 * @property {string} [warning]
 */

/** What the document says where the recording goes. @param {string} body */
function recordingState(body) {
  const section = body.split(RECORDING_HEADING)[1] ?? '';
  const url = section.match(ATTACHMENT_LINE)?.[0];
  if (url) return { state: 'up', url };
  return { state: section.includes(RECORDING_REFUSED) ? 'refused' : 'path' };
}

/**
 * Run a `gh pr-artifact` command, and again as the repository's owner when the active account
 * is refused.
 * @param {string} cwd @param {Slug} slug @param {string[]} args
 */
function asOwner(cwd, slug, args) {
  const r = exec('gh', args, { cwd });
  if (r.ok || !isWrongIdentity(`${r.stderr}\n${r.stdout}`)) return r;
  const token = ownerToken(slug.owner);
  return token ? exec('gh', args, { cwd, env: { GH_TOKEN: token } }) : r;
}

const short = (/** @type {string} */ commit) => commit.slice(0, 7);

/**
 * The PR's head commit as GitHub has it, never as the checkout does. The branch's own ref is
 * asked too, because the PR's copy can lag it for a moment after a push.
 * @param {string} cwd @param {Slug} slug @param {number} number
 * @returns {{head: string} | {error: string}}
 */
function readHead(cwd, slug, number) {
  const path = `repos/${slug.owner}/${slug.repo}/pulls/${number}`;
  const jq = '[.head.sha, .head.ref, .head.repo.full_name] | @json';
  const r = exec('gh', ['api', path, '--jq', jq], { cwd });
  if (!r.ok) return { error: firstLine(r.stderr) ?? `exit ${r.code}` };
  /** @type {(string | null)[]} */
  let fields = [];
  try {
    const parsed = JSON.parse(r.stdout);
    if (Array.isArray(parsed)) fields = parsed;
  } catch {
    // Not the answer asked for, so the check below reports it.
  }
  const [sha, ref, repo] = fields;
  if (!sha || !COMMIT_RE.test(sha)) return { error: 'the answer named no head commit' };
  if (!ref || !repo) return { head: sha };
  const branch = ref.split('/').map(encodeURIComponent).join('/');
  const tip = exec('gh', ['api', `repos/${repo}/git/ref/heads/${branch}`, '--jq', '.object.sha'], { cwd });
  const now = tip.stdout.trim();
  return { head: tip.ok && COMMIT_RE.test(now) ? now : sha };
}

/**
 * Where the verified commit stands from the head, or null when it is the head. It names the
 * head, so it stays true after the next push.
 * @param {string} cwd @param {Slug} slug @param {string} verified @param {string} head
 * @returns {string | null}
 */
function positionOf(cwd, slug, verified, head) {
  if (verified === head) return null;
  const path = `repos/${slug.owner}/${slug.repo}/compare/${verified}...${head}`;
  const r = exec('gh', ['api', path, '--jq', '[.status, .ahead_by] | @json'], { cwd });
  /** @type {unknown[]} */
  let answer = [];
  try {
    const parsed = r.ok ? JSON.parse(r.stdout) : [];
    if (Array.isArray(parsed)) answer = parsed;
  } catch {
    // Read as no answer.
  }
  const [status, ahead] = answer;
  if (status === 'ahead') return `${ahead} commit${ahead === 1 ? '' : 's'} before the head (${short(head)})`;
  // A rebase or a force push took the verified commit out of the branch.
  if (status === 'diverged' || status === 'behind') return `which is not in the history of the head (${short(head)})`;
  return `which is not the head (${short(head)})`;
}

/**
 * `body` with exactly this position sentence, or with none for null.
 * @param {string} body @param {string} verified @param {string | null} position
 */
function withPosition(body, verified, position) {
  const kept = body.replace(new RegExp(`${POSITION_LINE.source}\\n*`, 'm'), '');
  if (position === null) return kept;
  const at = short(verified);
  const line = `**Verified at ${at}, ${position}.** Nothing committed after ${at} was verified. ${POSITION_MARKER}`;
  const before = kept.indexOf(`\n${FAILURES_HEADING}\n`);
  if (before === -1) return `${line}\n\n${kept}`;
  return `${kept.slice(0, before + 1)}${line}\n\n${kept.slice(before + 1)}`;
}

/**
 * @typedef {object} Followed
 * @property {boolean} moved
 * @property {string | null} position
 * @property {string} [head]     Absent when the artifact is not on the head.
 * @property {string} [warning]
 */

/**
 * Attach a published artifact to the PR's head, uploading nothing. The document keeps its files'
 * URLs, and its position sentence changes in the same edit. Writes nothing when both are right.
 * @param {string} cwd @param {Slug} slug @param {number} number
 * @param {FoundArtifact} found @param {string} verified @param {ReturnType<typeof readHead>} at
 * @returns {Followed}
 */
function follow(cwd, slug, number, found, verified, at) {
  const stated = found.body.match(POSITION_LINE);
  const left = `the ${ARTIFACT_NAME} artifact was not moved to the PR's head`;
  if ('error' in at) {
    const warning = `${left}, because the head could not be read: ${at.error}`;
    return { moved: false, position: stated?.[1] ?? null, warning };
  }
  const { head } = at;
  if (found.commit === head && (verified === head ? !stated : stated?.[2] === short(head))) {
    return { moved: false, position: stated?.[1] ?? null, head };
  }

  const position = positionOf(cwd, slug, verified, head);
  const failed = (/** @type {string} */ why) => ({ moved: false, position, warning: `${left}: ${why}` });
  if (!prArtifactExtension().installed) {
    return failed(`the gh pr-artifact extension is not installed; \`${EXTENSION_INSTALL_HINT}\` adds it`);
  }
  const dir = mkdtempSync(join(tmpdir(), 'mct-verification-'));
  try {
    const file = join(dir, 'verification.md');
    writeFileSync(file, withPosition(found.body, verified, position));
    const args = ['pr-artifact', 'edit', String(number), String(found.number), '--commit', head];
    args.push('--repo', `${slug.owner}/${slug.repo}`, '--body-file', file);
    const r = asOwner(cwd, slug, args);
    if (!r.ok) return failed(firstLine(r.stderr) ?? `exit ${r.code}`);
    return { moved: true, position, head };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Publish the plan, unless the PR already carries exactly this evidence. Evidence that is up on
 * another commit is moved to the head instead.
 *
 * `failure` means no artifact holds this evidence, so the caller may post the comment instead.
 * `unknown` means GitHub could not say, while an artifact may well be up: the caller posts
 * nothing, because one run must never reach both places.
 * @param {string} cwd @param {Slug} slug @param {number} number
 * @param {ArtifactPlan & {commit: string}} plan
 * @param {boolean} linked  Whether the PR body already links an artifact.
 * @returns {{published: PublishedArtifact} | {failure: string} | {unknown: string}}
 */
export function publishArtifact(cwd, slug, number, plan, linked) {
  const before = findArtifacts(cwd, slug, number);
  const isSame = (/** @type {FoundArtifact} */ found) => found.body.match(MARKER_RE)?.[1] === plan.digest;
  const names = plan.files.map((shot) => shot.name);

  const same = before.found.find(isSame);
  /** @type {ReturnType<typeof readHead> | undefined} */
  let at;
  const head = () => {
    at ??= readHead(cwd, slug, number);
    return at;
  };
  const keep = (/** @type {FoundArtifact} */ found, /** @type {string | undefined} */ staged = undefined) => {
    const { moved, warning, ...where } = follow(cwd, slug, number, found, plan.commit, head());
    const kept = check(cwd, slug, number, plan, found.number, moved ? 'moved' : 'unchanged', staged);
    return withWarning({ ...kept, ...where }, warning);
  };
  // An upload that failed part way left a path from this machine in the document: try it again.
  const whole = (/** @type {string} */ body) =>
    !verifyRendered(body, names, null).failed && (!plan.recording || recordingState(body).state !== 'path');
  if (same && whole(same.body)) {
    return { published: keep(same) };
  }
  if (before.error && linked) return { unknown: `could not list the PR's artifacts: ${before.error}` };
  // Asked only now: evidence already up needs no extension, and must not go into a comment too.
  if (!prArtifactExtension().installed) {
    if (same) return { published: keep(same) };
    return { failure: `the gh pr-artifact extension is not installed; \`${EXTENSION_INSTALL_HINT}\` adds it` };
  }
  if (before.error) return { failure: `could not list the PR's artifacts: ${before.error}` };

  const dir = mkdtempSync(join(tmpdir(), 'mct-verification-'));
  try {
    const uploads = plan.recording ? [...plan.files, plan.recording] : plan.files;
    const staged = stageFiles(dir, uploads);
    const file = join(dir, 'verification.md');
    const target = head();
    const position = 'head' in target ? positionOf(cwd, slug, plan.commit, target.head) : null;
    const document = plan.render((name) => staged.get(name) ?? name);
    const body = withPosition(document, plan.commit, position);
    writeFileSync(file, `${body}\n<!-- my-command-verification ${plan.digest} -->\n`);

    const args = ['pr-artifact', 'publish', String(number), '--repo', `${slug.owner}/${slug.repo}`];
    args.push('--name', ARTIFACT_NAME, '--type', 'generic', '--body-file', file);
    args.push('--commit', 'head' in target ? target.head : plan.commit);
    for (const path of staged.values()) args.push('--attach', path);
    const r = asOwner(cwd, slug, args);

    // Piped, it prints `status, number, name, source, reason`. A partial upload keeps its
    // success status, carries a reason, and still exits non-zero.
    const [status, id, , , reason] = r.stdout.split('\n')[0].split('\t');
    if ((status === 'created' || status === 'updated') && Number(id)) {
      const up = { ...check(cwd, slug, number, plan, Number(id), status, dir), position };
      if ('head' in target) return { published: { ...up, head: target.head } };
      const lost = `the artifact is on the verified commit, because the PR's head could not be read: ${target.error}`;
      return { published: withWarning(up, lost) };
    }
    // The save can land and its answer be lost, and the comment must not repeat it.
    const after = findArtifacts(cwd, slug, number);
    const landed = after.found.find(isSame);
    if (landed) {
      const kept = keep(landed, dir);
      return { published: same ? kept : { ...kept, status: 'updated' } };
    }
    const why = `publishing failed: ${reason || firstLine(r.stderr) || `exit ${r.code}`}`;
    if (after.error) return { unknown: `${why}, and the PR's artifacts could not be listed: ${after.error}` };
    return { failure: why };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** @param {PublishedArtifact} published @param {string | undefined} warning @returns {PublishedArtifact} */
function withWarning(published, warning) {
  if (!warning) return published;
  return { ...published, warning: [published.warning, warning].filter(Boolean).join('; ') };
}

/** The document and its versions, from the read-back's JSON. @param {string} text @returns {string[]} */
function bodiesIn(text) {
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed.map((body) => String(body ?? '')).filter(Boolean) : [];
  } catch {
    return [];
  }
}

/** The runs whose images a document shows from GitHub's own host. @param {string} body */
const runsShown = (body) => [...body.matchAll(/!\[(run-\d+)\/[^\]]*\]\(https:/g)].map((m) => m[1]);

/**
 * Read the artifact back and check that a reviewer sees its files.
 *
 * `staged` is the directory this publish uploaded from. A recording GitHub refused leaves its
 * path in the document, so that reference is replaced with a sentence saying so.
 * @param {string} cwd @param {Slug} slug @param {number} number @param {ArtifactPlan} plan
 * @param {number} artifact @param {PublishedArtifact['status']} status @param {string} [staged]
 * @returns {PublishedArtifact}
 */
function check(cwd, slug, number, plan, artifact, status, staged) {
  /** @type {PublishedArtifact} */
  const result = { number: artifact, status, rendered: 0, failed: 0 };
  const path = `repos/${slug.owner}/${slug.repo}/pulls/${number}/artifacts/${artifact}`;
  const read = exec('gh', ['api', path, '--jq', '[.artifact.body, .versions[]?.body] | @json'], { cwd });
  const bodies = read.ok ? bodiesIn(read.stdout) : [];
  if (!bodies.length) {
    const why = read.ok ? 'the answer held no document' : (firstLine(read.stderr) ?? `exit ${read.code}`);
    return { ...result, warning: `could not re-read the ${ARTIFACT_NAME} artifact to check it rendered: ${why}` };
  }

  /** @type {string[]} */
  const warnings = [];
  const token = process.env.MY_COMMAND_SHOTS_PROBE === '0' ? null : ownerToken(slug.owner);
  const probe =
    process.env.MY_COMMAND_SHOTS_PROBE === '0' ? null : (/** @type {string} */ url) => probeAttachment(url, token);

  let [body] = bodies;
  result.carried = [...new Set(bodies.flatMap(runsShown))];
  if (plan.recording) {
    // `gh` turns a video reference into a bare URL on its own line, which GitHub plays.
    const { state, url } = recordingState(body);
    result.recording = url && (!probe || probe(url).ok) ? 'published' : 'failed';
    if (result.recording === 'failed')
      warnings.push(`the recording ${plan.recording.name} did not upload or does not load`);
    if (state === 'path') {
      const [head] = body.split(RECORDING_HEADING);
      const marker = body.match(MARKER_RE)?.[0] ?? '';
      const repaired = `${head}${RECORDING_HEADING}\n${RECORDING_REFUSED}\n\n${marker}\n`;
      let why = 'the gh pr-artifact extension is not installed';
      if (staged) {
        const file = join(staged, 'repaired.md');
        writeFileSync(file, repaired);
        const target = ['--repo', `${slug.owner}/${slug.repo}`, '--body-file', file];
        const edited = asOwner(cwd, slug, ['pr-artifact', 'edit', String(number), String(artifact), ...target]);
        why = edited.ok ? '' : (firstLine(edited.stderr) ?? `exit ${edited.code}`);
      }
      // Left as it is when the edit was refused, so the next run finds the path and tries again.
      if (why) warnings.push(`the recording's local path is still in the artifact, run \`pr\` again: ${why}`);
      else body = repaired;
    }
  }

  const report = verifyRendered(
    body,
    plan.files.map((shot) => shot.name),
    probe,
    'artifact',
  );
  result.rendered = report.rendered;
  result.failed = report.failed;
  if (report.warning) warnings.push(report.warning);
  if (warnings.length) result.warning = warnings.join('; ');
  return result;
}

const LINE_MARKER = '<!-- my-command-verification -->';

/** Whether a line is the generated one, and not prose that quotes its marker. @param {string} text */
const isLine = (text) => text.startsWith('**Verification:** ') && text.trimEnd().endsWith(LINE_MARKER);

/**
 * The PR body's one line on the evidence. It carries the outcome itself, because the link
 * opens the plain PR page for a reader who has not turned the artifacts preview on.
 * @param {ArtifactPlan} plan @param {string} url
 * @param {string | null} [position]  Where the verified commit stands from the head.
 */
export function verificationLine(plan, url, position = null) {
  const rounds = plan.rounds ? ` after ${plan.rounds} round${plan.rounds === 1 ? '' : 's'}` : '';
  const extra = plan.dirty ? ' plus uncommitted changes' : '';
  const from = position ? `, ${position}` : '';
  const at = plan.commit ? `, verified at commit ${short(plan.commit)}${extra}${from}` : '';
  return `**Verification:** \`${plan.verdict}\` on the \`${plan.tier}\` tier${rounds}${at}. [Screenshots and gaps](${url}). If the link only opens this PR page, turn on GitHub's artifacts preview to see them. ${LINE_MARKER}`;
}

const LINE_COMMIT = /( at commit ([0-9a-f]{7})(?: plus uncommitted changes)?)(?:, [^[]*?)?(\. \[)/;

/**
 * `body` with its verification line saying where the verified commit stands now. A line about
 * another commit is left alone.
 * @param {string} body @param {string} verified @param {string | null} position
 */
function restated(body, verified, position) {
  const from = position ? `, ${position}` : '';
  return body
    .split('\n')
    .map((text) => {
      const m = isLine(text) ? text.match(LINE_COMMIT) : null;
      return m && verified.startsWith(m[2]) ? text.replace(LINE_COMMIT, `$1${from}$3`) : text;
    })
    .join('\n');
}

/** The verification line a PR body already carries, or null. @param {string} body */
export function lineIn(body) {
  return body.split('\n').find(isLine)?.trim() ?? null;
}

/**
 * `body` with exactly `line` as its verification line, at the end, or with none for null.
 * @param {string} body @param {string | null} line
 */
export function withLine(body, line) {
  if (line === null && lineIn(body) === null) return body;
  const kept = body
    .split('\n')
    .filter((text) => !isLine(text))
    .join('\n')
    .replace(/\s+$/, '');
  return line === null ? `${kept}\n` : `${kept}${kept ? '\n\n' : ''}${line}\n`;
}

/**
 * Write the PR body, or nothing when it already reads that way. Answers with a warning when the
 * edit was refused.
 * @param {string} cwd @param {Slug | null} slug @param {number} number
 * @param {string} body  The body as it stands. @param {string} next
 * @returns {string | undefined}
 */
export function setBody(cwd, slug, number, body, next) {
  if (next === body) return undefined;
  const { result } = ghWrite(cwd, ['pr', 'edit', String(number), '--body', next], {
    restFallback: slug
      ? restCall(cwd, 'PATCH', `repos/${slug.owner}/${slug.repo}/pulls/${number}`, { body: next })
      : undefined,
  });
  return result.ok ? undefined : 'could not update the verification line in the PR body';
}

/**
 * @typedef {object} HeadReport
 * @property {'moved' | 'unchanged' | 'none' | 'failed'} status
 * @property {string} [reason]    Why there is nothing to move, under `none`.
 * @property {string} [artifact]  The artifact's URL.
 * @property {string} [commit]    The commit that was verified.
 * @property {string} [head]      The PR head the artifact is attached to.
 * @property {string | null} [position]
 * @property {string} [warning]
 */

/**
 * Keep the evidence already on a PR attached to its head, and both statements of the verified
 * commit true. It reads everything from GitHub, so it needs no screenshots and no checkout of the
 * branch. A failure is a `warning`, never an error.
 * @param {string} cwd @param {Slug} slug @param {{number: number, url: string | null, body: string}} pr
 * @returns {HeadReport}
 */
export function followHead(cwd, slug, pr) {
  const { found, error } = findArtifacts(cwd, slug, pr.number);
  if (error) return { status: 'failed', warning: `could not list the PR's artifacts: ${error}` };
  // One marked document per publisher can stand under the name. The body links the one that counts.
  const ours = found.filter((entry) => MARKER_RE.test(entry.body));
  const linked = Number(lineIn(pr.body)?.match(/\/artifacts\/(\d+)\)/)?.[1]);
  const artifact = ours.find((entry) => entry.number === linked) ?? ours[ours.length - 1];
  if (!artifact) return { status: 'none', reason: `the PR has no ${ARTIFACT_NAME} artifact` };
  const verified = artifact.body.match(VERIFIED_ROW)?.[1];
  if (!verified) return { status: 'failed', warning: `the ${ARTIFACT_NAME} artifact names no verified commit` };

  const at = follow(cwd, slug, pr.number, artifact, verified, readHead(cwd, slug, pr.number));
  const line = at.head ? setBody(cwd, slug, pr.number, pr.body, restated(pr.body, verified, at.position)) : undefined;
  const warning = [at.warning, line].filter(Boolean).join('; ');
  /** @type {HeadReport} */
  const report = {
    status: at.moved ? 'moved' : at.head ? 'unchanged' : 'failed',
    artifact: `${pr.url ?? `https://github.com/${slug.owner}/${slug.repo}/pull/${pr.number}`}/artifacts/${artifact.number}`,
    commit: verified,
    position: at.position,
  };
  if (at.head) report.head = at.head;
  if (warning) report.warning = warning;
  return report;
}
