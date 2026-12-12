import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildGuide,
  CURATED_PATH,
  curatedProblems,
  describeCommand,
  GENERATED_PATH,
  parseFlags,
  parseFrontmatter,
  parseSteps,
  parseSummary,
} from './build-guide.mjs';

const COMMAND = `---
description: Do the thing, then report it
argument-hint: "[--fast|-f] [--out <path>] <what to do>"
allowed-tools: Read
---

Intro prose.

<!-- include-block: shared/step-marker.md -->
### Mark each step
<!-- /include-block -->

## Flags

- \`--fast\` / \`-f\` — skip the slow pass. It still reports.
- \`--out <path>\` — where to write, such as
  \`out/report.md\`. Defaults to the scratch directory.
- Free text — what to do.
- Anything not a recognized flag is the request.

### Parsing \`--out\`

- \`not-a-flag\` — sits under a subsection, so it is left out.

## Step 1 — Resolve the target

## Step 1.5 — Bootstrap \`it\`

## Step 2: Close the run in a text-only turn
`;

const FEATURE = `---
type: feature
title: thing
---

# thing

## Summary

Does the thing in one pass. It [links](https://example.com) and
wraps across lines.

Second paragraph.

## Behavior

Not part of the summary.
`;

const curatedFile = (curated) => `window.MC_GUIDE_CURATED = ${JSON.stringify(curated)};\n`;

const fixture = (commands, curated) => {
  const root = mkdtempSync(join(tmpdir(), 'build-guide-'));
  mkdirSync(join(root, 'src', 'commands'), { recursive: true });
  mkdirSync(join(root, 'docs', 'features'), { recursive: true });
  mkdirSync(join(root, 'docs', 'guide', 'walkthroughs'), { recursive: true });
  for (const name of commands) {
    writeFileSync(join(root, 'src', 'commands', `${name}.md`), COMMAND);
    writeFileSync(join(root, 'docs', 'features', `${name}.md`), FEATURE);
    writeFileSync(join(root, 'docs', 'guide', 'walkthroughs', `${name}.html`), '<!doctype html>\n');
  }
  writeFileSync(join(root, CURATED_PATH), curatedFile(curated));
  return root;
};

const nav = (...pages) => ({ NAV: [{ title: 'All', pages: ['', ...pages] }] });

test('frontmatter values are read, with quotes removed', () => {
  const front = parseFrontmatter(COMMAND);
  assert.equal(front.description, 'Do the thing, then report it');
  assert.equal(front['argument-hint'], '[--fast|-f] [--out <path>] <what to do>');
});

test('folded and literal block scalars are read as their joined text', () => {
  const front = parseFrontmatter(
    '---\ndescription: >\n  Merge each branch,\n  then push it.\nnotes: |\n  one\n  two\nargument-hint: "[--here]"\n---\n',
  );
  assert.equal(front.description, 'Merge each branch, then push it.');
  assert.equal(front.notes, 'one\ntwo');
  assert.equal(front['argument-hint'], '[--here]');
});

test('steps keep their written number, fractions included', () => {
  assert.deepEqual(parseSteps(COMMAND), [
    { n: '1', title: 'Resolve the target' },
    { n: '1.5', title: 'Bootstrap `it`' },
    { n: '2', title: 'Close the run in a text-only turn' },
  ]);
});

test('flags take the term before the dash and the first sentence after it', () => {
  const body = COMMAND.split('## Flags')[1].split('## Step')[0];
  assert.deepEqual(parseFlags(body), [
    ['`--fast` / `-f`', 'skip the slow pass.'],
    ['`--out <path>`', 'where to write, such as `out/report.md`.'],
    ['Free text', 'what to do.'],
  ]);
});

test('the summary is the Summary section, links reduced to their text', () => {
  assert.equal(parseSummary(FEATURE), 'Does the thing in one pass. It links and wraps across lines. Second paragraph.');
});

test('a command with no steps or flags still describes itself', () => {
  const data = describeCommand('---\ndescription: Bare\n---\n\nBody.\n', '');
  assert.deepEqual(data, { description: 'Bare', argumentHint: '', summary: '', steps: [], flags: [] });
});

test('curated data must list every command and name only real ones', () => {
  const problems = curatedProblems(
    {
      ...nav('alpha', 'ghost'),
      COVER: [{ id: 'gone' }],
      CHOOSE: [['Want', 'alpha', '']],
      IDEAS: [['Idea', 'See [[nope]].']],
      PAGES: { alpha: { runs: ['beta'], links: [{ href: 'walkthroughs/alpha.html', label: 'Walkthrough' }] } },
    },
    ['alpha', 'beta'],
  );
  assert.deepEqual(problems.sort(), [
    '/beta is missing from NAV in docs/guide/curated.js',
    'A [[name]] mark names /nope, which is not in src/commands/',
    'COVER names /gone, which is not in src/commands/',
    'NAV names /ghost, which is not in src/commands/',
  ]);
});

test('build writes the generated file, and --check then passes', () => {
  const root = fixture(['alpha', 'beta'], nav('alpha', 'beta'));
  try {
    const built = buildGuide(root);
    assert.deepEqual(built, { ok: true, problems: [], wrote: true });
    const text = readFileSync(join(root, GENERATED_PATH), 'utf8');
    assert.match(text, /^\/\/ Generated by scripts\/build-guide\.mjs/);
    assert.match(text, /window\.MC_GUIDE_COMMANDS = \{\n {2}"alpha": \{/);
    assert.match(text, /"walkthrough": "walkthroughs\/alpha\.html"/);
    assert.deepEqual(buildGuide(root, { check: true }), { ok: true, problems: [], wrote: false });
    assert.equal(buildGuide(root).wrote, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('--check fails on stale generated data and writes nothing', () => {
  const root = fixture(['alpha'], nav('alpha'));
  try {
    buildGuide(root);
    writeFileSync(join(root, 'src', 'commands', 'alpha.md'), COMMAND.replace('Do the thing', 'Do another thing'));
    const before = readFileSync(join(root, GENERATED_PATH), 'utf8');
    const result = buildGuide(root, { check: true });
    assert.equal(result.ok, false);
    assert.match(result.problems[0], /commands\.generated\.js is out of date/);
    assert.equal(readFileSync(join(root, GENERATED_PATH), 'utf8'), before);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('--check fails when a command is missing from the guide', () => {
  const root = fixture(['alpha', 'beta'], nav('alpha'));
  try {
    buildGuide(root);
    const result = buildGuide(root, { check: true });
    assert.equal(result.ok, false);
    assert.deepEqual(result.problems, ['/beta is missing from NAV in docs/guide/curated.js']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a command without a feature doc is an error', () => {
  const root = fixture(['alpha'], nav('alpha'));
  try {
    rmSync(join(root, 'docs', 'features', 'alpha.md'));
    assert.throws(() => buildGuide(root), /docs\/features\/alpha\.md is missing/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('--check fails when a command has no walkthrough page', () => {
  const root = fixture(['alpha', 'beta'], nav('alpha', 'beta'));
  try {
    rmSync(join(root, 'docs', 'guide', 'walkthroughs', 'beta.html'));
    const result = buildGuide(root);
    assert.equal(result.ok, false);
    assert.deepEqual(result.problems, ['/beta has no walkthrough at docs/guide/walkthroughs/beta.html']);
    assert.match(readFileSync(join(root, GENERATED_PATH), 'utf8'), /"walkthrough": null/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
