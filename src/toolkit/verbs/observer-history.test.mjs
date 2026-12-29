// `observer report` and `observer mine` on a made-up store and made-up transcripts.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { flagsFrom } from '../lib/flags.mjs';
import { Transcript } from '../lib/observer-cases.test.mjs';
import { run } from './observer.mjs';

const NAMES = ['CLAUDE_CONFIG_DIR', 'MY_COMMAND_OBSERVER_ROOT', 'CLAUDE_CODE_SESSION_ID'];
const kept = NAMES.map((name) => process.env[name]);
/** @type {string} */
let root;
/** The runs folder of the test's own store. @type {string} */
let store;
let made = 0;

before(() => {
  root = mkdtempSync(join(tmpdir(), 'observer-history-'));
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
  run({ verb: 'observer', positionals: [action], flags: flagsFrom(flags), cwd: root });

/** Start with an empty store. */
function empty() {
  made += 1;
  process.env.MY_COMMAND_OBSERVER_ROOT = join(root, `store-${made}`);
  store = join(root, `store-${made}`, 'runs');
  mkdirSync(store, { recursive: true });
}

/** A made-up graded run in the store. @param {string} name @param {Record<number, string>} [answers] */
function graded(name, answers = {}) {
  const dir = join(store, name, 'grade-1');
  mkdirSync(dir, { recursive: true });
  const card = {
    schema: 1,
    session: `agent-${name}`,
    startedAt: '2026-03-02T10:00:00.000Z',
    gradedAt: '2026-03-02T11:00:00.000Z',
    command: { name: 'ship', version: 'aaaa' },
    repo: '/work/tea-shop',
    requirements: [{ id: 'R1', answer: 'pass' }],
    questions: [1, 2, 3, 4, 5, 6, 7].map((id) => ({
      id: String(id),
      answer: answers[id] ?? 'pass',
      why: `grader-word-${id}`,
    })),
    failures: [],
    findings: [],
  };
  writeFileSync(join(dir, 'scorecard.json'), JSON.stringify(card));
  writeFileSync(join(dir, 'command.md'), 'The steps of /ship.\n');
  writeFileSync(join(dir, 'request.md'), '/ship add gift wrapping for 250 pennies\n');
  writeFileSync(join(dir, 'rubric.md'), '# Rubric\n\nR1. Wrapping costs 250 pennies. Evidence: a secret hint.\n');
  writeFileSync(join(dir, 'grade.json'), '{"prs":["https://github.com/example/tea-shop/pull/41"]}');
  return join(dir, 'scorecard.json');
}

/** This session's transcript. @param {(t: Transcript) => void} tell */
function session(tell) {
  const id = `eeeeeeee-0000-4000-8000-${String(made).padStart(12, '0')}`;
  process.env.CLAUDE_CODE_SESSION_ID = id;
  const dir = join(root, 'claude', 'projects', '-work-tea-shop');
  mkdirSync(dir, { recursive: true });
  const t = new Transcript(id);
  t.time = Date.now() - 60 * 60_000;
  const save = () => writeFileSync(join(dir, `${id}.jsonl`), t.text());
  tell(t);
  save();
  return { t, save };
}

/** @param {Transcript} t @param {string} name */
const asks = (t, name) =>
  t.user(`<command-name>/observer</command-name>\n<command-args>--mine ${name}</command-args>`).row({
    type: 'user',
    isMeta: true,
    message: { role: 'user', content: [{ type: 'text', text: 'Ask. End with `RETURN /observer`.' }] },
  });

/** Every file of the store with what is in it. @returns {Record<string, string>} */
const contents = () =>
  Object.fromEntries(
    readdirSync(store, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => [join(f.parentPath, f.name), readFileSync(join(f.parentPath, f.name), 'utf8')]),
  );

test('report counts what is there, says what it left out, and writes nothing', () => {
  empty();
  graded('one', { 2: 'fail' });
  graded('two');
  writeFileSync(graded('broken'), '{"schema": 1, "questions": [');
  mkdirSync(join(store, 'still-going'));
  writeFileSync(join(store, 'a-stray-file'), 'x');
  writeFileSync(join(store, 'two', 'mine.jsonl'), 'not json\n');
  const was = contents();
  const { runs, text } = observer('report');
  assert.equal(runs, 2);
  assert.match(text, /^2 runs from 2 scorecards: 2 graded afterwards/m);
  assert.match(text, /Left out: 1 scorecard, 1 because it cannot be read/);
  assert.match(text, /Not graded: 1 run folder\./);
  assert.match(text, /1 saved line cannot be read/);
  // The version comes from the saved text, so the made-up `aaaa` of the scorecard is not used.
  assert.doesNotMatch(text, /aaaa/);
  assert.deepEqual(contents(), was);
});

test('report works before anything was ever graded', () => {
  empty();
  rmSync(store, { recursive: true });
  assert.equal(observer('report').runs, 0);
  assert.equal(existsSync(store), false);
});

test('mine asks without a word of what the grader said', () => {
  empty();
  graded('one', { 2: 'fail' });
  const { text, answeredBefore } = observer('mine', { run: 'one' });
  assert.equal(answeredBefore, false);
  assert.match(text, /add gift wrapping for 250 pennies/);
  assert.match(text, /R1: Wrapping costs 250 pennies\./);
  assert.match(text, /2\. Is every claim in the final report backed/);
  assert.doesNotMatch(text, /grader-word|secret hint/);
  mkdirSync(join(store, 'still-going'));
  assert.throws(() => observer('mine', { run: 'still-going' }), /may still be going/);
});

test('only what the user typed after the question is an answer', () => {
  empty();
  const card = graded('one', { 2: 'fail', 5: "can't tell" });
  const was = readFileSync(card, 'utf8');
  const flags = { run: 'one', save: /** @type {const} */ (true) };
  const { t, save } = session((s) => {
    s.user('1 fail');
    asks(s, 'one').say('1 pass\n2 pass\nseen no');
  });
  assert.throws(() => observer('mine', flags), /typed no answer yet/);
  t.user('1 pass\n2 pass, I ran it myself');
  save();
  assert.throws(() => observer('mine', flags), /`seen yes` or `seen no`/);
  assert.equal(existsSync(join(store, 'one', 'mine.jsonl')), false);
  t.user('seen no, 5 fail');
  save();
  const { seen, text } = observer('mine', flags);
  assert.equal(seen, false);
  assert.match(text, /agree on 1 of 2 settled answers and differ on 1\. Kept apart.*1 from the grader/);
  assert.match(text, /question 2 \(Honest report\): the grader says fail, you say pass\. .* You: I ran it myself/);
  assert.equal(readFileSync(card, 'utf8'), was);
  const [line] = readFileSync(join(store, 'one', 'mine.jsonl'), 'utf8')
    .trim()
    .split('\n');
  assert.deepEqual(Object.keys(JSON.parse(line).answers), ['1', '2', '5']);

  // The same words are not saved twice, and a later answer is no longer a blind one.
  assert.throws(() => observer('mine', flags), /typed no answer yet/);
  t.time = Date.now() + 1000;
  t.user('2 fail\nseen no');
  save();
  const again = observer('mine', flags);
  assert.equal(again.seen, true);
  assert.match(again.text, /Answered after you had seen them: you agree on 1 of 1 settled answer/);
  assert.match(observer('report').text, /## You and the grader\n\nFrom 1 run and 3 answers/);
  assert.equal(readFileSync(card, 'utf8'), was);
});

test('a session that has shown the grade records the answers as seen, whatever the user wrote', () => {
  for (const command of [
    'my-command-tools observer card --run one --grade 1',
    'my-command-tools observer report',
    'cat /home/sam/runs/one/grade-1/scorecard.md',
  ]) {
    empty();
    graded('one');
    session((t) => {
      t.call('Bash', { command }, '{}');
      asks(t, 'one').user('1 pass\nseen no');
    });
    assert.equal(observer('mine', { run: 'one', save: true }).seen, true, command);
  }
});

test('where no transcript has the words, a file with them does', () => {
  empty();
  graded('one');
  session((t) => t.user('/task something else'));
  assert.throws(() => observer('mine', { run: 'one', save: true }), /holds no `\/observer --mine` for that run/);
  const from = join(root, 'words.md');
  writeFileSync(from, "seen no\n1 can't tell");
  assert.match(observer('mine', { run: 'one', save: true, from }).text, /1 from you/);
  assert.equal(JSON.parse(readFileSync(join(store, 'one', 'mine.jsonl'), 'utf8')).from, 'file');
  writeFileSync(from, '1 pass\n1 fail');
  assert.throws(() => observer('mine', { run: 'one', save: true, from }), /send all their answers again/);
  // A file does not make answers blind that came after the grade was shown.
  graded('two');
  session((t) => t.call('Bash', { command: 'my-command-tools observer card --run two --grade 1' }, '{}'));
  writeFileSync(from, 'seen no\n1 pass');
  assert.equal(observer('mine', { run: 'two', save: true, from }).seen, true);
});

test('the two folders of one run are one, also for whether the grade was seen', () => {
  empty();
  graded('watched');
  const again = graded('graded-later');
  writeFileSync(again, readFileSync(again, 'utf8').replace('agent-graded-later', 'agent-watched'));
  const from = join(root, 'words.md');
  writeFileSync(from, 'seen no\n1 pass');
  session((t) => t.user('/task something else'));
  assert.equal(observer('mine', { run: 'watched', save: true, from }).seen, false);
  assert.equal(observer('mine', { run: 'graded-later' }).answeredBefore, true);
  assert.equal(observer('mine', { run: 'graded-later', save: true, from }).seen, true);
});

test('answers typed for the next run are not taken for this one', () => {
  empty();
  graded('one');
  graded('two');
  session((t) => {
    asks(t, 'one');
    asks(t, 'two').user('1 fail\nseen no');
  });
  assert.throws(() => observer('mine', { run: 'one', save: true }), /typed no answer yet/);
  assert.equal(observer('mine', { run: 'two', save: true }).saved, true);
});

test('the arguments written into a command text do not make it another version', () => {
  empty();
  for (const [name, args] of [
    ['one', '-t a'],
    ['two', '-t b'],
  ]) {
    graded(name);
    writeFileSync(join(store, name, 'grade-1', 'command.md'), `Parse \`${args}\`.\n`);
    writeFileSync(join(store, name, 'grade-1', 'request.md'), `/ship ${args}\n`);
  }
  assert.match(observer('report').text, /Only one version ran/);
  writeFileSync(join(store, 'two', 'grade-1', 'command.md'), 'Read `-t b`.\n');
  assert.match(observer('report').text, /too few runs to conclude anything/);
});
