// `artifact` owns the /artifact store, so its documented behaviour is asserted here: a throwaway
// entry expires on schedule, a kept one never does, gc deletes nothing outside the store, and a
// name that matches two entries is refused rather than guessed.
//
// Every test points CLAUDE_CONFIG_DIR at a throwaway directory, so a test run never touches the
// developer's real store.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { flagsFrom } from '../lib/flags.mjs';
import {
  run as artifact,
  create,
  extend,
  findEntry,
  gc,
  keep,
  line,
  list,
  parseDuration,
  readIndex,
  slugify,
  storeDir,
} from './artifact.mjs';

/** @type {string[]} */
const made = [];
const original = process.env.CLAUDE_CONFIG_DIR;
const DAY = 86_400_000;
const T0 = Date.parse('2026-12-10T12:00:00.000Z');

after(() => {
  if (original === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = original;
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** A throwaway config directory, installed as the one the verb resolves; returns the store. */
function sandbox() {
  const root = mkdtempSync(join(tmpdir(), 'mct-artifact-'));
  made.push(root);
  process.env.CLAUDE_CONFIG_DIR = root;
  return { root, dir: storeDir() };
}

/** @param {string} dir @param {Record<string, any>} [opts] @param {number} [now] */
function make(dir, opts = {}, now = T0) {
  const r = create(dir, { subject: 'How a 429 is retried', from: [], cwd: dir, ...opts }, now);
  writeFileSync(r.path, '<html></html>');
  return r;
}

/** @param {string[]} positionals @param {Record<string, any>} [flags] */
const ctx = (positionals, flags = {}) => ({
  verb: 'artifact',
  positionals,
  flags: flagsFrom(flags),
  cwd: process.cwd(),
});

test('the store lives under the config directory', () => {
  const { root, dir } = sandbox();
  assert.equal(dir, join(root, 'my-command', 'artifacts'));
});

test('new registers a throwaway entry with a 7-day default expiry and its sources', () => {
  const { dir } = sandbox();
  const r = make(dir, { from: ['src/retry.ts', 'https://example.test/trace/1'] });

  assert.equal(r.slug, 'how-a-429-is-retried');
  assert.equal(r.path, join(dir, 'how-a-429-is-retried.html'));
  assert.equal(r.expires, new Date(T0 + 7 * DAY).toISOString());
  assert.equal(r.throwaway, true);
  assert.equal(r.keep, 'my-command-tools artifact keep how-a-429-is-retried');

  const [entry] = readIndex(dir);
  assert.deepEqual(Object.keys(entry).sort(), ['created', 'expires', 'from', 'path', 'slug', 'subject']);
  assert.deepEqual(entry.from, ['src/retry.ts', 'https://example.test/trace/1']);
  assert.match(line(r), /throwaway until .*keep it with/);
});

test('new honours --ttl, and --out makes a durable entry with no expiry', () => {
  const { root, dir } = sandbox();
  const short = make(dir, { ttl: '12h' });
  assert.equal(short.expires, new Date(T0 + 12 * 3_600_000).toISOString());

  const durable = make(dir, { out: join(root, 'explainers') });
  assert.equal(durable.expires, null);
  assert.equal(durable.path, join(root, 'explainers', 'index.html'));

  assert.throws(() => create(dir, { subject: 'x', from: [], cwd: dir, ttl: '1d', out: 'a.html' }, T0), /exclusive/);
});

test('new never reuses a slug, so an earlier page is not overwritten', () => {
  const { dir } = sandbox();
  const first = make(dir);
  const second = make(dir);
  assert.notEqual(first.path, second.path);
  assert.equal(second.slug, 'how-a-429-is-retried-2');
});

test('gc removes expired throwaway files and leaves kept and unexpired ones', () => {
  const { root, dir } = sandbox();
  const old = make(dir, { subject: 'old one', ttl: '1d' });
  const fresh = make(dir, { subject: 'fresh one', ttl: '30d' });
  const kept = make(dir, { subject: 'kept one', ttl: '1d' });
  keep(dir, [kept.slug], undefined, root);

  const dry = gc(dir, true, T0 + 2 * DAY);
  assert.deepEqual(
    dry.removed.map((e) => e.slug),
    [old.slug],
  );
  assert.equal(existsSync(old.path), true, 'a dry run deletes nothing');

  const r = gc(dir, false, T0 + 2 * DAY);
  assert.equal(r.removed[0].deleted, true);
  assert.equal(existsSync(old.path), false);
  assert.equal(existsSync(fresh.path), true);
  assert.equal(existsSync(kept.path), true);
  assert.deepEqual(
    readIndex(dir)
      .map((e) => e.slug)
      .sort(),
    [fresh.slug, kept.slug].sort(),
  );
});

test('gc never deletes a file outside the store, even for an expired entry', () => {
  const { root, dir } = sandbox();
  const outside = join(root, 'outside.html');
  writeFileSync(outside, 'mine');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'index.json'),
    JSON.stringify({
      artifacts: [
        {
          slug: 'x',
          subject: 'x',
          created: new Date(T0).toISOString(),
          expires: new Date(T0).toISOString(),
          path: outside,
          from: [],
        },
      ],
    }),
  );
  const r = gc(dir, false, T0 + DAY);
  assert.equal(r.removed[0].deleted, false);
  assert.equal(readFileSync(outside, 'utf8'), 'mine');
});

test('keep finds an entry by words from its subject and clears its expiry', () => {
  const { root, dir } = sandbox();
  make(dir, { subject: 'How a 429 is retried' });
  make(dir, { subject: 'How a chat reply streams' });

  const r = keep(dir, ['429', 'RETRIED'], undefined, root);
  assert.equal(r.slug, 'how-a-429-is-retried');
  assert.equal(r.expires, null);
  assert.ok(r.wasExpiring);
  assert.equal(gc(dir, false, T0 + 365 * DAY).removed.length, 1, 'only the unkept one expires');
});

test('keep --out moves the file to a durable path and records it', () => {
  const { root, dir } = sandbox();
  const a = make(dir);
  const target = join(root, 'docs', 'retry.html');

  const r = keep(dir, [a.slug], target, root);
  assert.equal(r.path, target);
  assert.deepEqual(r.moved, { from: a.path, to: target });
  assert.equal(existsSync(a.path), false);
  assert.equal(readFileSync(target, 'utf8'), '<html></html>');
  assert.equal(readIndex(dir)[0].path, target);
});

test('a name that matches more than one entry is refused with the candidates', () => {
  const { dir } = sandbox();
  make(dir, { subject: 'How a chat reply streams' });
  make(dir, { subject: 'How a chat error surfaces' });
  assert.throws(
    () => findEntry(readIndex(dir), ['chat']),
    (err) => {
      assert.match(String(err), /2 artifacts match/);
      return true;
    },
  );
  assert.throws(() => findEntry(readIndex(dir), ['nothing-like-it']), /no artifact matches/);
});

test('extend pushes the expiry out from the later of now and the current expiry', () => {
  const { dir } = sandbox();
  const a = make(dir, { ttl: '2d' });

  const early = extend(dir, [a.slug], '7d', T0);
  assert.equal(early.expires, new Date(T0 + 9 * DAY).toISOString());

  const late = extend(dir, [a.slug], '1d', T0 + 20 * DAY);
  assert.equal(late.expires, new Date(T0 + 21 * DAY).toISOString());
});

test('extend on a kept artifact changes nothing', () => {
  const { root, dir } = sandbox();
  const a = make(dir);
  keep(dir, [a.slug], undefined, root);
  const r = extend(dir, [a.slug], undefined, T0);
  assert.equal(r.changed, false);
  assert.equal(r.expires, null);
});

test('list hides expired entries unless --all', () => {
  const { dir } = sandbox();
  make(dir, { subject: 'gone soon', ttl: '1d' });
  make(dir, { subject: 'still here', ttl: '30d' });
  assert.deepEqual(
    list(dir, false, T0 + 2 * DAY).artifacts.map((e) => e.subject),
    ['still here'],
  );
  assert.equal(list(dir, true, T0 + 2 * DAY).artifacts.length, 2);
});

test('durations parse, and nonsense is refused', () => {
  assert.equal(parseDuration('30m'), 30 * 60_000);
  assert.equal(parseDuration('2w'), 14 * DAY);
  for (const bad of ['7', '0d', '1y', 'soon']) assert.throws(() => parseDuration(bad), /not one/);
});

test('slugs are short, lowercase and path-safe', () => {
  assert.equal(slugify('How a 429 is Retried!'), 'how-a-429-is-retried');
  assert.equal(slugify('///'), 'artifact');
  assert.ok(slugify('x'.repeat(200)).length <= 60);
});

test('a corrupt index is refused rather than overwritten', () => {
  const { dir } = sandbox();
  make(dir);
  writeFileSync(join(dir, 'index.json'), '{not json');
  assert.throws(() => gc(dir, false, T0), /not valid JSON/);
  assert.equal(readFileSync(join(dir, 'index.json'), 'utf8'), '{not json');
});

test('run dispatches the subcommands and refuses an unknown one by name', () => {
  sandbox();
  const r = /** @type {any} */ (artifact(ctx(['new'], { subject: 'via run', from: ['a', 'b'] })));
  assert.deepEqual(r.from, ['a', 'b']);
  assert.equal(/** @type {any} */ (artifact(ctx(['list']))).artifacts.length, 1);
  assert.equal(/** @type {any} */ (artifact(ctx(['gc']))).removed.length, 0);
  assert.throws(() => artifact(ctx(['purge'])), /unknown subcommand "purge"/);
});
