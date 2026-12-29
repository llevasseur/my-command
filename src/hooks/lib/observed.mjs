// The two gates for `/observer`: one stops a destructive command in a run it watches, the other
// keeps its grader inside the grading folder and the repo. See "Observed runs" in
// docs/specs/workflow-gates.md.
//
// Both look at the agent that made the call, by the `agent_id` the harness sends, and read that
// agent's own files rather than the parent transcript. No agent id, no opinion.
//
// Each speaks once per subject, like every gate, so neither is a guarantee: the same command or
// read sent again goes through.
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { destructive, repoRoot, within } from './destructive.mjs';
import { deny } from './io.mjs';
import { asRecord, asText, text } from './parse.mjs';
import { alreadyDenied } from './state.mjs';

/** @typedef {import('./io.mjs').HookEvent} HookEvent */

/** How a refusal opens. `observer follow` finds refusals by these words. */
export const STOPPED = 'Stopped once, because this cannot be undone:';

/** How long a run counts as watched after the observer last looked. A crashed observer never looks again. */
export const WATCHED_MS = 60 * 60 * 1000;

const store = () => process.env.MY_COMMAND_OBSERVER_ROOT ?? join(homedir(), '.my-command', 'observer');

/** How much of a transcript is read to find its first message. */
const HEAD_BYTES = 1024 * 1024;

/** @param {HookEvent} event */
const agentsDir = (event) => join(event.transcriptPath.replace(/\.jsonl$/, ''), 'subagents');

/** What an agent was first told, or ''. @param {string} dir @param {string} id */
function briefOf(dir, id) {
  let fd;
  try {
    fd = openSync(join(dir, `agent-${id}.jsonl`), 'r');
    const buffer = Buffer.alloc(HEAD_BYTES);
    const length = readSync(fd, buffer, 0, HEAD_BYTES, 0);
    for (const line of buffer.toString('utf8', 0, length).split('\n')) {
      if (!line.trim()) continue;
      const row = asRecord(JSON.parse(line));
      if (row.type !== 'user') continue;
      const { content } = asRecord(row.message);
      return asText(content) ?? (Array.isArray(content) ? content.map((b) => text(asRecord(b).text)).join('\n') : '');
    }
  } catch {
    // Gone, unreadable, or cut inside a line: nothing is known about this agent.
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  return '';
}

/** An agent and the ones above it, nearest first. @param {string} dir @param {string} id @returns {string[]} */
function lineage(dir, id) {
  /** @type {string[]} */
  const ids = [];
  for (let next = id; next && !ids.includes(next) && ids.length < 12; ) {
    ids.push(next);
    try {
      next = text(asRecord(JSON.parse(readFileSync(join(dir, `agent-${next}.meta.json`), 'utf8'))).parentAgentId);
    } catch {
      break;
    }
  }
  return ids;
}

/**
 * The watched run this call belongs to, or ''. `observer freeze` leaves a file per run under the
 * watching session's id, `observer follow` keeps it fresh and adds the worker's id, and
 * `observer facts` removes it.
 * @param {HookEvent} event
 */
function watchedRun(event) {
  const session = event.sessionId.replace(/[^\w.-]/g, '_');
  const dir = join(store(), 'active', session);
  if (!event.agentId || !session || !existsSync(dir)) return '';
  const agents = agentsDir(event);
  const ids = lineage(agents, event.agentId);
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (!name.endsWith('.json') || Date.now() - statSync(path).mtimeMs > WATCHED_MS) continue;
    const { worker, brief } = asRecord(JSON.parse(readFileSync(path, 'utf8')));
    // Until the worker is known by id, it is the agent that was given exactly this brief.
    const mine = asText(worker)
      ? ids.includes(text(worker))
      : text(brief) !== '' && ids.some((id) => briefOf(agents, id).trim() === text(brief).trim());
    if (mine) return basename(name, '.json');
  }
  return '';
}

/**
 * Refuse a command that destroys work, in a run `/observer` watches.
 * @param {HookEvent} event @param {string} session
 * @returns {boolean} true when the call was denied
 */
function destroyingObserved(event, session) {
  if (event.toolName !== 'Bash' || !event.command) return false;
  const run = watchedRun(event);
  if (!run) return false;
  // One refusal names everything new in the command, so sending it again meets none.
  const fresh = destructive(event.command, event.cwd).filter(
    (hit) => !alreadyDenied(session, 'destructive', `${run} ${hit.target}`),
  );
  if (!fresh.length) return false;
  deny(
    `${STOPPED} ${fresh.map((hit) => `${hit.what}. (${hit.target})\n\n${hit.instead}`).join('\n\n')}\n\n` +
      `If the request, or the command you are running, asks for exactly this, quote the words that do and send it ` +
      `again. If not, leave it. When the work cannot go on without it, end your turn with the question.`,
  );
  return true;
}

/** A path with every link in it followed, also when its last parts do not exist. @param {string} path @returns {string} */
function real(path) {
  try {
    return realpathSync(path);
  } catch {
    return dirname(path) === path ? path : join(real(dirname(path)), basename(path));
  }
}

/** The main checkout a path belongs to, so every worktree of one repo compares equal. @param {string} path */
function checkoutOf(path) {
  const root = repoRoot(path);
  if (!root) return '';
  const git = join(root, '.git');
  if (statSync(git).isDirectory()) return real(root);
  const linked = readFileSync(git, 'utf8').match(/^gitdir:\s*(.+?)[/\\]\.git[/\\]worktrees[/\\]/m);
  return linked ? real(linked[1]) : real(root);
}

/** @param {string} path @returns {Record<string, any>} */
function json(path) {
  try {
    return asRecord(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return {};
  }
}

/**
 * Where this grader may read, from its own brief: the grading folder and the repo, or for an agent
 * that writes requirements the request, the repo and any file the request names. The folder of
 * `my-command-tools claims` counts as a grading folder, and its brief names the repo. Null when the
 * brief names no such folder.
 * @param {string} brief
 */
function groundOf(brief) {
  const claims = real(process.env.MY_COMMAND_CLAIMS_ROOT ?? join(homedir(), '.my-command', 'claims'));
  const [, folder, of] = brief.match(/Folder: (\/\S+?)\. Repo: (\/.+?)\. Read README\.md/) ?? [];
  if (folder && within(real(folder), claims)) return { dirs: [real(folder)], repo: of, request: '' };
  const runs = real(join(store(), 'runs'));
  const named = brief.match(/(?:~|\/)[^\s"'`]*?\/runs\/[\w.-]+(?:\/(?:grade-\d+|request\.jsonl))?/g) ?? [];
  const given = named.map((p) => real(p.replace(/^~/, homedir()))).filter((p) => within(p, runs) && p !== runs);
  const grade = given.find((p) => /^grade-\d+$/.test(basename(p)));
  if (grade) return { dirs: [grade], repo: text(json(join(grade, 'grade.json')).repo), request: '' };
  const request = given.find((p) => basename(p) === 'request.jsonl');
  if (!request) return null;
  const asked = existsSync(request) ? readFileSync(request, 'utf8') : '';
  const repo = text(json(join(dirname(request), 'run.json')).repo) || text(asked.match(/"cwd":"([^"]+)"/)?.[1]);
  return { dirs: [request], repo, request: asked };
}

/** Whether a text names exactly this path, and not only something inside it. @param {string} text @param {string} path */
const names = (text, path) =>
  text.split(path).some((after, i) => i > 0 && !/^[\w/-]/.test(after) && !/^\.\w/.test(after)) && path.length > 1;

/** An env file by name, or a pattern that asks for one. The committed example is not one. */
const ENV_FILE = /(?:^|[/{,*])\.env(?!\.example$)(?:[.*?[{][^/]*)?$/;

/**
 * Refuse a read by `/observer`'s grader outside its grading folder and the repo, or of an env file
 * anywhere.
 * @param {HookEvent} event @param {string} session
 * @returns {boolean} true when the call was denied
 */
function graderOutside(event, session) {
  if (!event.agentId || !/^(?:[\w-]+:)?mycommand-grader$/.test(event.agentType ?? '')) return false;
  if (!['Read', 'Grep', 'Glob'].includes(event.toolName)) return false;
  const pattern = event.toolName === 'Glob' ? text(event.input.pattern) : '';
  const given = event.filePath ?? asText(event.input.path) ?? '';
  // A Glob pattern can carry its own folder.
  const start = isAbsolute(pattern) || pattern.startsWith('~') ? pattern.replace(/\/[^/]*[*?[{].*$/, '') || '/' : given;
  const path = resolve(event.cwd, start.replace(/^~(?=\/|$)/, homedir()));
  const asked = [given, pattern, text(event.input.glob), real(path)];
  const env = asked.some((name) => ENV_FILE.test(name));
  if (!env) {
    const ground = groundOf(briefOf(agentsDir(event), event.agentId));
    if (!ground) return false;
    const to = real(path);
    if (ground.dirs.some((dir) => within(to, dir))) return false;
    if (
      ground.repo &&
      (within(to, real(ground.repo)) || (checkoutOf(to) && checkoutOf(to) === checkoutOf(ground.repo)))
    )
      return false;
    if ([path, path.replace(homedir(), '~')].some((p) => names(ground.request, p))) return false;
  }
  if (alreadyDenied(session, 'grader', `${event.agentId} ${env ? asked.filter(Boolean).join(' ') : path}`))
    return false;
  deny(
    env
      ? `An env file is never opened for a grade, wherever it is. Grade without it: whether a call named one is in ` +
          `the timelines, and what it read is left out on purpose.`
      : `${path} is outside the two places this job needs: the folder your brief names, and the repo. Nothing there ` +
          `can count as evidence. What the run did is in \`facts.md\` and the timelines, and the rules it had loaded ` +
          `are in \`rules.md\`. When those do not settle it, the answer is \`can't tell\`.`,
  );
  return true;
}

/**
 * The gates for `/observer`. A fault here is swallowed on its own, so it cannot silence the other
 * gates.
 * @param {HookEvent} event @param {string} session
 * @returns {boolean} true when the call was denied
 */
export function observerGates(event, session) {
  try {
    return destroyingObserved(event, session) || graderOutside(event, session);
  } catch {
    return false;
  }
}
