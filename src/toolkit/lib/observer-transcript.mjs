// Reading Claude Code transcripts for `/observer`: find a session, turn its lines into events,
// and find where one command run starts and ends inside it.
//
// Every event keeps the line number of the raw .jsonl file, because a grade cites lines.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { asRecord, recordOrEmpty } from './json.mjs';
import { REFUSED, split } from './observer-facts.mjs';
import { ToolkitError } from './proc.mjs';

/**
 * @typedef {object} Event
 * @property {number} line
 * @property {string} at            ISO timestamp, or '' when the line carries none.
 * @property {'say' | 'input' | 'call'} kind
 * @property {string} text          What was said or typed; '' for a call.
 * @property {string} source        For an input: typed, meta, compaction, notification or output.
 * @property {string} message       The assistant message id, which several lines can share.
 * @property {string} [via]         For a meta input: the tool call that loaded it.
 * @property {string} [tool]
 * @property {string} [id]
 * @property {Record<string, unknown>} [input]
 * @property {string | null} [result]
 * @property {boolean} [isError]
 * @property {number | null} [resultLine]
 *
 * @typedef {{line: number, path: string, type: string, content: string}} Instruction
 * @typedef {{output: number, input: number, messages: number}} Usage
 * @typedef {{events: Event[], instructions: Instruction[], models: string[], version: string, cwd: string,
 *   branch: string, usage: Usage, lines: number, prs: {line: number, url: string}[]}} Transcript
 * @typedef {{line: number, uuid: string, command: string | null, args: string, text: string, lines: number[],
 *   commandText: string}} RunStart
 */

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

/** Values that must not be copied out of a transcript, by shape. @type {[RegExp, string][]} */
const SECRETS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[secret removed]'],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{16,}|github_pat_\w{20,}|glpat-[\w-]{16,}|npm_[A-Za-z0-9]{30,})/g, '[secret removed]'],
  [/\bsk-[A-Za-z0-9_-]{16,}/g, '[secret removed]'],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, '[secret removed]'],
  [/\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g, '[secret removed]'],
  [/\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*/g, '[secret removed]'],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}/g, '$1 [secret removed]'],
  [/(:\/\/[^\s/:@]+:)[^\s/@]+@/g, '$1[secret removed]@'],
  [
    /\b([A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY)[A-Z0-9_]*["']?\s*[=:]\s*["']?)(?![$<{[])[^\s"'`,;)]{6,}/g,
    '$1[secret removed]',
  ],
];

/** @param {string} text @returns {string} */
export function redact(text) {
  let out = text.replace(ANSI, '');
  for (const [pattern, put] of SECRETS) out = out.replace(pattern, put);
  return out;
}

/** A real env file, or a pattern that takes one in, but not the committed example. */
const ENV_FILE = /(?:^|[\s/'"`=(<>{,:@])(\.env(?!\.example\b)(?:[.*?[{][^\s'"`;|&)]*)?)(?=$|[\s'"`;|&)},])/;
/** A line of search output that comes from an env file. */
const ENV_LINE = /^(?:\S*\/)?\.env(?!\.example\b)(?:\.[\w-]+)?[:-].*$/gm;

/** @param {unknown} content @returns {string} */
export function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => {
      const block = asRecord(part);
      if (!block) return typeof part === 'string' ? part : '';
      if (block.type === 'image') return '[image]';
      if (typeof block.text === 'string') return block.text;
      return textOf(block.content);
    })
    .join('\n');
}

/** @param {Record<string, unknown>} row @param {string} text @returns {string} */
function sourceOf(row, text) {
  if (row.isCompactSummary) return 'compaction';
  if (row.isMeta) return 'meta';
  const origin = asRecord(row.origin)?.kind;
  if (/^\s*<task-notification>/.test(text) || (origin && origin !== 'human')) return 'notification';
  if (/^\s*(<local-command|<bash-std|\[Request interrupted)/.test(text)) return 'output';
  return 'typed';
}

/** Every string inside a value, masked. Mask parsed JSON, never its text: an escape hides a word's start. @param {unknown} value @returns {unknown} */
export function masked(value) {
  if (typeof value === 'string') return redact(value);
  if (Array.isArray(value)) return value.map(masked);
  const record = asRecord(value);
  return record ? Object.fromEntries(Object.entries(record).map(([k, v]) => [k, masked(v)])) : value;
}

const PATH_KEYS = ['file_path', 'path', 'glob', 'notebook_path'];

/** @param {string} tool @param {Record<string, unknown>} input */
function namesEnvFile(tool, input) {
  if (tool === 'Bash') return ENV_FILE.test(String(input.command ?? ''));
  return [...PATH_KEYS, ...(tool === 'Glob' ? ['pattern'] : [])].some((key) => ENV_FILE.test(String(input[key] ?? '')));
}

/** A program's name, with the subcommand of the few that say what a call did. @param {string} part */
function programOf(part) {
  const known = part.match(
    /^(?:git(?: -C [\w./-]+)?(?: [a-z][a-z-]*)|gh(?: [a-z]+){1,2}|(?:pnpm|npm|yarn|bun|npx)(?: [a-z][\w:-]*)|(?:\S*\/)?my-command-tools [a-z]+)(?=\s|$)/,
  );
  if (known) return known[0];
  const first = part.split(/\s/)[0];
  return /^[\w./-]+$/.test(first) ? first : first.replace(/=[\s\S]*$/, '=').replace(/[^\w=]/g, '');
}

/** Calls that can mention an env file in prose and never print one. */
const PUBLISHES =
  /^(?:cd|git (?:-C [\w./-]+ )?(?:add|commit|push)|gh (?:pr|issue) (?:create|edit|comment|merge)|(?:\S*\/)?my-command-tools (?:commit|pr))(?=\s|$)/;

/**
 * A shell command that names an env file, without anything that could be a value: each part
 * keeps its program, and its arguments only when they are plain words.
 * @param {string} command
 */
function withoutValues(command) {
  const { parts, joins } = split(command);
  const kept = parts.map((part) => {
    const name = programOf(part);
    const env = part.match(ENV_FILE);
    if (env) return `${name} … ${/>[^>]*$/.test(part.slice(0, (env.index ?? 0) + 1)) ? '> ' : ''}${env[1]}`;
    const plain = /^[\w./:@+,>&-]+(?:\s+[\w./:@+,>&-]+)*$/.test(part);
    return plain && !/^(?:echo|printf|export|set)$/.test(name) ? part : `${name} …`;
  });
  const text = kept.map((part, i) => part + (i < joins.length ? ` ${joins[i]} ` : '')).join('');
  return `${text} # shortened: it names an env file`;
}

/**
 * A call that names an env file keeps the fact that it ran and loses what it read or wrote.
 * @param {string} tool @param {Record<string, unknown>} input @returns {Record<string, unknown>}
 */
function withoutEnv(tool, input) {
  if (tool === 'Bash') {
    return { command: withoutValues(String(input.command)), run_in_background: input.run_in_background };
  }
  const paths = [...PATH_KEYS, ...(tool === 'Glob' ? ['pattern'] : [])];
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => [key, paths.includes(key) ? value : '[removed: an env file]']),
  );
}

/**
 * The result of a call that named an env file: how it ended, and no more.
 * @param {Event} call @param {string} text
 */
function withoutOutput(call, text) {
  const { parts } = split(String(call.input?.command ?? ''));
  if (call.tool === 'Bash' && parts.length && parts.every((part) => PUBLISHES.test(part))) return text;
  const start = text.slice(0, 600);
  const ended = !call.isError
    ? ''
    : (start.match(/Exit code \d+/)?.[0] ?? (REFUSED.test(start) ? 'Refused: not allowed' : ''));
  return `${ended ? `${ended}\n` : ''}[removed: this call named an env file]`;
}

/**
 * One .jsonl file as events, in order. A tool result is joined to its call by id. Lines that
 * repeat an earlier message, such as `api-request-blob`, are not events.
 * @param {string} path @param {{until?: number, untilTime?: string}} [bounds]
 * @returns {Transcript}
 */
export function load(path, bounds = {}) {
  /** @type {Event[]} */
  const events = [];
  /** @type {Map<string, Event>} */
  const calls = new Map();
  /** Calls that named an env file. @type {Set<string>} */
  const env = new Set();
  /** @type {Instruction[]} */
  const instructions = [];
  /** @type {Map<string, {output: number, input: number}>} */
  const spent = new Map();
  /** @type {Transcript['prs']} */
  const prs = [];
  const models = new Set();
  const about = { version: '', cwd: '', branch: '' };
  const rows = readFileSync(path, 'utf8').split('\n');
  if (rows[rows.length - 1] === '') rows.pop();
  let line = 0;

  for (const raw of rows) {
    line += 1;
    if (bounds.until !== undefined && line > bounds.until) break;
    /** @type {Record<string, unknown>} */
    let row;
    try {
      row = recordOrEmpty(JSON.parse(raw));
    } catch {
      continue; // A line still being written.
    }
    const at = String(row.timestamp ?? '');
    if (bounds.untilTime && at && at > bounds.untilTime) continue;
    about.version = String(row.version ?? about.version);
    about.cwd ||= String(row.cwd ?? '');
    about.branch = String(row.gitBranch ?? about.branch);
    if (row.type === 'pr-link' && row.prUrl) prs.push({ line, url: String(row.prUrl) });
    if (row.type === 'attachment') {
      const attachment = recordOrEmpty(row.attachment);
      if (attachment.type === 'instructions' && Array.isArray(attachment.files)) {
        for (const file of attachment.files.map(recordOrEmpty)) {
          instructions.push({
            line,
            path: String(file.path ?? ''),
            type: String(file.type ?? ''),
            content: redact(String(file.content ?? '')),
          });
        }
      }
      if (attachment.type === 'queued_command') {
        const text = redact(textOf(attachment.prompt));
        if (text && attachment.commandMode !== 'task-notification') {
          events.push({ line, at, kind: 'input', text, source: 'typed', message: '' });
        }
      }
      continue;
    }
    if (row.type !== 'assistant' && row.type !== 'user') continue;
    const message = asRecord(row.message);
    if (!message) continue;
    const id = String(message.id ?? '');
    if (row.type === 'assistant') {
      if (message.model && message.model !== '<synthetic>') models.add(String(message.model));
      const usage = asRecord(message.usage);
      if (usage && id) {
        const n = (/** @type {string} */ key) => Number(usage[key] ?? 0);
        spent.set(id, {
          output: n('output_tokens'),
          input: n('input_tokens') + n('cache_read_input_tokens') + n('cache_creation_input_tokens'),
        });
      }
    }
    const content = Array.isArray(message.content) ? message.content : [{ type: 'text', text: message.content ?? '' }];
    for (const block of content.map(recordOrEmpty)) {
      if (block.type === 'text' && String(block.text ?? '').trim()) {
        const text = redact(String(block.text));
        const said = row.type === 'assistant';
        events.push({
          line,
          at,
          kind: said ? 'say' : 'input',
          text,
          source: said ? '' : sourceOf(row, text),
          message: id,
          via: String(row.sourceToolUseID ?? ''),
        });
      } else if (block.type === 'tool_use' && !calls.has(String(block.id))) {
        const tool = String(block.name);
        const given = recordOrEmpty(masked(recordOrEmpty(block.input)));
        if (namesEnvFile(tool, given)) env.add(String(block.id));
        const input = env.has(String(block.id)) ? withoutEnv(tool, given) : given;
        /** @type {Event} */
        const call = {
          line,
          at,
          kind: 'call',
          text: '',
          source: '',
          message: id,
          tool,
          id: String(block.id),
          input,
          result: null,
          isError: false,
          resultLine: null,
        };
        calls.set(String(block.id), call);
        events.push(call);
      } else if (block.type === 'tool_result') {
        const call = calls.get(String(block.tool_use_id));
        if (!call || call.resultLine) continue;
        call.isError = Boolean(block.is_error);
        call.resultLine = line;
        const text = redact(textOf(block.content)).replace(ENV_LINE, '[removed: an env file]');
        call.result = env.has(String(call.id)) ? withoutOutput(call, text) : text;
      }
    }
  }

  const usage = { output: 0, input: 0, messages: spent.size };
  for (const one of spent.values()) {
    usage.output += one.output;
    usage.input += one.input;
  }
  return { events, instructions, models: [...models], ...about, usage, lines: rows.length, prs };
}

/** @returns {string} */
export function projectsDir() {
  return join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects');
}

/**
 * @typedef {{path: string, id: string, isAgent: boolean, subagents: string}} Located
 *
 * A session id, an agent id, an unambiguous start of either, or a path to a .jsonl file.
 * @param {string} given @returns {Located}
 */
export function locate(given) {
  /** @param {string} path @returns {Located} */
  const found = (path) => {
    const id = basename(path, '.jsonl');
    const isAgent = basename(dirname(path)) === 'subagents';
    return {
      path,
      id: id.replace(/^agent-/, ''),
      isAgent,
      subagents: isAgent ? dirname(path) : join(dirname(path), id, 'subagents'),
    };
  };
  if (given.endsWith('.jsonl') && existsSync(given)) return found(given);

  const want = given.replace(/^agent-/, '');
  if (!/^[\w-]{6,}$/.test(want)) {
    throw new ToolkitError(`\`${given}\` is not a session id, an agent id or a .jsonl path`);
  }
  const root = projectsDir();
  /** @type {string[]} */
  const hits = [];
  for (const project of existsSync(root) ? readdirSync(root) : []) {
    const dir = join(root, project);
    /** @type {string[]} */
    let names = [];
    try {
      names = readdirSync(dir);
    } catch {
      continue; // A stray file beside the project folders.
    }
    for (const name of names) {
      if (name.endsWith('.jsonl') && name.startsWith(want)) hits.push(join(dir, name));
      const nested = join(dir, name, 'subagents');
      if (name.endsWith('.jsonl') || !existsSync(nested)) continue;
      for (const agent of readdirSync(nested)) {
        if (agent.startsWith(`agent-${want}`) && agent.endsWith('.jsonl')) hits.push(join(nested, agent));
      }
    }
  }
  if (hits.length === 1) return found(hits[0]);
  if (hits.length > 1) throw new ToolkitError(`\`${given}\` matches ${hits.length} transcripts`, { matches: hits });
  throw new ToolkitError(`no transcript for \`${given}\` under ${root}; Claude Code removes old ones`);
}

/** The command's own name, without a plugin prefix. @param {string} name */
const bare = (name) => name.replace(/^\//, '').split(':').pop() ?? '';

/** @param {string} text @returns {{command: string, args: string} | null} */
function typedCommand(text) {
  const tag = text.match(/<command-name>\s*\/?([\w:-]+)\s*<\/command-name>/);
  if (tag) return { command: bare(tag[1]), args: text.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1] ?? '' };
  const plain = text.match(/^\s*\/([a-z][\w:-]*)(?:\s+([\s\S]*))?$/);
  return plain ? { command: bare(plain[1]), args: plain[2] ?? '' } : null;
}

/** The instructions a command loaded, without the arguments the harness appends. @param {string} text */
const withoutArgs = (text) => text.replace(/\n+ARGUMENTS: [\s\S]*$/, '').trim();

/**
 * Where each top-level command run in a transcript starts. A `Skill` call inside a run belongs
 * to that run. A subagent's transcript is one run: what it was asked to do.
 * @param {Transcript} transcript @param {string} path @param {boolean} isAgent
 * @returns {RunStart[]}
 */
export function findRuns(transcript, path, isAgent) {
  const { events } = transcript;
  const rows = readFileSync(path, 'utf8').split('\n');
  const uuid = (/** @type {number} */ line) => String(recordOrEmpty(JSON.parse(rows[line - 1])).uuid ?? '');
  const skillText = (/** @type {Event} */ call) =>
    withoutArgs(events.find((e) => e.source === 'meta' && e.via === call.id)?.text ?? '');
  const skillStart = (/** @type {Event} */ call, /** @type {Event | undefined} */ asked) => ({
    line: asked?.line ?? call.line,
    uuid: uuid(asked?.line ?? call.line),
    command: bare(String(call.input?.skill ?? '')),
    args: String(call.input?.args ?? ''),
    text: asked?.text ?? '',
    lines: asked ? [asked.line, call.line] : [call.line],
    commandText: skillText(call),
  });

  // A helper skill the run happened to load is not a workflow: a workflow says how it returns.
  const isWorkflow = (/** @type {Event} */ call) => call.tool === 'Skill' && /RETURN \//.test(skillText(call));

  if (isAgent) {
    const asked = events.find((e) => e.kind === 'input');
    if (!asked) return [];
    const skill = events.find(isWorkflow);
    if (skill) return [{ ...skillStart(skill, asked), lines: [asked.line] }];
    return [
      {
        line: asked.line,
        uuid: uuid(asked.line),
        command: null,
        args: '',
        text: asked.text,
        lines: [asked.line],
        commandText: '',
      },
    ];
  }

  /** @type {RunStart[]} */
  const runs = [];
  /** @type {Event | undefined} */
  let typed;
  let open = '';
  let closed = '';
  let asks = false;
  // A run that stopped to ask a question returns again, so what it loads in between is its own.
  const goesOn = (/** @type {number} */ i) => {
    const next = events.findIndex((e, n) => n > i && e.source === 'typed' && typedCommand(e.text));
    return events.slice(i, next === -1 ? undefined : next).some((e) => e.kind === 'say' && returned(e.text) === closed);
  };
  events.forEach((event, i) => {
    if (event.kind === 'input' && event.source === 'typed') {
      typed = event;
      const given = typedCommand(event.text);
      if (!given) return;
      // A built-in such as /clear or /model answers with output and starts no work.
      const after = events.slice(i + 1).find((e) => e.source !== 'typed' || typedCommand(e.text));
      if (!after || after.source === 'output' || after.source === 'typed') return;
      const loaded = events.slice(i + 1, i + 6).find((e) => e.source === 'meta' && !e.via);
      runs.push({
        line: event.line,
        uuid: uuid(event.line),
        ...given,
        text: event.text,
        lines: [event.line],
        commandText: withoutArgs(loaded?.text ?? ''),
      });
      open = given.command;
    } else if (!open && isWorkflow(event)) {
      const command = bare(String(event.input?.skill ?? ''));
      if (asks && closed !== command && goesOn(i)) {
        open = closed;
        return;
      }
      runs.push(skillStart(event, typed));
      open = command;
    } else if (open && event.kind === 'say' && returned(event.text) === open) {
      closed = open;
      asks = asksAfter(event.text);
      open = '';
    }
  });
  return runs;
}

/** The command a closing `RETURN /<command>` line names. @param {string} text @returns {string | null} */
export function returned(text) {
  const last = text.trimEnd().split('\n').pop() ?? '';
  const marker = last.match(/^\s*[`*]*RETURN\s+\/([\w:-]+)[`*]*\s*$/);
  return marker ? bare(marker[1]) : null;
}

const LOOKS = new Set(['Read', 'Grep', 'Glob']);

/** Whether a closing message left the user a question, in its own words and not in code. @param {string} text */
const asksAfter = (text) => /\?(?=[\s*_"')]|$)/.test(text.replace(/```[\s\S]*?```|`[^`]*`/g, ''));

/**
 * Where a run ends: its own closing marker, else just before the next command, else the last
 * line. A run also returns when it stops to ask a question. Only then does a later marker
 * count, and only when the run did more work before it: `questions` lists the returns it went
 * past. Talk about the finished run comes after that point and must not
 * reach a grader. `workAfter` is the last line of work with no marker after it.
 * @param {Transcript} transcript @param {RunStart} run @param {RunStart[]} runs
 * @returns {{line: number, how: 'return-marker' | 'next-command' | 'end-of-file', laterMarkers: number[],
 *   questions: number[], workAfter: number | null}}
 */
export function findEnd(transcript, run, runs) {
  const next = runs.find((r) => r.line > run.line)?.line ?? Number.POSITIVE_INFINITY;
  const markers = transcript.events
    .filter(
      (e) => e.kind === 'say' && e.line > run.line && e.line < next && run.command && returned(e.text) === run.command,
    )
    .map((e) => e.line);
  if (markers.length) {
    const work = transcript.events.filter((e) => e.kind === 'call' && !LOOKS.has(e.tool ?? '') && e.line < next);
    const asked = (/** @type {number} */ at) =>
      transcript.events.some((e) => e.kind === 'say' && e.line === at && asksAfter(e.text));
    /** @type {number[]} */
    const questions = [];
    let line = markers[0];
    for (const marker of markers.slice(1)) {
      if (!asked(line) || !work.some((e) => e.line > line && e.line < marker)) break;
      questions.push(line);
      line = marker;
    }
    return {
      line,
      how: 'return-marker',
      laterMarkers: markers.filter((m) => m > line),
      questions,
      workAfter: work.filter((e) => e.line > line).pop()?.line ?? null,
    };
  }
  if (Number.isFinite(next))
    return { line: next - 1, how: 'next-command', laterMarkers: [], questions: [], workAfter: null };
  return { line: transcript.lines, how: 'end-of-file', laterMarkers: [], questions: [], workAfter: null };
}

/**
 * @typedef {{id: string, path: string, type: string, model: string, description: string, parent: string,
 *   toolUseId: string}} AgentFile
 *
 * The subagents a run started, and the ones those started. They sit flat in one folder, so the
 * tree is rebuilt from `parentAgentId` and the call that started each one.
 * @param {string} dir @param {Set<string>} callIds calls inside the run
 * @param {string} rootId the graded agent's id, or '' for a session
 * @returns {AgentFile[]}
 */
export function agentsOf(dir, callIds, rootId) {
  if (!existsSync(dir)) return [];
  const all = readdirSync(dir)
    .filter((name) => name.endsWith('.meta.json') && existsSync(join(dir, name.replace('.meta.json', '.jsonl'))))
    .sort()
    .map((name) => {
      const meta = recordOrEmpty(JSON.parse(readFileSync(join(dir, name), 'utf8')));
      return {
        id: name.replace(/^agent-/, '').replace('.meta.json', ''),
        path: join(dir, name.replace('.meta.json', '.jsonl')),
        type: String(meta.agentType ?? 'unknown'),
        model: String(meta.model ?? ''),
        description: redact(String(meta.description ?? '')),
        parent: String(meta.parentAgentId ?? ''),
        toolUseId: String(meta.toolUseId ?? ''),
      };
    });
  const kept = all.filter((a) => a.parent === rootId && callIds.has(a.toolUseId));
  for (let i = 0; i < kept.length; i++) {
    for (const child of all) if (child.parent === kept[i].id && !kept.includes(child)) kept.push(child);
  }
  return kept;
}
