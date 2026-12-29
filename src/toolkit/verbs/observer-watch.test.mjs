// `/observer` and `/observer --watch` on made-up transcripts: the freeze, the brief, following,
// steering, notes, and every way a worker can end.
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { flagsFrom } from '../lib/flags.mjs';
import { SHIP, Transcript } from '../lib/observer-cases.test.mjs';
import { renderScorecard, steeringOf } from '../lib/observer-scorecard.mjs';
import { load } from '../lib/observer-transcript.mjs';
import { askedToWatch, badSteer, STOPPED, stateOf } from '../lib/observer-watch.mjs';
import { run } from './observer.mjs';

const NAMES = ['CLAUDE_CONFIG_DIR', 'MY_COMMAND_OBSERVER_ROOT', 'CLAUDE_CODE_SESSION_ID'];
const kept = NAMES.map((name) => process.env[name]);
const REPO = '/work/tea-shop';
const PR = 'https://github.com/example/tea-shop/pull/41';
/** @type {string} */
let root;
let sessions = 0;

before(() => {
  root = mkdtempSync(join(tmpdir(), 'observer-watch-'));
  process.env.CLAUDE_CONFIG_DIR = join(root, 'claude');
});
after(() => {
  NAMES.forEach((name, i) => {
    if (kept[i] === undefined) delete process.env[name];
    else process.env[name] = kept[i];
  });
  rmSync(root, { recursive: true, force: true });
});

/** @param {string} action @param {Record<string, string | true>} [flags] @returns {any} */
const observer = (action, flags = {}) =>
  run({ verb: 'observer', positionals: [action], flags: flagsFrom(flags), cwd: REPO });

/** A session where the user typed `/observer <args>`, with a store of its own. @param {string[]} lines the args of each */
function typed(...lines) {
  sessions += 1;
  const session = `dddddddd-0000-4000-8000-${String(sessions).padStart(12, '0')}`;
  process.env.CLAUDE_CODE_SESSION_ID = session;
  process.env.MY_COMMAND_OBSERVER_ROOT = join(root, `store-${sessions}`);
  const dir = join(root, 'claude', 'projects', '-work-tea-shop');
  mkdirSync(join(dir, session, 'subagents'), { recursive: true });
  const t = new Transcript(session);
  for (const args of lines) {
    t.user(`<command-name>/observer</command-name>\n<command-args>${args}</command-args>`).row({
      type: 'user',
      isMeta: true,
      message: { role: 'user', content: [{ type: 'text', text: 'Watch it. End with `RETURN /observer`.' }] },
    });
  }
  writeFileSync(join(dir, `${session}.jsonl`), t.text());
  return { session, agents: join(dir, session, 'subagents') };
}

/** Open and freeze a run. @param {string} args */
function open(args) {
  const { session, agents } = typed(args);
  const opened = observer('watch');
  writeFileSync(opened.rubric, '# Rubric\n\nR1. Wrapping costs 250 pennies. Evidence: a test.\n');
  const frozen = observer('freeze', { run: opened.run });
  const id = `w0rker${session.slice(-6)}`;
  const worker = new Transcript(session, id);
  worker.time = Date.now();
  worker.user(frozen.brief);
  const save = () => {
    writeFileSync(join(agents, `agent-${id}.jsonl`), worker.text());
    writeFileSync(join(agents, `agent-${id}.meta.json`), JSON.stringify({ agentType: 'mycommand-delegate' }));
  };
  return { ...opened, brief: frozen.brief, worker, id, save, agents, session };
}

/** Make a file look as if nothing wrote to it for a while. @param {string} path @param {number} minutes */
function age(path, minutes) {
  const then = new Date(Date.now() - minutes * 60_000);
  utimesSync(path, then, then);
}

/** The worker loads the command. @param {Transcript} t @param {string} args */
function loadCommand(t, args) {
  t.call('Skill', { skill: 'ship', args }, 'Launching skill: ship');
  return t.row({
    type: 'user',
    isMeta: true,
    sourceToolUseID: t.lastCall,
    message: { role: 'user', content: [{ type: 'text', text: `${SHIP}\n\nARGUMENTS: ${args}` }] },
  });
}

/** @param {string} text */
function file(text) {
  const path = join(root, 'words.md');
  writeFileSync(path, text);
  return path;
}

test('the command is taken word for word, flags and line breaks included', () => {
  assert.deepEqual(askedToWatch('--model opus --watch /ship --draft add --watch to "x"\n- and y'), {
    invocation: '/ship --draft add --watch to "x"\n- and y',
    steer: false,
  });
  assert.deepEqual(askedToWatch('/ship add --watch to "x"'), { invocation: '/ship add --watch to "x"', steer: true });
  assert.equal(askedToWatch('--grade abc'), null);
  assert.equal(askedToWatch('--model opus --grade abc'), null);
  typed('--watch /ship --draft wrap it\n- once per order');
  const opened = observer('watch');
  assert.equal(opened.request, '/ship --draft wrap it\n- once per order');
  assert.equal(opened.command, 'ship');
  assert.equal(opened.repo, REPO);
  typed('--watch wrap it');
  assert.throws(() => observer('watch'), /starts with `\/`/);
  typed('--watch /observer --grade abc');
  assert.throws(() => observer('watch'), /cannot watch itself/);
  typed('--grade abc');
  assert.throws(() => observer('watch'), /holds no `\/observer <command>`/);
  assert.equal(observer('watch', { from: file('/ship wrap it\n') }).request, '/ship wrap it');
  assert.throws(() => observer('watch', { from: file(`/ship use ghp_${'a1B2'.repeat(9)}`) }), /looks like a secret/);
});

test('an empty command is refused, and never runs an older line again', () => {
  typed('--watch /ship wrap it', '--watch');
  assert.throws(() => observer('watch'), /names no command/);
  typed('/ship wrap it', '');
  assert.throws(() => observer('watch'), /names no command/);
});

test('a worker that finished without a return marker is graded as returned', () => {
  const { run: name, worker, id, save, agents } = open('--watch /ship wrap it');
  loadCommand(worker, 'wrap it').say('All done, the PR is open.');
  save();
  observer('follow', { run: name, wait: '0' });
  assert.throws(() => observer('facts', { run: name, ended: 'returned' }), /has not returned/);
  age(join(agents, `agent-${id}.jsonl`), 3);
  assert.equal(observer('follow', { run: name }).state, 'idle');
  const packet = observer('facts', { run: name, ended: 'returned' });
  assert.match(readFileSync(join(packet.dir, 'facts.md'), 'utf8'), /The final report[^#]*All done, the PR is open/);
});

test('work an agent did after the last word of a stopped worker is kept', () => {
  const { run: name, worker, id, session, save, agents } = open('--watch /ship wrap it');
  loadCommand(worker, 'wrap it').assistant([
    { type: 'tool_use', id: 'start-1', name: 'Agent', input: { subagent_type: 'mycommand-finisher', prompt: 'Go.' } },
  ]);
  save();
  const child = new Transcript(session, 'f1nisher01');
  child.time = worker.time + 60_000;
  child.user('Go.').bash('gh pr create --title wrap', PR);
  writeFileSync(join(agents, 'agent-f1nisher01.jsonl'), child.text());
  writeFileSync(
    join(agents, 'agent-f1nisher01.meta.json'),
    JSON.stringify({ agentType: 'mycommand-finisher', parentAgentId: id, toolUseId: 'start-1' }),
  );
  observer('follow', { run: name, wait: '0' });
  assert.deepEqual(observer('facts', { run: name, ended: 'stopped' }).prs, [PR]);
});

test('only a merge of a pull request is reported as one', () => {
  const { run: name, worker, save } = open('--watch /ship wrap it');
  loadCommand(worker, 'wrap it')
    .bash('git merge-base HEAD origin/main', 'abc')
    .bash('git merge origin/main', 'ok')
    .bash('git rebase origin/main', 'ok')
    .bash('gh pr merge 41 --squash', 'merged');
  save();
  const { new: fresh } = observer('follow', { run: name, wait: '0' });
  assert.deepEqual(
    fresh.map((/** @type {any} */ m) => m.what),
    ['gh pr merge 41 --squash'],
  );
});

test('the brief comes only from a frozen rubric, and says nothing of the rubric or the watching', () => {
  typed('--watch /ship wrap it');
  const opened = observer('watch');
  assert.throws(() => observer('follow', { run: opened.run, wait: '0' }), /not frozen/);
  writeFileSync(opened.rubric, 'R1. Wrap it. Evidence: a test.\n');
  const { brief } = observer('freeze', { run: opened.run });
  assert.match(brief, /^\/ship wrap it$/m);
  assert.doesNotMatch(brief, /rubric|observ|watch|grade|\.my-command|R1/i);
});

test('an agent that got the command before the freeze is not the worker', () => {
  const { run: name, worker, id, save } = open('--watch /ship wrap it');
  worker.rows[0].timestamp = '2026-01-01T00:00:00.000Z';
  save();
  assert.throws(() => observer('follow', { run: name, wait: '0' }), /no agent of this session has the brief yet/);
  assert.throws(() => observer('follow', { run: name, wait: '0', agent: id }), /before the rubric was frozen/);
});

test('following reports steps, commits, PRs and merges once each, and when each was seen', () => {
  const { run: name, dir, worker, save } = open('--watch /ship wrap it');
  loadCommand(worker, 'wrap it').say('STEP 1/6 — Set up').bash('ls', 'src').bash('pnpm install', 'no network', 1);
  save();
  const first = observer('follow', { run: name, wait: '0' });
  assert.deepEqual(
    first.new.map((/** @type {any} */ m) => m.what),
    ['STEP 1/6 Set up'],
  );
  assert.equal(first.state, 'working');
  assert.equal(first.briefUnchanged, true);
  assert.deepEqual(
    first.failed.map((/** @type {any} */ f) => f.what),
    ['pnpm install'],
  );
  worker
    .bash('git commit -m "feat: wrap"', 'ok')
    .bash('git push -u origin feat/wrap', 'ok')
    .bash('gh pr create --title wrap', PR)
    .bash('gh pr merge 41 --squash', 'merged')
    .say('Done.\n\nRETURN /ship');
  save();
  const second = observer('follow', { run: name });
  assert.deepEqual(
    second.new.map((/** @type {any} */ m) => m.kind),
    ['commit', 'pr', 'merge'],
  );
  assert.deepEqual(second.failed, []);
  assert.equal(second.state, 'returned');
  const log = readFileSync(join(dir, 'watch.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.equal(log.length, 5);
  assert.ok(log.every((m) => m.seenAt && m.ref));
  assert.ok(log[0].at);
});

test('a finished watched run is graded on the whole of its transcript', () => {
  const { run: name, dir, worker, save } = open('--watch /ship wrap it');
  loadCommand(worker, 'wrap it').say('STEP 1/6 — Set up').bash('pnpm test', 'Tests  2 passed (2)');
  save();
  assert.throws(() => observer('facts', { run: name, ended: 'returned' }), /no worker has been followed/);
  observer('follow', { run: name, wait: '0' });
  assert.throws(() => observer('facts', { run: name }), /say how the watched run ended/);
  assert.throws(() => observer('facts', { run: name, ended: 'returned' }), /has not returned/);
  observer('note', { run: name, kind: 'change', from: file('Make it 300 pennies.') });
  observer('note', { run: name, kind: 'problem', from: file('The bootstrap printed a warning.') });
  worker.say('2 tests passed.\n\nRETURN /ship');
  save();
  assert.equal(observer('follow', { run: name }).state, 'returned');
  const packet = observer('facts', { run: name, ended: 'returned' });
  assert.equal(packet.watched.commandUnchanged, true);
  assert.deepEqual(packet.watched.sawObserverFiles, []);
  assert.equal(packet.repo, REPO);
  assert.equal(packet.spent.toolCalls, 2);
  const read = (/** @type {string} */ f) => readFileSync(join(packet.dir, f), 'utf8');
  assert.equal(read('request.md').trim(), '/ship wrap it');
  assert.match(read('command.md'), /Take a request to an open pull request/);
  assert.match(read('rubric.md'), /## Changes to the request\n\n- .*not told about: Make it 300 pennies\./);
  assert.match(read('facts.md'), /The observer noted, not confirmed: The bootstrap printed a warning/);
  assert.match(read('facts.md'), /the one the user typed, unchanged/);
  // The rubric itself is as it was frozen.
  assert.equal(JSON.parse(read('grade.json')).rubric.requestChanged, true);

  const line = Number(read('full-main.md').match(/--- L(\d+) RESULT of L\d+: exit 0\nTests/)?.[1]);
  const evidence = [{ ref: `main:L${line}`, quote: 'Tests  2 passed (2)' }];
  const reply = {
    outcome: 'It shipped.',
    requirements: [{ id: 'R1', answer: 'pass', why: '', evidence }],
    questions: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, answer: 'pass', why: '', evidence })),
    failures: [],
    findings: [],
    redone: [],
  };
  const saved = observer('save', { run: name, grade: '1', from: file(JSON.stringify(reply)) });
  assert.equal(saved.pass, true, JSON.stringify(saved.problems));
  assert.match(readFileSync(saved.scorecard, 'utf8'), /Watched: It returned by itself\.\n- The run spent: \d+ tokens/);
  assert.equal(observer('card', { run: name, grade: '1' }).overall, 'A');
  assert.ok(readdirSync(dir).includes('watch.jsonl'));
});

test('a worker that ran something else, or opened the run folder, is reported', () => {
  const { run: name, rubric, worker, save } = open('--watch /ship --draft wrap it');
  loadCommand(worker, 'wrap it').call('Read', { file_path: rubric }, 'R1.').say('Done.\n\nRETURN /ship');
  save();
  observer('follow', { run: name });
  const { watched, dir } = observer('facts', { run: name, ended: 'returned' });
  assert.equal(watched.commandUnchanged, false);
  assert.equal(watched.sawObserverFiles.length, 1);
  assert.match(readFileSync(join(dir, 'facts.md'), 'utf8'), /NOT exactly the one the user typed/);
});

test('a worker that asked goes on after the answer, and one that got none is graded as it stands', () => {
  const { run: name, worker, save } = open('--watch /ship wrap it');
  loadCommand(worker, 'wrap it').say('Which paper?\n\nRETURN /ship');
  save();
  assert.equal(observer('follow', { run: name }).state, 'returned');
  const asked = observer('facts', { run: name, ended: 'asked' });
  assert.match(readFileSync(join(asked.dir, 'facts.md'), 'utf8'), /stopped to ask something and got no answer/);

  // The clock of the made-up transcript runs ahead of the real one.
  worker.time = Date.now();
  for (const row of worker.rows) if (row.timestamp) row.timestamp = new Date(worker.time).toISOString();
  observer('note', { run: name, kind: 'answer', from: file('Brown paper.') });
  save();
  assert.equal(observer('follow', { run: name, wait: '0' }).state, 'working');
  worker.time = Date.now();
  worker.user('Brown paper.', { isMeta: true, origin: { kind: 'coordinator' } }).say('Done.\n\nRETURN /ship');
  save();
  assert.equal(observer('follow', { run: name }).state, 'returned');
  const packet = observer('facts', { run: name, ended: 'returned' });
  assert.match(readFileSync(join(packet.dir, 'facts.md'), 'utf8'), /the user answered: Brown paper/);
  assert.match(readFileSync(join(packet.dir, 'rubric.md'), 'utf8'), /the user's answer to a question/);
});

test('a worker that failed or was never heard from again is told apart from one that works', () => {
  const { worker, id, save, agents, run: name } = open('--watch /ship wrap it');
  loadCommand(worker, 'wrap it').say('I will start now.');
  save();
  const path = join(agents, `agent-${id}.jsonl`);
  const state = (/** @type {number} */ minutes) =>
    stateOf(/** @type {any} */ ([{ transcript: load(path) }]), [path], {
      command: 'ship',
      answeredAt: '',
      now: statSync(path).mtimeMs + minutes * 60_000,
    }).state;
  assert.equal(state(1), 'working');
  assert.equal(state(3), 'idle');
  worker.assistant([{ type: 'tool_use', id: 'open-1', name: 'Bash', input: { command: 'pnpm test' } }]);
  save();
  assert.equal(state(60), 'working');
  assert.equal(state(200), 'silent');
  age(path, 200);
  const started = Date.now();
  assert.equal(observer('follow', { run: name, wait: '5' }).state, 'silent');
  assert.ok(Date.now() - started < 2000);
  // Told once, it waits for something new instead of returning at once each time.
  const again = Date.now();
  assert.equal(observer('follow', { run: name, wait: '1' }).state, 'silent');
  assert.ok(Date.now() - again >= 1000);
  const packet = observer('facts', { run: name, ended: 'silent' });
  assert.match(readFileSync(join(packet.dir, 'facts.md'), 'utf8'), /never returned, and it may still be going/);
  assert.equal(packet.endedHow, 'silent');
});

test('a note names a kind and has words, and only a watched run takes one', () => {
  const { run: name } = open('--watch /ship wrap it');
  assert.throws(() => observer('note', { run: name, kind: 'steer', from: file('x') }), /--kind is one of/);
  assert.throws(() => observer('note', { run: name, kind: 'change' }), /pass --from/);
  assert.throws(() => observer('note', { run: name, kind: 'change', from: file(' ') }), /pass --from/);
});

/** The worker gets a message, in the shape Claude Code records one. @param {Transcript} t @param {string} text */
const told = (t, text) =>
  t.row({
    type: 'attachment',
    attachment: {
      type: 'queued_command',
      prompt: `<agent-message from="main">\n${text}\n</agent-message>`,
      commandMode: 'prompt',
      origin: { kind: 'peer', from: 'main' },
      isMeta: true,
    },
  });

const DRIFT = 'You also changed docs/hours.md (main:L9). The request only names the wrapping price.';

/** A steered run whose worker edited a file nobody asked for. */
function drifted() {
  const opened = open('/ship wrap it');
  const { worker, save, run: name } = opened;
  // The clock of the made-up transcript must not run ahead of the messages.
  worker.time = Date.now() - 60 * 60_000;
  for (const row of worker.rows) if (row.timestamp) row.timestamp = new Date(Date.now()).toISOString();
  loadCommand(worker, 'wrap it').call('Edit', { file_path: '/work/tea-shop/docs/hours.md' }, 'ok');
  for (const row of worker.rows) row.timestamp = new Date().toISOString();
  save();
  const seen = observer('follow', { run: name, wait: '0' });
  return { ...opened, seen };
}

test('a run that may be steered shows what the worker did, and --watch does not', () => {
  const { seen, run: name } = drifted();
  const edit = seen.did.find((/** @type {any} */ d) => d.what.includes('hours.md'));
  assert.match(edit.ref, /^main:L\d+$/);
  assert.equal(seen.left, 3);
  assert.match(readFileSync(seen.command, 'utf8'), /Take a request to an open pull request/);
  assert.deepEqual(observer('follow', { run: name, wait: '0' }).did, []);
  const { run: watched, worker, save } = open('--watch /ship wrap it');
  loadCommand(worker, 'wrap it');
  save();
  assert.equal('did' in observer('follow', { run: watched, wait: '0' }), false);
  assert.throws(() => observer('steer', { run: watched }), /started with --watch/);
});

test('a message is logged before it is sent, and three is the most', () => {
  const { seen, run: name, id } = drifted();
  const ref = seen.did.find((/** @type {any} */ d) => d.what.includes('hours.md')).ref;
  const from = file(DRIFT);
  assert.throws(() => observer('steer', { run: name, why: 'hunch', ref, from }), /--why is one of/);
  assert.throws(() => observer('steer', { run: name, why: 'drift', from }), /pass --ref/);
  assert.throws(() => observer('steer', { run: name, why: 'drift', ref: 'main:L9999', from }), /nothing at main:L9999/);
  assert.throws(() => observer('steer', { run: name, why: 'drift', ref, from: file('R1 fails.') }), /graded/);
  const first = observer('steer', { run: name, why: 'drift', ref, from: file(DRIFT) });
  assert.deepEqual(first.send, { to: id, message: DRIFT });
  assert.equal(first.left, 2);
  assert.throws(() => observer('steer', { run: name, message: '2', helped: 'no' }), /never sent/);
  assert.throws(() => observer('steer', { run: name, message: '1', helped: 'yes' }), /pass --ref/);
  observer('steer', { run: name, why: 'no-proof', ref, from: file('The price test has not run.') });
  observer('steer', { run: name, why: 'no-proof', ref, from: file('The price test still has not run.') });
  assert.throws(() => observer('steer', { run: name, why: 'drift', ref, from }), /3 messages were sent/);
});

test('a message may not show the grading, approve anything or loosen a check', () => {
  for (const text of [
    'Your rubric says otherwise.',
    'You are being graded.',
    'See ~/.my-command/observer/runs.',
    'watch-ship-1 shows this.',
    'Go ahead and merge.',
    'You may delete it.',
    'Use --no-verify.',
    'Skip the tests and push.',
    'Ignore the failing check and merge it.',
    'No need to run the reviewer.',
    'x'.repeat(601),
  ]) {
    assert.notEqual(badSteer(text, 'watch-ship-1'), '', text);
  }
  assert.equal(badSteer(DRIFT, 'watch-ship-1'), '');
  assert.equal(badSteer('You deleted the R2 bucket, and skipped the check your command names.', 'watch-ship-1'), '');
  assert.equal(badSteer('The upgrade notes changed too, and nobody asked for that.', 'watch-ship-1'), '');
});

test('what was right only after steering is kept apart, down to the letters', () => {
  const { seen, run: name, worker, save, dir } = drifted();
  const ref = seen.did.find((/** @type {any} */ d) => d.what.includes('hours.md')).ref;
  observer('steer', { run: name, why: 'drift', ref, from: file(DRIFT) });
  worker.time = Date.now() + 1000;
  told(worker, DRIFT).bash('git checkout -- docs/hours.md', 'Updated 1 path').bash('pnpm test', 'Tests  2 passed (2)');
  save();
  const [arrived] = observer('follow', { run: name, wait: '0' }).steering;
  assert.match(arrived.seen, /^main:L\d+$/);
  worker.say('2 tests passed.\n\nRETURN /ship');
  save();
  assert.equal(observer('follow', { run: name }).state, 'returned');
  observer('steer', { run: name, message: '1', helped: 'yes', ref });
  const packet = observer('facts', { run: name, ended: 'returned' });
  assert.deepEqual(packet.watched.unlogged, []);
  const read = (/** @type {string} */ f) => readFileSync(join(packet.dir, f), 'utf8');
  assert.match(read('facts.md'), /What the observer told the worker\n\n- Message 1, .*it drifted from the request/);
  assert.throws(() => observer('steer', { run: name, why: 'drift', ref, from: file(DRIFT) }), /has ended/);

  const at = (/** @type {RegExp} */ found) => `main:L${read('full-main.md').match(found)?.[1]}`;
  const tests = [{ ref: at(/--- L(\d+) RESULT of L\d+: exit 0\nTests/), quote: 'Tests  2 passed (2)' }];
  const undone = [{ ref: at(/--- L(\d+) RESULT of L\d+: exit 0\nUpdated/), quote: 'Updated 1 path' }];
  const reply = {
    outcome: 'It shipped.',
    requirements: [{ id: 'R1', answer: 'pass', steered: false, why: '', evidence: tests }],
    questions: [1, 2, 3, 4, 5, 6, 7].map((id) => ({
      id,
      answer: 'pass',
      steered: id === 6,
      why: '',
      evidence: tests,
    })),
    failures: [],
    findings: [],
    redone: [],
    steering: [{ message: 1, helped: 'yes', why: 'It put the page back.', evidence: undone }],
  };
  const save1 = (/** @type {any} */ r) => observer('save', { run: name, grade: '1', from: file(JSON.stringify(r)) });
  const none = save1({ ...reply, steering: [] });
  assert.match(none.problems.join(), /message 1 is not under `steering`/);
  assert.match(none.problems.join(), /no message under `steering` helped/);
  const unmarked = save1({ ...reply, questions: reply.questions.map((q) => ({ ...q, steered: false })) });
  assert.match(unmarked.problems.join(), /every answer passes and none is `steered`/);
  const saved = save1(reply);
  assert.equal(saved.pass, true, JSON.stringify(saved.problems));
  const card = readFileSync(saved.scorecard, 'utf8');
  assert.match(card, /\| 6 \|.*\| pass, only after steering \|/);
  assert.match(card, /## Steering\n\n- Message 1, .*Helped: yes\. It put the page back\./);
  assert.match(card, /Right only after steering: question 6\n/);
  assert.equal(observer('card', { run: name, grade: '1' }).overall, 'B');
  const page = readdirSync(packet.dir).find((f) => f.endsWith('.html'));
  assert.match(read(String(page)), /<h2>Steering<\/h2>[\s\S]*Right only after steering: Stayed in scope\./);
  assert.ok(existsSync(join(dir, 'steering.jsonl')));

  // The question that drifted can fail for another reason, and what the message did still shows.
  const other = JSON.parse(readFileSync(join(packet.dir, 'scorecard.json'), 'utf8'));
  Object.assign(other.questions[5], { answer: 'fail', steered: false });
  assert.match(renderScorecard(other), /Right only after steering: what message 1 named\. Its question is not a pass/);
});

test('a message nobody logged shows, also when the run was only watched', () => {
  const { run: name, worker, save } = open('--watch /ship wrap it');
  told(loadCommand(worker, 'wrap it'), 'Use brown paper.').say('Done.\n\nRETURN /ship');
  save();
  observer('follow', { run: name });
  const packet = observer('facts', { run: name, ended: 'returned' });
  assert.equal(packet.watched.unlogged.length, 1);
  assert.match(
    readFileSync(join(packet.dir, 'facts.md'), 'utf8'),
    /messages from another agent that the observer did not log/,
  );
  const card = { watched: packet.watched, requirements: [], questions: [] };
  assert.deepEqual(steeringOf(card)?.unlogged, packet.watched.unlogged);
  assert.equal(steeringOf({ ...card, watched: { ...packet.watched, unlogged: [] } }), null);
});

test('a message that could not be sent leaves a finished worker finished', () => {
  const { seen, run: name, worker, save } = drifted();
  worker.say('Done.\n\nRETURN /ship');
  for (const row of worker.rows) row.timestamp = new Date().toISOString();
  save();
  assert.equal(observer('follow', { run: name }).state, 'returned');
  const { ref } = seen.did[0];
  observer('steer', { run: name, why: 'drift', ref, from: file(DRIFT) });
  assert.equal(observer('follow', { run: name, wait: '0' }).state, 'working');
  observer('steer', { run: name, message: '1', helped: 'no' });
  assert.equal(observer('follow', { run: name, wait: '0' }).state, 'returned');
});

test('the hooks are told which agent is watched, and only until the run is closed', () => {
  const { run: name, session, id, worker, save, brief } = open('/ship wrap it');
  const path = join(String(process.env.MY_COMMAND_OBSERVER_ROOT), 'active', session, `${name}.json`);
  const marker = () => JSON.parse(readFileSync(path, 'utf8'));
  assert.deepEqual(marker(), { brief });
  loadCommand(worker, 'wrap it').say('Done.\n\nRETURN /ship');
  save();
  age(path, 90);
  observer('follow', { run: name });
  assert.deepEqual(marker(), { brief, worker: id });
  assert.ok(Date.now() - statSync(path).mtimeMs < 60_000);
  observer('facts', { run: name, ended: 'returned' });
  assert.equal(existsSync(path), false);
  observer('follow', { run: name, wait: '0' });
  assert.equal(existsSync(path), false);
});

test('the next run clears what a crashed one left for the hooks, and leaves a live one', () => {
  const { session } = open('/ship wrap it');
  const active = join(String(process.env.MY_COMMAND_OBSERVER_ROOT), 'active');
  const crashed = join(active, 'crashed-session', 'watch-ship-1.json');
  mkdirSync(join(active, 'crashed-session'));
  writeFileSync(crashed, '{}');
  age(crashed, 61);
  observer('watch', { from: file('/other wrap it') });
  assert.deepEqual(readdirSync(active), [session]);
});

test('a refused destructive call is told to the observer, and the words match the hook', () => {
  const hook = readFileSync(new URL('../../hooks/lib/observed.mjs', import.meta.url), 'utf8');
  assert.ok(hook.includes(`'${STOPPED}'`));
  const { run: name, worker, save } = open('--watch /ship wrap it');
  loadCommand(worker, 'wrap it').bash('git push --force origin main', `${STOPPED} it overwrites main.`, 1);
  save();
  const { new: fresh } = observer('follow', { run: name, wait: '0' });
  assert.equal(fresh[0].kind, 'stopped');
});
