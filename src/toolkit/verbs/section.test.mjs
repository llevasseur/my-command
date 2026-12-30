import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { flagsFrom } from '../lib/flags.mjs';
import { line, run, SECTIONS_DIR, sectionNames } from './section.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CLI = join(ROOT, 'src', 'toolkit', 'cli.mjs');

/** @param {string[]} positionals @param {Record<string, string | true | string[]>} [flags] */
const ctx = (positionals, flags = {}) => ({ verb: 'section', positionals, flags: flagsFrom(flags), cwd: ROOT });

test('section lists every file in the sections directory', () => {
  const files = readdirSync(SECTIONS_DIR)
    .filter((f) => f.endsWith('.md'))
    .map((f) => f.slice(0, -3))
    .sort();
  assert.deepEqual(sectionNames(), files);
  assert.deepEqual(run(ctx([], { list: true })), { sections: files });
});

test('section prints the text without its comment and include markers', () => {
  const result = run(ctx(['task-spec']));
  const text = String(result.text);
  assert.match(text, /^### `--spec`/);
  assert.match(text, /The workflow contract/);
  assert.doesNotMatch(text, /<!--/);
  assert.equal(line(result), result.text);
});

test('section refuses an unknown or path-shaped name and lists what exists', () => {
  for (const name of ['nope', '../cli', 'task-spec.md']) {
    assert.throws(
      () => run(ctx([name])),
      (err) => {
        assert.match(String(err), /no section named/);
        assert.ok(Array.isArray(/** @type {any} */ (err).detail.sections));
        return true;
      },
    );
  }
  assert.throws(() => run(ctx([])), /name a section/);
});

test('the CLI prints the section as plain text by default', () => {
  const out = execFileSync('node', [CLI, 'section', 't3-host'], {
    encoding: 'utf8',
    env: { ...process.env, MY_COMMAND_REQUIRE_HOOKS: '0' },
  });
  assert.match(out, /^### Running inside T3 Code/);
});

test('the clean pass script is one bare function expression, which is all `run-code` accepts', () => {
  const script = String(run(ctx(['clean-pass'])).text).match(/```js\n([\s\S]*?)\n```/)?.[1] ?? '';
  // `playwright-cli run-code` wraps the file in parentheses, so a trailing semicolon breaks it.
  const pass = new Function(`return (${script}\n)`)();
  assert.equal(typeof pass, 'function');
  assert.equal(pass.length, 1);
});

test('every section a command names exists', () => {
  const dir = join(ROOT, 'src', 'commands');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
    const text = readFileSync(join(dir, file), 'utf8');
    for (const m of text.matchAll(/my-command-tools section ([a-z0-9][a-z0-9-]*)/g)) {
      assert.ok(sectionNames().includes(m[1]), `${file} names missing section ${m[1]}`);
    }
  }
});
