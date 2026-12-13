import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  CODEX_TEMPLATE_PATH,
  motionProblems,
  playerParts,
  playerProblems,
  syncPlayer,
  TEMPLATE_PATH,
} from './guide-player.mjs';

const page = (style, player) => `<!doctype html>
<style>${style}</style>
<script type="text/plain" id="full-md">
// ── Player: keep as is (quoted source, not the page's own)
</script>
<script>
const STEPS = [];
// ── Player: keep as is
${player}
</script>
`;

const TEMPLATE = `# /artifact reference

Prose may name what it forbids: <animateMotion>, \`transition: width\`, and parts like \`<style>\`.

## The skeleton

\`\`\`html
${page('.a{opacity:1}', 'go(0);')}\`\`\`
`;

const fixture = (files) => {
  const root = mkdtempSync(join(tmpdir(), 'guide-player-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
};

test('playerParts finds the style and the last player mark, past a quoted copy', () => {
  const { style, player } = playerParts(page('.a{}', 'go(0);'));
  assert.equal(style, '<style>.a{}');
  assert.equal(player, '// ── Player: keep as is\ngo(0);\n');
});

test('a build copies the template style and player into a stale walkthrough, and nothing else', () => {
  const root = fixture({ [TEMPLATE_PATH]: TEMPLATE });
  try {
    const stale = page('.a{opacity:.5}', 'go(1);');
    assert.deepEqual(playerProblems(root, 'alpha', stale), [
      'docs/guide/walkthroughs/alpha.html carries a stale style and player; run `node scripts/build-guide.mjs`',
    ]);
    const synced = syncPlayer(root, stale);
    assert.equal(synced, page('.a{opacity:1}', 'go(0);'));
    assert.deepEqual(playerProblems(root, 'alpha', synced), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('without a template, a walkthrough is left as it is', () => {
  const root = fixture({});
  try {
    const html = page('.a{}', 'go(1);');
    assert.equal(syncPlayer(root, html), html);
    assert.deepEqual(playerProblems(root, 'alpha', html), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('motionProblems names each animation the compositor cannot run, and skips prose and quoted source', () => {
  const guide = [
    '<style>',
    '.ok { transition: transform .2s, opacity .2s; }',
    '.wide { transition: width .2s ease; }',
    '.every { transition: all .3s; }',
    '@keyframes fade { from { opacity: 0; transform: translateY(4px); } }',
    '@keyframes grow { from { height: 0; } to { height: 10px; } }',
    '</style>',
    '<script src="anime.min.js"></script><script>anime({ targets: ".x" });</script>',
    '<svg><circle><animateMotion dur="1s"/></circle></svg>',
    '<script type="text/plain" id="full-x">',
    '<animateMotion> in quoted source',
    '</script>',
  ].join('\n');
  const root = fixture({ 'docs/guide/index.html': guide, [TEMPLATE_PATH]: TEMPLATE, [CODEX_TEMPLATE_PATH]: TEMPLATE });
  try {
    assert.deepEqual(motionProblems(root), [
      'docs/guide/index.html:3: a transition on a layout property lays the page out every frame; animate transform',
      'docs/guide/index.html:4: `transition: all` also animates layout properties; name the properties',
      'docs/guide/index.html:8: anime.js writes styles from JavaScript every frame; use a CSS animation or element.animate()',
      'docs/guide/index.html:9: SMIL animation (<animate…>) repaints the SVG every frame; animate an HTML element with transform',
      'docs/guide/index.html:6: @keyframes grow animates height; animate transform or opacity',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the Codex copy of the template must match it', () => {
  const root = fixture({ [TEMPLATE_PATH]: TEMPLATE, [CODEX_TEMPLATE_PATH]: `${TEMPLATE}drift\n` });
  try {
    assert.deepEqual(motionProblems(root), [
      `${CODEX_TEMPLATE_PATH} differs from ${TEMPLATE_PATH}; copy the template over it`,
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
