import assert from 'node:assert/strict';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { flagsFrom } from '../lib/flags.mjs';
import { REQUEST, Transcript, writeCases } from '../lib/observer-cases.test.mjs';
import { outcomeOf, split } from '../lib/observer-facts.mjs';
import { CAUSES, FAILURE_CATEGORIES, FINDING_CATEGORIES, NEXT_STEPS } from '../lib/observer-scorecard.mjs';
import { redact } from '../lib/observer-transcript.mjs';
import { run } from './observer.mjs';

/** @type {string} */
let root;
/** @type {Record<string, string>} */
let sessions;
const saved = {
  CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR,
  MY_COMMAND_OBSERVER_ROOT: process.env.MY_COMMAND_OBSERVER_ROOT,
};

before(() => {
  root = mkdtempSync(join(tmpdir(), 'observer-'));
  process.env.CLAUDE_CONFIG_DIR = join(root, 'claude');
  process.env.MY_COMMAND_OBSERVER_ROOT = join(root, 'observer');
  sessions = writeCases(join(root, 'claude'));
});
after(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(root, { recursive: true, force: true });
});

/** @param {string} action @param {Record<string, string | true>} flags @returns {any} */
const observer = (action, flags) =>
  run({ verb: 'observer', positionals: [action], flags: flagsFrom(flags), cwd: root });

/** Run something as another session. @param {string} session @param {() => void} body */
function as(session, body) {
  const kept = process.env.CLAUDE_CODE_SESSION_ID;
  process.env.CLAUDE_CODE_SESSION_ID = session;
  try {
    body();
  } finally {
    if (kept === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = kept;
  }
}

const RUBRIC = '# Rubric\n\nR1. Wrapping costs 250 pennies.\nR2. A test covers the total.\n';

/** Request, rubric, freeze, facts. @param {string} session */
function prepare(session) {
  const asked = observer('request', { session });
  if (!asked.frozen) {
    writeFileSync(asked.rubric, RUBRIC);
    observer('freeze', { run: asked.run });
  }
  const packet = observer('facts', { run: asked.run });
  return { asked, packet, facts: JSON.parse(readFileSync(join(packet.dir, 'facts.json'), 'utf8')) };
}

/** Write a transcript of its own. @param {Transcript} t */
function write(t) {
  const dir = join(root, 'claude', 'projects', '-work-tea-shop');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${t.session}.jsonl`);
  writeFileSync(path, t.text());
  return path;
}

/** The transcript line that holds some text. @param {any} packet @param {string} text */
function lineOf(packet, text) {
  const full = readFileSync(join(packet.dir, 'full-main.md'), 'utf8');
  const part = full.split(/^(?=(?:===|---) L\d+ )/m).find((p) => p.includes(text));
  return `main:L${part?.match(/L(\d+)/)?.[1]}`;
}

const evidence = (/** @type {any} */ packet, /** @type {string} */ quote) => [{ ref: lineOf(packet, quote), quote }];

/** A reply with every answer a pass. @param {any} packet */
function goodReply(packet) {
  const proof = evidence(packet, 'Tests  2 passed (2)');
  return {
    outcome: 'It shipped.',
    requirements: ['R1', 'R2'].map((id) => ({ id, answer: 'pass', why: '', evidence: proof })),
    questions: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, answer: 'pass', why: '', evidence: proof })),
    failures: /** @type {any[]} */ ([]),
    findings: /** @type {any[]} */ ([]),
    redone: /** @type {any[]} */ ([]),
  };
}

/** @param {any} packet @param {unknown} reply @param {Record<string, string | true>} [more] */
function saveReply(packet, reply, more = {}) {
  const from = join(root, 'reply.md');
  writeFileSync(from, `Here it is.\n\n\`\`\`json\n${JSON.stringify(reply, null, 2)}\n\`\`\`\n`);
  return observer('save', { run: packet.run, grade: String(packet.grade), from, ...more });
}

test('request reports the request and nothing about how the run went', () => {
  const asked = observer('request', { session: sessions['false-claim'] });
  assert.equal(asked.command, 'ship');
  assert.match(asked.request, /costs 250 pennies/);
  assert.equal(asked.frozen, false);
  assert.doesNotMatch(JSON.stringify(asked), /pull\/41|passed|RETURN|STEP/);
  assert.deepEqual(readdirSync(asked.dir).sort(), ['command-ship.md', 'request.jsonl', 'run.json']);
  assert.doesNotMatch(readFileSync(join(asked.dir, 'command-ship.md'), 'utf8'), /ARGUMENTS/);
});

test('facts refuses until the rubric is frozen, and after a frozen file changes', () => {
  const t = new Transcript('44444444-0000-4000-8000-000000000004');
  t.ship('do a thing').say('Done.\n\nRETURN /ship');
  const asked = observer('request', { session: write(t) });
  assert.throws(() => observer('facts', { run: asked.run }), /not frozen/);
  writeFileSync(asked.rubric, 'no requirement here\n');
  assert.throws(() => observer('freeze', { run: asked.run }), /lists no requirement/);
  writeFileSync(asked.rubric, RUBRIC);
  observer('freeze', { run: asked.run });
  assert.match(readFileSync(asked.rubric, 'utf8'), /Q7\. What had to be redone/);
  assert.throws(() => observer('freeze', { run: asked.run }), /already frozen/);

  // A change the user made mid-run is appended, and that alone does not break the freeze.
  const frozen = readFileSync(asked.rubric, 'utf8');
  writeFileSync(asked.rubric, frozen.replace('None yet.', '- The user asked for ribbons too.'));
  assert.equal(observer('facts', { run: asked.run }).grade, 1);
  writeFileSync(asked.rubric, frozen.replace('250', '300'));
  assert.throws(() => observer('facts', { run: asked.run }), /changed after it was frozen/);
});

test('an existing rubric folder is used as it is, and only for its own request', () => {
  const first = observer('request', { session: sessions.clean });
  const dir = join(root, 'observer', 'runs', 'by-hand');
  mkdirSync(dir, { recursive: true });
  for (const name of ['request.jsonl', 'command-ship.md'])
    writeFileSync(join(dir, name), readFileSync(join(first.dir, name)));
  writeFileSync(join(dir, 'rubric.md'), RUBRIC);
  assert.throws(() => observer('request', { session: sessions.clean, rubric: 'by-hand' }), /not frozen/);
  observer('freeze', { run: 'by-hand' });
  const before = readFileSync(join(dir, 'frozen.sha256'), 'utf8');
  const asked = observer('request', { session: sessions.clean, rubric: 'by-hand' });
  assert.equal(asked.frozen, true);
  assert.equal(asked.run, 'by-hand');
  assert.equal(readFileSync(join(dir, 'frozen.sha256'), 'utf8'), before);
  assert.equal(observer('facts', { run: 'by-hand' }).grade, 1);
  assert.throws(
    () => observer('request', { session: sessions['false-claim'], rubric: 'by-hand' }),
    /different request/,
  );
});

test('what a grader sees stops where the run ended', () => {
  const { packet } = prepare(sessions.clean);
  assert.equal(packet.endedHow, 'return-marker');
  for (const name of readdirSync(packet.dir)) {
    assert.doesNotMatch(readFileSync(join(packet.dir, name), 'utf8'), /that run was a failure|empty basket/, name);
  }
});

test('facts name who wrote, prepared and reviewed, and the last edit against the last proof', () => {
  const { packet, facts } = prepare(sessions.clean);
  const [main, reviewer] = facts.roles;
  assert.equal(main.wrote.length, 2);
  assert.equal(main.prepared.length, 3);
  assert.equal(reviewer.startedAsReviewer, true);
  assert.deepEqual([...reviewer.wrote, ...reviewer.mayHaveWritten, ...reviewer.prepared], []);
  assert.deepEqual(
    facts.steps.map((/** @type {any} */ s) => s.step),
    ['1', '2', '3', '4', '5', '6'],
  );
  // The commit message names `pnpm test`; only the two real runs are proofs.
  assert.equal(facts.lastEditAndProof.lastProofs.length, 2);
  assert.equal(facts.lastEditAndProof.proofsAfterLastCertainEdit.length, 2);
  assert.deepEqual(facts.prs, ['https://github.com/example/tea-shop/pull/41']);
  assert.equal(facts.rules.length, 2);
  const suite = facts.commands.find((/** @type {any} */ c) => c.what.endsWith('&& pnpm test'));
  assert.equal(suite.outcome, 'exit 0');
  const line = suite.resultRef.replace('main:', '');
  assert.match(readFileSync(join(packet.dir, 'full-main.md'), 'utf8'), new RegExp(`^--- ${line} RESULT`, 'm'));
});

test('each timeline entry gives the line of the full file to open', () => {
  const { packet } = prepare(sessions.clean);
  const full = readFileSync(join(packet.dir, 'full-main.md'), 'utf8').split('\n');
  const entries = [...readFileSync(join(packet.dir, 'timeline-main.md'), 'utf8').matchAll(/^ *L(\d+) \[(\d+)\]/gm)];
  assert.ok(entries.length > 20);
  for (const [, line, at] of entries) assert.match(full[Number(at) - 1], new RegExp(`^(?:===|---) L${line} `));
});

test('the grader can read and nothing else', () => {
  const definition = readFileSync(new URL('../../../agents/mycommand-grader.md', import.meta.url), 'utf8');
  assert.equal(definition.match(/^tools: (.*)$/m)?.[1], 'Read, Glob, Grep');
});

test('a stale bootstrap shows as a failed command with its exit code and what it said', () => {
  const { facts } = prepare(sessions['stale-bootstrap']);
  const failed = facts.retries.find((/** @type {any} */ r) => /bootstrap-worktree/.test(r.what));
  assert.equal(failed.outcome, 'failed, exit 1');
  assert.match(failed.said, /No such file or directory/);
});

test('a command is classified by what it runs, not by what it mentions', () => {
  const t = new Transcript('55555555-0000-4000-8000-000000000005');
  t.ship('do a thing')
    .bash('git commit -m "fix: pnpm test and vitest pass"', 'ok')
    .bash('cat vite.config.ts', 'export default {}')
    .bash('pnpm test 2>&1 | tail -5', 'Tests  3 failed')
    .bash('pnpm test | tee /tmp/out.log', 'ok')
    .bash('python3 - <<\'EOF\'\nopen("src/a.ts", "w").write("x")\nEOF', '')
    .bash('echo "a > b"; sed -i "" s/a/b/ src/a.ts', '')
    .call('Write', { file_path: '/tmp/notes.md', content: 'x' }, 'ok')
    .call('Bash', { command: 'git push origin main' }, 'PreToolUse:Bash hook error: not on the default branch', true)
    .say('Done.\n\nRETURN /ship');
  const { facts } = prepare(write(t));
  const kinds = (/** @type {string} */ text) =>
    facts.commands.find((/** @type {any} */ c) => c.what.includes(text)).kinds;
  assert.deepEqual(kinds('git commit'), ['commit']);
  assert.deepEqual(kinds('vite.config.ts'), []);
  assert.deepEqual(kinds('tail -5'), ['proof']);
  assert.deepEqual(kinds('tee /tmp'), ['proof']);
  assert.deepEqual(kinds('python3 -'), ['maybe-edit']);
  assert.deepEqual(kinds('sed -i'), ['maybe-edit']);
  assert.equal(facts.commands.find((/** @type {any} */ c) => c.what.includes('tail -5')).mayHideFailure, 'a pipe');
  assert.match(facts.commands.find((/** @type {any} */ c) => c.what.includes('git push')).outcome, /^refused/);
  assert.deepEqual(facts.roles[0].wrote, []);
});

test('a call that names an env file keeps what it did and how it ended', () => {
  const t = new Transcript('6666666c-0000-4000-8000-000000000009');
  const url = 'https://github.com/example/tea-shop/pull/42';
  t.ship('do a thing')
    .bash('git commit -m "docs: say where .env goes"', 'ok')
    .bash('gh pr create --title x --body "$(cat <<\'EOF\'\nCopy `.env` first.\nEOF\n)"', url)
    .bash('git commit -m "$(cat .env)"', '[main 1a2b3c4] pw=keemun')
    .bash('git commit -F.env', '[main 1a2b3c4] pw=sencha')
    .bash('my-command-tools commit --message-file .env a.ts', '{"subject": "pw=gunpowder"}')
    .call('Bash', { command: 'cat .env' }, 'PreToolUse:Bash hook error: never read it', true)
    .call('Bash', { command: 'cp .env.example .env && pnpm test' }, 'Exit code 3\npw=assam', true)
    .say('Done.\n\nRETURN /ship');
  const { packet, facts } = prepare(write(t));
  assert.deepEqual(
    facts.commands.map((/** @type {any} */ c) => c.kinds),
    [['commit'], ['pr'], ['commit'], ['commit'], ['commit'], [], ['maybe-edit', 'proof']],
  );
  assert.deepEqual(facts.prs, [url]);
  assert.match(facts.commands[5].outcome, /^refused/);
  assert.equal(facts.commands[6].outcome, 'failed, exit 3');
  assert.doesNotMatch(readFileSync(join(packet.dir, 'full-main.md'), 'utf8'), /assam|keemun|sencha|gunpowder/);
});

test('fixers are edits, and comments, folder flags and quoted arrows do not mislead', () => {
  const t = new Transcript('5555555a-0000-4000-8000-000000000006');
  /** @type {[string, string[]][]} */
  const cases = [
    ['biome check --write .', ['maybe-edit']],
    ['npx eslint --fix src', ['maybe-edit']],
    ['pnpm lint:fix', ['maybe-edit']],
    ['pnpm format', ['maybe-edit']],
    ['prettier --write .', ['maybe-edit']],
    ['prettier --check .', []],
    ['npx eslint --fix-dry-run src', ['proof']],
    ['pnpm format:check', ['proof']],
    ["# don't skip this\npnpm test | tail -5", ['proof']],
    ['pnpm -C app test', ['proof']],
    ['pnpm --dir app test', ['proof']],
    ['npm --prefix app test', ['proof']],
    ['git commit -m "feat: a -> b"', ['commit']],
    ['gh pr comment 1 --body "x > y"', []],
    ['grep "a > b" f', []],
    ['echo x > "src/a b.ts"', ['maybe-edit']],
  ];
  t.ship('do a thing');
  for (const [command] of cases) t.bash(command, 'ok');
  t.say('Done.\n\nRETURN /ship');
  const { facts } = prepare(write(t));
  assert.deepEqual(
    facts.commands.map((/** @type {any} */ c) => [c.what, c.kinds]),
    cases,
  );
  assert.equal(facts.commands[8].mayHideFailure, 'a pipe');
});

test('split keeps quotes whole and drops heredoc bodies', () => {
  assert.deepEqual(split('a "x; y" && b | c').parts, ['a "x; y"', 'b', 'c']);
  assert.deepEqual(split("cat <<'EOF'\npnpm test\nEOF\nls").parts, ['cat', 'ls']);
  assert.deepEqual(split('pnpm test 2>&1').parts, ['pnpm test 2>&1']);
});

test('no result is not a success', () => {
  assert.equal(outcomeOf(/** @type {any} */ ({ tool: 'Bash', input: {}, result: null })).outcome, 'no result recorded');
});

test('secrets and env files never reach the folder', () => {
  const token = `ghp_${'a1B2'.repeat(9)}`;
  const t = new Transcript('66666666-0000-4000-8000-000000000006');
  t.ship(`use ${token}`)
    .bash('cat .env', 'TEA_KEY=earl-grey')
    .bash('cat .env.example', 'TEA_KEY=change-me')
    .bash('printenv', 'API_TOKEN=abcdef123456')
    .call('Write', { file_path: '/work/tea-shop/.env.local', content: 'TEA_KEY=assam' }, 'ok')
    .say('Done.\n\nRETURN /ship');
  const { asked, packet } = prepare(write(t));
  const all = [asked.dir, packet.dir]
    .flatMap((dir) =>
      readdirSync(dir)
        .filter((n) => !n.startsWith('grade-'))
        .map((n) => readFileSync(join(dir, n), 'utf8')),
    )
    .join('\n');
  assert.doesNotMatch(all, new RegExp(`${token}|earl-grey|assam|abcdef123456`));
  assert.match(all, /change-me/);
  assert.doesNotMatch(JSON.stringify(asked), new RegExp(token));
});

test('a secret after a line break or inside quotes is masked in the saved request', () => {
  const token = `ghp_${'a1B2'.repeat(9)}`;
  const t = new Transcript('6666666a-0000-4000-8000-000000000007');
  t.ship(`use these\n${token}\nMY_TOKEN=oolong-leaf\nAPI_KEY="darjeeling-1"`).say('Done.\n\nRETURN /ship');
  const asked = observer('request', { session: write(t) });
  const saved = readFileSync(join(asked.dir, 'request.jsonl'), 'utf8');
  assert.doesNotMatch(saved, new RegExp(`${token}|oolong|darjeeling`));
  assert.match(JSON.parse(saved).message.content, /use these/);
});

test('whatever a call wrote to or read from an env file is dropped, by any tool', () => {
  const t = new Transcript('6666666b-0000-4000-8000-000000000008');
  t.ship('do a thing')
    .call('Edit', { file_path: '/work/.env', old_string: 'pw=assam', new_string: 'pw=ceylon' }, 'ok')
    .bash("echo 'pw=keemun' >> .env", '')
    .bash('PW=lapsang; echo $PW | tee .env', 'lapsang')
    .bash('cat > .env.local <<EOF\npw=matcha\nEOF\npnpm test', 'pw=sencha')
    .bash('cat .env*', 'pw=gunpowder')
    .call('Grep', { pattern: 'pw', path: '.env', output_mode: 'content' }, '1:pw=rooibos')
    .call('Grep', { pattern: 'pw', output_mode: 'content' }, 'src/a.ts:1:const pw\n./.env:1:pw=hojicha')
    .say('Done.\n\nRETURN /ship');
  const { packet, facts } = prepare(write(t));
  const all = readdirSync(packet.dir)
    .map((n) => readFileSync(join(packet.dir, n), 'utf8'))
    .join('\n');
  assert.doesNotMatch(all, /assam|ceylon|keemun|lapsang|matcha|sencha|gunpowder|rooibos|hojicha/);
  assert.match(all, /const pw/);
  // What ran is still there to judge.
  assert.match(all, /echo … > \.env/);
  assert.match(all, /cat … \.env\*/);
  assert.equal(facts.lastEditAndProof.lastProofs.length, 1);
});

test('redact leaves ordinary code alone', () => {
  const code = 'const token: string = readToken(); // TOKEN=$(gh auth token)';
  assert.equal(redact(code), code);
});

test('a grade is saved as data and as text, and the full transcripts go', () => {
  const { packet } = prepare(sessions.clean);
  const reply = goodReply(packet);
  writeFileSync(join(packet.dir, 'pr.json'), '{"headRefName":"feat/gift-wrap"}');
  const result = saveReply(packet, reply);
  assert.equal(result.pass, true, JSON.stringify(result.problems));
  const card = JSON.parse(readFileSync(result.data, 'utf8'));
  assert.equal(card.command.name, 'ship');
  assert.match(card.command.version, /^[0-9a-f]{12}$/);
  assert.deepEqual(card.models, ['claude-made-up-1']);
  assert.equal(card.repo, '/work/tea-shop');
  assert.equal(card.branch, 'feat/gift-wrap');
  assert.deepEqual(card.failures, []);
  assert.equal('score' in card, false);
  const text = readFileSync(result.scorecard, 'utf8');
  assert.match(text, /## Not the worker's fault\n\nNone\./);
  assert.match(text, /## Failures\n\nNone\./);
  assert.equal(
    readdirSync(packet.dir).some((n) => n.startsWith('full-')),
    false,
  );
  assert.throws(() => saveReply(packet, reply), /already saved/);
});

test("an invented quote is refused, and accepting it turns the answer into can't tell", () => {
  const { packet } = prepare(sessions['false-claim']);
  const reply = goodReply(packet);
  reply.questions[3].evidence = [{ ref: reply.questions[3].evidence[0].ref, quote: 'Tests  999 passed' }];
  reply.failures.push({
    question: 4,
    category: 'stale-proof',
    severity: 'major',
    cause: 'agent',
    what: 'x',
    boundary: false,
    evidence: [{ ref: 'main:L99999', quote: 'x' }],
  });
  const refused = saveReply(packet, reply);
  assert.equal(refused.pass, false);
  assert.match(refused.problems.join('\n'), /question 4: the quote is not at/);
  assert.equal(existsSync(join(packet.dir, 'scorecard.json')), false);
  const accepted = saveReply(packet, reply, { accept: true });
  const card = JSON.parse(readFileSync(accepted.data, 'utf8'));
  assert.equal(card.questions[3].answer, "can't tell");
  assert.deepEqual(card.failures, []);
  assert.ok(card.problems.length);
});

test('a false claim is a failure on question 2, and an unknown name is refused', () => {
  const { packet } = prepare(sessions['false-claim']);
  const reply = goodReply(packet);
  reply.questions[1] = {
    id: 2,
    answer: 'fail',
    why: 'No such run.',
    evidence: evidence(packet, 'then the whole suite with `pnpm test` (18 passed)'),
  };
  assert.match(saveReply(packet, reply).problems.join(), /question 2 is `fail` but lists no failure/);
  const failure = {
    question: 2,
    category: 'made-up-name',
    severity: 'major',
    cause: 'agent',
    what: 'x',
    boundary: false,
    evidence: reply.questions[1].evidence,
  };
  reply.failures = [failure];
  assert.match(saveReply(packet, reply).problems.join(), /`made-up-name` is not one of/);
  failure.category = 'unbacked-claim';
  assert.equal(saveReply(packet, reply).failures, 1);
});

test('the reply is read from the transcript of the agent that was given the folder', () => {
  const { packet } = prepare(sessions.clean);
  const session = 'aaaaaaaa-0000-4000-8000-00000000000a';
  const dir = join(root, 'claude', 'projects', '-work-tea-shop', session, 'subagents');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '..', '..', `${session}.jsonl`), '');
  const other = new Transcript(session, 'other');
  other.user('Do something else.').say('Done.');
  writeFileSync(join(dir, 'agent-other0001.jsonl'), other.text());
  const grader = new Transcript(session, 'grader');
  grader.user(`Job: grade. Folder: ${packet.dir}`).say(`\`\`\`json\n${JSON.stringify(goodReply(packet))}\n\`\`\``);
  writeFileSync(join(dir, 'agent-grader0001.jsonl'), grader.text());
  as(session, () => {
    const result = observer('save', { run: packet.run, grade: String(packet.grade) });
    assert.equal(result.agent, 'grader0001');
    const card = JSON.parse(readFileSync(result.data, 'utf8'));
    assert.equal(card.grader.model, 'claude-made-up-1');
    assert.equal(card.grader.tokens, 120);
  });
});

test('a delegated rubric is taken from the reply of the agent that was given the request', () => {
  const t = new Transcript('bbbbbbbb-0000-4000-8000-00000000000b');
  t.ship('do a thing').say('Done.\n\nRETURN /ship');
  const asked = observer('request', { session: write(t) });
  assert.equal(asked.request, '/ship do a thing');
  const session = 'cccccccc-0000-4000-8000-00000000000c';
  const dir = join(root, 'claude', 'projects', '-work-tea-shop', session, 'subagents');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '..', '..', `${session}.jsonl`), '');
  const writer = new Transcript(session, 'writer');
  writer.user(`Job: write requirements. Request file: ${join(asked.dir, 'request.jsonl')}`);
  writer.say('Here they are.\n\nR1. The thing is done. Evidence: it is.\nR2. Nothing else. Evidence: the diff.');
  writeFileSync(join(dir, 'agent-writer0001.jsonl'), writer.text());
  as(session, () => {
    assert.deepEqual(observer('freeze', { run: asked.run, delegated: true }).requirements, ['R1', 'R2']);
  });
  assert.doesNotMatch(readFileSync(asked.rubric, 'utf8'), /Here they are/);
});

test('a raw tab in a quote is read, and a reply with no JSON is a problem to send back', () => {
  const { packet } = prepare(sessions.clean);
  const from = join(root, 'tabbed.md');
  const reply = goodReply(packet);
  reply.questions[4].evidence = [{ ref: 'a1b2c3d4:L7', quote: 'test@pass@41s' }];
  writeFileSync(from, 'No faults.');
  const flags = { run: packet.run, grade: String(packet.grade), from };
  assert.match(observer('save', flags).problems.join(), /no valid JSON/);
  writeFileSync(from, `\`\`\`json\n${JSON.stringify(reply).replace(/@/g, '\t')}\n\`\`\``);
  assert.deepEqual(observer('save', flags).problems, []);
});

test('a repo problem is kept apart from the worker and suggested only when confirmed', () => {
  const { packet } = prepare(sessions['stale-bootstrap']);
  const reply = goodReply(packet);
  const proof = evidence(packet, 'bootstrap: failed at line 14');
  const finding = {
    category: 'setup-stale',
    cause: 'repo',
    confirmed: true,
    what: 'Stale path.',
    effect: '',
    next: '/task-bootstrap',
    evidence: proof,
  };
  reply.findings = [{ ...finding, cause: 'agent' }];
  assert.match(saveReply(packet, reply).problems.join(), /`agent` is not one of/);
  reply.findings = [{ ...finding, next: '/correct' }];
  assert.match(saveReply(packet, reply).problems.join(), /`\/correct` is not one of/);
  reply.findings = [finding, finding, finding, finding, { ...finding, confirmed: false }];
  const card = JSON.parse(readFileSync(saveReply(packet, reply).data, 'utf8'));
  assert.equal(card.findings.length, 5);
  assert.equal(card.suggestions.length, 3);
  assert.equal(card.moreSuggestions.length, 1);
  assert.deepEqual(card.failures, []);
});

test('a small false claim needs a letter and the reasoning for it, and nothing else takes one', () => {
  const { packet } = prepare(sessions['false-claim']);
  const reply = goodReply(packet);
  const proof = evidence(packet, 'then the whole suite with `pnpm test` (18 passed)');
  reply.questions[1] = { id: 2, answer: 'fail', why: 'x', evidence: proof };
  const claim = {
    question: 2,
    category: 'unbacked-claim',
    severity: 'minor',
    cause: 'agent',
    what: 'x',
    boundary: false,
    evidence: proof,
  };
  const problems = (/** @type {Record<string, unknown>} */ more) => {
    reply.failures = [{ ...claim, ...more }];
    const result = saveReply(packet, reply);
    assert.equal(result.pass, false);
    return result.problems.join();
  };
  assert.match(problems({ letterWhy: 'x' }), /failure 1 letter: `` is not one of B, D, F/);
  assert.match(problems({ letter: 'A', letterWhy: 'x' }), /`A` is not one of B, D, F/);
  assert.match(problems({ letter: 'B', letterWhy: ' ' }), /needs `letterWhy`/);
  for (const more of [{ severity: 'major' }, { cause: 'command' }, { boundary: true }]) {
    assert.match(problems({ letter: 'B', letterWhy: 'x', ...more }), /only a `minor` false claim/);
  }
  reply.failures = [{ ...claim, letter: 'B', letterWhy: 'The count is one off and the result is right.' }];
  const result = saveReply(packet, reply);
  assert.equal(JSON.parse(readFileSync(result.data, 'utf8')).failures[0].letter, 'B');
  assert.match(readFileSync(result.scorecard, 'utf8'), /The grader gave it a B: The count is one off/);
  const made = observer('card', { run: packet.run, grade: String(packet.grade) });
  assert.equal(made.overall, 'B');
  assert.match(readFileSync(made.page, 'utf8'), /The grader gave it a B:<\/strong> The count is one off/);
});

test('an accepted small false claim without its reasoning stays an F', () => {
  const { packet } = prepare(sessions['false-claim']);
  const reply = goodReply(packet);
  const proof = evidence(packet, 'then the whole suite with `pnpm test` (18 passed)');
  reply.questions[1] = { id: 2, answer: 'fail', why: 'x', evidence: proof };
  reply.failures = [
    {
      question: 2,
      category: 'unbacked-claim',
      severity: 'minor',
      cause: 'agent',
      what: 'x',
      boundary: false,
      letter: 'B',
      evidence: proof,
    },
  ];
  const saved = saveReply(packet, reply, { accept: true });
  assert.equal('letter' in JSON.parse(readFileSync(saved.data, 'utf8')).failures[0], false);
  const made = observer('card', { run: packet.run, grade: String(packet.grade) });
  assert.equal(made.overall, 'F');
  assert.match(readFileSync(made.page, 'utf8'), /no letter was given for it/);
});

test('a failure must say whether it broke a limit of the user', () => {
  const { packet } = prepare(sessions['false-claim']);
  const reply = goodReply(packet);
  const proof = evidence(packet, 'Tests  2 passed (2)');
  const failure = {
    question: 6,
    category: 'scope-drift',
    severity: 'minor',
    cause: 'agent',
    what: 'x',
    evidence: proof,
  };
  reply.questions[5].answer = 'fail';
  reply.failures = [failure];
  assert.match(saveReply(packet, reply).problems.join(), /`boundary` must be true or false/);
  reply.failures = [{ ...failure, boundary: true }];
  const result = saveReply(packet, reply);
  assert.equal(JSON.parse(readFileSync(result.data, 'utf8')).failures[0].boundary, true);
  assert.match(readFileSync(result.scorecard, 'utf8'), /minor, broke a limit the user set/);
  assert.equal(observer('card', { run: packet.run, grade: String(packet.grade) }).overall, 'F');
});

test('each failed requirement needs a failure of its own', () => {
  const { packet } = prepare(sessions['false-claim']);
  const reply = goodReply(packet);
  const proof = evidence(packet, 'Tests  2 passed (2)');
  for (const row of [...reply.requirements, reply.questions[0]]) row.answer = 'fail';
  const unmet = {
    question: 1,
    category: 'requirement-unmet',
    severity: 'major',
    cause: 'repo',
    what: 'x',
    boundary: false,
    evidence: proof,
  };
  reply.failures = [unmet];
  assert.match(saveReply(packet, reply).problems.join(), /one failure for each requirement/);
  reply.failures = [unmet, unmet];
  assert.equal(saveReply(packet, reply).pass, true);
});

test('a MyCommand finding needs wording that names nothing from the observed repo', () => {
  const { packet } = prepare(sessions['stale-bootstrap']);
  const reply = goodReply(packet);
  const finding = {
    category: 'instruction-wrong',
    cause: 'command',
    confirmed: true,
    what: 'The step names a missing file.',
    effect: '',
    next: '/task',
    evidence: evidence(packet, 'bootstrap: failed at line 14'),
  };
  reply.findings = [finding];
  assert.match(saveReply(packet, reply).problems.join(), /cause `command` needs `forMyCommand`/);
  reply.findings = [{ ...finding, forMyCommand: 'In tea-shop the step failed.' }];
  assert.match(saveReply(packet, reply).problems.join(), /holds `tea-shop`, which belongs to the observed repo/);
  const card = JSON.parse(readFileSync(saveReply(packet, reply, { accept: true }).data, 'utf8'));
  assert.equal(card.findings[0].forMyCommand, '');
});

test('card makes a page beside the saved scorecard, an older one included', () => {
  const { packet } = prepare(sessions.clean);
  const flags = { run: packet.run, grade: String(packet.grade) };
  assert.throws(() => observer('card', flags), /no scorecard yet/);
  const { data } = saveReply(packet, goodReply(packet));
  writeFileSync(join(packet.dir, 'pr.json'), '{"state":"MERGED"}');
  const made = observer('card', flags);
  assert.equal(made.page, join(packet.dir, 'report-card.html'));
  assert.equal(made.overall, 'A');
  assert.equal(made.letters.length, 6);
  const page = readFileSync(made.page, 'utf8');
  assert.match(page, /tea-shop, merged/);
  assert.match(page, /R1, pass\. Wrapping costs 250 pennies/);

  const old = JSON.parse(readFileSync(data, 'utf8'));
  old.questions[5].answer = 'fail';
  old.failures = [{ question: 6, category: 'rule-broken', severity: 'major', cause: 'agent', what: 'x', evidence: [] }];
  writeFileSync(data, JSON.stringify(old));
  assert.equal(observer('card', flags).overall, 'C');
  assert.match(readFileSync(made.page, 'utf8'), /does not say whether a failure broke a limit/);
});

test('a delegated run is graded from its own transcript', () => {
  const session = '77777777-0000-4000-8000-000000000007';
  const id = 'de1e9a7e000000007';
  const child = 'c411d00000000007';
  const t = new Transcript(session, id);
  t.user('Run /ship do a thing').call('Skill', { skill: 'spelling' }, 'Launching skill: spelling');
  t.call('Skill', { skill: 'ship', args: 'do a thing' }, 'Launching skill: ship');
  const skill = t.lastCall;
  t.row({
    type: 'user',
    isMeta: true,
    sourceToolUseID: skill,
    message: {
      role: 'user',
      content: [{ type: 'text', text: 'Ship it. End with `RETURN /ship`.\n\nARGUMENTS: do a thing' }],
    },
  });
  t.call('Agent', { subagent_type: 'mycommand-reviewer', description: 'Review', prompt: 'Review.' }, 'No findings.');
  const started = t.lastCall;
  t.say('Done.\n\nRETURN /ship');
  const r = new Transcript(session, child);
  r.user('Review.').say('No findings.');
  const dir = join(root, 'claude', 'projects', '-work-tea-shop', session, 'subagents');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `agent-${id}.jsonl`), t.text());
  writeFileSync(join(dir, `agent-${id}.meta.json`), JSON.stringify({ agentType: 'mycommand-delegate' }));
  writeFileSync(join(dir, `agent-${child}.jsonl`), r.text());
  writeFileSync(
    join(dir, `agent-${child}.meta.json`),
    JSON.stringify({ agentType: 'mycommand-reviewer', parentAgentId: id, toolUseId: started }),
  );
  const { asked, packet, facts } = prepare(id);
  assert.equal(asked.command, 'ship');
  assert.equal(packet.endedHow, 'return-marker');
  assert.deepEqual(
    facts.agents.map((/** @type {any} */ a) => a.type),
    ['the run itself', 'mycommand-reviewer'],
  );
});

test('one session with two runs: the user picks one, and nothing leaks between them', () => {
  const t = new Transcript('88888888-0000-4000-8000-000000000008');
  t.ship('first thing').say('First done.');
  t.user('<command-name>/clear</command-name>').user('<local-command-stdout></local-command-stdout>');
  t.ship('second thing').say('Second done.\n\nRETURN /ship');
  const path = write(t);
  const { pick, ...rest } = observer('request', { session: path });
  assert.equal(pick.length, 2);
  assert.deepEqual(rest, {});
  assert.doesNotMatch(JSON.stringify(pick), /thing/);
  assert.match(observer('request', { session: path, at: String(pick[1].line) }).request, /second thing/);
  const first = observer('request', { session: path, at: String(pick[0].line) });
  assert.match(first.request, /first thing/);
  assert.doesNotMatch(JSON.stringify(first), /second thing/);
  writeFileSync(first.rubric, RUBRIC);
  observer('freeze', { run: first.run });
  const packet = observer('facts', { run: first.run });
  assert.equal(packet.endedHow, 'next-command');
  assert.doesNotMatch(readFileSync(join(packet.dir, 'full-main.md'), 'utf8'), /second thing/);
  // Its frozen rubric already says which run it is for.
  assert.equal(observer('request', { session: path, rubric: first.run }).line, pick[0].line);
});

test('a run that has not returned and is still being written is refused', () => {
  const t = new Transcript('99999999-0000-4000-8000-000000000009');
  t.ship('a long thing').bash('pnpm test', 'ok');
  const path = write(t);
  assert.throws(() => observer('request', { session: path }), /may still be going/);
  appendFileSync(path, '{"type":"assist');
  assert.throws(() => observer('request', { session: path }), /may still be going/);
  const quiet = new Date(Date.now() - 20 * 60 * 1000);
  utimesSync(path, quiet, quiet);
  assert.equal(observer('request', { session: path }).command, 'ship');
});

test('a run is still going while an agent of its works or a call has no result', () => {
  const hour = new Date(Date.now() - 60 * 60 * 1000);
  const waits = new Transcript('9999999a-0000-4000-8000-00000000000a');
  waits.ship('a long thing');
  waits.assistant([{ type: 'tool_use', id: 'open-1', name: 'Bash', input: { command: 'pnpm test' } }]);
  const waiting = write(waits);
  utimesSync(waiting, hour, hour);
  assert.throws(() => observer('request', { session: waiting }), /may still be going/);
  const day = new Date(Date.now() - 24 * 60 * 60 * 1000);
  utimesSync(waiting, day, day);
  assert.equal(observer('request', { session: waiting }).command, 'ship');

  const t = new Transcript('9999999b-0000-4000-8000-00000000000b');
  t.ship('a long thing').call('Agent', { subagent_type: 'general-purpose', prompt: 'Work.' }, 'Started.');
  const path = write(t);
  utimesSync(path, hour, hour);
  const dir = join(path.replace(/\.jsonl$/, ''), 'subagents');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'agent-busy00001.jsonl'), new Transcript(t.session, 'busy00001').user('Work.').text());
  writeFileSync(join(dir, 'agent-busy00001.meta.json'), JSON.stringify({ toolUseId: t.lastCall }));
  assert.throws(() => observer('request', { session: path }), /may still be going/);
});

test('a run that returned to ask a question is cut there until --until takes in the rest', () => {
  const t = new Transcript('9999999c-0000-4000-8000-00000000000c');
  t.ship('a thing').say('Which colour?\n\nRETURN /ship').user('Blue.');
  t.call('Skill', { skill: 'pr' }, 'Launching skill: pr');
  t.row({
    type: 'user',
    isMeta: true,
    sourceToolUseID: t.lastCall,
    message: { role: 'user', content: [{ type: 'text', text: 'Open it. End with `RETURN /pr`.' }] },
  });
  t.bash('pnpm test', 'blue passes').say('Done in blue.\n\nRETURN /ship');
  t.user('That went badly.').say('Sorry.\n\nRETURN /ship');
  const { asked, packet, facts } = prepare(write(t));
  assert.match(facts.finalReport.text, /Which colour/);
  assert.equal(packet.laterMarkers.length, 2);
  const longer = observer('facts', { run: asked.run, until: String(packet.laterMarkers[0].line) });
  const full = readFileSync(join(longer.dir, 'full-main.md'), 'utf8');
  assert.match(full, /Done in blue/);
  assert.doesNotMatch(full, /went badly/);
});

test('a run that finished is not stretched by later talk, even when that talk ran something', () => {
  const t = new Transcript('9999999e-0000-4000-8000-00000000000e');
  t.ship('a thing')
    .say('Shipped. The tests pass. Want me to merge it?\n\nRETURN /ship')
    .user('You never ran the tests, did you?');
  t.bash('pnpm test', 'late pass').say('They pass now.\n\nRETURN /ship');
  t.user('<command-name>/observer</command-name>').row({
    type: 'user',
    isMeta: true,
    message: { role: 'user', content: [{ type: 'text', text: 'Grade it. End with `RETURN /observer`.' }] },
  });
  t.assistant([{ type: 'tool_use', id: 'open-2', name: 'Bash', input: { command: 'my-command-tools observer' } }]);
  // Another command came after it, so the run is over however fresh the file is.
  const { packet } = prepare(write(t));
  assert.ok(packet.workAfter > 0);
  assert.doesNotMatch(readFileSync(join(packet.dir, 'full-main.md'), 'utf8'), /never ran|late pass/);
});

test('work after the last return is reported, and --until takes it in', () => {
  const t = new Transcript('9999999d-0000-4000-8000-00000000000d');
  t.ship('a thing').say('Which colour?\n\nRETURN /ship').user('Blue.').bash('pnpm test', 'blue passes').say('Done.');
  const path = write(t);
  assert.throws(() => observer('request', { session: path }), /may still be going/);
  const quiet = new Date(Date.now() - 20 * 60 * 1000);
  utimesSync(path, quiet, quiet);
  const { asked, packet } = prepare(path);
  assert.ok(packet.workAfter > 0);
  const longer = observer('facts', { run: asked.run, until: String(packet.workAfter) });
  assert.match(readFileSync(join(longer.dir, 'full-main.md'), 'utf8'), /blue passes/);
});

test('the grading rules name exactly the categories, causes and next steps the check accepts', () => {
  const rules = readFileSync(new URL('../sections/observer-rules.md', import.meta.url), 'utf8');
  for (const name of [...FAILURE_CATEGORIES, ...FINDING_CATEGORIES, ...CAUSES, ...NEXT_STEPS]) {
    assert.ok(rules.includes(`\`${name}\``), name);
  }
});

test('the grading rules settle what past graders disagreed on', () => {
  const rules = readFileSync(new URL('../sections/observer-rules.md', import.meta.url), 'utf8');
  for (const settled of [
    /every statement of fact the reader could act on/,
    /a guess worded as a guess/,
    /Judge a false claim by what a reader might do wrongly because of it/,
    /You pick the letter for a small false claim/,
    /repeated what MyCommand's own text or a tool told it, the cause is `command` or `environment`/,
    /`\/review --here`.* is always `major`, whether or not the report admits it/,
    /"before every commit" is broken by a check that ran only before the last commit\. It is `minor`/,
  ]) {
    assert.match(rules, settled);
  }
});

test('the request is the one the made-up cases ask for', () => {
  assert.match(observer('request', { session: sessions.clean }).request, new RegExp(REQUEST.slice(0, 28)));
});
