// The read limit for subagents, run as the harness runs it: an event on stdin, a decision on
// stdout. Most cases assert that a call goes through, since a wrong refusal costs a working agent.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAX_FILE_BYTES, printedFiles, readBytes } from './lib/read-size.mjs';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), 'pre-tool-use.mjs');
const root = mkdtempSync(join(tmpdir(), 'read-limit-'));
after(() => rmSync(root, { recursive: true, force: true }));

/** Fifty bytes a line, newline included. */
const lines = (/** @type {number} */ n) => `${'x'.repeat(49)}\n`.repeat(n);
const small = join(root, 'small.ts');
const big = join(root, 'big.ts');
writeFileSync(small, lines(200));
writeFileSync(big, lines(1000));

let states = 0;
const newState = () => {
  states += 1;
  const dir = join(root, `state-${states}`);
  mkdirSync(dir);
  return dir;
};

/**
 * The refusal text, or '' when the call was allowed.
 * @param {Record<string, unknown>} event @param {string} [state] @returns {Promise<string>}
 */
function ask(event, state = newState()) {
  return new Promise((done, fail) => {
    const child = spawn('node', [HOOK], {
      env: {
        ...process.env,
        MY_COMMAND_HOOK_STATE: state,
        MY_COMMAND_HOOKS: '1',
        CLAUDE_CONFIG_DIR: state,
        MY_COMMAND_RULE_FIRES: join(state, 'fires.jsonl'),
      },
    });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.on('error', fail);
    child.on('close', () => done(out.trim() ? JSON.parse(out).hookSpecificOutput.permissionDecisionReason : ''));
    child.stdin.end(JSON.stringify({ session_id: 's', cwd: root, agent_id: 'a1', ...event }));
  });
}
const bash = (/** @type {string} */ command, more = {}) => ({ tool_name: 'Bash', tool_input: { command }, ...more });
const read = (/** @type {object} */ input, more = {}) => ({ tool_name: 'Read', tool_input: input, ...more });
const allowed = (/** @type {string[]} */ answers) => assert.deepEqual(answers.filter(Boolean), []);

test('a subagent reading a large file is refused, through Read and through the shell', async () => {
  const answers = await Promise.all([
    ask(read({ file_path: big })),
    ask(bash(`cat ${big}`)),
    ask(bash(`cd ${root} && sed -n '1,900p' big.ts 2>/dev/null`)),
    ask(read({ file_path: big, offset: 1, limit: 600 })),
  ]);
  for (const reason of answers) {
    assert.match(reason, /limit for a subagent/);
    assert.match(reason, /offset: <line>, limit: 200/);
  }
});

test('small reads, bounded slices and searches go through', async () => {
  allowed(
    await Promise.all([
      ask(read({ file_path: small })),
      ask(read({ file_path: big, offset: 300, limit: 200 })),
      ask(bash(`cat ${small}`)),
      ask(bash(`sed -n '300,500p' ${big}`)),
      ask(bash(`head -50 ${big}`)),
      ask(bash(`rg -n foo ${big}`)),
      ask(bash(`cat ${big} | wc -l`)),
      ask(read({ file_path: join(root, 'missing.ts') })),
    ]),
  );
});

test('the main thread and the agents that read one document whole are not limited', async () => {
  allowed(
    await Promise.all([
      ask(read({ file_path: big }, { agent_id: undefined })),
      ask(bash(`cat ${big}`, { agent_id: undefined })),
      ask(read({ file_path: big }, { agent_type: 'mycommand-ab-judge' })),
      ask(bash(`cat ${big}`, { agent_type: 'my-command:mycommand-doc-auditor' })),
    ]),
  );
});

test('each agent is refused a file once, whichever way it reads it', async () => {
  const state = newState();
  assert.notEqual(await ask(bash(`cat ${big}`), state), '');
  assert.equal(await ask(bash(`cat ${big}`), state), '');
  assert.equal(await ask(read({ file_path: big }), state), '');
  assert.notEqual(await ask(read({ file_path: big }, { agent_id: 'a2' }), state), '', 'another agent has its own');
});

test('parallel calls for one file are refused once between them', async () => {
  const state = newState();
  const answers = await Promise.all(Array.from({ length: 6 }, () => ask(read({ file_path: big }), state)));
  assert.equal(answers.filter(Boolean).length, 1);
});

test('one call printing many small files is refused once, then goes through', async () => {
  const files = [1, 2, 3].map((n) => join(root, `part-${n}.ts`));
  for (const file of files) writeFileSync(file, lines(200));
  const state = newState();
  assert.match(await ask(bash(`cat ${files.join(' ')}`), state), /part-3\.ts/);
  assert.equal(await ask(bash(`cat ${files.join(' ')}`), state), '');
  assert.equal(await ask(bash(`cat ${files[0]} ${files[1]}`)), '');
});

test('a file past the Read cap is refused once, and the message does not promise a whole read', async () => {
  const huge = join(root, 'huge.ts');
  writeFileSync(huge, lines(3000));
  const state = newState();
  assert.match(await ask(read({ file_path: huge }), state), /read it in slices/);
  assert.equal(await ask(read({ file_path: huge }), state), '');
});

test('the gate fails open when it cannot record the refusal', async () => {
  const state = newState();
  chmodSync(state, 0o500);
  assert.equal(await ask(read({ file_path: big }), state), '');
  chmodSync(state, 0o700);
});

test('shell whose output may never reach the context is not judged', async () => {
  const commands = [
    `{ cat ${small}; cat ${big}; } | head -5`,
    `{\ncat ${big}\n} > o`,
    `for i in 1; do\ncat ${big}\ndone | head -3`,
    `X=$(\ncat ${big}\n)`,
    `python3 - <<EO\ncat ${big}\nEO`,
    `bat -r 1:20 ${big}`,
    `cat ${big} |& head -3`,
    `cat ${big} \\\n | head -3`,
    `cat ${big} |\n head -3`,
    `echo hi # ; cat ${big}`,
    `test -f nope && cat ${big}`,
    `cat ${small} || cat ${big}`,
  ];
  for (const command of commands) assert.deepEqual(printedFiles(command, root), [], command);
  assert.equal(await ask({ tool_name: 'Bash', tool_input: { command: `cat ${big}`, run_in_background: true } }), '');
  // These still print the whole file.
  for (const command of [`cat ${big} || true`, `cat ${big} 2>/dev/null || true`, `git status && cat ${big}`]) {
    assert.equal(printedFiles(command, root).length, 1, command);
  }
});

test('sizes are counted from the lines a command prints', () => {
  const bytes = (/** @type {string} */ command) => printedFiles(command, root).map((file) => file.bytes);
  assert.deepEqual(bytes(`sed -n '1,300p' big.ts`), [15_000]);
  assert.deepEqual(bytes(`sed -n '1,10p;901,$p' big.ts`), [500 + 100 * 50 + 1]);
  assert.deepEqual(bytes('head -n 400 big.ts'), [20_000]);
  assert.deepEqual(bytes('tail -n +501 big.ts'), [500 * 50 + 1]);
  assert.deepEqual(bytes('cat big.ts; cat big.ts'), [100_000]);
  // Unknown output is not judged.
  const unknown = ['head -c 9 big.ts', "sed 's/a/b/' big.ts", 'cat $F', 'cat *.ts', 'cd $D && cat big.ts'];
  for (const command of [...unknown, 'cat big.ts > copy.ts']) assert.deepEqual(bytes(command), [], command);
  assert.equal(readBytes({ pages: '1-3' }, 'big.ts', root), null);
  assert.ok((readBytes({ offset: 1, limit: 300 }, 'big.ts', root)?.bytes ?? 0) > MAX_FILE_BYTES);
});
