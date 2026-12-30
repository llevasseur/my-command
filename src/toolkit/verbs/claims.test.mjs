import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { flagsFrom } from '../lib/flags.mjs';
import { Transcript } from '../lib/observer-cases.test.mjs';
import { run } from './claims.mjs';

const SESSION = '99999999-aaaa-4aaa-8aaa-000000000009';
const UNIT = 'c1d2e3f400000009c';
const REVIEWER = 'd1d2e3f400000009d';
const STACKED = 'e1d2e3f400000009e';

/** @type {string} */
let root;
/** @type {string} */
let draft;
const NAMES = [
  'CODEX_THREAD_ID',
  'CODEX_HOME',
  'CLAUDE_CONFIG_DIR',
  'MY_COMMAND_CLAIMS_ROOT',
  'CLAUDE_CODE_SESSION_ID',
];
const saved = NAMES.map((name) => [name, process.env[name]]);

/** @param {string} agents @param {string} id @param {Transcript} t @param {Record<string, unknown>} meta */
function writeAgent(agents, id, t, meta) {
  writeFileSync(join(agents, `agent-${id}.jsonl`), t.text());
  writeFileSync(join(agents, `agent-${id}.meta.json`), JSON.stringify(meta));
}

before(() => {
  delete process.env.CODEX_THREAD_ID;
  root = mkdtempSync(join(tmpdir(), 'claims-'));
  process.env.CLAUDE_CONFIG_DIR = join(root, 'claude');
  process.env.MY_COMMAND_CLAIMS_ROOT = join(root, 'claims');
  process.env.CLAUDE_CODE_SESSION_ID = SESSION;
  draft = join(root, 'tea-shop-41.md');
  writeFileSync(
    draft,
    'Gift wrapping costs 250 pennies.\n\n- The whole suite passed, 18 tests.\n- It loads in 42 ms.\n',
  );

  const main = new Transcript(SESSION);
  main.user(
    '<command-message>task</command-message>\n<command-name>/task</command-name>\n<command-args>add gift wrapping</command-args>',
  );
  main.say('I am sure it loads in 42 ms.');
  main.user('Update on pull request #41 (checks passed)');
  main.user('[T3 Code: the agent in T3 thread x] It is all live.');
  main.bash('pnpm test', 'Tests  18 passed (18), 250 pennies. API_KEY=sk-ant-abcdefghijklmnopqrstuvwxyz123456');
  const brief = 'Run /god --worktree /work/a --defer-checks. Branch feat/a.';
  main.call('Agent', { subagent_type: 'mycommand-delegate', prompt: brief }, 'Merged.');
  const unitCall = main.lastCall;
  const stackedBrief = 'Run /god --worktree /work/b --defer-checks. Branch feat/b, cut from feat/a.';
  main.call('Agent', { subagent_type: 'mycommand-delegate', prompt: stackedBrief }, 'Merged.');
  const stackedCall = main.lastCall;
  main.call('Write', { file_path: draft, content: 'the draft' }, 'File created.');
  main.call('Write', { file_path: join(root, 'claims', 'tea-shop-42.md'), content: 'the draft' }, 'File created.');

  const unit = new Transcript(SESSION, UNIT);
  unit.user(brief);
  unit.bash('node --test', '# pass 7');
  unit.call('Agent', { subagent_type: 'mycommand-reviewer', prompt: 'Review feat/a.' }, 'No findings.');
  const reviewCall = unit.lastCall;
  unit.say('Merged. 7 tests passed.\n\nRETURN /god');
  const reviewer = new Transcript(SESSION, REVIEWER, 1);
  reviewer.user('Review feat/a.');
  reviewer.bash('gh pr diff 41', '+ one line');
  reviewer.say('No findings.');
  const stacked = new Transcript(SESSION, STACKED, 2);
  stacked.user(stackedBrief);
  stacked.say('Merged.\n\nRETURN /god');

  const project = join(root, 'claude', 'projects', '-work-tea-shop');
  const agents = join(project, SESSION, 'subagents');
  mkdirSync(agents, { recursive: true });
  writeFileSync(join(project, `${SESSION}.jsonl`), main.text());
  writeAgent(agents, UNIT, unit, { agentType: 'mycommand-delegate', toolUseId: unitCall });
  writeAgent(agents, STACKED, stacked, { agentType: 'mycommand-delegate', toolUseId: stackedCall });
  writeAgent(agents, REVIEWER, reviewer, {
    agentType: 'mycommand-reviewer',
    toolUseId: reviewCall,
    parentAgentId: UNIT,
  });
});
after(() => {
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[String(name)];
    else process.env[String(name)] = value;
  }
  rmSync(root, { recursive: true, force: true });
});

/** @param {string} action @param {Record<string, string | true>} flags @returns {any} */
const claims = (action, flags) => run({ verb: 'claims', positionals: [action], flags: flagsFrom(flags), cwd: root });
/** @param {any} made @param {string} name */
const file = (made, name) => readFileSync(join(made.dir, name), 'utf8');

test('a draft is put beside what the run did, without what anyone said', () => {
  const made = claims('record', { report: draft });
  const record = file(made, 'record.md');
  assert.match(record, /18 passed/);
  assert.match(record, /# pass 7/, 'the units this run dispatched are in the record');
  assert.doesNotMatch(record, /I am sure it loads/, 'the run’s own words are not evidence');
  assert.doesNotMatch(record + file(made, 'full-main.md'), /sk-ant-abcdefghij/, 'secrets are masked');
  assert.match(file(made, 'grading-rules.md'), /^# How to check the draft/);
  assert.match(made.brief, /Read README\.md, grading-rules\.md, draft\.md and record\.md/);
});

test('words an agent wrote are labelled, and never pass for the user’s', () => {
  const record = file(claims('record', { report: draft }), 'record.md');
  assert.match(record, /MESSAGE .*add gift wrapping/);
  assert.match(record, /BRIEF \(an agent wrote it, not proof\) Review feat\/a\./);
  assert.doesNotMatch(record, /MESSAGE (?:Run|Review)/);
  assert.match(record, /HOST \(a notice T3 Code wrote\) Update on pull request #41/);
  assert.match(record, /MESSAGE FROM ANOTHER AGENT \(not proof\) .*It is all live/);
  const unit = file(claims('record', { unit: UNIT }), 'record.md');
  assert.doesNotMatch(unit, /MESSAGE/, 'a dispatched run’s own brief is an agent’s words too');
});

test('a draft in the claims folder is removed once recorded, and any other is kept', () => {
  const kept = join(root, 'claims', 'tea-shop-42.md');
  mkdirSync(join(root, 'claims'), { recursive: true });
  writeFileSync(kept, 'The whole suite passed.');
  assert.match(file(claims('record', { report: kept }), 'draft.md'), /1 \| The whole suite passed\./);
  assert.ok(!existsSync(kept));
  claims('record', { report: draft });
  assert.ok(existsSync(draft));
});

test('each number says where the same digits turned up, or that they did not', () => {
  const made = claims('record', { report: draft });
  const text = file(made, 'draft.md');
  assert.match(text, /3 \| - The whole suite passed, 18 tests\./);
  assert.match(text, /- 18 \(draft line 3\): main:L\d+ ".*18 passed/);
  assert.match(text, /- 42 \(draft line 4\): in no result/, 'a number only the run said is in no result');
});

test('the positions in the record open the call in the full file', () => {
  const made = claims('record', { report: draft });
  const at = Number(file(made, 'record.md').match(/\[(\d+)\] [^\n]*18 passed/)?.[1]);
  const lines = file(made, 'full-main.md').split('\n');
  assert.match(lines.slice(at - 1, at + 4).join('\n'), /18 passed/);
});

test('a unit is checked from its own final message', () => {
  const made = claims('record', { unit: UNIT });
  assert.match(file(made, 'draft.md'), /1 \| Merged\. 7 tests passed\./);
  assert.match(file(made, 'record.md'), /# pass 7/);
  assert.doesNotMatch(file(made, 'record.md'), /18 passed/, 'the run that dispatched it stays out');
});

test('a unit is found by text only its brief holds, and never guessed between several', () => {
  assert.match(claims('record', { unit: '/work/a' }).draft, new RegExp(UNIT));
  assert.throws(() => claims('record', { unit: 'feat/a' }), /more than one agent/);
  assert.throws(() => claims('record', { unit: 'feat/none' }), /no agent of this session/);
});

test('a draft no call wrote, and a session with no transcript, are refused', () => {
  const stray = join(root, 'stray.md');
  writeFileSync(stray, 'Done.');
  assert.throws(() => claims('record', { report: stray }), /write it with `Write` first/);
  delete process.env.CLAUDE_CODE_SESSION_ID;
  assert.throws(() => claims('record', { report: draft }), /no Claude Code transcript/);
  process.env.CLAUDE_CODE_SESSION_ID = SESSION;
});

test('end deletes the folder record made, and nothing else', () => {
  const { dir } = claims('record', { report: draft });
  assert.deepEqual(claims('end', { dir }), { removed: dir });
  assert.ok(!existsSync(dir));
  assert.throws(() => claims('end', { dir: join(root, 'claude') }), /not a folder/);
  assert.ok(existsSync(join(root, 'claude')));
});

test('Codex follows the current invocation through a watch, including only linked children', () => {
  const dir = join(root, 'sessions', '2026', '12', '30');
  mkdirSync(dir, { recursive: true });
  process.env.CODEX_HOME = root;
  process.env.CODEX_THREAD_ID = SESSION;
  delete process.env.CLAUDE_CODE_SESSION_ID;
  /** @param {string} id @param {unknown[]} items @param {string} [parent] */
  function rollout(id, items, parent) {
    const meta = {
      type: 'session_meta',
      payload: {
        id,
        parent_thread_id: parent,
        agent_path: id === UNIT ? '/root/unit' : '/root/finisher',
        source: { subagent: { thread_spawn: { parent_thread_id: parent } } },
      },
    };
    writeFileSync(
      join(dir, `rollout-date-${id}.jsonl`),
      [meta, ...items.map((payload) => ({ type: 'response_item', payload }))]
        .map((row) => JSON.stringify(row))
        .join('\n'),
    );
  }
  /** @param {string} text */
  const user = (text) => ({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
  /** @param {string} name @param {string} cmd @param {string} output */
  const pair = (name, cmd, output) => [
    { type: 'function_call', name, call_id: cmd, arguments: JSON.stringify({ cmd }) },
    { type: 'function_call_output', call_id: cmd, output },
  ];
  try {
    assert.throws(() => claims('record', { report: draft }), /missing or ambiguous Codex/);
    rollout(SESSION, [user('$god empty')]);
    assert.throws(() => claims('record', { report: draft }), /no Codex tool results/);
    rollout(SESSION, [
      user('$god old'),
      ...pair('exec_command', 'old', 'stale proof'),
      user('[$god](file:///skills/god/SKILL.md) ship'),
      ...pair('delegate_task', 'delegate', '{"taskId":"task1"}'),
      ...pair('exec_command', 'head .env', 'Process running with session ID 81'),
      { type: 'function_call', name: 'write_stdin', call_id: 'poll', arguments: '{"session_id":81}' },
      { type: 'function_call_output', call_id: 'poll', output: 'private-value' },
      { type: 'custom_tool_call', name: 'exec', call_id: 'begin', input: 'run tests' },
      { type: 'custom_tool_call_output', call_id: 'begin', output: 'Script running with cell ID 92' },
      { type: 'function_call', name: 'wait', call_id: 'resume', arguments: '{"cell_id":"92"}' },
      { type: 'function_call_output', call_id: 'resume', output: 'continued tests passed' },
      ...pair('exec_command', 'pnpm test', 'Process exited with code 1\npre-wake failure'),
      ...pair('spawn_agent', 'spawn', JSON.stringify({ agent_id: UNIT })),
      ...pair('spawn_agent', 'named', JSON.stringify({ task_name: '/root/finisher' })),
      ...pair('spawn_agent', 'other', JSON.stringify({ agent_id: STACKED })),
      ...pair('watch_pull_request', 'watch', 'watching'),
      { type: 'message', role: 'assistant', content: [{ text: 'fabricated success' }] },
      user('Update on pull request #41 (checks passed)'),
      ...pair('exec_command', 'cat .env', 'private-value'),
      { type: 'custom_tool_call', name: 'exec', call_id: 'check', input: 'read CI' },
      { type: 'custom_tool_call_output', call_id: 'check', output: 'exact head passed API_KEY=abcdefghijk' },
      { type: 'function_call', name: 'exec_command', call_id: 'unfinished', arguments: '{}' },
    ]);
    rollout(UNIT, [user('verify'), ...pair('exec_command', 'node --test', 'child proof')], SESSION);
    rollout(REVIEWER, [...pair('exec_command', 'git push', 'finisher proof')], SESSION);
    rollout(STACKED, [...pair('exec_command', 'wrong', 'unrelated proof')], REVIEWER);
    const made = claims('record', { report: draft });
    const record = file(made, 'record.md');
    assert.match(record, /delegated evidence unavailable/);
    assert.match(record, /wait .*\n[^\n]*ok: continued tests passed/);
    assert.match(record, /pre-wake failure/);
    assert.match(record, /failed/);
    assert.match(record, /exact head passed/);
    assert.match(record, /child proof/);
    assert.match(record, /finisher proof/);
    assert.match(record, /exit status unknown/);
    assert.match(record, /no result recorded/);
    assert.match(record, /unconfirmed Codex session/);
    assert.doesNotMatch(
      record + file(made, 'full-main.md'),
      /unrelated proof|stale proof|fabricated success|private-value|abcdefghijk/,
    );
    claims('end', { dir: made.dir });
  } finally {
    delete process.env.CODEX_THREAD_ID;
    process.env.CLAUDE_CODE_SESSION_ID = SESSION;
  }
});
