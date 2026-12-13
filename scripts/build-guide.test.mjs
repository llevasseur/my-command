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
import { fillSources, fixClaims, LINKS_PATH, linkHashes, parseWalkthrough, renderLinks } from './guide-links.mjs';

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

const MARKER = '## Step 1 — Resolve the target';
const markerLine = COMMAND.split('\n').indexOf(MARKER) + 1;

// A walkthrough that quotes one heading of its command, with the claim on that heading's line.
const walkthrough = (name, { line = markerLine, quote = MARKER, step = '' } = {}) => `<!doctype html>
<script type="text/plain" id="src-md">
${quote}
…
</script>
<script>
const STEPS = [
  {"t":"Resolve","b":"It resolves.${step}","code":{"f":"md","m":["${MARKER}"]},"claim":{"kind":"code","ref":"src/commands/${name}.md:${line}"}},
];
</script>
`;

const stampAll = (root, names) => {
  const links = Object.fromEntries(names.map((name) => [name, linkHashes(root, name)]));
  writeFileSync(join(root, LINKS_PATH), renderLinks(links));
};

const curatedFile = (curated) => `window.MC_GUIDE_CURATED = ${JSON.stringify(curated)};\n`;

const fixture = (commands, curated) => {
  const root = mkdtempSync(join(tmpdir(), 'build-guide-'));
  mkdirSync(join(root, 'src', 'commands'), { recursive: true });
  mkdirSync(join(root, 'docs', 'features'), { recursive: true });
  mkdirSync(join(root, 'docs', 'guide', 'walkthroughs'), { recursive: true });
  for (const name of commands) {
    writeFileSync(join(root, 'src', 'commands', `${name}.md`), COMMAND);
    writeFileSync(join(root, 'docs', 'features', `${name}.md`), FEATURE);
    writeFileSync(join(root, 'docs', 'guide', 'walkthroughs', `${name}.html`), walkthrough(name));
    mkdirSync(join(root, 'skills', name), { recursive: true });
    writeFileSync(join(root, 'skills', name, 'SKILL.md'), `# ${name}\n`);
  }
  writeFileSync(join(root, CURATED_PATH), curatedFile(curated));
  stampAll(root, commands);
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
    assert.ok(result.problems.some((p) => /commands\.generated\.js is out of date/.test(p)));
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
    assert.deepEqual(result.problems, [
      '/beta has no walkthrough at docs/guide/walkthroughs/beta.html',
      '/beta: docs/guide/walkthroughs/beta.html changed since its last stamp. Bring src/commands/beta.md, skills/beta/SKILL.md, docs/features/beta.md in line with it, then run `node scripts/build-guide.mjs --stamp beta`',
    ]);
    assert.match(readFileSync(join(root, GENERATED_PATH), 'utf8'), /"walkthrough": null/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('--check fails when a walkthrough quotes a line or marker its command no longer has', () => {
  const root = fixture(['alpha'], nav('alpha'));
  try {
    buildGuide(root);
    writeFileSync(join(root, 'src', 'commands', 'alpha.md'), COMMAND.replace(MARKER, '## Step 1 — Find the target'));
    const { problems } = buildGuide(root, { check: true });
    assert.ok(
      problems.includes(
        `docs/guide/walkthroughs/alpha.html quotes a line src/commands/alpha.md no longer has: "${MARKER}"`,
      ),
    );
    assert.ok(problems.some((p) => p.startsWith('docs/guide/walkthroughs/alpha.html step 1 marks "## Step 1')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a build moves a stale claim to its marker line, and --check reports it until then', () => {
  const root = fixture(['alpha'], nav('alpha'));
  try {
    const page = join(root, 'docs', 'guide', 'walkthroughs', 'alpha.html');
    writeFileSync(page, walkthrough('alpha', { line: 3 }));
    stampAll(root, ['alpha']);
    const checked = buildGuide(root, { check: true });
    assert.ok(
      checked.problems.includes(
        `docs/guide/walkthroughs/alpha.html step 1 claims src/commands/alpha.md:3, but its marker is at src/commands/alpha.md:${markerLine}`,
      ),
    );
    assert.deepEqual(buildGuide(root).problems, []);
    assert.match(readFileSync(page, 'utf8'), new RegExp(`"ref":"src/commands/alpha.md:${markerLine}"`));
    assert.equal(fixClaims(root, readFileSync(page, 'utf8')), readFileSync(page, 'utf8'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('--check fails on a STEP number the command does not have', () => {
  const root = fixture(['alpha'], nav('alpha'));
  try {
    writeFileSync(
      join(root, 'docs', 'guide', 'walkthroughs', 'alpha.html'),
      walkthrough('alpha', { step: ' STEP 3/3' }),
    );
    stampAll(root, ['alpha']);
    buildGuide(root);
    assert.deepEqual(buildGuide(root, { check: true }).problems, [
      'docs/guide/walkthroughs/alpha.html shows STEP 3/3, but /alpha has steps 1, 1.5, 2',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('changing any of the four linked files fails --check until it is stamped again', () => {
  for (const changed of ['skills/alpha/SKILL.md', 'docs/features/alpha.md', 'src/commands/alpha.md']) {
    const root = fixture(['alpha'], nav('alpha'));
    try {
      buildGuide(root);
      writeFileSync(join(root, changed), `${readFileSync(join(root, changed), 'utf8')}\nOne more line.\n`);
      buildGuide(root);
      const { problems } = buildGuide(root, { check: true });
      assert.equal(problems.length, 1, changed);
      assert.match(
        problems[0],
        new RegExp(`^/alpha: ${changed.replace(/\./g, '\\.')} changed since its last stamp\\.`),
      );
      assert.match(problems[0], /--stamp alpha`$/);
      buildGuide(root, { stamp: ['alpha'] });
      assert.deepEqual(buildGuide(root, { check: true }).problems, []);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test('shared-snippet text, claim line numbers and full source copies do not count as a linked change', () => {
  const root = fixture(['alpha'], nav('alpha'));
  try {
    const before = linkHashes(root, 'alpha');
    buildGuide(root);
    assert.deepEqual(linkHashes(root, 'alpha'), before);
    const cmd = join(root, 'src', 'commands', 'alpha.md');
    writeFileSync(cmd, readFileSync(cmd, 'utf8').replace('### Mark each step', '### Mark every step, reworded'));
    const page = join(root, 'docs', 'guide', 'walkthroughs', 'alpha.html');
    writeFileSync(page, walkthrough('alpha', { line: 99 }));
    assert.deepEqual(linkHashes(root, 'alpha'), before);
    // The style and player come from the /artifact template, so a new copy of either is not a change either.
    const withPlayer = (style, code) =>
      walkthrough('alpha')
        .replace('<!doctype html>', `<!doctype html>\n<style>${style}</style>`)
        .replace(/<\/script>\n$/, `// ── Player: keep as is\n${code}\n</script>\n`);
    writeFileSync(page, withPlayer('.pk{fill:red}', 'go(0);'));
    const old = linkHashes(root, 'alpha');
    writeFileSync(page, withPlayer('.pk{background:red}', 'placePackets(); go(0);'));
    assert.deepEqual(linkHashes(root, 'alpha'), old);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('--check names a command with no stamp, and a stamp for a command that is gone', () => {
  const root = fixture(['alpha'], nav('alpha'));
  try {
    buildGuide(root);
    writeFileSync(join(root, LINKS_PATH), renderLinks({ ghost: linkHashes(root, 'alpha') }));
    assert.deepEqual(buildGuide(root, { check: true }).problems, [
      '/alpha has no entry in docs/guide/links.json; check its four files agree, then run `node scripts/build-guide.mjs --stamp alpha`',
      'docs/guide/links.json stamps /ghost, which is not in src/commands/',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a build embeds each quoted file whole beside its excerpt, and --check reports a stale copy', () => {
  const root = fixture(['alpha'], nav('alpha'));
  try {
    const page = join(root, 'docs', 'guide', 'walkthroughs', 'alpha.html');
    assert.ok(
      buildGuide(root, { check: true }).problems.includes(
        'docs/guide/walkthroughs/alpha.html does not embed src/commands/alpha.md; run `node scripts/build-guide.mjs`',
      ),
    );
    assert.deepEqual(buildGuide(root).problems, []);
    const html = readFileSync(page, 'utf8');
    assert.equal(parseWalkthrough(html).full.md, COMMAND);
    assert.match(html, /<\/script>\n<script type="text\/plain" id="full-md">\n---\n/);
    assert.match(html, /&lt;!-- include-block: shared\/step-marker\.md --&gt;/);
    assert.equal(fillSources(root, html), html);

    const cmd = join(root, 'src', 'commands', 'alpha.md');
    writeFileSync(cmd, `${COMMAND}\nOne more line.\n`);
    buildGuide(root, { stamp: ['alpha'] });
    writeFileSync(page, html);
    assert.deepEqual(buildGuide(root, { check: true }).problems, [
      'docs/guide/walkthroughs/alpha.html embeds a stale copy of src/commands/alpha.md; run `node scripts/build-guide.mjs`',
    ]);
    assert.deepEqual(buildGuide(root).problems, []);
    assert.equal(parseWalkthrough(readFileSync(page, 'utf8')).full.md, `${COMMAND}\nOne more line.\n`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('--check fails on a marker its own excerpt does not quote', () => {
  const root = fixture(['alpha'], nav('alpha'));
  try {
    const page = join(root, 'docs', 'guide', 'walkthroughs', 'alpha.html');
    writeFileSync(page, walkthrough('alpha', { quote: '## Step 1.5 — Bootstrap `it`' }));
    stampAll(root, ['alpha']);
    buildGuide(root);
    assert.deepEqual(buildGuide(root, { check: true }).problems, [
      `docs/guide/walkthroughs/alpha.html step 1 marks "${MARKER}", which its excerpt does not quote`,
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('--check fails when a box names a page it does not link, and a build links it', () => {
  const root = fixture(['alpha', 'beta'], nav('alpha', 'beta'));
  try {
    const page = join(root, 'docs', 'guide', 'walkthroughs', 'alpha.html');
    const nodes = 'const NODES = [\n  {"id":"b","label":"/beta","kind":"command"},\n];\n';
    writeFileSync(page, walkthrough('alpha').replace('<script>\nconst STEPS', `<script>\n${nodes}const STEPS`));
    stampAll(root, ['alpha', 'beta']);
    assert.ok(buildGuide(root, { check: true }).problems.some((p) => p.includes('does not link "b"')));
    buildGuide(root);
    assert.match(readFileSync(page, 'utf8'), /id="node-links">\{"b":"\.\.\/index\.html#\/beta"\}/);
    assert.deepEqual(buildGuide(root, { check: true }).problems, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a tool walkthrough is linked to its verb source until the source changes', () => {
  const root = fixture(['alpha'], { NAV: [{ title: 'All', pages: ['', 'alpha', 'tools/thing'] }] });
  try {
    const verb = join(root, 'src', 'toolkit', 'verbs', 'thing.mjs');
    mkdirSync(join(root, 'src', 'toolkit', 'verbs'), { recursive: true });
    writeFileSync(verb, "// `thing` — do it.\nexport const usage = 'thing';\n");
    mkdirSync(join(root, 'docs', 'guide', 'walkthroughs', 'tools'), { recursive: true });
    writeFileSync(
      join(root, 'docs', 'guide', 'walkthroughs', 'tools', 'thing.html'),
      `<!doctype html>
<script type="text/plain" id="src-v">
export const usage = 'thing';
</script>
<script>
const NODES = [
  {"id":"a","label":"/alpha","kind":"command"},
];
const STEPS = [
  {"t":"Run","b":"It runs.","code":{"f":"v","m":["export const usage"]},"claim":{"kind":"code","ref":"src/toolkit/verbs/thing.mjs:9"}},
];
</script>
`,
    );
    buildGuide(root);
    assert.deepEqual(buildGuide(root, { check: true }).problems, [
      'tools/thing has no entry in docs/guide/links.json; check its two files agree, then run `node scripts/build-guide.mjs --stamp tools/thing`',
    ]);
    buildGuide(root, { stamp: ['tools/thing'] });
    assert.deepEqual(buildGuide(root, { check: true }).problems, []);
    const page = readFileSync(join(root, 'docs', 'guide', 'walkthroughs', 'tools', 'thing.html'), 'utf8');
    assert.match(page, /"ref":"src\/toolkit\/verbs\/thing\.mjs:2"/);
    assert.match(page, /id="node-links">\{"a":"\.\.\/\.\.\/index\.html#\/alpha"\}/);
    writeFileSync(verb, "// `thing` — do it twice.\nexport const usage = 'thing';\n");
    buildGuide(root);
    assert.ok(
      buildGuide(root, { check: true }).problems.some((p) =>
        p.startsWith('tools/thing: src/toolkit/verbs/thing.mjs changed since its last stamp'),
      ),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
