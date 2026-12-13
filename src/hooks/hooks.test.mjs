// The gates, exercised the way the harness runs them: a real event on stdin, a real
// decision on stdout.
//
// A false denial here does not fail a build — it blocks a legitimate tool call in daily
// work. So the cases that matter most are the ones asserting a call is *allowed*: a
// parallel batch, a re-read of a changed file, a `cd` that resolves, and a second refusal
// of the same subject.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { install, nodeBinary } from './install-hooks.mjs';
import {
  dumpedFiles,
  foregroundSleep,
  handRolledCleanup,
  heredocWrite,
  inlineScriptJson,
  perPathDiff,
  ranToolkit,
  stdinProseFlag,
  unmatchedGlob,
  unscopedKill,
} from './lib/bash-shapes.mjs';
import { isReadOnly } from './lib/read-only.mjs';
import { entries, headlessClaude, lastFullReadOf, nestedRunOpen, returnMarker, timeline } from './lib/transcript.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PRE_TOOL_USE = join(HERE, 'pre-tool-use.mjs');
const STOP = join(HERE, 'stop.mjs');

/** @type {string[]} */
const made = [];
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'mch-'));
  made.push(dir);
  return dir;
}

/**
 * Run a hook the way the harness does. `state` points the wedge-guard's scratch somewhere
 * disposable, so one test's denial cannot suppress another's.
 * @param {string} script @param {Record<string, unknown>} event @param {string} [state]
 * @returns {Record<string, any>}
 */
function hook(script, event, state = scratch()) {
  const out = execFileSync('node', [script], {
    input: JSON.stringify(event),
    encoding: 'utf8',
    env: {
      ...process.env,
      MY_COMMAND_HOOK_STATE: state,
      MY_COMMAND_HOOKS: '1',
      // Two things must not be inherited from whoever ran the suite. The gates append their
      // log under `CLAUDE_CONFIG_DIR`, so these fixtures would write into the human's own
      // `hooks.log`. And the outcome gate stands down in a non-interactive session, so a suite
      // run from inside a background job would exempt every case below from the gate it asserts.
      CLAUDE_CONFIG_DIR: state,
      // A refusal records a rule fire, and these fixtures must not land in the real record.
      MY_COMMAND_RULE_FIRES: join(state, 'rule-fires.jsonl'),
      CLAUDE_JOB_DIR: '',
      MY_COMMAND_NON_INTERACTIVE: '',
      CI: '',
    },
  });
  return out.trim() ? JSON.parse(out) : {};
}

/** @param {Record<string, any>} answer */
const denied = (answer) => answer?.hookSpecificOutput?.permissionDecision === 'deny';

/**
 * A transcript file built from a compact spec: each entry is a turn's tool calls, or the
 * string 'prompt' for a user message, or 'text' for a text-only reply, or `{say, calls}` for a
 * turn whose text matters — a nested handback, whose last line carries the return marker.
 * @param {('prompt' | 'text' | {name: string, input: Record<string, unknown>}[]
 *   | {say: string, calls?: {name: string, input: Record<string, unknown>}[]})[]} spec
 * @param {number} [startedAt]
 * @returns {string}
 */
function transcript(spec, startedAt = Date.now() - 600_000) {
  const dir = scratch();
  const path = join(dir, 'transcript.jsonl');
  const lines = spec.map((item, i) => {
    const timestamp = new Date(startedAt + i * 1000).toISOString();
    if (item === 'prompt') {
      return JSON.stringify({
        type: 'user',
        uuid: `u${i}`,
        timestamp,
        message: { role: 'user', content: [{ type: 'text', text: 'do the thing' }] },
      });
    }
    if (item === 'text') {
      return JSON.stringify({
        type: 'assistant',
        uuid: `a${i}`,
        timestamp,
        message: { role: 'assistant', content: [{ type: 'text', text: 'here is the answer' }] },
      });
    }
    if (Array.isArray(item)) {
      return JSON.stringify({
        type: 'assistant',
        uuid: `a${i}`,
        timestamp,
        message: {
          role: 'assistant',
          content: [
            { type: 'text', text: 'looking' },
            ...item.map((u, n) => ({ type: 'tool_use', id: `t${i}-${n}`, name: u.name, input: u.input })),
          ],
        },
      });
    }
    // Everything left is the `{say, calls}` form: a turn whose own text matters.
    return JSON.stringify({
      type: 'assistant',
      uuid: `a${i}`,
      timestamp,
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: item.say },
          ...(item.calls ?? []).map((u, n) => ({
            type: 'tool_use',
            id: `t${i}-${n}`,
            name: u.name,
            input: u.input,
          })),
        ],
      },
    });
  });
  writeFileSync(path, `${lines.join('\n')}\n`);
  return path;
}

/** @param {string} name @param {Record<string, unknown>} input */
const read = (name, input) => ({ name, input });

/**
 * A transcript in the shape the harness actually writes: **one record per content block**,
 * every block of one assistant message carrying that message's `id` and its own `uuid`. The
 * builder above puts a turn's blocks in a single record, which no real session does — use this
 * one for anything that counts turns.
 *
 * `failed` names the calls whose `tool_result` came back an error, addressed as
 * `<turn index>-<call index>`, so a refused read can be told from one that returned content.
 * @param {('prompt' | {name: string, input: Record<string, unknown>}[])[]} spec
 * @param {{failed?: string[], startedAt?: number}} [options]
 * @returns {string}
 */
function splitTranscript(spec, options = {}) {
  const startedAt = options.startedAt ?? Date.now() - 600_000;
  const failed = new Set(options.failed ?? []);
  const dir = scratch();
  const path = join(dir, 'transcript.jsonl');
  /** @type {string[]} */
  const lines = [];

  spec.forEach((item, i) => {
    const timestamp = new Date(startedAt + i * 1000).toISOString();
    if (item === 'prompt') {
      lines.push(
        JSON.stringify({
          type: 'user',
          uuid: `u${i}`,
          timestamp,
          message: { role: 'user', content: [{ type: 'text', text: 'do the thing' }] },
        }),
      );
      return;
    }
    const id = `msg_${i}`;
    // The text block is its own record too, exactly as the harness writes it.
    lines.push(
      JSON.stringify({
        type: 'assistant',
        uuid: `a${i}-text`,
        timestamp,
        message: { id, role: 'assistant', content: [{ type: 'text', text: 'looking' }] },
      }),
    );
    item.forEach((u, n) => {
      lines.push(
        JSON.stringify({
          type: 'assistant',
          uuid: `a${i}-${n}`,
          timestamp,
          message: {
            id,
            role: 'assistant',
            content: [{ type: 'tool_use', id: `t${i}-${n}`, name: u.name, input: u.input }],
          },
        }),
      );
    });
    // Results come back in one user record, the way the harness returns a batch.
    lines.push(
      JSON.stringify({
        type: 'user',
        uuid: `ur${i}`,
        timestamp,
        message: {
          role: 'user',
          content: item.map((_u, n) => ({
            type: 'tool_result',
            tool_use_id: `t${i}-${n}`,
            is_error: failed.has(`${i}-${n}`),
            content: failed.has(`${i}-${n}`) ? 'refused' : 'ok',
          })),
        },
      }),
    );
  });

  writeFileSync(path, `${lines.join('\n')}\n`);
  return path;
}

// ── read-only classification ────────────────────────────────────────────────────────

test('read-only classification recognizes probes and refuses to guess', () => {
  assert.equal(isReadOnly('Read', { file_path: '/a' }), true);
  assert.equal(isReadOnly('Grep', { pattern: 'x' }), true);
  assert.equal(isReadOnly('Edit', { file_path: '/a' }), false);
  assert.equal(isReadOnly('Bash', { command: 'git status --porcelain' }), true);
  assert.equal(isReadOnly('Bash', { command: 'rg --files src | head -20' }), true);
  assert.equal(isReadOnly('Bash', { command: 'my-command-tools state' }), true);
  assert.equal(isReadOnly('Bash', { command: 'my-command-tools worktree list' }), true);

  // Mutations, and anything whose real command is not what is written.
  assert.equal(isReadOnly('Bash', { command: 'git commit -m x' }), false);
  assert.equal(isReadOnly('Bash', { command: 'my-command-tools worktree begin --branch x' }), false);
  assert.equal(isReadOnly('Bash', { command: 'git status && rm -rf /tmp/x' }), false);
  assert.equal(isReadOnly('Bash', { command: 'ls > out.txt' }), false);
  assert.equal(isReadOnly('Bash', { command: 'BASE=$(git merge-base origin/main HEAD)' }), false);
  assert.equal(isReadOnly('Bash', { command: 'gh pr checks --watch' }), false);
  assert.equal(isReadOnly('Bash', { command: 'pnpm test' }), false);
  // A backgrounded probe is a process to manage, not a probe that answers and exits.
  assert.equal(isReadOnly('Bash', { command: 'ls', run_in_background: true }), false);
});

// ── serial discovery (R2) ───────────────────────────────────────────────────────────

test('serial discovery: three read-only turns pass, the fourth is refused', () => {
  const three = transcript([
    'prompt',
    [read('Read', { file_path: '/x/a.ts' })],
    [read('Read', { file_path: '/x/b.ts' })],
    [read('Read', { file_path: '/x/c.ts' })],
  ]);
  const answer = hook(PRE_TOOL_USE, {
    session_id: 's1',
    transcript_path: three,
    cwd: '/x',
    tool_name: 'Grep',
    tool_input: { pattern: 'foo' },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /parallel tool calls in a single turn/);
  // The enumeration guidance moved out of the shared prose and into this refusal.
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /its output \*is\* the enumeration/);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /is not a dependency/);
});

test('serial discovery: a batch of parallel calls is one turn, so it is never refused', () => {
  // Twelve files read in three turns — the behaviour the gate exists to produce.
  const batched = transcript([
    'prompt',
    [1, 2, 3, 4].map((n) => read('Read', { file_path: `/x/${n}.ts` })),
    [5, 6, 7, 8].map((n) => read('Read', { file_path: `/x/${n}.ts` })),
  ]);
  const answer = hook(PRE_TOOL_USE, {
    session_id: 's2',
    transcript_path: batched,
    cwd: '/x',
    tool_name: 'Read',
    tool_input: { file_path: '/x/9.ts' },
  });
  assert.equal(denied(answer), false);
});

test('serial discovery: an action between the reads breaks the run', () => {
  const withAction = transcript([
    'prompt',
    [read('Read', { file_path: '/x/a.ts' })],
    [read('Read', { file_path: '/x/b.ts' })],
    [read('Edit', { file_path: '/x/b.ts' })],
    [read('Read', { file_path: '/x/c.ts' })],
  ]);
  const answer = hook(PRE_TOOL_USE, {
    session_id: 's3',
    transcript_path: withAction,
    cwd: '/x',
    tool_name: 'Read',
    tool_input: { file_path: '/x/d.ts' },
  });
  assert.equal(denied(answer), false);
});

test('serial discovery: a user prompt starts the count over', () => {
  const line = transcript([
    'prompt',
    [read('Read', { file_path: '/x/a.ts' })],
    [read('Read', { file_path: '/x/b.ts' })],
    [read('Read', { file_path: '/x/c.ts' })],
    'prompt',
  ]);
  const answer = hook(PRE_TOOL_USE, {
    session_id: 's4',
    transcript_path: line,
    cwd: '/x',
    tool_name: 'Read',
    tool_input: { file_path: '/x/d.ts' },
  });
  assert.equal(denied(answer), false);
});

test('serial discovery: the same run is never refused twice', () => {
  const state = scratch();
  const line = transcript([
    'prompt',
    [read('Read', { file_path: '/x/a.ts' })],
    [read('Read', { file_path: '/x/b.ts' })],
    [read('Read', { file_path: '/x/c.ts' })],
  ]);
  const event = {
    session_id: 's5',
    transcript_path: line,
    cwd: '/x',
    tool_name: 'Read',
    tool_input: { file_path: '/x/d.ts' },
  };
  assert.equal(denied(hook(PRE_TOOL_USE, event, state)), true);
  // The gate has had its say; a second refusal would leave the agent no way forward.
  assert.equal(denied(hook(PRE_TOOL_USE, event, state)), false);
});

// ── the turn boundary, as the harness actually writes it ────────────────────────────

test('one message is one turn even though its blocks are separate records', () => {
  const line = timeline(
    entries(splitTranscript(['prompt', [1, 2, 3, 4, 5].map((n) => read('Read', { file_path: `/x/${n}.ts` }))])),
  );
  const assistantTurns = line.filter((t) => t !== null);
  assert.equal(assistantTurns.length, 1, 'five parallel calls are one turn, not five');
  assert.equal(assistantTurns[0].toolUses.length, 5);
});

test('serial discovery: a parallel batch is never refused, in the real transcript shape', () => {
  // Eight parallel `Read`s in one turn, once refused as "call #7 in a row, each in its own
  // turn" because each block counted as a turn.
  const batch = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => read('Read', { file_path: `/x/${n}.ts` }));
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'pb1',
    transcript_path: splitTranscript(['prompt', batch]),
    cwd: '/x',
    tool_name: 'Read',
    tool_input: { file_path: '/x/8.ts' },
  });
  assert.equal(denied(answer), false);
});

test('serial discovery: batched turns never accumulate, however many there are', () => {
  // Four consecutive turns, each correctly batched: the prescribed form, four times over.
  /** @type {('prompt' | {name: string, input: Record<string, unknown>}[])[]} */
  const spec = [
    'prompt',
    ...[0, 1, 2, 3].map((turn) => [1, 2, 3].map((n) => read('Read', { file_path: `/x/${turn}-${n}.ts` }))),
  ];
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'pb2',
    transcript_path: splitTranscript(spec),
    cwd: '/x',
    tool_name: 'Read',
    tool_input: { file_path: '/x/next.ts' },
  });
  assert.equal(denied(answer), false);
});

test('serial discovery: genuinely serial single-call turns are still refused', () => {
  // The case the gate is for, in the same real shape: one call per turn, nothing between.
  /** @type {('prompt' | {name: string, input: Record<string, unknown>}[])[]} */
  const spec = ['prompt', ...['a', 'b', 'c'].map((name) => [read('Read', { file_path: `/x/${name}.ts` })])];
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'pb3',
    transcript_path: splitTranscript(spec),
    cwd: '/x',
    tool_name: 'Read',
    tool_input: { file_path: '/x/d.ts' },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /parallel tool calls in a single turn/);
});

test('serial discovery: the corrective batch after a refusal is not refused again', () => {
  // The recorded failure, exactly as it happened: four single-call turns, a refusal on the
  // fourth, then twelve probes collapsed into one turn — and the first call of that batch
  // refused again, because `PreToolUse` fires before the other eleven are written and the turn
  // therefore reads as single-call. The refused probe in turn index 4 is the evidence that
  // survives the scratch file, so the gate stays silent for the rest of the run.
  /** @type {('prompt' | {name: string, input: Record<string, unknown>}[])[]} */
  const spec = ['prompt', ...['a', 'b', 'c', 'd'].map((name) => [read('Bash', { command: `rg -n ${name} src` })])];
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'pb4',
    transcript_path: splitTranscript(spec, { failed: ['4-0'] }),
    cwd: '/x',
    tool_name: 'Bash',
    tool_input: { command: 'rg -n parseJudgeEntries src' },
  });
  assert.equal(denied(answer), false);
});

test('serial discovery: a long phase of correctly batched turns is never refused', () => {
  // Judging, review and doc-audit phases are legitimately many read-only turns in sequence.
  // Eight batched turns is a long phase done right, and length alone is not the fault.
  /** @type {('prompt' | {name: string, input: Record<string, unknown>}[])[]} */
  const spec = [
    'prompt',
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((turn) =>
      [1, 2, 3, 4].map((n) => read('Read', { file_path: `/x/${turn}-${n}.ts` })),
    ),
  ];
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'pb5',
    transcript_path: splitTranscript(spec),
    cwd: '/x',
    tool_name: 'Read',
    tool_input: { file_path: '/x/next.ts' },
  });
  assert.equal(denied(answer), false);
});

test('serial discovery: a probe that succeeded still counts toward the run', () => {
  // The suppression keys on a *failed* call, so an ordinary run of single-call turns whose
  // probes all returned content is refused exactly as before.
  /** @type {('prompt' | {name: string, input: Record<string, unknown>}[])[]} */
  const spec = ['prompt', ...['a', 'b', 'c'].map((name) => [read('Bash', { command: `rg -n ${name} src` })])];
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'pb6',
    transcript_path: splitTranscript(spec),
    cwd: '/x',
    tool_name: 'Bash',
    tool_input: { command: 'rg -n d src' },
  });
  assert.equal(denied(answer), true);
});

test('a batch does not refuse its own calls as reads it already made', () => {
  // Ten parallel reads of ten distinct, never-read files: nine were once refused as files the
  // batch had already read.
  const dir = scratch();
  const files = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => join(dir, `f${n}.ts`));
  const old = (Date.now() - 3_600_000) / 1000;
  for (const file of files) {
    writeFileSync(file, 'x\n');
    utimesSync(file, old, old);
  }

  const batch = files.map((file) => read('Read', { file_path: file }));
  const line = splitTranscript(['prompt', batch]);
  for (const file of files) {
    const answer = hook(PRE_TOOL_USE, {
      session_id: 'pb4',
      transcript_path: line,
      cwd: dir,
      tool_name: 'Read',
      tool_input: { file_path: file },
    });
    assert.equal(denied(answer), false, `${file} is being read by this very batch`);
  }
});

test('a read that was refused is not recorded as a read', () => {
  const dir = scratch();
  const file = join(dir, 'api.ts');
  writeFileSync(file, 'export const a = 1;\n');
  const old = (Date.now() - 3_600_000) / 1000;
  utimesSync(file, old, old);

  // The earlier call never returned content, so re-issuing it is the first real read.
  const refused = splitTranscript(['prompt', [read('Read', { file_path: file })], [read('Grep', { pattern: 'x' })]], {
    failed: ['1-0'],
  });
  assert.equal(
    denied(
      hook(PRE_TOOL_USE, {
        session_id: 'fr1',
        transcript_path: refused,
        cwd: dir,
        tool_name: 'Read',
        tool_input: { file_path: file },
      }),
    ),
    false,
  );

  // The same transcript with the read succeeding is the redundant re-read it always was.
  const succeeded = splitTranscript(['prompt', [read('Read', { file_path: file })], [read('Grep', { pattern: 'x' })]]);
  assert.equal(
    denied(
      hook(PRE_TOOL_USE, {
        session_id: 'fr2',
        transcript_path: succeeded,
        cwd: dir,
        tool_name: 'Read',
        tool_input: { file_path: file },
      }),
    ),
    true,
  );
});

test('a transcript belonging to another run is not evidence about this one', () => {
  const dir = scratch();
  const file = join(dir, 'api.ts');
  writeFileSync(file, 'export const a = 1;\n');
  const old = (Date.now() - 3_600_000) / 1000;
  utimesSync(file, old, old);

  // A subagent's call arrives carrying the parent's transcript, while its own turns are written
  // beside it under `subagents/`. The parent's history says this file was read; the run making
  // the call may never have read it.
  const parent = splitTranscript(['prompt', [read('Read', { file_path: file })], [read('Grep', { pattern: 'x' })]]);
  const event = {
    session_id: 'ft1',
    transcript_path: parent,
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: file },
  };
  assert.equal(denied(hook(PRE_TOOL_USE, event)), true, 'with no subagent, the parent transcript is this run');

  const sub = join(dirname(parent), 'transcript', 'subagents');
  mkdirSync(sub, { recursive: true });
  writeFileSync(join(sub, 'agent-1.jsonl'), '{}\n');
  assert.equal(denied(hook(PRE_TOOL_USE, event)), false, 'a live subagent means this history is not its own');
});

// ── redundant reads (R3) ────────────────────────────────────────────────────────────

test('redundant read: a whole-file re-read of an unchanged file is refused', () => {
  const dir = scratch();
  const file = join(dir, 'api.ts');
  writeFileSync(file, 'export const a = 1;\n');
  // Modified well before the earlier read, which is what "unchanged since" means.
  const old = (Date.now() - 3_600_000) / 1000;
  utimesSync(file, old, old);

  const line = transcript(['prompt', [read('Read', { file_path: file })], [read('Grep', { pattern: 'x' })]]);
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'r1',
    transcript_path: line,
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: file },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /rg -n 'firstSymbol\|secondSymbol'/);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /offset/);
  // The shared prose no longer lists what licenses a re-read, so the refusal has to.
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /a formatter, a generator/);
});

test('redundant read: a re-read after the file changed passes', () => {
  const dir = scratch();
  const file = join(dir, 'api.ts');
  writeFileSync(file, 'export const a = 1;\n');
  const line = transcript(
    ['prompt', [read('Read', { file_path: file })]],
    // The earlier read happened ten minutes ago; the file was written just now.
    Date.now() - 600_000,
  );
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'r2',
    transcript_path: line,
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: file },
  });
  assert.equal(denied(answer), false);
});

test('redundant read: a targeted slice is always allowed', () => {
  const dir = scratch();
  const file = join(dir, 'api.ts');
  writeFileSync(file, 'export const a = 1;\n');
  const old = (Date.now() - 3_600_000) / 1000;
  utimesSync(file, old, old);

  const line = transcript(['prompt', [read('Read', { file_path: file })]]);
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'r3',
    transcript_path: line,
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: file, offset: 40, limit: 20 },
  });
  assert.equal(denied(answer), false);
});

test('redundant read: an earlier slice does not make the first whole-file read redundant', () => {
  const dir = scratch();
  const file = join(dir, 'api.ts');
  writeFileSync(file, 'export const a = 1;\n');
  const old = (Date.now() - 3_600_000) / 1000;
  utimesSync(file, old, old);

  const line = transcript(['prompt', [read('Read', { file_path: file, offset: 1, limit: 5 })]]);
  assert.equal(lastFullReadOf(timeline([]), file), 0);
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'r4',
    transcript_path: line,
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: file },
  });
  assert.equal(denied(answer), false);
});

// ── relative cd (R4) ────────────────────────────────────────────────────────────────

test('relative cd: a path that does not resolve from here is refused', () => {
  const dir = scratch();
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'c1',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'cd apps/nexus-ui && pnpm dev' },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /--cwd <absolute path>/);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /git -C/);
});

test('relative cd: a path that does resolve, an absolute one, and an expanded one all pass', () => {
  const dir = scratch();
  execFileSync('mkdir', ['-p', join(dir, 'apps', 'ui')]);
  for (const command of [
    'cd apps/ui && ls',
    `cd ${dir} && ls`,
    'cd ~/Documents && ls',
    'cd "$REPO_ROOT" && ls',
    'cd - && ls',
  ]) {
    const answer = hook(PRE_TOOL_USE, {
      session_id: 'c2',
      transcript_path: transcript(['prompt']),
      cwd: dir,
      tool_name: 'Bash',
      tool_input: { command },
    });
    assert.equal(denied(answer), false, `should allow: ${command}`);
  }
});

// ── redundant reads: per-path, not session-wide ──────────────────────────────────────

test('redundant read: an edit to a *different* file does not license a re-read of this one', () => {
  // The recorded sessions all re-read one file while editing others, so a session-wide
  // "something changed" test would have allowed every one of them.
  const dir = scratch();
  const stale = join(dir, 'api.ts');
  const edited = join(dir, 'other.ts');
  writeFileSync(stale, 'export const a = 1;\n');
  const old = (Date.now() - 3_600_000) / 1000;
  utimesSync(stale, old, old);

  const line = transcript([
    'prompt',
    [read('Read', { file_path: stale })],
    [read('Read', { file_path: edited })],
    [read('Edit', { file_path: edited })],
  ]);
  // Written after the reads, so this file genuinely did change — the other one did not.
  writeFileSync(edited, 'export const b = 2;\n');

  const answer = hook(PRE_TOOL_USE, {
    session_id: 'r5',
    transcript_path: line,
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: stale },
  });
  assert.equal(denied(answer), true);

  // And the file that did change is still re-readable.
  const allowed = hook(PRE_TOOL_USE, {
    session_id: 'r6',
    transcript_path: line,
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: edited },
  });
  assert.equal(denied(allowed), false);
});

// ── read before write: the gate that was removed ────────────────────────────────────

test('no edit is refused for want of a prior read, whatever the transcript says', () => {
  const dir = scratch();
  const existing = join(dir, 'CHANGELOG.md');
  writeFileSync(existing, '# Changelog\n');

  // The case the removed gate refused: an existing file, never read in this transcript. The
  // harness still rejects a genuinely unread edit itself; the hook no longer offers an opinion.
  const existingFile = hook(PRE_TOOL_USE, {
    session_id: 'e1',
    transcript_path: transcript(['prompt', [read('Read', { file_path: join(dir, 'elsewhere.ts') })]]),
    cwd: dir,
    tool_name: 'Edit',
    tool_input: { file_path: existing, old_string: 'a', new_string: 'b' },
  });
  assert.equal(denied(existingFile), false);

  // A `Write` of a path that does not exist is a create, and no read can ever precede it —
  // the refusal it used to draw was one nothing could satisfy.
  for (const path of [join(dir, 'tmp', 'pr-body.md'), join(dir, 'commit-msg.txt')]) {
    const created = hook(PRE_TOOL_USE, {
      session_id: 'e2',
      transcript_path: transcript(['prompt']),
      cwd: dir,
      tool_name: 'Write',
      tool_input: { file_path: path, content: 'hi' },
    });
    assert.equal(denied(created), false, `creating ${path} needs no prior read`);
  }
});

// ── the refusal hands over the form that runs ───────────────────────────────────────

test('relative cd: the denial names the absolute path the cd was reaching for', () => {
  const dir = scratch();
  mkdirSync(join(dir, 'server', 'nexus'), { recursive: true });
  const from = join(dir, 'apps', 'admin');
  mkdirSync(from, { recursive: true });

  const answer = hook(PRE_TOOL_USE, {
    session_id: 'cd9',
    transcript_path: transcript(['prompt']),
    cwd: from,
    tool_name: 'Bash',
    tool_input: { command: 'cd server/nexus && ls' },
  });
  assert.equal(denied(answer), true);
  // Not "spell it absolutely" — the absolute path itself, ready to use.
  assert.ok(answer.hookSpecificOutput.permissionDecisionReason.includes(join(dir, 'server', 'nexus')));
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /--cwd /);
});

test('unmatched glob: the denial carries the same command with the pattern quoted', () => {
  const dir = scratch();
  writeFileSync(join(dir, 'a.md'), '');
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'g9',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'ls -l *.ts' },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /ls -l '\*\.ts'/);
});

test('unmatched glob: a stray trailing separator is reported and repaired, not quoted in place', () => {
  // Four recorded patterns carried a trailing `;`. Quoting one as written stops the abort and
  // leaves the program matching nothing, which is the worse answer because it looks like one.
  const dir = scratch();
  writeFileSync(join(dir, 'a.md'), '');
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'g10',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'ls -l *.tsx;' },
  });
  assert.equal(denied(answer), true);
  const why = answer.hookSpecificOutput.permissionDecisionReason;
  assert.match(why, /never part of it/);
  assert.match(why, /ls -l '\*\.tsx'/);
});

test('grep --include: the bare glob is refused whatever its quoting, and rg -g is named', () => {
  const dir = scratch();
  // Matching files exist, so the unmatched-glob gate has nothing to say — this is the shape
  // being refused, not a pattern that happens to match nothing.
  writeFileSync(join(dir, 'a.ts'), '');
  for (const [id, command] of [
    ['inc1', 'grep -rn foo --include=*.ts .'],
    ['inc2', "grep -rn foo --include='*.ts' ."],
    ['inc3', 'grep -rn foo --exclude=*.test.ts .'],
  ]) {
    const answer = hook(PRE_TOOL_USE, {
      session_id: id,
      transcript_path: transcript(['prompt']),
      cwd: dir,
      tool_name: 'Bash',
      tool_input: { command },
    });
    assert.equal(denied(answer), true, command);
    assert.match(answer.hookSpecificOutput.permissionDecisionReason, /rg -g '/, command);
  }
});

test('grep --include: the stray separator is stripped from the rg form it hands back', () => {
  const dir = scratch();
  writeFileSync(join(dir, 'a.tsx'), '');
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'inc4',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'grep -rn foo --include=*.tsx; .' },
  });
  assert.equal(denied(answer), true);
  const why = answer.hookSpecificOutput.permissionDecisionReason;
  assert.match(why, /rg -g '\*\.tsx'/);
  assert.doesNotMatch(why, /rg -g '\*\.tsx;'/);
});

test('grep --include: rg with its own -g, and a grep with no glob flag, both pass', () => {
  const dir = scratch();
  writeFileSync(join(dir, 'a.ts'), '');
  for (const [id, command] of [
    ['inc5', "rg -g '*.ts' foo ."],
    ['inc6', 'grep -rn foo src'],
  ]) {
    const answer = hook(PRE_TOOL_USE, {
      session_id: id,
      transcript_path: transcript(['prompt']),
      cwd: dir,
      tool_name: 'Bash',
      tool_input: { command },
    });
    assert.equal(denied(answer), false, command);
  }
});

test('relative cd: a cwd that is already the target is told to drop the cd, not to spell a path', () => {
  // The highest-volume shape in this family: `cd server` from inside `…/server`. Naming an
  // absolute path to change into answers a question nobody asked; the `cd` is a no-op.
  const dir = join(scratch(), 'server');
  mkdirSync(dir, { recursive: true });
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'noop1',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'cd server && pnpm typecheck' },
  });
  assert.equal(denied(answer), true);
  const why = answer.hookSpecificOutput.permissionDecisionReason;
  assert.match(why, /already there/);
  assert.match(why, /pnpm typecheck/);
  assert.doesNotMatch(why, /That path does exist here/);
});

test('worktree program: a loop sent from inside a worktree is refused with the decomposition', () => {
  // Claude Code's own gate answers this with "too complex to verify that it stays inside the
  // worktree", names no alternative, and repeats — nine times in one recorded worktree.
  const dir = join(scratch(), '.claude', 'worktrees', 'feat-x');
  mkdirSync(dir, { recursive: true });
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'wt1',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'for f in a b c; do cat "$f.md"; done' },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /separate calls/);
});

test('worktree program: the same loop outside a worktree passes, and an && chain always does', () => {
  const outside = scratch();
  const inside = join(scratch(), '.claude', 'worktrees', 'feat-y');
  mkdirSync(inside, { recursive: true });
  for (const [id, cwd, command] of [
    ['wt2', outside, 'for f in a b; do echo "$f"; done'],
    ['wt3', inside, 'ls -l && git status'],
    ['wt4', inside, 'if [ -f a ]; then ls; fi'],
  ]) {
    const answer = hook(PRE_TOOL_USE, {
      session_id: id,
      transcript_path: transcript(['prompt']),
      cwd,
      tool_name: 'Bash',
      tool_input: { command },
    });
    assert.equal(denied(answer), false, command);
  }
});

test('okf bundle: a grep sweep of a bundle is refused and okq is named', () => {
  const dir = scratch();
  const bundle = join(dir, 'docs');
  mkdirSync(bundle, { recursive: true });
  writeFileSync(join(bundle, 'index.md'), '---\nokf_version: "0.1"\n---\n\n# KB\n');
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'okf1',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'grep -rn "not-found" docs' },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /okq --bundle/);
});

test('okf bundle: a directory that does not declare itself one is swept without comment', () => {
  const dir = scratch();
  const plain = join(dir, 'src');
  mkdirSync(plain, { recursive: true });
  writeFileSync(join(plain, 'index.md'), '---\ntitle: not a bundle\n---\n');
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'okf2',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'grep -rn "thing" src' },
  });
  assert.equal(denied(answer), false);
});

test('EnterWorktree: a subagent-s creating form is refused from a repository root, path form is not', () => {
  const dir = scratch();
  mkdirSync(join(dir, '.git'), { recursive: true });
  const denyAnswer = hook(PRE_TOOL_USE, {
    session_id: 'ew1',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    agent_id: 'agent-1',
    agent_type: 'mycommand-delegate',
    tool_name: 'EnterWorktree',
    tool_input: { name: 'feat-x' },
  });
  assert.equal(denied(denyAnswer), true);
  assert.match(denyAnswer.hookSpecificOutput.permissionDecisionReason, /subagent/);
  assert.match(denyAnswer.hookSpecificOutput.permissionDecisionReason, /workingRoot/);

  const allowed = hook(PRE_TOOL_USE, {
    session_id: 'ew2',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    agent_id: 'agent-1',
    agent_type: 'mycommand-delegate',
    tool_name: 'EnterWorktree',
    tool_input: { path: join(dir, '.claude', 'worktrees', 'feat-x') },
  });
  assert.equal(denied(allowed), false);
});

test('EnterWorktree: a top-level session at a repository root may create a worktree', () => {
  const dir = scratch();
  mkdirSync(join(dir, '.git'), { recursive: true });
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'ew4',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'EnterWorktree',
    tool_input: { name: 'feat-x' },
  });
  assert.equal(denied(answer), false);

  // A `--agent` session sends `agent_type` on the main thread too, with no `agent_id`.
  const agentSession = hook(PRE_TOOL_USE, {
    session_id: 'ew5',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    agent_type: 'mycommand-delegate',
    tool_name: 'EnterWorktree',
    tool_input: { name: 'feat-x' },
  });
  assert.equal(denied(agentSession), false);
});

test('EnterWorktree: a cwd that is not a repository root is left alone', () => {
  const dir = join(scratch(), 'nested');
  mkdirSync(dir, { recursive: true });
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'ew3',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    agent_id: 'agent-1',
    tool_name: 'EnterWorktree',
    tool_input: { name: 'feat-x' },
  });
  assert.equal(denied(answer), false);
});

/** A run that has already changed a file since the prompt. */
const workedRun = () =>
  transcript([
    'prompt',
    [{ name: 'Bash', input: { command: 'my-command-tools state' } }],
    [{ name: 'Edit', input: { file_path: '/repo/src/a.ts', old_string: 'a', new_string: 'b' } }],
  ]);

test('closing turn: a TaskCreate that schedules the run-s own final message is refused', () => {
  // One recorded run created exactly this task — "Deliver the final report as a message with text
  // and zero tool calls" — and then sent nothing, because creating it was itself the last call.
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'ct1',
    transcript_path: workedRun(),
    cwd: scratch(),
    tool_name: 'TaskCreate',
    tool_input: { subject: 'Deliver the final report as a message with text and zero tool calls' },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /text alone/);
});

test('closing turn: the start-of-run anchor written with TaskCreate is allowed', () => {
  // `shared/closing-turn-anchor.md` asks for this item before the first tool call.
  for (const spec of [
    ['prompt'],
    [
      'prompt',
      [{ name: 'Skill', input: { skill: 'task' } }],
      [
        { name: 'TaskCreate', input: { subject: 'Fix the gate' } },
        { name: 'Bash', input: { command: 'my-command-tools state' } },
        { name: 'Read', input: { file_path: '/repo/AGENTS.md' } },
      ],
    ],
  ]) {
    const answer = hook(PRE_TOOL_USE, {
      session_id: 'ct3',
      transcript_path: transcript(/** @type {any} */ (spec)),
      cwd: scratch(),
      tool_name: 'TaskCreate',
      tool_input: { subject: 'Close the run in a text-only turn' },
    });
    assert.equal(denied(answer), false);
  }
});

test('closing turn: work done for an earlier prompt does not make this run-s anchor an ending', () => {
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'ct4',
    transcript_path: transcript([
      'prompt',
      [{ name: 'Edit', input: { file_path: '/repo/src/a.ts', old_string: 'a', new_string: 'b' } }],
      'text',
      'prompt',
    ]),
    cwd: scratch(),
    tool_name: 'TaskCreate',
    tool_input: { subject: 'Close the run in a text-only turn' },
  });
  assert.equal(denied(answer), false);
});

test('closing turn: the anchor wording after real work is refused once, then let through', () => {
  const state = scratch();
  const event = {
    session_id: 'ct5',
    transcript_path: workedRun(),
    cwd: scratch(),
    tool_name: 'TaskCreate',
    tool_input: { subject: 'Close the run in a text-only turn' },
  };
  assert.equal(denied(hook(PRE_TOOL_USE, event, state)), true);
  assert.equal(denied(hook(PRE_TOOL_USE, event, state)), false);
});

test('closing turn: an ordinary TaskCreate is untouched', () => {
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'ct2',
    transcript_path: transcript(['prompt']),
    cwd: scratch(),
    tool_name: 'TaskCreate',
    tool_input: { subject: 'Add the changelog entry for the new gate' },
  });
  assert.equal(denied(answer), false);
});

test('closing turn: a typed prompt and a command body that names a notice both start the run', () => {
  // The harness writes a typed prompt with `content` as a bare string, and a `/task` body loaded
  // by `Skill` mentions `<task-notification>`. Neither may be skipped as a boundary, or the walk
  // back reaches the previous conversation's edits and refuses this run's anchor.
  const path = join(scratch(), 'transcript.jsonl');
  /** @param {number} i */
  const at = (i) => new Date(Date.now() - 600_000 + i * 1000).toISOString();
  /** @param {number} i @param {unknown} content @param {Record<string, unknown>} [extra] */
  const user = (i, content, extra = {}) => ({
    type: 'user',
    uuid: `u${i}`,
    timestamp: at(i),
    message: { role: 'user', content },
    ...extra,
  });
  /** @param {number} i @param {string} name @param {Record<string, unknown>} input */
  const turn = (i, name, input) => ({
    type: 'assistant',
    uuid: `a${i}`,
    timestamp: at(i),
    message: { id: `m${i}`, role: 'assistant', content: [{ type: 'tool_use', id: `t${i}`, name, input }] },
  });
  const records = [
    user(0, 'fix the thing'),
    turn(1, 'Edit', { file_path: '/repo/src/a.ts', old_string: 'a', new_string: 'b' }),
    user(2, '<task-notification><tool-use-id>bg</tool-use-id> exited 0</task-notification>'),
    user(3, 'yes please, using /task'),
    turn(4, 'Skill', { skill: 'task' }),
    user(5, [{ type: 'text', text: 'Take a task to a PR. Wait for each `<task-notification>`.' }], { isMeta: true }),
  ];
  writeFileSync(path, `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'ct7',
    transcript_path: path,
    cwd: scratch(),
    tool_name: 'TaskCreate',
    tool_input: { subject: 'Close the run in a text-only turn' },
  });
  assert.equal(denied(answer), false);
});

test('timeline: a notice written as a bare string is still not a prompt', () => {
  const at = new Date().toISOString();
  const line = timeline([
    {
      type: 'assistant',
      uuid: 'a0',
      timestamp: at,
      message: { id: 'm0', role: 'assistant', content: [{ type: 'text', text: 'waiting' }] },
    },
    {
      type: 'user',
      uuid: 'u1',
      timestamp: at,
      message: { role: 'user', content: '<task-notification>done</task-notification>' },
    },
    {
      type: 'user',
      uuid: 'u2',
      timestamp: at,
      message: { role: 'user', content: '<system-reminder>\n[SYSTEM NOTIFICATION - NOT USER INPUT]\nx' },
    },
  ]);
  assert.equal(line.includes(null), false);
});

test('oversized read: a whole-file Read that cannot fit the token cap is refused, a slice is not', () => {
  // Six recorded refusals of "exceeds maximum allowed tokens (25000)", rediscovered per file by
  // four separate sessions — each call was certain to fail before it was sent.
  const dir = scratch();
  const big = join(dir, 'batch-17.json');
  // Comfortably past the 90KB bound, which is where a whole-file read stops fitting the cap.
  writeFileSync(big, `{"rows":[${'"aaaaaaaaaaaaaaaa",'.repeat(7000)}"z"]}`);
  const refused = hook(PRE_TOOL_USE, {
    session_id: 'big1',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: big },
  });
  assert.equal(denied(refused), true);
  assert.match(refused.hookSpecificOutput.permissionDecisionReason, /offset/);

  const sliced = hook(PRE_TOOL_USE, {
    session_id: 'big2',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: big, offset: 1, limit: 200 },
  });
  assert.equal(denied(sliced), false);
});

test('oversized read: a file inside the cap is read whole without comment', () => {
  const dir = scratch();
  const small = join(dir, 'api.ts');
  writeFileSync(small, 'export const a = 1;\n'.repeat(50));
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'big3',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: small },
  });
  assert.equal(denied(answer), false);
});

test('shell-composed file: cat and printf redirected into a file are refused, per target', () => {
  // The gate used to see only a heredoc, and to key one denial per session — so the second
  // composition went through unrefused and failed in the shell instead.
  const dir = scratch();
  const state = scratch();
  const first = hook(
    PRE_TOOL_USE,
    {
      session_id: 'sc1',
      transcript_path: transcript(['prompt']),
      cwd: dir,
      tool_name: 'Bash',
      tool_input: { command: `cat > ${join(dir, 'errors.ts')} <<'EOF'\nexport const a = 1;\nEOF` },
    },
    state,
  );
  assert.equal(denied(first), true);
  assert.match(first.hookSpecificOutput.permissionDecisionReason, /errors\.ts/);

  const second = hook(
    PRE_TOOL_USE,
    {
      session_id: 'sc1',
      transcript_path: transcript(['prompt']),
      cwd: dir,
      tool_name: 'Bash',
      tool_input: { command: `printf 'x\\n' > ${join(dir, 'notes.md')}` },
    },
    state,
  );
  assert.equal(denied(second), true, 'a different target is a different subject');
});

test('shell-composed file: a program capturing its own output is not composing one', () => {
  const dir = scratch();
  for (const [id, command] of [
    ['sc2', 'pnpm test > /tmp/verify.log 2>&1'],
    ['sc3', 'gh pr view 12 --json title > /tmp/pr.json'],
    ['sc4', 'echo note > "$CLAUDE_JOB_DIR/tmp/note.txt"'],
  ]) {
    const answer = hook(PRE_TOOL_USE, {
      session_id: id,
      transcript_path: transcript(['prompt']),
      cwd: dir,
      tool_name: 'Bash',
      tool_input: { command },
    });
    assert.equal(denied(answer), false, command);
  }
});

test('heredoc: a stdin heredoc is untouched even beside a quoted arrow or a pipe', () => {
  // Both feed a program's stdin, which the gate is documented not to touch.
  assert.equal(heredocWrite("ls -l $HOOK | sed 's/.*-> //'\nnode hook <<JSON\n{}\nJSON"), false);
  assert.equal(heredocWrite('node hook <<JSON | jq -r .decision\n{"a":1}\nJSON'), false);
  // A `>` inside the body is data, not a redirect.
  assert.equal(heredocWrite('node hook <<JSON\n{"note":"a > b"}\nJSON'), false);
  // A real redirect still composes a file, and so does a tee.
  assert.equal(heredocWrite('cat <<EOF > /tmp/out.txt\nhi\nEOF'), true);
  assert.equal(heredocWrite('cat <<EOF | tee /tmp/out.txt\nhi\nEOF'), true);
});

// ── bash shapes that fail on their own ──────────────────────────────────────────────

test('bash shapes: the detectors judge only what they can see', () => {
  const dir = scratch();
  writeFileSync(join(dir, 'a.ts'), '');

  // Globs: an unquoted pattern matching nothing aborts the command under zsh.
  assert.equal(unmatchedGlob('ls vitest.config*', dir), 'vitest.config*');
  assert.equal(unmatchedGlob('grep -r --include=*.ts foo .', dir), '--include=*.ts');
  assert.equal(unmatchedGlob('ls *.ts', dir), null);
  assert.equal(unmatchedGlob("rg -g '*.md' foo", dir), null);
  assert.equal(unmatchedGlob('ls "$SOME/*.md"', dir), null);
  assert.equal(unmatchedGlob('ls $HOME/*.nope', dir), null);
  assert.equal(unmatchedGlob('cat <<EOF\n*.nope\nEOF', dir), null);

  // Foreground waits, which the harness refuses along with anything chained to them.
  assert.equal(foregroundSleep('pnpm start > srv.log 2>&1 & sleep 12; grep -i error srv.log', false), 'sleep 12');
  assert.equal(foregroundSleep('sleep 5', true), null);
  assert.equal(foregroundSleep('ls -la', false), null);

  // Heredocs that compose a file; the Write tool does the same with no shell.
  assert.equal(heredocWrite('cat > /tmp/x.sh <<EOF\necho hi\nEOF'), true);
  assert.equal(heredocWrite("tee pr-body.md <<'MD'\nbody\nMD"), true);
  assert.equal(heredocWrite('node - <<EOF\nconsole.log(1)\nEOF'), false);
  assert.equal(heredocWrite('ls -la > out.txt'), false);

  // Dumped files: only real files, only dumpers, and never through a redirect.
  const file = join(dir, 'a.ts');
  assert.deepEqual(dumpedFiles(`sed -n '1,50p' ${file}`, dir), [file]);
  assert.deepEqual(dumpedFiles('cat a.ts', dir), [file]);
  assert.deepEqual(dumpedFiles(`rg -n 'foo|bar' ${file}`, dir), []);
  assert.deepEqual(dumpedFiles(`cat ${file} > copy.ts`, dir), []);
});

test('bash shapes: each failing form is refused with the working one named', () => {
  const dir = scratch();
  /** @param {string} command @param {RegExp} expected @param {string} [cwd] */
  const refuses = (command, expected, cwd = dir) => {
    const answer = hook(PRE_TOOL_USE, {
      session_id: `b-${command.length}-${expected.source.length}`,
      transcript_path: transcript(['prompt']),
      cwd,
      tool_name: 'Bash',
      tool_input: { command },
    });
    assert.equal(denied(answer), true, `should refuse: ${command}`);
    assert.match(answer.hookSpecificOutput.permissionDecisionReason, expected);
  };

  refuses('ls vitest.config*', /no matches found/);
  refuses('grep -r --include=*.ts foo .', /rg -g '\*\.ts'/);
  refuses('pnpm start > srv.log 2>&1 & sleep 12; grep -i error srv.log', /run_in_background/);
  refuses('cat > /tmp/scratch.sh <<EOF\necho hi\nEOF', /`Write` tool/);
});

test('the job directory is reachable from a worktree, on the first call and the hundredth', () => {
  const dir = scratch();
  const worktree = join(dir, '.claude', 'worktrees', 'feat-x');
  const state = scratch();
  // The harness tells a job to keep its scratch under $CLAUDE_JOB_DIR/tmp, so a guard that
  // refused exactly that path left no path at all — and under one-denial-per-subject the same
  // command was allowed early in a run and refused later.
  for (const command of [
    'ls -la "$CLAUDE_JOB_DIR/tmp"',
    'cp src/my-command.ts "$CLAUDE_JOB_DIR/tmp/my-command.ts.bak"',
    'echo note > "$CLAUDE_JOB_DIR/tmp/note.txt"',
  ]) {
    for (const attempt of [1, 2]) {
      const answer = hook(
        PRE_TOOL_USE,
        {
          session_id: 'jobdir',
          transcript_path: transcript(['prompt']),
          cwd: worktree,
          tool_name: 'Bash',
          tool_input: { command },
        },
        state,
      );
      assert.equal(denied(answer), false, `attempt ${attempt} should allow: ${command}`);
    }
  }
});

test('bash shapes: the working forms all pass', () => {
  const dir = scratch();
  writeFileSync(join(dir, 'a.ts'), '');
  for (const command of [
    "rg -g '*.ts' --files",
    'ls *.ts',
    'git -C /tmp status --porcelain',
    'node - <<EOF\nconsole.log(1)\nEOF',
    'my-command-tools state --cwd /tmp',
  ]) {
    const answer = hook(PRE_TOOL_USE, {
      session_id: 'b-ok',
      transcript_path: transcript(['prompt']),
      cwd: dir,
      tool_name: 'Bash',
      tool_input: { command },
    });
    assert.equal(denied(answer), false, `should allow: ${command}`);
  }
});

// ── re-narrowing and repeat probes ──────────────────────────────────────────────────

test('re-narrowing: dumping a file already read whole is refused; locating in it is not', () => {
  const dir = scratch();
  const file = join(dir, 'chartDefaults.ts');
  writeFileSync(file, 'export const a = 1;\n');
  const old = (Date.now() - 3_600_000) / 1000;
  utimesSync(file, old, old);
  const line = transcript(['prompt', [read('Read', { file_path: file })]]);

  const answer = hook(PRE_TOOL_USE, {
    session_id: 'n1',
    transcript_path: line,
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: `sed -n '1,50p' ${file}` },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /offset/);

  // The locate-first form the other gates recommend must stay available.
  const locate = hook(PRE_TOOL_USE, {
    session_id: 'n2',
    transcript_path: line,
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: `rg -n 'firstSymbol|secondSymbol' ${file}` },
  });
  assert.equal(denied(locate), false);
});

test('repeat probe: the identical command is refused only while its answer cannot have changed', () => {
  const dir = scratch();
  const command = 'git log --oneline -5';

  const again = hook(PRE_TOOL_USE, {
    session_id: 'p1',
    // An earlier turn ran it; a read-only turn since cannot have changed the answer.
    transcript_path: transcript(['prompt', [read('Bash', { command })], [read('Grep', { pattern: 'x' })]]),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command },
  });
  assert.equal(denied(again), true);
  assert.match(again.hookSpecificOutput.permissionDecisionReason, /every item at once/);

  // A duplicate inside one parallel batch is that batch's own business, not a repeat.
  const sameTurn = hook(PRE_TOOL_USE, {
    session_id: 'p1b',
    transcript_path: transcript(['prompt', [read('Bash', { command })]]),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command },
  });
  assert.equal(denied(sameTurn), false);

  // An action since, or a new instruction from the user, can both change the answer.
  for (const spec of [
    ['prompt', [read('Bash', { command })], [read('Bash', { command: 'git commit -m x' })]],
    ['prompt', [read('Bash', { command })], 'prompt'],
  ]) {
    const answer = hook(PRE_TOOL_USE, {
      session_id: 'p2',
      transcript_path: transcript(/** @type {any} */ (spec)),
      cwd: dir,
      tool_name: 'Bash',
      tool_input: { command },
    });
    assert.equal(denied(answer), false);
  }
});

test('re-narrowing: a legitimate parallel batch of distinct probes is never refused', () => {
  // The constraint the whole gate set is bound by: one turn issuing eight probes is the
  // shape being asked for, and nothing here may make it harder than eight serial turns.
  const dir = scratch();
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) writeFileSync(join(dir, `f${n}.ts`), 'x\n');
  const batch = [1, 2, 3, 4, 5, 6, 7].map((n) => read('Bash', { command: `cat ${join(dir, `f${n}.ts`)}` }));
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'p3',
    transcript_path: transcript(['prompt', batch]),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: `cat ${join(dir, 'f8.ts')}` },
  });
  assert.equal(denied(answer), false);
});

// ── polling a watch that is already armed ───────────────────────────────────────────

test('watched condition: hand-polling a file a Monitor is already following is refused', () => {
  const dir = scratch();
  const log = join(dir, 'install.log');
  writeFileSync(log, 'installing\n');
  const line = transcript([
    'prompt',
    [read('Monitor', { command: `tail -f ${log} | grep --line-buffered -E 'done|Error'`, description: 'install' })],
  ]);

  const answer = hook(PRE_TOOL_USE, {
    session_id: 'w1',
    transcript_path: line,
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: `tail -20 ${log}` },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /is \*\*still running\*\*/);

  // One refusal only: if the watch really has ended, the agent has to be able to proceed.
  const state = scratch();
  const event = {
    session_id: 'w2',
    transcript_path: line,
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: `grep -c installing ${log}` },
  };
  assert.equal(denied(hook(PRE_TOOL_USE, event, state)), true);
  assert.equal(denied(hook(PRE_TOOL_USE, event, state)), false);
});

test('watched condition: an unrelated probe during a watch passes', () => {
  const dir = scratch();
  const log = join(dir, 'install.log');
  writeFileSync(log, 'installing\n');
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'w3',
    transcript_path: transcript(['prompt', [read('Monitor', { command: `tail -f ${log}` })]]),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'git status --porcelain' },
  });
  assert.equal(denied(answer), false);
});

// ── prose on stdin, guessed JSON, and the second diff ───────────────────────────────

test('bash shapes: the stdin prose flags, a path-narrowed diff, and a guessed JSON shape', () => {
  const dir = scratch();
  writeFileSync(join(dir, 'pkg.json'), '{"a":1}');

  // Prose on stdin: the flag is what invites the heredoc that gets refused.
  assert.equal(stdinProseFlag('my-command-tools commit --message - src/a.ts')?.replacement, '--message-file');
  assert.equal(stdinProseFlag('my-command-tools pr --title x --body -')?.replacement, '--body-file');
  assert.equal(stdinProseFlag('my-command-tools commit --message-file /tmp/m.txt src/a.ts'), null);
  assert.equal(stdinProseFlag('git commit --message -'), null);

  // A diff narrowed to a path; enumerations are not content and are left alone.
  assert.equal(perPathDiff('git diff origin/main -- src/a.ts'), 'git diff origin/main -- src/a.ts');
  assert.equal(perPathDiff('gh pr diff 12 -- src/a.ts'), 'gh pr diff 12 -- src/a.ts');
  assert.equal(perPathDiff('git diff --name-only origin/main -- src/a.ts'), null);
  assert.equal(perPathDiff('git diff origin/main'), null);
  assert.equal(perPathDiff('rg -n foo -- src/a.ts'), null);

  // Several paths in one call is the batched form the shared prose prescribes — the fix for
  // the walk rather than the walk, so it is never the shape this gate reports.
  assert.equal(perPathDiff('git diff main...HEAD -- src/a.ts src/b.ts'), null);
  assert.equal(perPathDiff('git diff main...HEAD -- src/a.ts src/b.ts src/c.ts'), null);

  // Options that return a summary or an exit code re-fetch no hunks, and the index is a
  // question `scope --diff` cannot have answered.
  for (const flag of [
    '--quiet',
    '--exit-code',
    '--shortstat',
    '--summary',
    '-s',
    '--no-patch',
    '--cached',
    '--staged',
  ]) {
    assert.equal(perPathDiff(`git diff ${flag} -- src/a.ts`), null, `\`git diff ${flag}\` is not a re-fetch`);
  }

  // An inline one-liner reaching into a JSON document that exists.
  assert.deepEqual(inlineScriptJson(`node -e "require('${join(dir, 'pkg.json')}')"`, dir), [join(dir, 'pkg.json')]);
  assert.deepEqual(inlineScriptJson('python3 -c "import json; print(1)"', dir), []);
  assert.deepEqual(inlineScriptJson(`node ${join(dir, 'pkg.json')}`, dir), []);

  // The flag has to be the runner's own: a script on disk piped into a binary that happens to
  // take `-e` is not a one-liner, and refusing it would block a legitimate command outright.
  assert.deepEqual(inlineScriptJson(`node scripts/gen.mjs ${join(dir, 'pkg.json')} | grep -e ERROR`, dir), []);
  // The runner's own options may still sit between it and the flag.
  assert.deepEqual(inlineScriptJson(`node --stack-size=2000 -e "require('${join(dir, 'pkg.json')}')"`, dir), [
    join(dir, 'pkg.json'),
  ]);

  // A document the one-liner only writes was never guessed at — there is no shape to get wrong.
  assert.deepEqual(inlineScriptJson(`node -e "writeFileSync('${join(dir, 'pkg.json')}', out)"`, dir), []);
  assert.deepEqual(inlineScriptJson(`node -e "console.log(1)" > ${join(dir, 'pkg.json')}`, dir), []);

  assert.equal(ranToolkit('my-command-tools scope --diff --branch x', 'scope', '--diff'), true);
  assert.equal(ranToolkit('my-command-tools scope --branch x', 'scope', '--diff'), false);
});

test('one diff call: the batched form the shared prose prescribes is a shape the gate allows', () => {
  // The prose and the gate are two surfaces stating one rule, and a run carries both. Grepping
  // the docs cannot check this — prose has to be able to name the shape it forbids — so the
  // agreement is asserted by running the gate over the line the prose actually prescribes.
  const prose = readFileSync(join(HERE, '..', 'shared', 'batched-discovery.md'), 'utf8');
  const prescribed = prose.match(/pass every path to a single `([^`]+)`/i);
  assert.ok(prescribed, 'src/shared/batched-discovery.md no longer prescribes one batched diff call');
  assert.equal(
    perPathDiff(prescribed[1]),
    null,
    `the gate refuses the very call the shared prose prescribes: ${prescribed[1]}`,
  );
});

test('stdin prose: the refusal names the path-taking flag, and once only', () => {
  const dir = scratch();
  const state = scratch();
  const event = {
    session_id: 'sp1',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'my-command-tools pr --title "x" --body -' },
  };
  const answer = hook(PRE_TOOL_USE, event, state);
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /--body-file/);
  // The commands name the flag in one line; why the heredoc fails is this refusal's to say.
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /refused wholesale inside an isolated worktree/);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /\$CLAUDE_JOB_DIR\/tmp/);
  assert.equal(denied(hook(PRE_TOOL_USE, event, state)), false);
});

test('gate prose: a rule a gate enforces is stated in one line, and its refusal carries the reason', () => {
  // The shared prose stays short and defers to the gate; the gate carries the reason.
  const shared = (/** @type {string} */ name) => readFileSync(join(HERE, '..', 'shared', name), 'utf8');
  const oneDiff = shared('one-diff-call.md').trim();
  assert.equal(oneDiff.split('\n').length, 1, 'src/shared/one-diff-call.md grew back past one line');
  assert.match(oneDiff, /explains why/);
  assert.match(shared('batched-discovery.md'), /explain why when they do/);
  assert.match(shared('verify-wait.md'), /explains why when it does/);
  // The rule no gate enforces keeps its prose in full: nothing refuses an Edit after a compaction.
  assert.match(shared('batched-discovery.md'), /Re-running the rejected `Edit` cannot clear the error/);
});

test('second diff: refused only once `scope --diff` has already returned the hunks', () => {
  const dir = scratch();
  const scoped = transcript([
    'prompt',
    [read('Bash', { command: 'my-command-tools scope --diff --branch fix/x' })],
    [read('Read', { file_path: join(dir, 'notes.md') })],
  ]);
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'd1',
    transcript_path: scoped,
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'git diff origin/main -- src/a.ts' },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /no second diff call/);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /<sign><line number>/);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /never a diff/);

  // With no prior scope --diff, the narrowed diff *is* the first call and is left alone.
  const first = hook(PRE_TOOL_USE, {
    session_id: 'd2',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'git diff origin/main -- src/a.ts' },
  });
  assert.equal(denied(first), false);
});

test('guessed JSON: a one-liner over an unread document is refused, and reading it allows it', () => {
  const dir = scratch();
  const doc = join(dir, 'suggestions.json');
  writeFileSync(doc, '{"items":[]}');
  const command = `node -e "const d=require('${doc}'); console.log(d.suggestions.length)"`;

  const answer = hook(PRE_TOOL_USE, {
    session_id: 'j1',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /never read/);

  const afterRead = hook(PRE_TOOL_USE, {
    session_id: 'j2',
    transcript_path: transcript(['prompt', [read('Read', { file_path: doc })]]),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command },
  });
  assert.equal(denied(afterRead), false);
});

test('watched condition: the Read gate follows the watch output, not every name on its command line', () => {
  const dir = scratch();
  const log = join(dir, 'out.log');
  const script = join(dir, 'build.mjs');
  const config = join(dir, 'app.config.json');
  for (const [path, body] of [
    [log, 'running\n'],
    [script, 'export default 1\n'],
    [config, '{}\n'],
  ]) {
    writeFileSync(path, body);
  }
  // Older than the read below, so the second read is provably asking for the same bytes.
  const old = (Date.now() - 3_600_000) / 1000;
  utimesSync(log, old, old);
  const line = transcript([
    'prompt',
    [read('Bash', { command: `node ${script} --config ${config} > ${log} 2>&1`, run_in_background: true })],
    // The first read of the log is allowed; it is the second, of unchanged bytes, that polls.
    [read('Read', { file_path: log })],
    [read('Grep', { pattern: 'still-going' })],
  ]);
  /** @param {string} session @param {string} file */
  const at = (session, file) =>
    hook(PRE_TOOL_USE, {
      session_id: session,
      transcript_path: line,
      cwd: dir,
      tool_name: 'Read',
      tool_input: { file_path: file },
    });

  // The redirect target is what the watch is writing, so reading it again by hand is polling.
  assert.equal(denied(at('wo1', log)), true);

  // The script it runs and the config it was handed are named on the same command line, and a
  // first read of either is discovery — refusing it would cost a turn to learn nothing.
  assert.equal(denied(at('wo2', script)), false);
  assert.equal(denied(at('wo3', config)), false);

  // Same basename, another directory: not the file the watch is writing.
  const elsewhere = join(scratch(), 'out.log');
  writeFileSync(elsewhere, 'unrelated\n');
  assert.equal(denied(at('wo4', elsewhere)), false);
});

test('watched condition: a Read that re-polls a watched file is refused, an unrelated Read is not', () => {
  const dir = scratch();
  const log = join(dir, 'verify.log');
  writeFileSync(log, 'running\n');
  const old = (Date.now() - 3_600_000) / 1000;
  utimesSync(log, old, old);
  const line = transcript([
    'prompt',
    [read('Bash', { command: `pnpm verify > ${log} 2>&1`, run_in_background: true })],
    [read('Read', { file_path: log })],
    [read('Grep', { pattern: 'still-going' })],
  ]);

  const answer = hook(PRE_TOOL_USE, {
    session_id: 'rp1',
    transcript_path: line,
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: log },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /is \*\*still running\*\*/);
  // The refusal carries its own evidence, so no liveness question is left to reason about.
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /already read .* and the file has/s);

  const unrelated = hook(PRE_TOOL_USE, {
    session_id: 'rp2',
    transcript_path: line,
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: join(dir, 'other.md') },
  });
  assert.equal(denied(unrelated), false);
});

test('watched condition: the first Read of a watched log passes, and so does one after it changed', () => {
  // Nothing has read the log yet, so this is the look rather than the poll.
  const dir = scratch();
  const log = join(dir, 'verify.log');
  writeFileSync(log, 'running\n');
  const armed = transcript([
    'prompt',
    [read('Bash', { command: `pnpm verify > ${log} 2>&1`, run_in_background: true })],
  ]);
  const first = hook(PRE_TOOL_USE, {
    session_id: 'fw1',
    transcript_path: armed,
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: log },
  });
  assert.equal(denied(first), false);

  // Read once already, but written to since — so this read returns bytes the session lacks.
  const after = transcript([
    'prompt',
    [read('Bash', { command: `pnpm verify > ${log} 2>&1`, run_in_background: true })],
    [read('Read', { file_path: log })],
    [read('Grep', { pattern: 'still-going' })],
  ]);
  writeFileSync(log, 'running\nfailed: 1 gate\n');
  const changed = hook(PRE_TOOL_USE, {
    session_id: 'fw2',
    transcript_path: after,
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: log },
  });
  assert.equal(denied(changed), false);
});

test('watched condition: a backgrounded command that already reported is no longer a watch', () => {
  // The false refusal that made the recorded sessions route around the gate. Once the
  // completion notice has arrived the wait is over, and reading the output is the single read
  // the gate was asking for all along.
  const dir = scratch();
  const log = join(dir, 'verify.log');
  writeFileSync(log, 'running\n');
  const path = join(scratch(), 'transcript.jsonl');
  const stamp = new Date(Date.now() - 600_000).toISOString();
  writeFileSync(
    path,
    `${[
      JSON.stringify({
        type: 'user',
        uuid: 'u0',
        timestamp: stamp,
        message: { role: 'user', content: [{ type: 'text', text: 'do the thing' }] },
      }),
      JSON.stringify({
        type: 'assistant',
        uuid: 'a1',
        timestamp: stamp,
        message: {
          role: 'assistant',
          content: [
            { type: 'text', text: 'starting' },
            {
              type: 'tool_use',
              id: 'bg-1',
              name: 'Bash',
              input: { command: `pnpm verify > ${log} 2>&1`, run_in_background: true },
            },
          ],
        },
      }),
      JSON.stringify({
        type: 'user',
        uuid: 'u2',
        timestamp: stamp,
        message: {
          role: 'user',
          content: [
            { type: 'text', text: '<task-notification><tool-use-id>bg-1</tool-use-id> exited 0</task-notification>' },
          ],
        },
      }),
    ].join('\n')}\n`,
  );

  const answer = hook(PRE_TOOL_USE, {
    session_id: 'rp3',
    transcript_path: path,
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: log },
  });
  assert.equal(denied(answer), false);

  // A shell probe of the same file is equally free once the run it followed has ended.
  const probe = hook(PRE_TOOL_USE, {
    session_id: 'rp4',
    transcript_path: path,
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: `tail -20 ${log}` },
  });
  assert.equal(denied(probe), false);
});

test('watched condition: the denial names the affordance that replaces the poll', () => {
  const dir = scratch();
  const log = join(dir, 'verify.log');
  writeFileSync(log, 'running\n');
  const old = (Date.now() - 3_600_000) / 1000;
  utimesSync(log, old, old);
  const line = transcript([
    'prompt',
    [read('Bash', { command: `pnpm verify > ${log} 2>&1`, run_in_background: true })],
    [read('Read', { file_path: log })],
    [read('Grep', { pattern: 'still-going' })],
  ]);
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'rp5',
    transcript_path: line,
    cwd: dir,
    tool_name: 'Read',
    tool_input: { file_path: log },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /verify --background/);
  // verify-wait.md states the rule in one line; why polling is futile is this refusal's to say.
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /atomically at exit/);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /outlast the session/);
});

// ── post-merge branch cleanup composed as raw git ────────────────────────────────────

test('cleanup: both halves of hand-rolled post-merge deletion are refused, naming the verb', () => {
  assert.deepEqual(handRolledCleanup('git push origin --delete feat/x'), {
    half: 'remote',
    remote: 'origin',
    branch: 'feat/x',
  });
  assert.equal(handRolledCleanup('git -C /repo push upstream -d feat/x')?.half, 'remote');
  assert.equal(handRolledCleanup('git branch -d feat/x')?.branch, 'feat/x');
  assert.equal(handRolledCleanup('git branch --delete feat/x')?.half, 'local');

  // The force delete is the deliberate discard, which `/merge-deps` prescribes to make a
  // branch be recreated from origin — refusing it would put this gate at odds with the docs.
  assert.equal(handRolledCleanup('git branch -D feat/x'), null);
  assert.equal(handRolledCleanup('git branch --delete --force feat/x'), null);
  // An ordinary push, a listing, and a delete whose branch the shell computes are all left be.
  assert.equal(handRolledCleanup('git push origin HEAD'), null);
  assert.equal(handRolledCleanup('git branch --list'), null);
  assert.equal(handRolledCleanup('git push origin --delete "$BRANCH"'), null);

  const dir = scratch();
  const answer = hook(PRE_TOOL_USE, {
    session_id: 'cu1',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'git push origin --delete feat/x' },
  });
  assert.equal(denied(answer), true);
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /cleanup --branch feat\/x/);

  const local = hook(PRE_TOOL_USE, {
    session_id: 'cu2',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'git branch -d feat/x' },
  });
  assert.equal(denied(local), true);
  assert.match(local.hookSpecificOutput.permissionDecisionReason, /not fully merged/);

  const forced = hook(PRE_TOOL_USE, {
    session_id: 'cu3',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'git branch -D feat/x' },
  });
  assert.equal(denied(forced), false);
});

// ── process kills that match machine-wide ───────────────────────────────────────────

const WT = '/Users/me/repo/.claude/worktrees/feat-x';

test('kill: unanchored pkill, killall and discovery piped to kill are refused', () => {
  // The recorded incident: a verify run's cleanup that SIGTERMed another repo's zellij panes.
  assert.deepEqual(unscopedKill('pkill -f "vite"', WT), { via: 'pkill', target: 'vite' });
  assert.equal(unscopedKill('pkill -f "vite"; pkill -f "tsx src/server.ts"', WT)?.target, 'vite');
  assert.equal(unscopedKill('pkill -f "tsx.*src/server.ts"', WT)?.target, 'tsx.*src/server.ts');
  assert.equal(unscopedKill('pkill node', WT)?.via, 'pkill');
  assert.equal(unscopedKill('pkill -9 -f vite', WT)?.target, 'vite');
  assert.equal(unscopedKill('sudo pkill -u me node', WT)?.target, 'node');
  assert.equal(unscopedKill('killall node', WT)?.via, 'killall');
  // killall matches a bare name, so even a path-looking argument names no worktree.
  assert.equal(unscopedKill('killall -9 vite', WT)?.target, 'vite');
  assert.equal(unscopedKill('pgrep -f vite | xargs kill', WT)?.via, 'xargs kill');
  assert.equal(unscopedKill('lsof -ti :5173 | xargs kill -9', WT)?.via, 'xargs kill');
  assert.equal(unscopedKill('pgrep -f vite 2>&1 | xargs kill', WT)?.via, 'xargs kill');
  assert.equal(unscopedKill('pgrep -f vite &>/dev/null | xargs kill', WT)?.via, 'xargs kill');
  assert.equal(unscopedKill("ps aux | grep vite | awk '{print $2}' | xargs kill", WT)?.via, 'xargs kill');
  assert.equal(unscopedKill('kill $(pgrep -f vite)', WT)?.via, 'kill $(…)');
  assert.equal(unscopedKill('kill -9 `lsof -ti :5173`', WT)?.via, 'kill $(…)');
});

test('kill: anchored patterns, explicit pids and the scoped verbs pass', () => {
  assert.equal(unscopedKill(`pkill -f "${WT}/node_modules/.bin/vite"`, WT), null);
  assert.equal(unscopedKill(`pkill -f '${WT.replace(/\./g, '\\.')}.*vite'`, WT), null);
  assert.equal(unscopedKill(`pgrep -f ${WT} | xargs kill`, WT), null);
  assert.equal(unscopedKill(`lsof -t +D ${WT} | xargs kill`, WT), null);
  assert.equal(unscopedKill(`kill $(pgrep -f '${WT}/vite')`, WT), null);
  assert.equal(unscopedKill('kill 12345', WT), null);
  assert.equal(unscopedKill('kill -9 12345 12346', WT), null);
  assert.equal(unscopedKill('echo 12345 | xargs kill', WT), null);
  assert.equal(unscopedKill('pkill -P 12345', WT), null);
  assert.equal(unscopedKill('pkill -F /tmp/app.pid', WT), null);
  assert.equal(unscopedKill('my-command-tools app stop', WT), null);
  assert.equal(unscopedKill(`my-command-tools worktree reap --path ${WT}`, WT), null);
  // Discovery that never reaches a kill, and a kill named only inside quoted prose.
  assert.equal(unscopedKill('pgrep -f vite', WT), null);
  assert.equal(unscopedKill('rg -n "pkill -f vite; killall node" docs', WT), null);
  // A pattern the shell computes cannot be judged here.
  assert.equal(unscopedKill('pkill -f "$PATTERN"', WT), null);
  // The override in the command's own input lets a deliberate machine-wide kill through.
  assert.equal(unscopedKill('MY_COMMAND_ALLOW_KILL=1 pkill -f vite', WT), null);
  assert.equal(unscopedKill('MY_COMMAND_ALLOW_KILL=1 killall node', WT), null);
});

test('kill: the gate refuses once per pattern, anchors to the cwd worktree, and names the scoped verbs', () => {
  const root = scratch();
  mkdirSync(join(root, '.git'));
  const cwd = join(root, 'src');
  mkdirSync(cwd);
  const state = scratch();
  /** @param {string} command */
  const at = (command) =>
    hook(
      PRE_TOOL_USE,
      {
        session_id: 'kill1',
        transcript_path: transcript(['prompt']),
        cwd,
        tool_name: 'Bash',
        tool_input: { command },
      },
      state,
    );

  const first = at('pkill -f "vite"');
  assert.equal(denied(first), true);
  const reason = first.hookSpecificOutput.permissionDecisionReason;
  assert.match(reason, /every process on this machine/);
  assert.match(reason, /my-command-tools app stop/);
  assert.ok(reason.includes(`my-command-tools worktree reap --path ${root}`));
  assert.match(reason, /MY_COMMAND_ALLOW_KILL=1 pkill/);

  // Never the same subject twice.
  assert.equal(denied(at('pkill -f "vite"')), false);
  assert.equal(denied(at('killall node')), true);

  // The root is found by walking up from the cwd to its `.git`.
  assert.equal(denied(at(`pkill -f "${root}/node_modules/.bin/tsx src/server.ts"`)), false);
  assert.equal(denied(at('kill 4242')), false);
  assert.equal(denied(at('my-command-tools app stop')), false);
  assert.equal(denied(at('MY_COMMAND_ALLOW_KILL=1 pkill -f "tsx src/server.ts"')), false);
});

test('cleanup: the same branch is never refused twice', () => {
  const dir = scratch();
  const state = scratch();
  /** @param {string} command */
  const at = (command) =>
    hook(
      PRE_TOOL_USE,
      {
        session_id: 'cu4',
        transcript_path: transcript(['prompt']),
        cwd: dir,
        tool_name: 'Bash',
        tool_input: { command },
      },
      state,
    );
  assert.equal(denied(at('git push origin --delete feat/x')), true);
  assert.equal(denied(at('git branch -d feat/x')), false);
});

// ── the closing-turn anchor ─────────────────────────────────────────────────────────

test('closing anchor: a lone TodoWrite completing the anchor is refused; riding along passes', () => {
  const dir = scratch();
  const todos = [
    { content: 'implement the fix', status: 'completed' },
    { content: 'close the run in a text-only turn', status: 'completed' },
  ];
  const alone = hook(PRE_TOOL_USE, {
    session_id: 'ta1',
    transcript_path: transcript(['prompt', [read('TodoWrite', { todos })]]),
    cwd: dir,
    tool_name: 'TodoWrite',
    tool_input: { todos },
  });
  assert.equal(denied(alone), true);
  assert.match(alone.hookSpecificOutput.permissionDecisionReason, /end on a tool call/);

  // The prescribed form: marked in the same turn as the run's last real work.
  const together = hook(PRE_TOOL_USE, {
    session_id: 'ta2',
    transcript_path: transcript([
      'prompt',
      [read('Bash', { command: 'my-command-tools worktree end --branch fix/x' }), read('TodoWrite', { todos })],
    ]),
    cwd: dir,
    tool_name: 'TodoWrite',
    tool_input: { todos },
  });
  assert.equal(denied(together), false);

  // An anchor still open is not this shape at all.
  const open = hook(PRE_TOOL_USE, {
    session_id: 'ta3',
    transcript_path: transcript(['prompt']),
    cwd: dir,
    tool_name: 'TodoWrite',
    tool_input: {
      todos: [
        { content: 'implement the fix', status: 'in_progress' },
        { content: 'close the run in a text-only turn', status: 'pending' },
      ],
    },
  });
  assert.equal(denied(open), false);
});

// ── the off switch ──────────────────────────────────────────────────────────────────

test('MY_COMMAND_HOOKS=0 turns every gate off', () => {
  const line = transcript([
    'prompt',
    [read('Read', { file_path: '/x/a.ts' })],
    [read('Read', { file_path: '/x/b.ts' })],
    [read('Read', { file_path: '/x/c.ts' })],
  ]);
  const out = execFileSync('node', [PRE_TOOL_USE], {
    input: JSON.stringify({
      session_id: 'off',
      transcript_path: line,
      cwd: '/x',
      tool_name: 'Read',
      tool_input: { file_path: '/x/d.ts' },
    }),
    encoding: 'utf8',
    env: { ...process.env, MY_COMMAND_HOOKS: '0', MY_COMMAND_HOOK_STATE: scratch() },
  });
  assert.equal(out.trim(), '');
});

test('a malformed event allows the call rather than failing it', () => {
  const out = execFileSync('node', [PRE_TOOL_USE], {
    input: 'not json at all',
    encoding: 'utf8',
    env: { ...process.env, MY_COMMAND_HOOK_STATE: scratch() },
  });
  assert.equal(out.trim(), '');
});

// ── the outcome gate (F1) ───────────────────────────────────────────────────────────
//
// A Stop hook fires at every yield of the turn, not only at an ending, so the cases that
// matter most here are the ones asserting the gate stays *silent*.

/**
 * A turn that called a tool and said nothing at all: the one shape still refused.
 * @param {...{name: string, input: Record<string, unknown>}} calls
 */
const wordless = (...calls) => ({ say: '', calls });

test('stop: a run whose last message has no text at all is blocked', () => {
  // The call is a piece of real work rather than a closing chore, so the shape under test is the
  // generic one. A chore-shaped ending is refused too, by its own more specific message.
  const line = transcript(['prompt', wordless(read('Edit', { file_path: '/w/src/a.ts' }))]);
  const answer = hook(STOP, { session_id: 'f1', transcript_path: line });
  assert.equal(answer.decision, 'block');
  assert.match(answer.reason, /text and zero tool calls/);
});

test('stop: a report carrying a tool call is warned about, never blocked', () => {
  // The run did say where it stood and the report simply rode a tool call, so the log line is
  // the durable part rather than the refusal. The call is real work, not a closing chore — a
  // report riding nothing but a chore is refused, because that is the recorded ending.
  const line = transcript(['prompt', [read('Edit', { file_path: '/w/src/a.ts' })]]);
  const answer = hook(STOP, { session_id: 'f1b', transcript_path: line });
  assert.equal(answer.decision, undefined);
  assert.match(answer.systemMessage, /decision mid-run/);
});

// ── a closing turn made of nothing but task-list bookkeeping ────────────────────────

test('stop: a final turn of only TaskUpdate calls is blocked', () => {
  // The recorded shape: four rows marked in a row, and the report that was meant to follow
  // never sent. `TaskUpdate` carries a taskId and a status and nothing else, so no PreToolUse
  // gate can see this coming — Stop reads the finished turn instead.
  const line = transcript([
    'prompt',
    [read('Bash', { command: 'my-command-tools verify' })],
    [
      read('TaskUpdate', { taskId: 2, status: 'completed' }),
      read('TaskUpdate', { taskId: 3, status: 'completed' }),
      read('TaskUpdate', { taskId: 4, status: 'completed' }),
    ],
  ]);
  const answer = hook(STOP, { session_id: 'bk1', transcript_path: line });
  assert.equal(answer.decision, 'block');
  assert.match(answer.reason, /TaskUpdate/);
  assert.match(answer.reason, /bookkeeping/);
});

test('stop: TodoWrite and TaskCreate mixed into that turn are the same shape', () => {
  const line = transcript([
    'prompt',
    [read('Edit', { file_path: '/x/a.ts' })],
    [read('TodoWrite', { todos: [] }), read('TaskCreate', { subject: 'next' }), read('TaskUpdate', { taskId: 1 })],
  ]);
  assert.equal(hook(STOP, { session_id: 'bk2', transcript_path: line }).decision, 'block');
});

test('stop: a bookkeeping call riding along with real work is not blocked', () => {
  // The rule is about a turn that did nothing else, never about the tool. A run that marks its
  // rows in the same turn as a piece of real work is doing exactly what the commands prescribe.
  const line = transcript([
    'prompt',
    [
      read('TaskUpdate', { taskId: 1, status: 'completed' }),
      read('Bash', { command: 'my-command-tools commit --message-file /tmp/m.txt src/a.ts' }),
    ],
  ]);
  const answer = hook(STOP, { session_id: 'bk3', transcript_path: line });
  assert.equal(answer.decision, undefined);
});

test('stop: a final turn of nothing but worktree teardown is blocked', () => {
  // The recorded shape reached through the other closing chore: the PR was already pushed, the
  // run closed on a lone `worktree end`, and no outcome was recorded. Removing the workspace is
  // no more the work than marking a row is.
  const line = transcript([
    'prompt',
    [read('Bash', { command: 'my-command-tools pr --title x --body-file /tmp/b.md' })],
    [read('Bash', { command: 'my-command-tools worktree end --branch fix/x' })],
  ]);
  const answer = hook(STOP, { session_id: 'bk6', transcript_path: line });
  assert.equal(answer.decision, 'block');
  assert.match(answer.reason, /teardown/);
});

test('stop: ExitWorktree alone is the same shape', () => {
  const line = transcript([
    'prompt',
    [read('Edit', { file_path: '/x/a.ts' })],
    [read('ExitWorktree', { action: 'keep' })],
  ]);
  assert.equal(hook(STOP, { session_id: 'bk7', transcript_path: line }).decision, 'block');
});

test('stop: bookkeeping and teardown together are still only chores', () => {
  const line = transcript([
    'prompt',
    [read('Edit', { file_path: '/x/a.ts' })],
    [read('TaskUpdate', { taskId: 1, status: 'completed' }), read('Bash', { command: 'my-command-tools cleanup' })],
  ]);
  assert.equal(hook(STOP, { session_id: 'bk8', transcript_path: line }).decision, 'block');
});

test('stop: a Bash call that merely mentions a worktree is not teardown', () => {
  // The verb is matched, not the word: `worktree begin` and `worktree list` are not teardown,
  // and a turn ending on one is judged by the ordinary rules.
  const line = transcript(['prompt', [read('Bash', { command: 'git worktree list --porcelain' })]]);
  const answer = hook(STOP, { session_id: 'bk9', transcript_path: line });
  assert.notEqual(answer.reason && /teardown/.test(answer.reason), true);
});

test('stop: a bookkeeping turn whose every call failed was interrupted, not finished', () => {
  const line = splitTranscript(
    ['prompt', [read('Bash', { command: 'pnpm test' })], [read('TaskUpdate', { taskId: 1 })]],
    {
      failed: ['2-0'],
    },
  );
  assert.equal(hook(STOP, { session_id: 'bk4', transcript_path: line }).decision, undefined);
});

test('stop: a bookkeeping turn carrying a return marker is a handback, not a close', () => {
  const line = transcript([
    'prompt',
    { say: 'done here.\n\nRETURN /task', calls: [read('TaskUpdate', { taskId: 1, status: 'completed' })] },
  ]);
  assert.equal(hook(STOP, { session_id: 'bk5', transcript_path: line }).decision, undefined);
});

test('stop: a text-only closing turn ends the run', () => {
  const line = transcript(['prompt', [read('Read', { file_path: '/x/a.ts' })], 'text']);
  const answer = hook(STOP, { session_id: 'f2', transcript_path: line });
  assert.deepEqual(answer, {});
});

test('stop: a prompt a text-only turn already closed is not asked for a second outcome', () => {
  // The run reported, kept working, and the stop at the next yield demanded the report it
  // had already given.
  const line = transcript(['prompt', 'text', [read('Bash', { command: 'gh pr view 91' })]]);
  assert.deepEqual(hook(STOP, { session_id: 'f2b', transcript_path: line }), {});
});

test('stop: the same turn is never spoken to twice, so a run can always end', () => {
  const state = scratch();
  const line = transcript(['prompt', wordless(read('Bash', { command: 'ls' }))]);
  const event = { session_id: 'f3', transcript_path: line };
  assert.equal(hook(STOP, event, state).decision, 'block');
  assert.deepEqual(hook(STOP, event, state), {});
});

test('stop: a re-run of the same stop on the same turn is left alone', () => {
  // The per-turn denial key is what prevents the loop: one turn is spoken to once, however many
  // times the harness retries the stop from it.
  const state = scratch();
  const line = transcript(['prompt', wordless(read('Bash', { command: 'ls' }))]);
  const event = { session_id: 'f4', transcript_path: line };
  assert.equal(hook(STOP, event, state).decision, 'block');
  assert.deepEqual(hook(STOP, { ...event, stop_hook_active: true }, state), {});
});

test('stop: a run blocked once and ending again anyway is blocked again, up to a ceiling', () => {
  // `stop_hook_active` used to return outright, so a run that took the block and then ended on
  // one more chore turn exited with nothing recorded — the recorded failure in two buckets.
  const state = scratch();
  const first = transcript(['prompt', wordless(read('Bash', { command: 'ls' }))]);
  assert.equal(hook(STOP, { session_id: 'f4b', transcript_path: first }, state).decision, 'block');

  // A *different* turn is a new decision the agent made after being told, so it is judged again.
  const again = transcript([
    'prompt',
    wordless(read('Bash', { command: 'ls' })),
    wordless(read('TaskUpdate', { taskId: '4', status: 'completed' })),
  ]);
  const second = hook(STOP, { session_id: 'f4b', transcript_path: again, stop_hook_active: true }, state);
  assert.equal(second.decision, 'block');
});

test('stop: the ceiling holds, so a session can always end', () => {
  const state = scratch();
  // Four distinct closing turns, each a fresh subject: the gate speaks three times and then stops.
  const spoken = [];
  for (const n of [1, 2, 3, 4]) {
    const line = transcript(['prompt', ...Array.from({ length: n }, () => wordless(read('Bash', { command: 'ls' })))]);
    spoken.push(hook(STOP, { session_id: 'f4c', transcript_path: line, stop_hook_active: true }, state).decision);
  }
  assert.deepEqual(spoken, ['block', 'block', 'block', undefined]);
});

test('stop: a subagent transcript beside the one handed over does not stand the gate down', () => {
  // Only `Stop` is registered — never `SubagentStop` — so every event this gate sees belongs to
  // the session that owns the path. The recency test the PreToolUse gates use answers "a
  // subagent wrote more recently than the parent", which at a *parent's* stop is true of any run
  // that dispatched anything, and it exempted exactly the delegated runs the misses came from.
  const line = transcript(['prompt', wordless(read('Bash', { command: 'ls' }))]);
  const sub = join(dirname(line), 'transcript', 'subagents');
  mkdirSync(sub, { recursive: true });
  writeFileSync(join(sub, 'a.jsonl'), '{}\n');
  const aged = new Date(Date.now() - 5000);
  utimesSync(line, aged, aged);
  assert.equal(hook(STOP, { session_id: 'fr1', transcript_path: line }).decision, 'block');
});

/**
 * Run the Stop gate with one extra environment variable set, which is the whole subject of the
 * two tests below.
 * @param {string} session @param {string} line @param {Record<string, string>} extra
 * @returns {string}
 */
function stopWithEnv(session, line, extra) {
  const state = scratch();
  return execFileSync('node', [STOP], {
    input: JSON.stringify({ session_id: session, transcript_path: line }),
    encoding: 'utf8',
    env: {
      ...process.env,
      MY_COMMAND_HOOK_STATE: state,
      MY_COMMAND_HOOKS: '1',
      CLAUDE_CONFIG_DIR: state,
      // A refusal records a rule fire, and these fixtures must not land in the real record.
      MY_COMMAND_RULE_FIRES: join(state, 'rule-fires.jsonl'),
      CLAUDE_JOB_DIR: '',
      MY_COMMAND_NON_INTERACTIVE: '',
      CI: '',
      ...extra,
    },
  }).trim();
}

test('stop: CI and the repo-s own opt-out are the only sessions left to their harness', () => {
  const line = transcript(['prompt', wordless(read('Bash', { command: 'ls' }))]);
  assert.equal(stopWithEnv('j1', line, { CI: '1' }), '');
  assert.equal(stopWithEnv('j2', line, { MY_COMMAND_NON_INTERACTIVE: '1' }), '');
});

test('stop: a background job still owes an outcome, so CLAUDE_JOB_DIR exempts nothing', () => {
  // The misses were overwhelmingly backgrounded command runs — `/god --no-review`, `/mc -t`,
  // `/fb -t`, `/work --area …` — and every one of them was exempted before the gate saw it, on
  // the assumption that a job's harness requires its own outcome line. It does not.
  const line = transcript(['prompt', wordless(read('Bash', { command: 'ls' }))]);
  const out = stopWithEnv('j3', line, { CLAUDE_JOB_DIR: '/tmp/job-dir' });
  assert.equal(JSON.parse(out).decision, 'block');
});

/**
 * A transcript written from raw records, timestamped one second apart from five seconds before the
 * last one, for the cases whose subject is the exact record shape the harness writes.
 * @param {Record<string, any>[]} records
 * @returns {string}
 */
function rawTranscript(records) {
  const path = join(scratch(), 'transcript.jsonl');
  const start = Date.now() - 5000 - records.length * 1000;
  const lines = records.map((r, i) =>
    JSON.stringify({ uuid: `r${i}`, timestamp: new Date(start + i * 1000).toISOString(), ...r }),
  );
  writeFileSync(path, `${lines.join('\n')}\n`);
  return path;
}

/** @param {unknown} content @param {boolean} [isMeta] */
const userRecord = (content, isMeta = false) => ({ type: 'user', isMeta, message: { role: 'user', content } });

/** @param {string} id @param {Record<string, unknown>} block */
const assistantRecord = (id, block) => ({ type: 'assistant', message: { id, role: 'assistant', content: [block] } });

/** @param {string} id @param {string} name @param {Record<string, unknown>} input */
const callRecord = (id, name, input) => assistantRecord(id.split('/')[0], { type: 'tool_use', id, name, input });

/** @param {...string} ids */
const resultsRecord = (...ids) =>
  userRecord(ids.map((id) => ({ type: 'tool_result', tool_use_id: id, content: 'ok' })));

/** The recorded flush race: a chore turn whose results are back, and nothing after it on disk. */
const choresAnswered = () => [
  userRecord('finish the PR'),
  assistantRecord('m1', { type: 'thinking', thinking: 'tearing down' }),
  callRecord('m1/0', 'Bash', { command: 'my-command-tools worktree end --branch fix/x' }),
  callRecord('m1/1', 'TaskUpdate', { taskId: '1', status: 'completed' }),
  resultsRecord('m1/0', 'm1/1'),
];

test('stop: a closing message not yet on disk is waited for, and let through if it never lands', () => {
  // The hook ran before the harness wrote the closing thinking and text records. The turn on disk
  // is five seconds old, so an age test never re-read, and the gate refused the chore turn before
  // the message that followed it. Results that have all come back are always answered by another
  // message, so this shape means the stop's own message is still being written.
  const started = Date.now();
  const answer = hook(STOP, { session_id: 'fl1', transcript_path: rawTranscript(choresAnswered()) });
  assert.deepEqual(answer, {});
  assert.ok(Date.now() - started >= 1000, 'the gate waited for the closing message before letting the stop through');
});

test('stop: once the closing message lands after the chore turn, the stop is silent at once', () => {
  const records = [
    ...choresAnswered(),
    assistantRecord('m2', { type: 'thinking', thinking: 'report' }),
    assistantRecord('m2', { type: 'text', text: 'Shipped PR #190; worktree removed.' }),
  ];
  assert.deepEqual(hook(STOP, { session_id: 'fl2', transcript_path: rawTranscript(records) }), {});
});

test('stop: the final message text the harness hands over settles it without the transcript', () => {
  // A wordless turn with no results back is still refused from the transcript alone, so the only
  // difference between the two calls is the event field.
  const line = transcript(['prompt', wordless(read('Edit', { file_path: '/w/src/a.ts' }))]);
  assert.equal(hook(STOP, { session_id: 'fl3', transcript_path: line }).decision, 'block');
  const answer = hook(STOP, {
    session_id: 'fl4',
    transcript_path: line,
    last_assistant_message: 'Shipped PR #190; worktree removed.',
  });
  assert.deepEqual(answer, {});
});

test('stop: command bodies and Stop hook feedback are not prompts of their own', () => {
  // The recorded over-count: a typed `/fb` wrote its command record and its body, each nested
  // `Skill` wrote another body, and each blocked stop wrote its feedback — all read as prompts, so
  // one text-only reply closed only the last of them and the gate reported 7 earlier prompts left
  // open when every typed prompt had been answered.
  const records = [
    userRecord('<command-message>fb</command-message>\n<command-name>/fb</command-name>'),
    userRecord([{ type: 'text', text: 'Implement a feedback request.' }], true),
    callRecord('s1/0', 'Skill', { skill: 'task' }),
    resultsRecord('s1/0'),
    userRecord([{ type: 'text', text: 'Take a task to a PR.' }], true),
    callRecord('s2/0', 'Skill', { skill: 'clean' }),
    resultsRecord('s2/0'),
    userRecord([{ type: 'text', text: 'Clean up the comments.' }], true),
    callRecord('s3/0', 'Skill', { skill: 'pr' }),
    resultsRecord('s3/0'),
    userRecord([{ type: 'text', text: 'Write the PR description.' }], true),
    assistantRecord('t1', { type: 'text', text: 'Shipped PR #190.\n\nRETURN /fb' }),
    userRecord('Stop hook feedback:\nThis run has not recorded its outcome.', true),
    assistantRecord('t2', { type: 'text', text: 'Shipped PR #190.' }),
    userRecord('two things: copy an /ab invocation'),
    callRecord('s4/0', 'Skill', { skill: 'cp' }),
    resultsRecord('s4/0'),
    userRecord([{ type: 'text', text: 'Put an invocation on the clipboard.' }], true),
    callRecord('e1/0', 'Edit', { file_path: '/w/src/a.ts' }),
  ];
  const answer = hook(STOP, { session_id: 'oc1', transcript_path: rawTranscript(records) });
  assert.equal(answer.decision, 'block');
  assert.doesNotMatch(answer.reason, /earlier prompts/);
});

// ── the outcome gate: why the loop stopped, not only what was last ──────────────────

test('stop: a turn whose every call was refused stopped for that reason, not by ending', () => {
  const line = splitTranscript(['prompt', [read('Bash', { command: 'gh pr merge 3' })]], { failed: ['1-0'] });
  assert.deepEqual(hook(STOP, { session_id: 'y1', transcript_path: line }), {});
});

test('stop: a turn ending on a tool that yields by design is a pause, not an ending', () => {
  /** @type {[string, {name: string, input: Record<string, unknown>}][]} */
  const yielding = [
    ['question', read('AskUserQuestion', { questions: [] })],
    ['plan', read('ExitPlanMode', { plan: 'do it' })],
    ['watch', read('Monitor', { description: 'ci', timeout_ms: 1000, persistent: false })],
    ['background', read('Bash', { command: 'pnpm test', run_in_background: true })],
    ['dispatch', read('Agent', { description: 'review', prompt: 'review it' })],
  ];
  for (const [name, call] of yielding) {
    const line = transcript(['prompt', wordless(call)]);
    assert.deepEqual(hook(STOP, { session_id: `y-${name}`, transcript_path: line }), {}, name);
  }
});

test('stop: an Agent dispatch with no completion notice yet is an open nested run', () => {
  const line = transcript([
    'prompt',
    [read('Agent', { description: 'clean', prompt: 'clean it' })],
    [read('Bash', { command: 'ls' })],
  ]);
  assert.deepEqual(hook(STOP, { session_id: 'g1', transcript_path: line }), {});
});

test('stop: a headless claude -p shell out is an open nested run too', () => {
  const line = transcript([
    'prompt',
    [read('Bash', { command: 'claude -p "summarize the diff" > out.txt', run_in_background: true })],
    [read('Bash', { command: 'ls' })],
  ]);
  assert.deepEqual(hook(STOP, { session_id: 'g2', transcript_path: line }), {});
});

test('stop: a Skill call that was refused is not an open nested run', () => {
  // Counting a failed call leaves `invoked` permanently ahead of the markers and the gate
  // silent for the rest of the prompt.
  const line = splitTranscript(['prompt', [read('Skill', { skill: 'clean' })], [read('Bash', { command: 'ls' })]], {
    failed: ['1-0'],
  });
  assert.match(hook(STOP, { session_id: 'g3', transcript_path: line }).systemMessage, /decision mid-run/);
});

// ── the outcome gate: only the outermost run owes one ───────────────────────────────
//
// A text-only message ends the assistant's turn, so a command invoked inline by another hands
// back *with* the parent's next call rather than closing.

test('stop: a nested inline handback is not asked for an outcome', () => {
  const line = transcript([
    'prompt',
    [read('Skill', { skill: 'clean' })],
    {
      say: 'Comments tightened in 3 files; nothing committed.\n\nRETURN /clean',
      calls: [read('Skill', { skill: 'pr' })],
    },
  ]);
  assert.deepEqual(hook(STOP, { session_id: 'n1', transcript_path: line }), {});
});

test('stop: a namespaced handback marker counts the same', () => {
  const line = transcript([
    'prompt',
    [read('Skill', { skill: 'my-command:clean' })],
    { say: 'done\n\nRETURN /my-command:clean', calls: [read('Bash', { command: 'my-command-tools state' })] },
  ]);
  assert.deepEqual(hook(STOP, { session_id: 'n2', transcript_path: line }), {});
});

test('stop: a pipeline with a nested command still open is not asked for an outcome', () => {
  // No marker has accounted for the /clean call yet, so this stop lands mid-pipeline.
  const line = transcript([
    'prompt',
    [read('Skill', { skill: 'clean' })],
    [read('Edit', { file_path: '/w/src/a.ts' })],
  ]);
  assert.deepEqual(hook(STOP, { session_id: 'n3', transcript_path: line }), {});
});

test('stop: an outermost run abandoned after its nested runs returned is still refused', () => {
  // Both children handed back, so nothing is open; the parent ended on a call and never spoke.
  // That last call is real work rather than a closing chore, so what is under test is the
  // nesting reading — a parent that ends on teardown is refused by the chore message instead.
  const line = transcript([
    'prompt',
    [read('Skill', { skill: 'clean' })],
    { say: 'cleaned\n\nRETURN /clean', calls: [read('Skill', { skill: 'pr' })] },
    {
      say: 'PR #91 opened\n\nRETURN /pr',
      calls: [read('Bash', { command: 'my-command-tools worktree end --branch x' })],
    },
    wordless(read('Edit', { file_path: '/w/src/a.ts' })),
  ]);
  const answer = hook(STOP, { session_id: 'n4', transcript_path: line });
  assert.equal(answer.decision, 'block');
  assert.match(answer.reason, /outermost run/);
});

test('stop: a marker in earlier prose does not excuse a run that ends on a tool call', () => {
  // The marker counts only on the handback message's own last line. The turn carrying it
  // also carries a call, so the prompt is still open and the gate is still entitled to look.
  const line = transcript([
    'prompt',
    { say: 'RETURN /clean\n\nand now the rest of the work', calls: [read('Edit', { file_path: '/w/a.ts' })] },
    wordless(read('Bash', { command: 'my-command-tools verify' })),
  ]);
  assert.equal(hook(STOP, { session_id: 'n5', transcript_path: line }).decision, 'block');
});

// ── the return-marker reminder ──────────────────────────────────────────────────────

/** A typed `/task` whose body states the marker rule, one piece of work, then `close`. @param {string} close @param {string} [body] */
const commandRun = (close, body = 'End with `RETURN /<command>` on the last line.') => [
  userRecord('<command-message>task</command-message>\n<command-name>/task</command-name>'),
  userRecord([{ type: 'text', text: body }], true),
  callRecord('w1/0', 'Edit', { file_path: '/w/a.ts' }),
  resultsRecord('w1/0'),
  assistantRecord('c1', { type: 'text', text: close }),
];

test('stop: a command close missing its return marker is asked once to resend it', () => {
  const state = scratch();
  const line = rawTranscript(commandRun('Shipped PR #9.'));
  const event = { session_id: 'rm1', transcript_path: line, last_assistant_message: 'Shipped PR #9.' };
  const first = hook(STOP, event, state);
  assert.equal(first.decision, 'block');
  assert.match(first.reason, /RETURN \/task/);
  // The same invocation is never asked twice, so a run that disagrees can always end.
  assert.deepEqual(hook(STOP, { ...event, stop_hook_active: true }, state), {});
});

test('stop: a command close carrying its return marker is left alone', () => {
  const close = 'Shipped PR #9.\n\nRETURN /task';
  const line = rawTranscript(commandRun(close));
  assert.deepEqual(hook(STOP, { session_id: 'rm2', transcript_path: line, last_assistant_message: close }), {});
});

test('stop: the reminder reads the transcript when the harness sends no final text', () => {
  const line = rawTranscript(commandRun('Shipped PR #9.'));
  assert.equal(hook(STOP, { session_id: 'rm3', transcript_path: line }).decision, 'block');
});

test('stop: a command whose body never states the marker owes none', () => {
  const line = rawTranscript(commandRun('Done.', 'Explain the last answer simply.'));
  assert.deepEqual(hook(STOP, { session_id: 'rm4', transcript_path: line, last_assistant_message: 'Done.' }), {});
});

test('stop: a follow-up question typed mid-run owes no marker', () => {
  const records = [
    ...commandRun('Shipped PR #9.\n\nRETURN /task'),
    userRecord('why did you pick that branch name?'),
    assistantRecord('c2', { type: 'text', text: 'It follows the criteria.' }),
  ];
  const line = rawTranscript(records);
  const answer = hook(STOP, {
    session_id: 'rm5',
    transcript_path: line,
    last_assistant_message: 'It follows the criteria.',
  });
  assert.deepEqual(answer, {});
});

test('a headless claude shell out is recognized and another program’s -p is not', () => {
  assert.equal(headlessClaude('claude -p "do it"'), true);
  assert.equal(headlessClaude('claude --print --model opus "do it"'), true);
  assert.equal(headlessClaude('/usr/local/bin/claude -p x'), true);
  assert.equal(headlessClaude('mkdir -p tmp/out'), false);
  assert.equal(headlessClaude('claude --help'), false);
  assert.equal(headlessClaude(undefined), false);
});

test('a background task notification is the harness reporting back, not a user prompt', () => {
  // It arrives as a `user` record carrying prose and says outright that it is not user input.
  // Read as a prompt it restarts a discovery run nobody restarted and opens a task no one
  // can close.
  const line = timeline([
    {
      type: 'user',
      uuid: 'u0',
      timestamp: new Date().toISOString(),
      message: { role: 'user', content: [{ type: 'text', text: 'do the thing' }] },
    },
    {
      type: 'user',
      uuid: 'u1',
      timestamp: new Date().toISOString(),
      message: {
        role: 'user',
        content: [
          {
            type: 'text',
            text: '[SYSTEM NOTIFICATION - NOT USER INPUT]\n<task-notification><tool-use-id>t9</tool-use-id></task-notification>',
          },
        ],
      },
    },
  ]);
  assert.equal(line.filter((item) => item === null).length, 1);
});

test('the return marker reads a real invocation name and never the placeholder', () => {
  const line = timeline([
    {
      type: 'assistant',
      uuid: 'a0',
      timestamp: new Date().toISOString(),
      message: { role: 'assistant', content: [{ type: 'text', text: 'done\n\nRETURN /task' }] },
    },
  ]);
  assert.equal(returnMarker(line[0]), '/task');

  // A session that merely loaded a command file has handed nothing back.
  const loaded = timeline([
    {
      type: 'assistant',
      uuid: 'a0',
      timestamp: new Date().toISOString(),
      message: { role: 'assistant', content: [{ type: 'text', text: 'the rule says RETURN /<command>' }] },
    },
  ]);
  assert.equal(returnMarker(loaded[0]), null);
  assert.equal(returnMarker(undefined), null);
});

test('an open nested run is counted only within the current task', () => {
  // A Skill call before the last prompt belongs to a finished task.
  const before = timeline([
    {
      type: 'assistant',
      uuid: 'a0',
      timestamp: new Date().toISOString(),
      message: {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 't0', name: 'Skill', input: { skill: 'clean' } }],
      },
    },
    {
      type: 'user',
      uuid: 'u1',
      timestamp: new Date().toISOString(),
      message: { role: 'user', content: [{ type: 'text', text: 'next thing' }] },
    },
    {
      type: 'assistant',
      uuid: 'a2',
      timestamp: new Date().toISOString(),
      message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }] },
    },
  ]);
  assert.equal(nestedRunOpen(before), false);
});

// ── installer wiring ────────────────────────────────────────────────────────────────

test('install registers the gates and the allowlist, idempotently', () => {
  const dir = scratch();
  const settingsPath = join(dir, 'settings.json');
  const hooksDir = join(dir, 'my-command', 'hooks');

  const first = install({ hooksDir, settingsPath, uninstall: false });
  assert.equal(first.registered, 2);
  assert.ok(first.allowAdded > 0);

  const settings = JSON.parse(execFileSync('cat', [settingsPath], { encoding: 'utf8' }));
  // Run under an absolute node, so a PATH without node still executes the gates.
  const node = `'${nodeBinary()}'`;
  assert.equal(first.node, nodeBinary());
  assert.equal(settings.hooks.PreToolUse[0].hooks[0].command, `${node} ${join(hooksDir, 'pre-tool-use.mjs')}`);
  // The editor tools have to be matched or the read-before-write gate never sees a call.
  for (const tool of ['Read', 'Grep', 'Glob', 'Bash', 'Edit', 'Write', 'NotebookEdit']) {
    assert.ok(settings.hooks.PreToolUse[0].matcher.split('|').includes(tool), `matcher must cover ${tool}`);
  }
  assert.equal(settings.hooks.Stop[0].hooks[0].command, `${node} ${join(hooksDir, 'stop.mjs')}`);
  assert.ok(settings.permissions.allow.includes('Bash(my-command-tools:*)'));

  // A second run must not stack a second copy, which would refuse twice per violation.
  const second = install({ hooksDir, settingsPath, uninstall: false });
  assert.equal(second.replaced, 2);
  assert.equal(second.allowAdded, 0);
  const again = JSON.parse(execFileSync('cat', [settingsPath], { encoding: 'utf8' }));
  assert.equal(again.hooks.PreToolUse.length, 1);
  assert.equal(again.hooks.Stop.length, 1);
});

test('install over an older bare-script registration replaces it with exactly one entry', () => {
  const dir = scratch();
  const settingsPath = join(dir, 'settings.json');
  const hooksDir = join(dir, 'my-command', 'hooks');
  // What every install before the node prefix wrote.
  writeFileSync(
    settingsPath,
    JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: join(hooksDir, 'pre-tool-use.mjs') }] }],
        Stop: [{ hooks: [{ type: 'command', command: join(hooksDir, 'stop.mjs') }] }],
      },
    }),
  );

  const result = install({ hooksDir, settingsPath, uninstall: false, node: '/opt/test bin/node' });
  assert.equal(result.replaced, 2);
  const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
  assert.equal(settings.hooks.PreToolUse.length, 1);
  assert.equal(settings.hooks.Stop.length, 1);
  // Quoted, so a node path with a space survives the shell.
  assert.equal(settings.hooks.Stop[0].hooks[0].command, `'/opt/test bin/node' ${join(hooksDir, 'stop.mjs')}`);
});

test('nodeBinary prefers the node on PATH over the versioned execPath', () => {
  const dir = scratch();
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'node'), '#!/bin/sh\n', { mode: 0o755 });
  assert.equal(nodeBinary({ PATH: ['relative/bin', join(dir, 'empty'), bin].join(':') }), join(bin, 'node'));
  // No node anywhere on PATH: the binary running the installer is the only answer left.
  assert.equal(nodeBinary({ PATH: join(dir, 'empty') }), process.execPath);
  assert.equal(nodeBinary({}), process.execPath);
});

test('install preserves unrelated settings and foreign hooks', () => {
  const dir = scratch();
  const settingsPath = join(dir, 'settings.json');
  const hooksDir = join(dir, 'my-command', 'hooks');
  writeFileSync(
    settingsPath,
    JSON.stringify({
      model: 'opus',
      permissions: { allow: ['Bash(pnpm test)'], deny: ['Bash(rm:*)'] },
      hooks: {
        PreToolUse: [{ matcher: 'Write', hooks: [{ type: 'command', command: '/somewhere/else/mine.sh' }] }],
      },
    }),
  );

  install({ hooksDir, settingsPath, uninstall: false });
  let settings = JSON.parse(execFileSync('cat', [settingsPath], { encoding: 'utf8' }));
  assert.equal(settings.model, 'opus');
  assert.deepEqual(settings.permissions.deny, ['Bash(rm:*)']);
  assert.ok(settings.permissions.allow.includes('Bash(pnpm test)'));
  assert.equal(settings.hooks.PreToolUse.length, 2);

  const removed = install({ hooksDir, settingsPath, uninstall: true });
  assert.equal(removed.uninstalled, 2);
  settings = JSON.parse(execFileSync('cat', [settingsPath], { encoding: 'utf8' }));
  // Ours gone, the user's untouched.
  assert.equal(settings.hooks.PreToolUse.length, 1);
  assert.equal(settings.hooks.PreToolUse[0].hooks[0].command, '/somewhere/else/mine.sh');
  assert.equal(settings.model, 'opus');
});

test('install refuses to overwrite a settings file it cannot parse', () => {
  const dir = scratch();
  const settingsPath = join(dir, 'settings.json');
  writeFileSync(settingsPath, '{ this is not json');
  assert.throws(() => install({ hooksDir: join(dir, 'hooks'), settingsPath, uninstall: false }), /is not valid JSON/);
});
