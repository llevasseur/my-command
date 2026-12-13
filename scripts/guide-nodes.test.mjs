import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  currentLinks,
  nodeLinkProblems,
  nodeLinks,
  nodeTarget,
  parseNodes,
  stripNodeLinks,
  syncNodeLinks,
} from './guide-nodes.mjs';

const PAGES = { commands: ['task', 'clean'], tools: ['worktree'], agents: ['mycommand-delegate'] };

const page = (nodes) => `<!doctype html>
<script type="text/plain" id="src-md">
const NODES = [
  {"id":"quoted","label":"/clean","kind":"command"},
];
</script>
<script>
(() => {
const NODES = [
${nodes.map((n) => `  ${JSON.stringify(n)},`).join('\n')}
];
const STEPS = [];
})();
</script>
`;

const NODES = [
  { id: 'task', label: '/task', kind: 'command' },
  { id: 'clean', label: '/clean', kind: 'command' },
  { id: 'gone', label: '/nothing', kind: 'command' },
  { id: 'wt', label: 'my-command-tools worktree end', kind: 'verb' },
  { id: 'st', label: 'my-command-tools state', kind: 'verb' },
  { id: 'd1', label: 'mycommand-delegate · unit 1', kind: 'agent' },
  { id: 'git', label: 'git worktree add', kind: 'git' },
];

test('a node names its page by kind and label, and git nodes name none', () => {
  const target = (label, kind) => nodeTarget({ label, kind }, PAGES);
  assert.equal(target('/clean', 'command'), 'clean');
  assert.equal(target('/nothing', 'command'), null);
  assert.equal(target('my-command-tools worktree end', 'verb'), 'tools/worktree');
  assert.equal(target('my-command-tools state', 'verb'), null);
  assert.equal(target('mycommand-delegate · unit 1', 'agent'), 'agents/mycommand-delegate');
  assert.equal(target('git worktree add', 'git'), null);
});

test("the page's own NODES are read, not a copy its excerpts quote", () => {
  assert.deepEqual(
    [...parseNodes(page(NODES)).nodes].map((n) => n.id),
    NODES.map((n) => n.id),
  );
});

test('links point from the walkthrough folder to the guide and skip the subject itself', () => {
  assert.deepEqual(nodeLinks(page(NODES), PAGES, 1, 'task'), {
    clean: '../index.html#/clean',
    wt: '../index.html#/tools/worktree',
    d1: '../index.html#/agents/mycommand-delegate',
  });
  assert.equal(nodeLinks(page(NODES), PAGES, 2, 'tools/worktree').task, '../../index.html#/task');
});

test('a sync writes the block before the data script, and a second sync changes nothing', () => {
  const once = syncNodeLinks(page(NODES), PAGES, 1, 'task');
  assert.ok(once.indexOf('id="node-links"') < once.lastIndexOf('const NODES'));
  assert.equal(currentLinks(once).clean, '../index.html#/clean');
  assert.equal(syncNodeLinks(once, PAGES, 1, 'task'), once);
  assert.equal(stripNodeLinks(once), page(NODES));
});

test('a page with no linkable node carries no block', () => {
  const html = page([{ id: 'git', label: 'git commit', kind: 'git' }]);
  assert.equal(syncNodeLinks(html, PAGES, 1, 'task'), html);
  assert.equal(currentLinks(html), null);
});

test('a missing or extra link is a problem until the page is synced', () => {
  const html = page(NODES);
  assert.match(nodeLinkProblems('w.html', html, PAGES, 1, 'task')[0], /does not link "clean", "wt", "d1"/);
  const synced = syncNodeLinks(html, PAGES, 1, 'task');
  assert.deepEqual(nodeLinkProblems('w.html', synced, PAGES, 1, 'task'), []);
  const fewer = { ...PAGES, tools: [] };
  assert.match(nodeLinkProblems('w.html', synced, fewer, 1, 'task')[0], /links "wt" to a page that does not exist/);
});
