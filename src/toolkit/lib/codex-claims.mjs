// Adapt Codex rollout rows to the same masked call/result stream as Claude.
// One slot per original line keeps the grader's references stable across turns.
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { evidenceOnly } from './claim-record.mjs';
import { asRecord, recordOrEmpty } from './json.mjs';
import { namesEnvFile, parseRows, textOf } from './observer-transcript.mjs';
import { ToolkitError } from './proc.mjs';

/** @param {unknown} value */
function object(value) {
  try {
    return asRecord(value) ?? recordOrEmpty(JSON.parse(textOf(value)));
  } catch {
    return {};
  }
}

/** @param {string} raw @param {Set<string>} hidden @param {Set<string>} visible */
function normalize(raw, hidden, visible) {
  const { timestamp, type, payload } = object(raw);
  const p = object(payload);
  if (type === 'session_meta') return JSON.stringify({ cwd: p.cwd });
  if (type !== 'response_item') return '';
  const id = textOf(p.call_id);
  /** @param {string} role @param {unknown} block */
  const message = (role, block) => JSON.stringify({ type: role, timestamp, message: { content: [block] } });
  if (p.type === 'message' && p.role === 'user') {
    const text = textOf(p.content);
    if (/^\s*<subagent_notification>/.test(text))
      return JSON.stringify({ type: 'user', timestamp, origin: { kind: 'peer' }, message: { content: text } });
    if (/^\s*(?:<environment_context>|<skill>|# AGENTS.md instructions)/.test(text)) return '';
    return message('user', { type: 'text', text });
  }
  if (!id) return '';
  if (p.type === 'function_call' || p.type === 'custom_tool_call') {
    const name = String(p.name);
    const args = object(p.arguments);
    const command = String(args.cmd ?? p.input ?? p.arguments ?? '');
    const continuation =
      name === 'write_stdin'
        ? `session:${args.session_id}`
        : name === 'wait' && args.cell_id != null
          ? `cell:${args.cell_id}`
          : undefined;
    if (namesEnvFile(name, { command }) || (continuation != null && !visible.has(continuation))) {
      hidden.add(id);
      return '';
    }
    const agent =
      continuation == null &&
      /(?:^|__)(?:spawn_agent|wait_agent|wait|send_input|resume_agent|delegate_task|t3_thread_wait)$/.test(name);
    const input = agent ? { description: name, model: args.model } : { command };
    return message('assistant', {
      type: 'tool_use',
      id,
      name: agent ? 'Agent' : name === 'exec_command' ? 'Bash' : name,
      input,
    });
  }
  if (p.type !== 'function_call_output' && p.type !== 'custom_tool_call_output') return '';
  const out = object(p.output);
  const content = textOf(p.output) || (asRecord(p.output) ? JSON.stringify(p.output) : '');
  if (!content) return '';
  const running = content.match(/running with (session|cell) ID ([\w-]+)/i);
  const token =
    out.session_id != null
      ? `session:${out.session_id}`
      : out.cell_id != null
        ? `cell:${out.cell_id}`
        : running && `${running[1].toLowerCase()}:${running[2]}`;
  if (token) {
    if (hidden.has(id)) visible.delete(token);
    else visible.add(token);
  }
  if (hidden.has(id)) return '';
  const code =
    object(out.metadata).exit_code ??
    out.exit_code ??
    content.match(/^(?:Process exited with code|Exit code:?)[ ]+(\d+)/m)?.[1];
  return message('user', {
    type: 'tool_result',
    tool_use_id: id,
    content,
    unknownExit: code == null,
    is_error: out.isError === true || (code != null && Number(code) !== 0),
  });
}

/** Read only the metadata line when a spawn result names a path instead of an id.
 * @param {string} path */
function metadata(path) {
  const fd = openSync(path, 'r');
  try {
    const chunk = Buffer.alloc(16384);
    const parts = [];
    for (;;) {
      const n = readSync(fd, chunk);
      const end = chunk.subarray(0, n).indexOf(10);
      parts.push(Buffer.from(chunk.subarray(0, end < 0 ? n : end)));
      if (end >= 0 || !n) return object(object(Buffer.concat(parts).toString()).payload);
    }
  } finally {
    closeSync(fd);
  }
}

/** @param {string} id */
export function codexClaims(id) {
  const dir = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'sessions');
  const files = existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: 'utf8' }) : [];
  /** @type {import('./observer-facts.mjs').Agent[]} */
  const agents = [];
  /** @type {string[]} */
  const gaps = [];
  const seen = new Set();
  /** @param {string} key @param {string} parent @param {string} since */
  function visit(key, parent, since) {
    if (seen.has(key)) return;
    seen.add(key);
    const paths = files.filter((f) => f.endsWith(`-${key}.jsonl`));
    if (paths.length !== 1) {
      gaps.push(`missing or ambiguous Codex record for ${key}`);
      return;
    }
    const rows = readFileSync(join(dir, paths[0]), 'utf8').split('\n');
    const meta = object(object(rows[0]).payload);
    const owner = meta.parent_thread_id ?? object(object(object(meta.source).subagent).thread_spawn).parent_thread_id;
    if (meta.id !== key || (parent && owner !== parent)) {
      gaps.push(`unconfirmed Codex session ${key}`);
      return;
    }
    const hidden = new Set(),
      visible = new Set();
    const transcript = parseRows(rows.map((row) => normalize(row, hidden, visible)));
    const start = parent
      ? undefined
      : transcript.events
          .filter((e) => e.kind === 'input' && e.source === 'typed' && /^\s*\[?[$/][\w-]+(?:\]|\s|$)/.test(e.text))
          .pop();
    if (!parent && !start) throw new ToolkitError('no Codex workflow invocation in this session');
    transcript.events = transcript.events.filter((e) => e.line >= (start?.line ?? 1) && (!since || e.at >= since));
    const agent = {
      id: key,
      key: parent ? key : 'main',
      type: parent ? 'Codex agent' : 'the run itself',
      model: '',
      description: '',
      parent,
      startedAt: since,
      transcript,
    };
    agents.push(evidenceOnly(agent, !parent));
    if (parent && !transcript.events.some((e) => e.kind === 'call' && e.result))
      gaps.push(`No tool results for agent ${key}`);
    for (const e of transcript.events) {
      if (e.tool === 'Agent' && /(?:^|__)delegate_task$/.test(String(e.input?.description)))
        gaps.push(`delegated evidence unavailable at ${agent.key}:L${e.line}`);
      if (e.tool === 'Agent' && /(?:^|__)spawn_agent$/.test(String(e.input?.description))) {
        const result = object(e.result);
        let child = textOf(result.agent_id);
        if (!child && result.task_name) {
          const matches = files
            .filter((f) => f >= paths[0] && f.endsWith('.jsonl'))
            .map((f) => metadata(join(dir, f)))
            .filter(
              (m) =>
                m.parent_thread_id === key &&
                m.agent_path === result.task_name &&
                (!e.at || textOf(m.timestamp) >= e.at),
            );
          if (matches.length === 1) child = textOf(matches[0].id);
        }
        if (/^[a-f0-9-]+$/i.test(child)) visit(child, key, e.at);
        else gaps.push(`no agent record identified at ${agent.key}:L${e.line}`);
      }
    }
  }
  visit(id, '', '');
  if (!agents.some((a) => a.transcript.events.some((e) => e.kind === 'call' && e.result && e.tool !== 'Agent'))) {
    throw new ToolkitError(gaps.join(', ') || 'no Codex tool results for this run');
  }
  return {
    final: undefined,
    agents,
    gaps,
    request: agents[0].transcript.events[0].text,
    cwd: '',
    id,
  };
}
