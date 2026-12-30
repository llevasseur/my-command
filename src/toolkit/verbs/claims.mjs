// `claims` — the script half of the claim check a run makes on its own final report: put the
// draft beside a record of what the run's calls did, so an agent that took no part can say
// which claims the record does not back.
//
// `observer` grades a finished run and refuses a live one. This reads a run that is about to
// report, and leaves out what it said along the way.
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { evidenceOnly, numbersIn, renderDraft, renderRecord } from '../lib/claim-record.mjs';
import { codexClaims } from '../lib/codex-claims.mjs';
import { str } from '../lib/flags.mjs';
import { recordOrEmpty } from '../lib/json.mjs';
import { renderFull } from '../lib/observer-facts.mjs';
import { agentsOf, findEnd, findRuns, load, locate, redact } from '../lib/observer-transcript.mjs';
import { ToolkitError, UsageError } from '../lib/proc.mjs';
import { SECTIONS_DIR } from './section.mjs';

export const usage = `claims record --report <file> [--session <id|path>]
claims record --unit <agent id | text in its brief>
claims end --dir <folder>

The script half of the claim check /god makes before it reports. Everything is written under
~/.my-command/claims/, or $MY_COMMAND_CLAIMS_ROOT.

record  Make a folder with the numbered draft, a record of what the run's calls did and
        returned, the full calls, and the rules for checking. No model takes part, secrets are
        masked, and what an agent said along the way is left out. A brief, a notice and an
        agent's result are copied, labelled as no proof. Prints \`dir\` and the \`brief\` to
        hand the checking agent.
  --report    The draft report. The run is found by the call that wrote this file, in this
              session or one of its agents. A draft kept in ~/.my-command/claims/ is removed
              once the folder holds it.
  --session   Read a Claude run instead, up to its return.
  With CODEX_THREAD_ID and no Claude session, --report reads this workflow and
  its spawned agents from Codex sessions under CODEX_HOME (default ~/.codex).
  --unit      Check a run this session dispatched: its final message is the draft. Takes the
              agent's id, or text that only its brief holds.
end     Delete the folder \`record\` made.`;

/** About 20,000 tokens of record, on top of what the agent looks up. */
const BUDGET = 80_000;

/** The commands that end in a checked report. */
const REPORTS = new Set(['god', 'task', 'fb', 'docs', 'truncate', 'improve', 'unblock', 'manage', 'work', 'dev']);

const root = () => process.env.MY_COMMAND_CLAIMS_ROOT ?? join(homedir(), '.my-command', 'claims');

const README = `# What is in this folder

A run is about to send its final report, and you check that report first. The run did this work a moment ago. There is no rubric, facts file or timeline here.

- \`grading-rules.md\`: how to check and how to answer.
- \`draft.md\`: the draft report, with numbered lines.
- \`record.md\`: what each call did and returned, shortened. \`main\` is the run itself.
- \`full-<agent>.md\`: the same calls in full, and far too long to read whole. \`L120 [4567]\` in the record starts at line 4567 there: use \`Read\` with that \`offset\` and a \`limit\` of 25 or less.
`;

/**
 * This session's transcript and its agents'.
 * @returns {import('../lib/observer-transcript.mjs').Located[]}
 */
function ownTranscripts() {
  const session = process.env.CLAUDE_CODE_SESSION_ID;
  if (!session) throw new ToolkitError('this session has no Claude Code transcript, so its claims cannot be checked');
  const main = locate(session);
  const agents = existsSync(main.subagents) ? readdirSync(main.subagents).filter((n) => n.endsWith('.jsonl')) : [];
  return [main, ...agents.map((name) => locate(join(main.subagents, name)))];
}

/**
 * The transcript that started last.
 * @param {{file: import('../lib/observer-transcript.mjs').Located, events: import('../lib/observer-transcript.mjs').Event[]}[]} found
 */
const newest = (found) =>
  found.sort((a, b) => (b.events[0]?.at ?? '').localeCompare(a.events[0]?.at ?? '')).map((f) => f.file)[0];

/** The run whose call wrote the draft. @param {string} draft */
function writerOf(draft) {
  const name = basename(draft);
  const wrote = ownTranscripts()
    .filter((file) => readFileSync(file.path, 'utf8').includes(name))
    .map((file) => ({ file, events: load(file.path).events }))
    .filter(({ events }) =>
      events.some((e) => {
        if (e.tool === 'Write' || e.tool === 'Edit') return resolve(String(e.input?.file_path)) === draft;
        const command = String(e.input?.command ?? '');
        return e.tool === 'Bash' && command.includes(name) && !/my-command-tools\s+claims/.test(command);
      }),
    );
  const file = newest(wrote);
  if (!file) throw new ToolkitError('no call in this session wrote that draft: write it with `Write` first', { draft });
  return file;
}

/** The run this session dispatched that an id, or a text only its brief holds, names. @param {string} given */
function unitOf(given) {
  const id = given.replace(/^agent-/, '');
  const units = ownTranscripts()
    .filter((file) => file.isAgent)
    .map((file) => ({ file, events: load(file.path, { until: 1 }).events }));
  const named = units.filter(({ file }) => file.id === id);
  const found = named.length ? named : units.filter(({ events }) => events[0]?.text.includes(given));
  if (!found.length) {
    throw new ToolkitError('no agent of this session has that id, or that text in its brief', { unit: given });
  }
  // A unit's branch is also in the briefs of the agents it starts and of a unit stacked on it.
  if (found.length > 1) {
    const agents = found.map(({ file, events }) => ({ id: file.id, brief: (events[0]?.text ?? '').slice(0, 120) }));
    throw new ToolkitError('more than one agent has that text in its brief: pass the id of the one to check', {
      agents,
    });
  }
  return found[0].file;
}

/** @param {string} draftPath @param {string|undefined} session @param {string|undefined} unit */
function claudeClaims(draftPath, session, unit) {
  const file = unit ? unitOf(unit) : session ? locate(session) : writerOf(draftPath);
  const whole = load(file.path);
  const runs = findRuns(whole, file.path, file.isAgent);
  // A command typed while the run works is not the run that reports.
  const reporting = runs.filter(
    (r) => REPORTS.has(r.command ?? '') && (session || findEnd(whole, r, runs).how !== 'return-marker'),
  );
  const start = reporting.pop() ?? runs[runs.length - 1];
  const from = start?.line ?? 1;
  const until = session && start ? findEnd(whole, start, runs).line : whole.lines;
  const transcript = { ...whole, events: whole.events.filter((e) => e.line >= from && e.line <= until) };
  const endTime = session ? transcript.events[transcript.events.length - 1]?.at : undefined;

  const calls = new Set(transcript.events.flatMap((e) => (e.kind === 'call' && e.id ? [e.id] : [])));
  const self = { id: file.id, type: 'the run itself', model: '', description: '', parent: '', startedAt: '' };
  const agents = [
    { ...self, key: 'main', transcript },
    ...agentsOf(file.subagents, calls, file.isAgent ? file.id : '').map((a) => ({
      ...a,
      key: a.id.slice(0, 8),
      startedAt: '',
      transcript: load(a.path, { untilTime: endTime }),
    })),
  ].map((agent, i) => evidenceOnly(agent, i === 0 && !file.isAgent));

  const asked = [start?.text ?? '', start?.args ?? ''].filter((t, i) => t && !(i && start?.text.includes(t)));
  return {
    agents,
    request: asked.join('\n\n'),
    cwd: whole.cwd,
    id: file.id,
    gaps: [],
    final: transcript.events.filter((e) => e.kind === 'say').pop()?.text,
  };
}

/** @param {import('../cli.mjs').Ctx} ctx */
function record(ctx) {
  const unit = str(ctx.flags.unit);
  const given = str(ctx.flags.report);
  const session = str(ctx.flags.session);
  if (Boolean(unit) === Boolean(given)) throw new UsageError('pass one of --report <file> or --unit <agent>');
  const draftPath = given ? resolve(ctx.cwd, given) : '';
  if (draftPath && !existsSync(draftPath)) throw new ToolkitError(`no draft at ${draftPath}`);

  const thread = process.env.CODEX_THREAD_ID;
  const codex = thread && !session && !process.env.CLAUDE_CODE_SESSION_ID;
  if (unit && codex) throw new ToolkitError('Codex claims need a draft through --report');
  const source = codex ? codexClaims(thread) : claudeClaims(draftPath, session, unit);
  const { agents, request, cwd, id, gaps } = source;
  const draft = draftPath ? redact(readFileSync(draftPath, 'utf8')) : source.final;
  if (!draft?.trim()) throw new ToolkitError('there is no report to check');
  const dir = join(root(), `check-${id.slice(0, 12)}-${Date.now().toString(36)}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const rules = readFileSync(join(SECTIONS_DIR, 'claim-rules.md'), 'utf8').replace(/^<!--.*-->\n/, '');
  const full = agents.map((agent) => ({ key: agent.key, ...renderFull(agent) }));
  const text = renderRecord(agents, new Map(full.map((f) => [f.key, f.at])), request, BUDGET);
  writeFileSync(join(dir, 'README.md'), README);
  writeFileSync(join(dir, 'grading-rules.md'), rules);
  writeFileSync(join(dir, 'draft.md'), renderDraft(draft, numbersIn(draft, agents, draftPath)));
  writeFileSync(join(dir, 'record.md'), [...gaps, text].join('\n'));
  for (const f of full) writeFileSync(join(dir, `full-${f.key}.md`), f.text);
  // A draft left behind would refuse the next run's `Write` to the same name.
  if (draftPath && realpathSync(dirname(draftPath)) === realpathSync(root())) rmSync(draftPath);

  return {
    dir,
    draft: draftPath || `the final message of agent ${id}`,
    agents: agents.map((a) => `${a.key} (${a.type})`),
    gaps,
    recordChars: text.length,
    brief: `Grade: check the claims in a draft report. Folder: ${dir}. Repo: ${cwd || ctx.cwd}. Read README.md, grading-rules.md, draft.md and record.md there, all in your first turn, then follow grading-rules.md.`,
  };
}

/** @param {import('../cli.mjs').Ctx} ctx */
function end(ctx) {
  const given = str(ctx.flags.dir);
  if (!given) throw new UsageError('pass --dir <folder>, the one `claims record` printed');
  const dir = resolve(ctx.cwd, given);
  if (!existsSync(dir)) return { removed: null };
  if (realpathSync(dirname(dir)) !== realpathSync(root()) || !basename(dir).startsWith('check-')) {
    throw new ToolkitError('that is not a folder `claims record` made', { dir });
  }
  rmSync(dir, { recursive: true, force: true });
  return { removed: dir };
}

/** @param {import('../cli.mjs').Ctx} ctx */
export function run(ctx) {
  const actions = { record, end };
  const action = actions[/** @type {keyof typeof actions} */ (ctx.positionals[0])];
  if (!action) throw new UsageError(`name one of ${Object.keys(actions).join(', ')}`);
  return recordOrEmpty(action(ctx));
}
