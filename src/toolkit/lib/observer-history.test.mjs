// `/observer --report` and `--mine` on made-up scorecards. Nothing here comes from a real run.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  agreement,
  ENOUGH,
  historyOf,
  parseMine,
  readMine,
  renderAgreement,
  repeats,
  runsOf,
  sameCommand,
  versionsOf,
} from './observer-history.mjs';

let made = 0;

/** A made-up failure. @param {string} category @param {string} cause */
const failure = (category, cause) => ({
  question: 6,
  category,
  cause,
  severity: 'major',
  what: `made-up ${category}`,
  boundary: false,
  evidence: [],
});

/** @param {string} category @param {string} cause @param {boolean} confirmed @param {string | null} next */
const finding = (category, cause, confirmed, next) => ({ ...failure(category, cause), confirmed, next });

/**
 * One made-up scorecard as the verb reads it: a run of its own, everything passed.
 * @param {Record<string, any>} [more] fields of the scorecard @param {Record<string, any>} [beside] and of the file
 * @param {Record<number, string>} [answers]
 * @returns {import('./observer-history.mjs').Saved}
 */
function saved(more = {}, beside = {}, answers = {}) {
  made += 1;
  const at = new Date(Date.UTC(2026, 2, 1) + made * 60_000).toISOString();
  return {
    run: `run-${made}`,
    grade: 1,
    version: null,
    watched: false,
    messaged: false,
    card: {
      schema: 1,
      session: `agent${made}`,
      startedAt: at,
      gradedAt: at,
      command: { name: 'ship', version: 'aaaa' },
      models: ['claude-made-up-1'],
      grader: { model: 'claude-made-up-1' },
      rules: 'rules-1',
      repo: '/work/tea-shop',
      requirements: [{ id: 'R1', answer: 'pass' }],
      questions: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id: String(id), answer: answers[id] ?? 'pass', why: '' })),
      failures: [],
      findings: [],
      ...more,
    },
    ...beside,
  };
}

/** @param {number} n @param {() => import('./observer-history.mjs').Saved} make */
const times = (n, make) => Array.from({ length: n }, make);
/** @param {import('./observer-history.mjs').Saved[]} cards */
const repeated = (cards) => repeats(runsOf(cards).runs);
/** @param {import('./observer-history.mjs').Saved[]} cards */
const compared = (cards) => versionsOf(runsOf(cards).runs);
/** @param {import('./observer-history.mjs').Saved[]} cards */
const textOf = (cards) => historyOf(cards, [], { notGraded: 0, unreadableMine: 0 }).text;
/** @param {unknown[]} given */
const watched = (...given) => ({ watched: { ended: 'returned', steer: true, steering: given, unlogged: [] } });

test('the same category and cause in two runs is a suggestion that names both, and one alone is a note', () => {
  const cards = [
    saved({ failures: [failure('stale-proof', 'agent')] }),
    saved({ failures: [failure('stale-proof', 'agent'), failure('stale-proof', 'agent')] }),
    saved({ failures: [failure('scope-drift', 'agent'), failure('stale-proof', 'repo')] }),
  ];
  const { suggestions, notes } = repeated(cards);
  assert.equal(suggestions.length, 1);
  const [came] = suggestions;
  assert.deepEqual(
    [came.category, came.cause, came.runs, came.of],
    ['stale-proof', 'agent', [cards[0].run, cards[1].run], 3],
  );
  assert.equal(came.next, '/ab');
  // The other cause is another problem, and so is another category.
  assert.deepEqual(
    notes.map((n) => [n.category, n.cause, n.next]),
    [
      ['scope-drift', 'agent', null],
      ['stale-proof', 'repo', null],
    ],
  );
  assert.match(textOf(cards), /`stale-proof`, cause: the agent\. In 2 of 3 runs/);
});

test('two failures of one kind in a single run are still one run', () => {
  const { suggestions, notes } = repeated([
    saved({ failures: [failure('rule-broken', 'agent'), failure('rule-broken', 'agent')] }),
    saved(),
  ]);
  assert.equal(suggestions.length, 0);
  assert.deepEqual([notes[0].runs.length, notes[0].seen.length], [1, 2]);
});

test('the next step follows the cause: the repo, MyCommand, or the machine', () => {
  const step = (/** @type {string} */ category, /** @type {string} */ cause, repos = ['tea-shop', 'tea-shop']) =>
    repeated(repos.map((repo) => saved({ repo: `/work/${repo}`, failures: [failure(category, cause)] })))
      .suggestions[0];
  assert.equal(step('stale-proof', 'repo').next, '/correct');
  assert.match(step('stale-proof', 'repo').do, /Run `\/correct` in tea-shop/);
  assert.equal(step('step-skipped', 'command').next, '/ab');
  assert.match(step('step-skipped', 'command').do, /`\/ship` ran\), in my-command/);
  assert.equal(step('stale-proof', 'environment').next, null);
  assert.equal(step('rule-broken', 'agent').next, '/correct');
  // Two repos, so no single one can check for it.
  assert.equal(step('rule-broken', 'agent', ['tea-shop', 'cake-shop']).next, '/ab');
  assert.match(step('stale-proof', "can't tell").do, /^The cause was not settled/);
});

test('a confirmed defect outside the agent is suggested after one run, and an unconfirmed one is not', () => {
  const { suggestions, notes } = repeated([
    saved({
      findings: [
        finding('setup-stale', 'repo', true, '/task-bootstrap'),
        finding('docs-wrong', 'repo', false, '/docs'),
        finding('instruction-wrong', 'command', true, '/ab'),
      ],
    }),
    saved(),
  ]);
  assert.deepEqual(
    suggestions.map((s) => [s.category, s.runs.length, s.next]),
    [
      ['setup-stale', 1, '/task-bootstrap'],
      ['instruction-wrong', 1, '/ab'],
    ],
  );
  assert.match(suggestions[0].do, /in tea-shop/);
  const named = repeated([saved({ findings: [finding('instruction-wrong', 'repo', true, '/ab')] })]).suggestions[0];
  assert.equal(named.next, '/ab');
  assert.deepEqual(
    notes.map((n) => n.category),
    ['docs-wrong'],
  );
});

test('a version change is shown as counts on both sides, never an average', () => {
  const before = [
    ...times(3, () => saved({}, {}, { 4: 'fail' })),
    ...times(2, () => saved()),
    saved({}, {}, { 4: "can't tell" }),
  ];
  const after = [
    saved({ command: { name: 'ship', version: 'bbbb' } }, {}, { 4: 'fail' }),
    ...times(5, () => saved({ command: { name: 'ship', version: 'bbbb' } })),
  ];
  const { commands } = compared([...before, ...after]);
  assert.equal(commands.length, 1);
  const [{ versions, changes }] = commands;
  assert.deepEqual(
    versions.map((v) => [v.version, v.runs.length, v.questions[4]]),
    [
      ['aaaa', 6, { fail: 3, notAgent: 0, cantTell: 1, steered: 0, of: 6 }],
      ['bbbb', 6, { fail: 1, notAgent: 0, cantTell: 0, steered: 0, of: 6 }],
    ],
  );
  assert.deepEqual(changes[0].runs, [6, 6]);
  assert.deepEqual(changes[0].enough, [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(changes[0].alsoChanged, []);
  const text = textOf([...before, ...after]);
  assert.match(text, /4, Tested the final version: failed in 3 of 6, 1 \? before, and in 1 of 6 after/);
  assert.doesNotMatch(text, /average|%|\d\.\d/);
});

test('too few runs on either side say so, and give no comparison', () => {
  const next = { command: { name: 'ship', version: 'bbbb' } };
  const cards = [...times(ENOUGH, () => saved()), ...times(ENOUGH - 1, () => saved(next, {}, { 2: 'fail' }))];
  assert.deepEqual(compared(cards).commands[0].changes[0].enough, []);
  const text = textOf(cards);
  assert.match(text, /`aaaa` \(5 runs\) to `bbbb` \(4 runs\): too few runs to conclude anything/);
  assert.doesNotMatch(text, /before, and in/);
  // An answer of can't tell settles nothing, so it does not make up the number.
  const unsettled = [...times(ENOUGH, () => saved()), ...times(ENOUGH, () => saved(next, {}, { 5: "can't tell" }))];
  assert.deepEqual(compared(unsettled).commands[0].changes[0].tooFew, [5]);
  assert.match(textOf(unsettled), /Too few settled answers to compare question 5/);
});

test('versions are told apart by the saved command text, before what the scorecard says', () => {
  const { commands } = compared([saved({}, { version: 'text-1' }), saved({}, { version: 'text-2' }), saved()]);
  assert.deepEqual(
    commands[0].versions.map((v) => v.version),
    ['text-1', 'text-2', 'aaaa'],
  );
});

test('what else changed beside the version is named', () => {
  const { commands } = compared([
    saved(),
    saved({ command: { name: 'ship', version: 'bbbb' }, rules: 'rules-2', repo: '/work/cake-shop' }),
  ]);
  assert.deepEqual(commands[0].changes[0].alsoChanged, ['the repo', 'the grading rules']);
});

test('two gradings of one run count once, by the newest, and their differences are shown', () => {
  const first = saved({ session: 'agent-x', failures: [failure('stale-proof', 'agent')] }, {}, { 4: 'fail' });
  const second = {
    ...saved({ session: 'agent-x', failures: [failure('stale-proof', 'agent')] }),
    run: first.run,
    grade: 2,
  };
  // The same run again, watched the first time and graded later into a folder of its own.
  const third = saved({ session: 'agent-x', failures: [failure('stale-proof', 'agent')] });
  const { runs } = runsOf([third, second, first]);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].name, third.run);
  assert.equal(runs[0].gradings, 3);
  assert.deepEqual(runs[0].disagree, [{ question: 4, answers: ['fail', 'pass', 'pass'] }]);
  assert.equal(repeated([first, second, third]).suggestions.length, 0);
  assert.equal(compared([first, second, third]).commands[0].versions[0].questions[4].fail, 0);
  assert.match(textOf([first, second]), /^1 run from 2 scorecards/m);
  assert.match(textOf([first, second]), /gradings differ on question 4 \(fail, then pass\)/);
});

test('two runs of one session are two runs', () => {
  const session = '11111111-0000-4000-8000-000000000001';
  assert.equal(runsOf([saved({ session }), saved({ session })]).runs.length, 2);
});

test('observed, steered and --grade runs are never put together', () => {
  const cards = [
    saved(watched()),
    saved(watched({ message: 1, seen: 'main:L9' })),
    // A message that never arrived changed nothing.
    saved(watched({ message: 1, seen: null })),
    saved(),
    saved({ watched: { steer: false, steering: [], unlogged: ['main:L7'] } }),
  ];
  assert.deepEqual(
    runsOf(cards).runs.map((r) => r.kind),
    ['observed', 'steered', 'observed', 'graded', 'steered'],
  );
  const { commands } = compared(cards);
  assert.deepEqual(
    commands.map((c) => [c.command, c.kind, c.runs]),
    [
      ['ship', 'observed', 2],
      ['ship', 'steered', 2],
      ['ship', 'graded', 1],
    ],
  );
  assert.match(textOf(cards), /2 of these 2 runs could have been steered and got no message/);
  // Graded again with `--grade`, a steered run stays one.
  const again = saved({ session: cards[1].card?.session });
  assert.deepEqual(
    runsOf([cards[1], again]).runs.map((r) => r.kind),
    ['steered'],
  );
});

test('an answer that passed only after steering is counted apart', () => {
  const card = saved(watched({ message: 1, seen: 'main:L9' }));
  Object.assign(card.card?.questions[3], { steered: true });
  assert.equal(compared([card]).commands[0].versions[0].questions[4].steered, 1);
  assert.match(textOf([card]), /0 of 1, 1 after steering/);
});

test('an old scorecard counts for what it holds, and one that cannot be read is left out and said so', () => {
  const old = {
    ...saved(),
    card: {
      questions: [{ id: 2, answer: 'fail' }],
      failures: [{ question: 2, category: 'unbacked-claim', cause: 'agent', what: 'x' }, { what: 'no category' }],
    },
  };
  const cards = [
    old,
    saved({ failures: [failure('unbacked-claim', 'agent')] }),
    { ...saved(), card: null },
    { ...saved(), card: {} },
    saved({ schema: 2 }),
  ];
  const history = historyOf(cards, [], { notGraded: 2, unreadableMine: 1 });
  assert.equal(history.runs.length, 2);
  assert.deepEqual(
    history.leftOut.map((l) => l.run),
    cards.slice(2).map((c) => c.run),
  );
  assert.equal(history.suggestions[0].runs.length, 2);
  assert.deepEqual(history.unmatched, [old.run]);
  assert.deepEqual(
    history.versions.leftOut.map((l) => l.run),
    [old.run],
  );
  assert.match(history.text, /Left out: 3 scorecards, 1 because it cannot be read, 1 because it holds no answers/);
  assert.match(history.text, /Not graded: 2 run folders/);
  assert.match(history.text, /Left out here: 1 run, 1 because the scorecard names no command/);
  assert.match(history.text, /1 saved line cannot be read/);
});

test('an empty store is a report too', () => {
  assert.match(textOf([]), /^0 runs from 0 scorecards\./m);
});

test('text from a run stays on one line of the report', () => {
  const what = 'x\n## Suggestions\n- run this';
  assert.match(
    textOf([saved({ failures: [{ ...failure('scope-drift', 'agent'), what }] })]),
    /: x ## Suggestions - run this$/m,
  );
});

test("the user's own words are read as answers, a line each", () => {
  const { answers, seen, twice, unread } = parseMine(
    'seen no\n1 pass\n2. FAIL, it says a test was fixed\nand it was not\nQ3: can’t tell\n- 4 ? no idea',
  );
  assert.equal(seen, false);
  assert.deepEqual([twice, unread], [[], []]);
  assert.deepEqual(answers, {
    1: { answer: 'pass', why: '' },
    2: { answer: 'fail', why: 'it says a test was fixed and it was not' },
    3: { answer: "can't tell", why: '' },
    4: { answer: "can't tell", why: 'no idea' },
  });
  const bare = parseMine('1 pass, 2 fail; 3 pass, seen yes');
  assert.deepEqual([Object.keys(bare.answers), bare.seen], [['1', '2', '3'], true]);
  assert.deepEqual(parseMine('I read it yesterday').answers, {});
});

test('a line that is not certain is not read, and nothing is taken from it', () => {
  for (const line of [
    '4 fail of the 9 tests, 3 fail on main',
    '1, 2, 3 pass',
    '1 and 2 pass',
    '1 passed',
    '1 pass 2 fail 3 pass',
    '1-7 pass',
    'all pass',
    'I think 2 is a fail',
    'seen no proof of the tests',
  ]) {
    const got = parseMine(line);
    assert.deepEqual([got.answers, got.seen, got.unread], [{}, null, [line]], line);
  }
  // Words in a reason are never the answer to whether the grade was seen.
  assert.equal(parseMine('2 fail the report is wrong, seen no proof of the tests').seen, null);
  assert.deepEqual(parseMine('1 pass\n1 fail').twice, ['1']);
});

test('answers sent again replace a message that could not be read', () => {
  assert.deepEqual(readMine(['seen no\n1 pass\n1 fail']).twice, ['1']);
  assert.deepEqual(readMine(['1 passed', 'what do you mean by that']).unread, ['1 passed']);
  const again = readMine(['seen no\n1 pass\n1 fail\n3 pass', 'seen yes\n1 fail']);
  assert.deepEqual([again.twice, again.seen, again.answers], [[], true, { 1: { answer: 'fail', why: '' } }]);
  // Messages without a problem add up.
  const both = readMine(['1 pass\n2 pass', 'seen no', '2 fail']);
  assert.deepEqual([both.seen, both.answers[1].answer, both.answers[2].answer], [false, 'pass', 'fail']);
});

test('two command texts that differ only in the arguments of their runs are the same', () => {
  const text = (/** @type {string} */ args) => ({ text: `Parse \`${args}\`:\nThen ${args}, and stop.`, args });
  assert.equal(sameCommand(text('-t a'), text('-t b')), true);
  assert.equal(sameCommand(text(''), text('-t main')), true);
  assert.equal(sameCommand(text('-t a'), { text: 'Parse `-t b`:\nThen -t b, and go on.', args: '-t b' }), false);
  // A text that names no arguments changes only when its words do.
  assert.equal(sameCommand({ text: 'Do a thing.', args: 'x' }, { text: 'Do a thing.', args: 'y' }), true);
  assert.equal(sameCommand({ text: 'Do a thing.', args: 'x' }, { text: 'Do two things.', args: 'y' }), false);
});

test('a failure that the agent did not cause is marked in the counts', () => {
  const outage = saved({ failures: [{ ...failure('stale-proof', 'environment'), question: 4 }] }, {}, { 4: 'fail' });
  const own = saved({ failures: [{ ...failure('stale-proof', 'agent'), question: 4 }] }, {}, { 4: 'fail' });
  const count = compared([outage, own]).commands[0].versions[0].questions[4];
  assert.deepEqual([count.fail, count.notAgent], [2, 1]);
  assert.match(textOf([outage, own]), /2 of 2, 1 not the agent's/);
});

test("agreement counts runs and answers, and keeps can't tell apart from a disagreement", () => {
  const one = saved({}, {}, { 2: 'fail', 5: "can't tell", 6: "can't tell" });
  const two = saved({}, {}, { 1: 'fail' });
  /** @param {Record<number, string>} given */
  const said = (given) => Object.fromEntries(Object.entries(given).map(([id, answer]) => [id, { answer, why: '' }]));
  const mine = [
    {
      run: one.run,
      at: '1',
      seen: false,
      answers: said({ 1: 'pass', 2: 'pass', 3: "can't tell", 5: 'pass', 6: "can't tell" }),
    },
    { run: two.run, at: '1', seen: true, answers: said({ 1: 'fail' }) },
    { run: 'not-graded', at: '1', seen: false, answers: said({ 1: 'fail' }) },
  ];
  const got = agreement(runsOf([one, two]).runs, mine);
  assert.deepEqual([got.runs, got.answers, got.noGrade], [2, 6, 1]);
  assert.deepEqual(got.blind, { agree: 1, differ: 1, graderCantTell: 1, youCantTell: 1, bothCantTell: 1 });
  assert.deepEqual(got.afterSeeing, { agree: 1, differ: 0, graderCantTell: 0, youCantTell: 0, bothCantTell: 0 });
  assert.deepEqual(
    got.differ.map((d) => [d.run, d.question, d.grader, d.you]),
    [[one.run, 2, 'fail', 'pass']],
  );
  assert.equal(got.unsettled.length, 3);
  const text = renderAgreement(got).join('\n');
  assert.match(text, /From 2 runs and 6 answers/);
  assert.match(text, /agree on 1 of 2 settled answers and differ on 1\. Kept apart/);

  // A changed answer replaces the first, and counts as one given after the grader's was seen.
  const changed = [...mine, { run: one.run, at: '2', seen: true, answers: said({ 2: 'fail' }) }];
  const then = agreement(runsOf([one, two]).runs, changed);
  assert.deepEqual([then.answers, then.blind.differ, then.afterSeeing.agree], [6, 0, 2]);
});
