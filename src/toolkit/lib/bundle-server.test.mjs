// The browser UI is a reader of the vault like `ls`, so it is held to the same promise: what
// `.bundleignore` excludes never reaches it, whatever path is asked for. These tests run a real
// server on a free port against a throwaway vault, and point the device registry inside it.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { run as bundle } from '../verbs/bundle.mjs';
import { keyAction, PAGE } from './bundle-page.mjs';
import { startServer, vaultId } from './bundle-server.mjs';
import { flagsFrom } from './flags.mjs';

const original = process.env.MY_COMMAND_BUNDLES_FILE;
const root = realpathSync(mkdtempSync(join(tmpdir(), 'mct-bundle-ui-')));
process.env.MY_COMMAND_BUNDLES_FILE = join(root, 'registry', 'bundles.json');
const vault = join(root, 'tmp');
const plain = join(root, 'plain');
/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;

/** @param {string} file @param {string} content */
function put(file, content) {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
}

/** @param {string[]} positionals @param {Record<string, string | true | string[]>} [flags] */
const call = (positionals, flags = {}) => bundle({ verb: 'bundle', positionals, flags: flagsFrom(flags), cwd: root });

/**
 * One request, with the Host header under the test's control.
 * @param {string} path @param {{host?: string, method?: string}} [opts]
 * @returns {Promise<{status: number, headers: import('node:http').IncomingHttpHeaders, body: string}>}
 */
function get(path, opts = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: server.port,
        path,
        method: opts.method ?? 'GET',
        headers: { host: opts.host ?? `127.0.0.1:${server.port}` },
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

/** @param {string} path */
const getJson = async (path) => {
  const res = await get(path);
  return { status: res.status, body: JSON.parse(res.body) };
};

const id = vaultId(vault);
/** @param {string} path */
const fileUrl = (path) => `/api/file?id=${id}&path=${encodeURIComponent(path)}`;

before(async () => {
  put(join(vault, 'research', 'notes.md'), '# Notes\n\nA ZEBRAQUARTZ marker.\n');
  put(join(vault, 'artifacts', 'guide.html'), '<!doctype html><p>guide</p><script>1</script>');
  put(join(vault, 'artifacts', 'table.csv'), 'a,b\n"1,5",2\n');
  put(join(vault, 'artifacts', 'data.json'), '{"a":1}');
  put(join(vault, 'setup', '.env'), 'SECRET=ZEBRAQUARTZ\n');
  put(join(vault, 'setup', 'server.pem'), 'ZEBRAQUARTZ key\n');
  put(join(vault, 'demos', 'node_modules', 'pkg', 'README.md'), '# ZEBRAQUARTZ dependency\n');
  put(join(root, 'outside.md'), 'ZEBRAQUARTZ outside the vault\n');
  call(['init', vault]);
  call(['new', vault, 'plans', 'Rollout ZEBRAQUARTZ'], { tag: 'launch' });
  call(['gap', vault, 'no diff between two runs']);
  mkdirSync(plain, { recursive: true });
  server = await startServer([vault, plain], 0);
});

after(async () => {
  await server?.close();
  if (original === undefined) delete process.env.MY_COMMAND_BUNDLES_FILE;
  else process.env.MY_COMMAND_BUNDLES_FILE = original;
  rmSync(root, { recursive: true, force: true });
});

test('the page is one self-contained file that loads nothing from anywhere else', async () => {
  const res = await get('/');
  assert.equal(res.status, 200);
  assert.match(String(res.headers['content-security-policy']), /default-src 'self'/);
  assert.doesNotMatch(PAGE, /<(script|link)[^>]+(src|href)=["']?https?:/i);
  assert.match(res.body, /<title>bundle<\/title>/);
  // A page whose script does not parse renders nothing at all, and no other test would notice.
  const script = PAGE.match(/<script>([\s\S]*)<\/script>/)?.[1] ?? '';
  assert.doesNotThrow(() => new Function(script));
});

test('the page holds a 375px floor, and its file grid gives way to one column in a narrow main', () => {
  assert.match(PAGE, /body \{ min-width: 375px;/);
  // The entry body and its provenance share a grid; without the container query a narrow main
  // squeezed the body column to zero and the provenance card painted over it.
  assert.match(PAGE, /main \{[^}]*container-type: inline-size/);
  assert.match(PAGE, /@container \(max-width: 780px\) \{\s*\.file \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.match(PAGE, /@media \(max-width: 760px\)[\s\S]*body\.nav-open aside \{ display: block; \}/);
  // The key handler is spliced into the client verbatim, so the tested function is the one that runs.
  assert.ok(PAGE.includes(keyAction.toString()));
});

test('shortcuts map to actions, and never fire while typing or with a modifier held', () => {
  const list = { view: 'entries', rows: true };
  assert.equal(keyAction('/', list), 'search');
  assert.equal(keyAction('?', list), 'help');
  assert.equal(keyAction('j', list), 'next');
  assert.equal(keyAction('ArrowDown', list), 'next');
  assert.equal(keyAction('k', list), 'prev');
  assert.equal(keyAction('ArrowUp', list), 'prev');
  assert.equal(keyAction('Enter', list), 'open');
  assert.equal(keyAction('Enter', { ...list, onControl: true }), null);
  assert.equal(keyAction('Escape', list), null);
  assert.equal(keyAction('3', list), 'tab:cleanup');
  assert.equal(keyAction('g', list), 'g');
  assert.equal(keyAction('h', { ...list, pendingG: true }), 'tab:history');
  assert.equal(keyAction('x', { ...list, pendingG: true }), null);

  // An entry page has no rows: arrows stay with the browser, so they scroll the page.
  const file = { view: 'file', rows: false };
  assert.equal(keyAction('ArrowDown', file), null);
  for (const key of ['Escape', 'Backspace', 'u']) assert.equal(keyAction(key, file), 'back', key);
  assert.equal(keyAction('Backspace', { ...file, onControl: true }), null);

  for (const key of ['/', 'j', 'u', '1', 'Backspace', '?']) {
    assert.equal(keyAction(key, { ...file, typing: true }), null, key);
    assert.equal(keyAction(key, { ...file, modifier: true }), null, key);
  }
  assert.equal(keyAction('Escape', { ...file, typing: true }), 'blur');
  assert.equal(keyAction('Escape', { ...file, navOpen: true }), 'nav');
  assert.equal(keyAction('?', { ...file, overlay: true }), 'close');
  assert.equal(keyAction('j', { ...list, overlay: true }), null);
});

test('the vault list names every vault, and says which ones are bundles', async () => {
  const { body } = await getJson('/api/vaults');
  assert.deepEqual(
    body.vaults.map((/** @type {any} */ v) => [v.name, v.bundle]),
    [
      ['tmp', true],
      ['plain', false],
    ],
  );
  const refused = await getJson(`/api/vault?id=${vaultId(plain)}`);
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /bundle init/);
});

test('a vault snapshot carries entries, gaps, the gc report and history, and no secret', async () => {
  const { status, body } = await getJson(`/api/vault?id=${id}`);
  assert.equal(status, 200);
  const paths = body.entries.map((/** @type {any} */ e) => e.path);
  assert.deepEqual(paths.sort(), [
    'artifacts/data.json',
    'artifacts/guide.html',
    'artifacts/table.csv',
    'plans/rollout-zebraquartz/index.md',
    'research/notes.md',
  ]);
  assert.deepEqual(
    body.gaps.map((/** @type {any} */ g) => g.text),
    ['no diff between two runs'],
  );
  assert.equal(body.gc.deleted, 0);
  assert.deepEqual(body.gc.ignored.paths.map((/** @type {any} */ p) => p.path).sort(), [
    'demos/node_modules',
    'setup/.env',
    'setup/server.pem',
  ]);
  assert.match(body.commits[0].subject, /^bundle: gap/);
});

test('search finds the marker only in files the ignore rules let through', async () => {
  const { body } = await getJson(`/api/search?id=${id}&q=zebraquartz`);
  assert.deepEqual(body.hits.map((/** @type {any} */ hit) => hit.path).sort(), [
    'plans/rollout-zebraquartz/index.md',
    'research/notes.md',
  ]);
});

test('an ignored, missing or out-of-vault path gets one indistinguishable 404', async () => {
  for (const path of [
    'setup/.env',
    'setup/server.pem',
    'demos/node_modules/pkg/README.md',
    '../outside.md',
    '/etc/hosts',
    'nope.md',
  ]) {
    const res = await get(fileUrl(path));
    assert.equal(res.status, 404, path);
    assert.doesNotMatch(res.body, /ZEBRAQUARTZ|SECRET/, path);
    const raw = await get(`/raw?id=${id}&path=${encodeURIComponent(path)}`);
    assert.equal(raw.status, 404, path);
  }
});

test('a file comes back with its view, its frontmatter and the commits that touched it', async () => {
  const { body } = await getJson(fileUrl('plans/rollout-zebraquartz/index.md'));
  assert.equal(body.view, 'markdown');
  assert.equal(body.frontmatter.title, 'Rollout ZEBRAQUARTZ');
  assert.deepEqual(body.frontmatter.tags, ['launch']);
  assert.deepEqual(
    body.history.map((/** @type {any} */ c) => c.subject),
    ['bundle: new plans — Rollout ZEBRAQUARTZ'],
  );

  assert.equal((await getJson(fileUrl('artifacts/table.csv'))).body.view, 'csv');
  assert.equal((await getJson(fileUrl('artifacts/data.json'))).body.view, 'json');
  // A file that was there before `init`: the baseline commit, then the frontmatter backfill.
  assert.deepEqual(
    (await getJson(fileUrl('research/notes.md'))).body.history.map((/** @type {any} */ c) => c.subject),
    ['bundle: init', 'bundle: baseline before frontmatter backfill'],
  );
});

test('an HTML artifact is served raw inside a script-only sandbox', async () => {
  assert.equal((await getJson(fileUrl('artifacts/guide.html'))).body.view, 'html');
  const res = await get(`/raw?id=${id}&path=${encodeURIComponent('artifacts/guide.html')}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-security-policy'], 'sandbox allow-scripts');
  assert.match(String(res.headers['content-type']), /^text\/html/);
});

test('a request naming another host is refused, which shuts out DNS rebinding', async () => {
  const res = await get('/api/vaults', { host: 'evil.example:80' });
  assert.equal(res.status, 403);
  assert.equal((await get('/api/vaults', { host: `localhost:${server.port}` })).status, 200);
});

test('the server has no write route', async () => {
  const res = await get('/api/vault', { method: 'POST' });
  assert.equal(res.status, 405);
  assert.match(res.body, /read-only/);
});

test('a taken port falls back to a free one rather than failing', async () => {
  const second = await startServer([vault], server.port);
  try {
    assert.notEqual(second.port, server.port);
    assert.match(second.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  } finally {
    await second.close();
  }
});
