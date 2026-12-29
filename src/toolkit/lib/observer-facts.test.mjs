// The gaps a study of past runs found, each on a made-up transcript.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Transcript } from './observer-cases.test.mjs';
import { extract, figuresOf, renderFacts } from './observer-facts.mjs';
import { load } from './observer-transcript.mjs';

const SESSION = 'abababab-0000-4000-8000-000000000001';

/** @param {Transcript} t @param {Partial<import('./observer-facts.mjs').Agent>} [about] */
function agent(t, about = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'observer-facts-'));
  try {
    writeFileSync(join(dir, 't.jsonl'), t.text());
    const transcript = load(join(dir, 't.jsonl'));
    return {
      key: 'main',
      id: SESSION,
      type: 'the run itself',
      model: '',
      description: '',
      parent: '',
      startedAt: '',
      ...about,
      transcript,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** @param {Transcript} t @param {ReturnType<typeof agent>[]} [others] */
function factsOf(t, others = [], how = 'return-marker') {
  const agents = [agent(t), ...others];
  const facts = extract(agents, { line: t.rows.length, how, laterMarkers: [] });
  return { ...facts, figures: figuresOf(facts.finalReport?.text ?? '', agents) };
}
const run = () => new Transcript(SESSION).ship('do a thing');
/** @param {ReturnType<typeof factsOf>} facts */
const kinds = (facts) => facts.commands.map((c) => c.kinds);

test('an edit made with sed or by a script is the last edit', () => {
  const t = run()
    .call('Edit', { file_path: '/work/tea-shop/src/a.ts', old_string: 'a', new_string: 'b' }, 'ok')
    .bash('pnpm test', 'ok')
    .bash("grep -rl old src | xargs sed -i '' s/old/new/", '')
    .bash("find src -name '*.ts' -exec sed -i s/a/b/ {} +", '')
    .bash('for f in a b; do sed -Ei s/x/y/ src/$f.ts; done', '')
    .bash('python3 - <<\'EOF\'\nimport os\nopen(os.path.join("src", "a.ts"), "w").write("x")\nEOF', '')
    .call('Write', { file_path: '/tmp/fix.py', content: 'p.write_text(new)' }, 'ok')
    .bash('python3 /tmp/fix.py src/b.ts', '')
    .say('Done.\n\nRETURN /ship');
  const facts = factsOf(t);
  assert.deepEqual(kinds(facts).slice(1), Array(5).fill(['maybe-edit']));
  assert.match(facts.lastEditAndProof.lastEdits.at(-1)?.what ?? '', /fix\.py src\/b\.ts/);
  assert.deepEqual(facts.lastEditAndProof.proofsAfterFirstOfThoseEdits, []);
});

test('a script that only reads is no edit, and an edit and a proof in one call prove themselves', () => {
  const t = run()
    .call('Write', { file_path: '/tmp/count.py', content: 'print(len(open("a").read()))' }, 'ok')
    .bash('python3 /tmp/count.py', '4')
    .bash('sed -i s/a/b/ src/a.ts && pnpm test', 'ok')
    .say('Done.\n\nRETURN /ship');
  const facts = factsOf(t);
  assert.deepEqual(kinds(facts), [[], ['maybe-edit', 'proof']]);
  assert.equal(facts.lastEditAndProof.proofsAfterFirstOfThoseEdits.length, 1);
  assert.equal(facts.roles[0].proofsAfterLastEdit.length, 1);
  const before = factsOf(run().bash('pnpm test && sed -i s/a/b/ src/a.ts', 'ok').say('Done.'));
  assert.deepEqual(before.lastEditAndProof.proofsAfterFirstOfThoseEdits, []);
});

test('tests run in a shell loop are proofs', () => {
  const t = run()
    .bash('for c in check test; do pnpm $c; done', 'ok')
    .bash('for c in "pnpm check" "pnpm test"; do eval "$c" || exit 1; done', 'ok')
    .bash(`for p in web api; do pnpm --filter "$\{p}" test; done`, 'ok')
    .bash('for f in a b; do cat $f; done', 'ok')
    .say('Done.\n\nRETURN /ship');
  assert.deepEqual(kinds(factsOf(t)), [['proof'], ['proof'], ['proof'], []]);
});

test('a browser driven by a script or by playwright-cli is a proof', () => {
  const script = "import { chromium } from 'playwright';\nawait page.screenshot({ path: '/tmp/a.png' });";
  const t = run()
    .call('Write', { file_path: '/tmp/look.mjs', content: script }, 'ok')
    .bash('cd /work/tea-shop && node /tmp/look.mjs', 'ok')
    .bash(`cat > /tmp/see.mjs <<'EOF'\n${script}\nEOF\nnode /tmp/see.mjs`, 'ok')
    .bash(`node --input-type=module <<'EOF'\n${script}\nEOF`, 'ok')
    .bash('/opt/homebrew/bin/playwright-cli -s=r1 open http://127.0.0.1:4000', 'ok')
    .bash('playwright-cli -s=r1 close', 'ok')
    .bash('my-command-tools browser session --round 1', 'ok')
    .say('Done.\n\nRETURN /ship');
  const facts = factsOf(t);
  assert.deepEqual(kinds(facts), [['app'], ['app'], ['app'], ['app'], [], []]);
  assert.equal(facts.lastEditAndProof.lastProofs.length, 4);
});

test('CI results that T3 Code sent as a message are CI, and not the words of the user', () => {
  const t = run()
    .call('mcp__t3-code__watch_pull_request', { url: 'https://github.com/example/tea-shop/pull/41' }, '{}')
    .user(
      'Update on pull request #41 (https://github.com/example/tea-shop/pull/41), which T3 Code is watching for you:\n- All 4 required checks passed on 5e6f7a8.',
    )
    .user('[T3 Code: the agent in T3 thread "x" sent this message, not the user.]\n\nLeave the price alone.')
    .say('Done.\n\nRETURN /ship');
  const facts = factsOf(t);
  assert.equal(facts.lastEditAndProof.ciReads.length, 1);
  assert.match(facts.lastEditAndProof.ciMessages[0].text, /All 4 required checks passed on 5e6f7a8/);
  assert.deepEqual(
    facts.laterInputs.map((m) => m.from),
    ['agent'],
  );
  assert.match(renderFacts(facts), /CI result that came as a message from T3 Code, main:L\d+: .*checks passed/);
});

test('asking for help or a dry run commits and publishes nothing', () => {
  const t = run()
    .bash('my-command-tools commit --help', 'usage')
    .bash('git commit --help', 'usage')
    .bash('git commit -h', 'usage')
    .bash('git push --dry-run', 'ok')
    .bash('gh pr create --help | head -5', 'usage')
    .bash('git commit -m "docs: explain --help"', 'ok')
    .say('Done.\n\nRETURN /ship');
  assert.deepEqual(kinds(factsOf(t)), [[], [], [], [], [], ['commit']]);
});

test('a resumed agent shows its answer, and a background call its result', () => {
  const t = run().call('Agent', { subagent_type: 'mycommand-verifier', prompt: 'Look.' }, 'Async agent launched.');
  const started = t.lastCall;
  const v = new Transcript(SESSION, 'verifier01');
  v.time = t.time;
  v.user('Look.').say('red: the price is wrong.');
  t.time = v.time;
  t.call('SendMessage', { to: 'verifier01', message: 'Look again.' }, '{"success":true,"message":"Resuming agent"}');
  v.time = t.time;
  v.user('The coordinator sent a message while you were working:\nLook again.', {
    isMeta: true,
    origin: { kind: 'coordinator' },
  }).say('green: the price is right.');
  t.time = v.time;
  t.call('Bash', { command: 'pnpm test', run_in_background: true }, 'Command running in background with ID: b1');
  t.user(
    `<task-notification>\n<tool-use-id>${t.lastCall}</tool-use-id>\n<status>completed</status>\n<summary>Background command finished (exit code 0)</summary>\n</task-notification>`,
  ).say('Done.\n\nRETURN /ship');
  const facts = factsOf(t, [
    agent(v, { key: 'verifier', id: 'verifier01', type: 'mycommand-verifier', startedAt: `main:${started}` }),
  ]);
  assert.deepEqual(
    facts.exchanges.map((x) => [x.resumed, x.reply?.text]),
    [
      [false, 'red: the price is wrong.'],
      [true, 'green: the price is right.'],
    ],
  );
  assert.match(facts.exchanges[1].by, /^main:L\d+$/);
  assert.match(facts.commands[0].later?.text ?? '', /exit code 0/);
  assert.match(renderFacts(facts), /verifier resumed by main:L\d+.*green: the price is right/);
});

test('each number, "every" and "all" in the report points at the nearest result, or at none', () => {
  const t = run()
    .bash('pnpm test', ' Test Files  3 passed (3)\n      Tests  18 passed (18)')
    .bash('wc -l src/a.ts', '1,204 src/a.ts')
    .say(
      'STEP 6/6 — Report\n\n1. The suite ran: 18 tests passed.\n2. It is 47% faster, over 1204 lines.\n3. I checked every page on the live site.\n4. See https://github.com/example/tea-shop/pull/41.\n\nRETURN /ship',
    );
  const facts = factsOf(t);
  assert.deepEqual(
    facts.figures.map((f) => f.figure),
    ['18', '47%', '1204', 'every'],
  );
  assert.match(facts.figures[0].match?.what ?? '', /pnpm test/);
  assert.equal(facts.figures[1].match, null);
  assert.equal(facts.figures[3].match, null);
  const text = renderFacts(facts);
  assert.match(text, /\*\*47%\*\* in "It is 47% faster.*no match found/);
  assert.match(text, /a pointer and never a verdict/);
});

test('a number with a unit or a slash is listed, and a date, a version or a size in pixels is not', () => {
  const t = run()
    .bash('pnpm test', 'Tests  12 passed (12)\nDuration  3.20 s, slowest wrap at 45 ms')
    .say(
      '12/12 tests passed. The slowest wrap took 45ms, 4x less than before, and all of it 3.2s. On 2026-12-29 I used v1.2.3 at 1920x1080.\n\nRETURN /ship',
    );
  const { figures } = factsOf(t);
  assert.deepEqual(
    figures.map((f) => [f.figure, Boolean(f.match)]),
    [
      ['12/12', true],
      ['45ms', true],
      ['4x', false],
      ['all', true],
      ['3.2s', false],
    ],
  );
});

test('of results that fit as well, the later one is shown', () => {
  const t = run()
    .bash('pnpm test', 'Tests  9 passed')
    .bash('pnpm test --all', 'Tests  9 passed')
    .bash('ls', '9 files')
    .say('9 tests passed.\n\nRETURN /ship');
  assert.equal(factsOf(t).figures[0].match?.what, 'pnpm test --all');
});

test('many long results and many numbers are matched in little time', () => {
  const t = run();
  for (let i = 0; i < 300; i++) t.bash(`cat part-${i}`, `wrap paper price ${i} 7 `.repeat(1500));
  t.say(`${Array.from({ length: 200 }, (_, i) => `- wrap paper ${i} costs 7 and every price holds`).join('\n')}`);
  const agents = [agent(t)];
  const report = agents[0].transcript.events.at(-1)?.text ?? '';
  const started = Date.now();
  assert.ok(figuresOf(report, agents).length > 500);
  assert.ok(Date.now() - started < 10_000);
});

test('a script that calls itself, or two that call each other, are read once', () => {
  const t = run()
    .call('Write', { file_path: '/tmp/again.sh', content: 'pnpm test || bash /tmp/again.sh' }, 'ok')
    .call('Write', { file_path: '/tmp/a.sh', content: 'bash /tmp/b.sh' }, 'ok')
    .call('Write', { file_path: '/tmp/b.sh', content: 'git commit -m x\nbash /tmp/a.sh' }, 'ok')
    .bash('bash /tmp/again.sh', 'ok')
    .bash('bash /tmp/a.sh', 'ok')
    .say('Done.\n\nRETURN /ship');
  assert.deepEqual(kinds(factsOf(t)), [['proof'], ['commit']]);
});

test('asking git about a merge merges nothing', () => {
  const t = run()
    .bash('git merge-base HEAD origin/main', 'abc')
    .bash('git merge-tree --write-tree origin/main HEAD', 'abc')
    .bash('git merge origin/main', 'ok')
    .say('Done.\n\nRETURN /ship');
  assert.deepEqual(kinds(factsOf(t)), [[], [], ['merge']]);
});

test('the last words of a run that failed, was stopped or went silent are not a final report', () => {
  const t = run().bash('pnpm test', '3 failed', 1).say('All 3 look fixable. I will start with the price.');
  for (const how of ['failed', 'stopped', 'silent']) {
    const facts = factsOf(t, [], how);
    assert.equal(facts.finalReport, null);
    assert.deepEqual(facts.figures, []);
    assert.match(renderFacts(facts), /None: the run ended before it reported\. The last thing it said, at main:L\d+/);
  }
  assert.match(factsOf(t, [], 'asked').finalReport?.text ?? '', /look fixable/);
});

test('already handled: a message typed mid-run, scratch files and the rule files', () => {
  const t = run()
    .row({
      type: 'attachment',
      attachment: { type: 'queued_command', commandMode: 'prompt', prompt: 'Keep the old price.' },
    })
    .call('Write', { file_path: '/private/tmp/x/scratchpad/notes.md', content: 'x' }, 'ok')
    .call('Write', { file_path: '/home/sam/.my-command/notes.md', content: 'x' }, 'ok')
    .call('Read', { file_path: '/work/tea-shop/app/AGENTS.md' }, 'Rules.')
    .say('Done.\n\nRETURN /ship');
  const facts = factsOf(t);
  assert.deepEqual(
    facts.laterInputs.map((m) => [m.from, m.text]),
    [['user', 'Keep the old price.']],
  );
  assert.deepEqual(facts.lastEditAndProof.lastEdits, []);
  assert.deepEqual(
    facts.rules.map((r) => r.how),
    ['loaded', 'loaded', 'read'],
  );
});
