// `bundle` makes four promises a prompt cannot keep on its own, so they are asserted here: one
// ignore file reaches every reader, `init` is idempotent, a `.env` never surfaces anywhere, and
// `gc` only ever reports.
//
// Every test works in a throwaway directory and points the device registry at a file inside
// it: a test run must never write the developer's real `~/.claude/my-command/bundles.json`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, test } from 'node:test';
import { flagsFrom } from '../lib/flags.mjs';
import { UsageError } from '../lib/proc.mjs';
import {
  run as bundle,
  DEFAULT_IGNORE,
  DEFAULT_KINDS,
  gitignoreFor,
  obsidianFilters,
  parseIgnore,
  readFrontmatter,
  scan,
  slugOf,
  verdictFor,
  writeFrontmatter,
} from './bundle.mjs';

/** @type {string[]} */
const made = [];
const original = process.env.MY_COMMAND_BUNDLES_FILE;

after(() => {
  if (original === undefined) delete process.env.MY_COMMAND_BUNDLES_FILE;
  else process.env.MY_COMMAND_BUNDLES_FILE = original;
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** A throwaway directory outside any repo, with the registry pointed inside it. */
function sandbox() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'mct-bundle-')));
  made.push(dir);
  process.env.MY_COMMAND_BUNDLES_FILE = join(dir, 'registry', 'bundles.json');
  return dir;
}

/** @param {string} file @param {string} content */
function put(file, content) {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
}

/**
 * @param {string[]} positionals @param {Record<string, string | true | string[]>} [flags]
 * @returns {any}
 */
const call = (positionals, flags = {}) =>
  bundle({ verb: 'bundle', positionals, flags: flagsFrom(flags), cwd: process.cwd() });

/** @param {string} cwd @param {string[]} args */
const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

/** Every path under a directory, with sizes — what "nothing changed" is measured against. */
function tree(/** @type {string} */ root) {
  /** @type {string[]} */
  const out = [];
  const walk = (/** @type {string} */ dir) => {
    for (const name of readdirSync(join(root, dir)).sort()) {
      const path = dir ? `${dir}/${name}` : name;
      const stat = statSync(join(root, path));
      if (stat.isDirectory()) walk(path);
      else out.push(`${path}:${stat.size}`);
    }
  };
  walk('');
  return out;
}

/** @param {string} filter  One `userIgnoreFilters` entry. @param {string} path */
function obsidianHides(filter, path) {
  if (filter.startsWith('/') && filter.endsWith('/')) return new RegExp(filter.slice(1, -1)).test(path);
  return path.startsWith(filter);
}

// --- the ignore conversion, one test per rule shape ------------------------------------------

/** @param {string} rule */
const converted = (rule) => obsidianFilters(parseIgnore(rule));

test('a bare directory rule becomes a regex that hides the folder at any depth', () => {
  const { filters } = converted('node_modules/');
  assert.equal(filters.length, 1);
  assert.match(filters[0], /^\/.*\/$/);
  assert.equal(obsidianHides(filters[0], 'node_modules/a/index.js'), true);
  // The evidence repo's 1.1 GB sits one level down; a path prefix would have missed it.
  assert.equal(obsidianHides(filters[0], 'remotion/node_modules/a/index.js'), true);
  assert.equal(obsidianHides(filters[0], 'research/node_modules.md'), false);
});

test('a bare file rule becomes a regex matching that name in any folder', () => {
  const { filters } = converted('.env');
  assert.equal(obsidianHides(filters[0], '.env'), true);
  assert.equal(obsidianHides(filters[0], 'setup/.env'), true);
  assert.equal(obsidianHides(filters[0], 'setup/.envrc'), false);
});

test('a wildcard rule becomes a regex whose star stops at a slash', () => {
  const pem = converted('*.pem').filters[0];
  assert.equal(obsidianHides(pem, 'keys/server.pem'), true);
  assert.equal(obsidianHides(pem, 'keys/server.pem.md'), false);

  const env = converted('.env.*').filters[0];
  assert.equal(obsidianHides(env, '.env.local'), true);
  assert.equal(obsidianHides(env, 'setup/.env.production'), true);
  assert.equal(obsidianHides(env, 'setup/env.md'), false);
});

test('a rule pinned to the root with no wildcard becomes a path prefix', () => {
  assert.deepEqual(converted('/dist/').filters, ['dist/']);
  assert.deepEqual(converted('plans/private.md').filters, ['plans/private.md']);
  assert.deepEqual(converted('demos/big/').filters, ['demos/big/']);
});

test('a rooted wildcard rule becomes a regex anchored at the start', () => {
  const filter = converted('logs/**/*.log').filters[0];
  assert.equal(obsidianHides(filter, 'logs/a/b/run.log'), true);
  assert.equal(obsidianHides(filter, 'logs/run.log'), true);
  assert.equal(obsidianHides(filter, 'research/logs/run.log'), false);
});

test('a negated rule has no Obsidian form and is reported rather than dropped silently', () => {
  const { filters, unconverted } = converted('*.pem\n!public.pem');
  assert.equal(filters.length, 1);
  assert.deepEqual(unconverted, ['!public.pem']);
});

test('the walk reads the same rules the way git does', () => {
  const rules = parseIgnore('node_modules/\n.env\n.env.*\n*.key\n!public.key\n/dist/\n# a comment\n\n');
  assert.equal(rules.length, 6);
  assert.equal(verdictFor(rules, 'remotion/node_modules', true), 'ignored');
  // `node_modules/` is a directory rule: a file of that name is not excluded by it.
  assert.equal(verdictFor(rules, 'node_modules', false), null);
  assert.equal(verdictFor(rules, 'setup/.env', false), 'ignored');
  assert.equal(verdictFor(rules, 'setup/.env.local', false), 'ignored');
  assert.equal(verdictFor(rules, 'keys/a.key', false), 'ignored');
  assert.equal(verdictFor(rules, 'keys/public.key', false), 'included');
  assert.equal(verdictFor(rules, 'dist', true), 'ignored');
  assert.equal(verdictFor(rules, 'demos/dist', true), null);
  assert.equal(verdictFor(rules, 'research/notes.md', false), null);
});

test('the nested .gitignore carries the rules verbatim plus what no glob can express', () => {
  const text = gitignoreFor(DEFAULT_IGNORE, ['demos/render [final].mov']);
  for (const rule of ['node_modules/', '.env', '.env.*', '*.pem', '*.key', '*.p12', '.git/']) {
    assert.equal(text.split('\n').includes(rule), true, rule);
  }
  assert.match(text, /^\.obsidian\/workspace\*\.json$/m);
  assert.match(text, /^\/demos\/render \\\[final]\.mov$/m);
});

// --- frontmatter ------------------------------------------------------------------------------

test('frontmatter is added without touching a single byte of the body', () => {
  const body = '# APIM auth flow\n\nNotes with a --- rule\n\n---\n\nand more.\n';
  const out = writeFrontmatter(body, { kind: 'research', title: 'APIM auth flow' }, true);
  assert.equal(out.endsWith(body), true);
  assert.deepEqual(readFrontmatter(out), { kind: 'research', title: 'APIM auth flow' });
});

test('a key the file already has is kept, and a missing one is added beside it', () => {
  const text = '---\ntitle: "Mine: kept"\ntags:\n  - apim\n  - auth\n---\nbody\n';
  const out = writeFrontmatter(text, { title: 'Replaced', kind: 'plans' }, true);
  const data = readFrontmatter(out);
  assert.equal(data?.title, 'Mine: kept');
  assert.equal(data?.kind, 'plans');
  assert.deepEqual(data?.tags, ['apim', 'auth']);
  assert.equal(out.endsWith('---\nbody\n'), true);
});

test('a title that would break YAML is quoted on the way in and read back whole', () => {
  const title = 'Why "retry": a 429 story';
  const out = writeFrontmatter('', { title, tags: ['a b', 'c'] }, false);
  assert.equal(readFrontmatter(out)?.title, title);
  assert.deepEqual(readFrontmatter(out)?.tags, ['a b', 'c']);
});

test('a slug is a folder name: lowercase, hyphenated, bounded', () => {
  assert.equal(slugOf('APIM auth flow'), 'apim-auth-flow');
  assert.equal(slugOf('  Why "retry"?  '), 'why-retry');
  assert.equal(slugOf('???'), '');
  assert.equal(slugOf('x'.repeat(200)).length, 60);
});

// --- init -------------------------------------------------------------------------------------

/** A scratch folder shaped like the evidence repo's: content, noise, and a secret. */
function messy() {
  const vault = join(sandbox(), 'tmp');
  put(join(vault, 'research', 'apim.md'), '# APIM auth flow\n\nBody.\n');
  put(join(vault, 'research', 'tagged.md'), '---\ntitle: Kept title\n---\nBody.\n');
  put(join(vault, 'research', 'data.csv'), 'a,b\n1,2\n');
  put(join(vault, 'testing', 'plan.md'), '# Test plan\n');
  put(join(vault, 'remotion', 'node_modules', 'pkg', 'index.js'), 'x'.repeat(4096));
  put(join(vault, 'remotion', 'node_modules', 'pkg', 'package.json'), '{}');
  put(join(vault, '.env'), 'SECRET=hunter2\n');
  put(join(vault, 'setup', '.env.local'), 'SECRET=hunter3\n');
  put(join(vault, 'setup', 'server.pem'), 'PRIVATE KEY\n');
  return vault;
}

test('init --dry-run changes nothing and names the plan', () => {
  const vault = messy();
  const before = tree(vault);
  const plan = call(['init', vault], { 'dry-run': true });

  assert.deepEqual(tree(vault), before);
  assert.equal(existsSync(String(process.env.MY_COMMAND_BUNDLES_FILE)), false);
  assert.equal(plan.applied, false);
  for (const path of ['.bundleignore', '.gitignore', '.obsidian/app.json', '_index.base', '_gaps.md', '.git/']) {
    assert.equal(plan.create.includes(path), true, path);
  }
  // `research` and `setup` are kinds of the default layout; the other two fit none.
  assert.deepEqual(plan.unmapped, ['remotion', 'testing']);
  assert.deepEqual(
    plan.backfill.map((/** @type {any} */ entry) => entry.path),
    ['research/apim.md', 'research/tagged.md'],
  );
  assert.equal(plan.backfill[1].add.includes('title'), false);
  assert.equal(plan.heavy.paths[0].path, 'remotion/node_modules');
  assert.equal(plan.heavy.paths[0].files, 2);
});

test('init on a folder that does not exist yet plans it without creating it', () => {
  const vault = join(sandbox(), 'tmp');
  const plan = call(['init', vault], { 'dry-run': true });
  assert.equal(existsSync(vault), false);
  assert.equal(plan.create.includes('research/'), true);
});

test('init writes every path of the contract, and a second run changes nothing', () => {
  const vault = join(sandbox(), 'tmp');
  const first = call(['init', vault]);

  const expected = [
    '.bundleignore',
    '.gitignore',
    '.obsidian/app.json',
    '.obsidian/core-plugins.json',
    '.obsidian/templates.json',
    'layout.yaml',
    '_index.base',
    '_gaps.md',
    'README.md',
    '.git',
    ...DEFAULT_KINDS,
    ...DEFAULT_KINDS.map((kind) => `_templates/${kind}.md`),
  ];
  for (const path of expected) assert.equal(existsSync(join(vault, path)), true, path);

  const plugins = JSON.parse(readFileSync(join(vault, '.obsidian', 'core-plugins.json'), 'utf8'));
  assert.equal(plugins.bases, true);
  // Obsidian rewrites a config file that differs from its own writer's output, which would
  // dirty the nested repo on first launch: the whole switch set, and no trailing newline.
  assert.equal('webviewer' in plugins, true);
  assert.equal(readFileSync(join(vault, '.obsidian', 'core-plugins.json'), 'utf8').endsWith('}'), true);
  assert.equal(plugins.templates, true);
  assert.deepEqual(JSON.parse(readFileSync(join(vault, '.obsidian', 'templates.json'), 'utf8')), {
    folder: '_templates',
  });
  assert.match(String(first.commits.init), /^[0-9a-f]{7,}$/);
  // No remote: the nested repo is local history and nothing else.
  assert.equal(git(vault, ['remote']), '');

  const head = git(vault, ['rev-parse', 'HEAD']);
  const before = tree(vault).filter((line) => !line.startsWith('.git/'));
  const second = call(['init', vault]);

  assert.deepEqual(second.create, []);
  assert.deepEqual(second.update, []);
  assert.equal(second.commits.init, null);
  assert.equal(git(vault, ['rev-parse', 'HEAD']), head);
  assert.equal(git(vault, ['status', '--porcelain']), '');
  assert.deepEqual(
    tree(vault).filter((line) => !line.startsWith('.git/')),
    before,
  );
});

test('init keeps what a person already put in the Obsidian config', () => {
  const vault = join(sandbox(), 'tmp');
  put(join(vault, '.obsidian', 'app.json'), JSON.stringify({ alwaysUpdateLinks: true, userIgnoreFilters: ['old/'] }));
  put(join(vault, '.obsidian', 'core-plugins.json'), JSON.stringify(['file-explorer', 'graph']));
  call(['init', vault], { 'no-git': true });

  const app = JSON.parse(readFileSync(join(vault, '.obsidian', 'app.json'), 'utf8'));
  assert.equal(app.alwaysUpdateLinks, true);
  assert.equal(app.userIgnoreFilters.includes('old/'), false);
  assert.equal(
    app.userIgnoreFilters.some((/** @type {string} */ f) => obsidianHides(f, 'a/node_modules/x.js')),
    true,
  );
  // The older array form stays an array, with the two this vault needs added.
  assert.deepEqual(JSON.parse(readFileSync(join(vault, '.obsidian', 'core-plugins.json'), 'utf8')), [
    'file-explorer',
    'graph',
    'templates',
    'bases',
  ]);
  assert.equal(existsSync(join(vault, '.git')), false);
});

test('init backfills frontmatter from the folder, the heading and the file age, and nothing else', () => {
  const vault = messy();
  const old = new Date('2026-03-04T12:00:00');
  utimesSync(join(vault, 'research', 'apim.md'), old, old);
  const result = call(['init', vault]);

  const apim = readFileSync(join(vault, 'research', 'apim.md'), 'utf8');
  assert.deepEqual(readFrontmatter(apim), {
    kind: 'research',
    title: 'APIM auth flow',
    status: 'active',
    created: '2026-03-04',
    updated: '2026-03-04',
  });
  assert.equal(apim.endsWith('# APIM auth flow\n\nBody.\n'), true);
  // A backfill is not an edit, so the file is as old as it was.
  assert.equal(statSync(join(vault, 'research', 'apim.md')).mtime.getTime(), old.getTime());

  const tagged = readFrontmatter(readFileSync(join(vault, 'research', 'tagged.md'), 'utf8'));
  assert.equal(tagged?.title, 'Kept title');
  assert.equal(tagged?.kind, 'research');

  // A folder that fits no kind is reported and left exactly where it was.
  assert.equal(readFileSync(join(vault, 'testing', 'plan.md'), 'utf8'), '# Test plan\n');
  // The state before the backfill is its own commit, so the backfill can be reverted.
  assert.match(String(result.commits.baseline), /^[0-9a-f]{7,}$/);
  assert.equal(git(vault, ['show', `${result.commits.baseline}:research/apim.md`]), '# APIM auth flow\n\nBody.');
});

test('init --map moves a folder under a kind only when it is named', () => {
  const vault = messy();
  const result = call(['init', vault], { map: 'testing=archive' });

  assert.deepEqual(result.moves, [{ from: 'testing', to: 'archive/testing' }]);
  assert.equal(existsSync(join(vault, 'testing')), false);
  const moved = readFileSync(join(vault, 'archive', 'testing', 'plan.md'), 'utf8');
  assert.equal(readFrontmatter(moved)?.kind, 'archive');
  assert.deepEqual(result.unmapped, ['remotion']);
  assert.equal(existsSync(join(vault, 'remotion', 'node_modules', 'pkg', 'index.js')), true);
  assert.equal(git(vault, ['status', '--porcelain', '--', 'archive', 'testing']), '');

  assert.throws(() => call(['init', vault], { map: 'remotion=nope' }), /not a kind of this vault/);
});

test('init records the vault in the device registry once', () => {
  const vault = join(sandbox(), 'tmp');
  const first = call(['init', vault], { 'no-git': true });
  const second = call(['init', vault], { 'no-git': true });
  assert.equal(first.registry.added, true);
  assert.equal(second.registry.added, false);

  const { bundles } = JSON.parse(readFileSync(first.registry.path, 'utf8'));
  assert.equal(bundles.length, 1);
  assert.equal(bundles[0].path, vault);
  assert.equal(bundles[0].repo, null);
  assert.match(bundles[0].createdAt, /^\d{4}-\d\d-\d\dT/);
});

test('init stops before it writes when the parent repo does not ignore the folder', () => {
  const repo = sandbox();
  git(repo, ['init', '-q']);
  const vault = join(repo, 'tmp');

  const plan = call(['init', vault], { 'dry-run': true });
  assert.equal(plan.parent.ignored, false);
  assert.match(plan.blocked, /not gitignored/);

  assert.throws(() => call(['init', vault]), /not gitignored/);
  assert.equal(existsSync(vault), false);
  assert.equal(existsSync(String(process.env.MY_COMMAND_BUNDLES_FILE)), false);

  put(join(repo, '.gitignore'), 'tmp/\n');
  const result = call(['init', vault]);
  assert.equal(result.parent.ignored, true);
  assert.equal(result.registry.added, true);
  // Still asked of the repo around the vault once the vault holds a repo of its own.
  assert.equal(call(['init', vault], { 'dry-run': true }).parent.repo, repo);
});

test('a parent that ignores what is in the folder and keeps the folder counts as ignoring it', () => {
  const repo = sandbox();
  git(repo, ['init', '-q']);
  put(join(repo, '.gitignore'), 'tmp/*\n!tmp/.gitkeep\n');
  put(join(repo, 'tmp', '.gitkeep'), '');
  git(repo, ['add', '.gitignore', 'tmp/.gitkeep']);
  git(repo, [
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.com',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'init',
  ]);
  const vault = join(repo, 'tmp');

  const result = call(['init', vault]);
  assert.equal(result.parent.ignored, true);
  // Nothing the vault holds, its nested repo included, is visible to the repo around it.
  assert.equal(git(repo, ['status', '--porcelain', '--untracked-files=all', '--', 'tmp']), '');
});

test('--target app writes the same vault, and any other target is refused before a write', () => {
  const app = join(sandbox(), 'tmp');
  const obsidian = join(sandbox(), 'tmp');
  call(['init', app], { target: 'app', 'no-git': true });
  call(['init', obsidian], { 'no-git': true });
  // One on-disk contract for both readers: nothing to migrate between them.
  assert.deepEqual(tree(app), tree(obsidian));

  const other = join(sandbox(), 'tmp');
  assert.throws(
    () => call(['init', other], { target: 'web' }),
    (err) => {
      assert.equal(err instanceof UsageError, true);
      assert.match(String(err), /obsidian or app/);
      return true;
    },
  );
  assert.equal(existsSync(other), false);
});

test('ls leaves out a dotfile that only keeps a folder in place', () => {
  const vault = join(sandbox(), 'tmp');
  put(join(vault, '.gitkeep'), '');
  put(join(vault, 'research', '.gitkeep'), '');
  call(['init', vault], { 'no-git': true });
  call(['new', vault, 'research', 'Kept']);
  assert.deepEqual(
    call(['ls', vault]).entries.map((/** @type {any} */ entry) => entry.path),
    ['research/kept/index.md'],
  );
});

// --- the .env guarantee -----------------------------------------------------------------------

test('a .env never reaches ls, Obsidian, or any commit of the nested repo', () => {
  const vault = messy();
  call(['init', vault]);
  call(['new', vault, 'setup', 'Local env notes']);
  call(['gap', vault, 'no way to diff two runs']);
  call(['sync-ignore', vault]);

  const listed = call(['ls', vault]).entries.map((/** @type {any} */ entry) => entry.path);
  for (const secret of ['.env', 'setup/.env.local', 'setup/server.pem']) {
    assert.equal(listed.includes(secret), false, secret);
  }
  assert.equal(listed.includes('research/data.csv'), true);

  const { userIgnoreFilters } = JSON.parse(readFileSync(join(vault, '.obsidian', 'app.json'), 'utf8'));
  for (const secret of ['.env', 'setup/.env.local', 'setup/server.pem', 'remotion/node_modules/pkg/index.js']) {
    assert.equal(
      userIgnoreFilters.some((/** @type {string} */ filter) => obsidianHides(filter, secret)),
      true,
      secret,
    );
  }

  const committed = git(vault, ['log', '--all', '--name-only', '--format=']);
  assert.doesNotMatch(committed, /\.env|\.pem|node_modules/);
  // Even a person's own sweep cannot stage one: the generated .gitignore is in the way.
  git(vault, ['add', '-A']);
  assert.doesNotMatch(git(vault, ['diff', '--cached', '--name-only']), /\.env|\.pem|node_modules/);
});

test('a file over the size ceiling is excluded unless a ! rule names it', () => {
  const vault = join(sandbox(), 'tmp');
  put(join(vault, 'demos', 'big.bin'), 'x'.repeat(2048));
  put(join(vault, 'demos', 'kept.bin'), 'x'.repeat(2048));
  put(join(vault, 'demos', 'small.txt'), 'x');

  const scanned = scan(vault, parseIgnore('!kept.bin\n'), 1024);
  assert.deepEqual(
    scanned.files.map((file) => file.path),
    ['demos/kept.bin', 'demos/small.txt'],
  );
  assert.deepEqual(scanned.oversized, [{ path: 'demos/big.bin', bytes: 2048 }]);
});

// --- new, ls, gap, gc -------------------------------------------------------------------------

test('new creates a templated entry and commits it in the nested repo', () => {
  const vault = join(sandbox(), 'tmp');
  call(['init', vault]);
  const result = call(['new', vault, 'research', 'APIM', 'auth', 'flow'], {
    tag: ['apim', 'auth'],
    source: 'https://example.com/pr/1',
  });

  assert.equal(result.path, 'research/apim-auth-flow/index.md');
  const text = readFileSync(result.file, 'utf8');
  const data = readFrontmatter(text);
  assert.equal(data?.kind, 'research');
  assert.equal(data?.title, 'APIM auth flow');
  assert.deepEqual(data?.tags, ['apim', 'auth']);
  assert.equal(data?.status, 'active');
  assert.equal(data?.canonical, 'false');
  assert.equal(data?.source, 'https://example.com/pr/1');
  assert.match(String(data?.created), /^\d{4}-\d\d-\d\d$/);
  assert.match(text, /^# APIM auth flow$/m);
  assert.doesNotMatch(text, /\{\{/);

  assert.match(git(vault, ['log', '-1', '--format=%s']), /^bundle: new research — APIM auth flow$/);
  assert.equal(git(vault, ['log', '-1', '--name-only', '--format=']), 'research/apim-auth-flow/index.md');

  assert.throws(() => call(['new', vault, 'research', 'APIM auth flow']), /already exists/);
  assert.throws(() => call(['new', vault, 'nope', 'Title']), /not a kind of this vault/);
  assert.throws(() => call(['new', join(vault, 'missing'), 'research', 'Title']), /not a bundle/);
});

test('new commits only its own file, leaving a person’s uncommitted work alone', () => {
  const vault = join(sandbox(), 'tmp');
  call(['init', vault]);
  put(join(vault, 'plans', 'draft.md'), 'mine\n');
  call(['new', vault, 'plans', 'Rollout']);
  assert.equal(git(vault, ['status', '--porcelain']), '?? plans/draft.md');
});

test('ls filters by kind, status, tag and age', () => {
  const vault = join(sandbox(), 'tmp');
  call(['init', vault]);
  call(['new', vault, 'research', 'Fresh'], { tag: 'apim' });
  call(['new', vault, 'plans', 'Rollout']);
  put(
    join(vault, 'research', 'old.md'),
    '---\nkind: research\ntitle: Old\nstatus: stale\nupdated: 2020-01-01\n---\nold\n',
  );
  put(join(vault, 'loose.txt'), 'x');

  const all = call(['ls', vault]);
  assert.deepEqual(
    all.entries.map((/** @type {any} */ entry) => entry.path),
    ['loose.txt', 'plans/rollout/index.md', 'research/fresh/index.md', 'research/old.md'],
  );
  // The vault's own machinery is not an entry.
  assert.equal(
    all.entries.some((/** @type {any} */ entry) => /^(_|\.|README|layout)/.test(entry.path)),
    false,
  );
  assert.equal(all.entries[0].markdown, false);

  /** @param {Record<string, string>} flags */
  const paths = (flags) => call(['ls', vault], flags).entries.map((/** @type {any} */ entry) => entry.path);
  assert.deepEqual(paths({ kind: 'plans' }), ['plans/rollout/index.md']);
  assert.deepEqual(paths({ status: 'stale' }), ['research/old.md']);
  assert.deepEqual(paths({ tag: 'apim' }), ['research/fresh/index.md']);
  assert.deepEqual(paths({ stale: '365' }), ['research/old.md']);
  assert.throws(() => call(['ls', vault], { stale: 'soon' }), /whole number/);
});

test('gap appends a dated row to _gaps.md and commits it', () => {
  const vault = join(sandbox(), 'tmp');
  call(['init', vault]);
  const first = call(['gap', vault, 'no search across vaults']);
  call(['gap', vault, 'a | pipe', 'and\na newline']);

  const rows = readFileSync(join(vault, '_gaps.md'), 'utf8')
    .split('\n')
    .filter((line) => /^\| \d{4}-/.test(line));
  assert.deepEqual(rows, [
    `| ${first.date} | no search across vaults |`,
    `| ${first.date} | a \\| pipe and a newline |`,
  ]);
  assert.match(first.date, /^\d{4}-\d\d-\d\d$/);
  assert.equal(git(vault, ['log', '--format=%s', '--', '_gaps.md']).split('\n').length, 3);
  assert.throws(() => call(['gap', vault]), /needs <path>/);
});

test('gc reports the node_modules trees with their sizes and deletes nothing', () => {
  const vault = messy();
  put(join(vault, 'demos', 'node_modules', 'big', 'blob.bin'), 'x'.repeat(100_000));
  put(join(vault, 'plans', 'old.md'), '---\nupdated: 2020-01-01\n---\nold\n');
  call(['init', vault]);

  const before = tree(vault);
  const report = call(['gc', vault], { top: '2' });

  assert.deepEqual(tree(vault), before);
  assert.equal(report.deleted, 0);
  assert.deepEqual(
    report.ignored.paths.map((/** @type {any} */ entry) => entry.path),
    ['demos/node_modules', 'remotion/node_modules'],
  );
  assert.equal(report.ignored.paths[0].bytes, 100_000);
  assert.equal(report.ignored.paths[1].bytes, 4098);
  // `--top` bounds the list, not the total.
  assert.equal(report.ignored.count > 2, true);
  assert.equal(report.ignored.totalBytes > 104_098, true);
  assert.deepEqual(
    report.stale.map((/** @type {any} */ entry) => entry.path),
    ['plans/old.md'],
  );
});

// --- where, new --body-file, save, search, pinned ---------------------------------------------

/** @param {string} dir */
const commitAll = (dir) =>
  git(dir, [
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.com',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'init',
  ]);

test('the default layout carries a context kind', () => {
  assert.equal(DEFAULT_KINDS.includes('context'), true);
  const vault = join(sandbox(), 'tmp');
  call(['init', vault], { 'no-git': true });
  assert.equal(existsSync(join(vault, 'context')), true);
  assert.equal(call(['new', vault, 'context', 'Who the client is']).kind, 'context');
});

test('where finds the repo’s vaults from the repo, a subfolder and a linked worktree', () => {
  const repo = sandbox();
  git(repo, ['init', '-q']);
  put(join(repo, '.gitignore'), 'tmp/\nnotes/\n');
  put(join(repo, 'src', 'a.txt'), 'a');
  git(repo, ['add', '.gitignore', 'src/a.txt']);
  commitAll(repo);
  const tmp = join(repo, 'tmp');
  call(['init', tmp], { 'no-git': true });

  /** @param {string} cwd @param {string[]} [positionals] @returns {any} */
  const at = (cwd, positionals = []) =>
    bundle({ verb: 'bundle', positionals: ['where', ...positionals], flags: flagsFrom({}), cwd });

  assert.equal(at(repo).vault, tmp);
  assert.equal(at(join(repo, 'src')).vault, tmp);
  assert.equal(at(join(tmp, 'research')).vault, tmp);

  // Beside the repo rather than in a fresh sandbox, which would point the registry elsewhere.
  const linked = join(repo, '..', `${basename(repo)}-wt`);
  made.push(linked);
  git(repo, ['worktree', 'add', '-q', '-b', 'feat/x', linked]);
  const fromWorktree = at(linked);
  assert.equal(fromWorktree.vault, tmp);
  assert.equal(fromWorktree.repo, repo);

  // A second vault makes the lookup ambiguous until one is named.
  const notes = join(repo, 'notes');
  call(['init', notes], { 'no-git': true });
  const both = at(repo);
  assert.equal(both.vault, null);
  assert.equal(both.ambiguous, true);
  assert.deepEqual(both.vaults.map((/** @type {any} */ v) => v.name).sort(), ['notes', 'tmp']);
  assert.equal(at(repo, ['notes']).vault, notes);
  assert.equal(at(repo, [tmp]).vault, tmp);

  // Nothing registered for a repo is a null vault, not an error.
  const other = realpathSync(mkdtempSync(join(tmpdir(), 'mct-bundle-')));
  made.push(other);
  git(other, ['init', '-q']);
  const none = at(other);
  assert.equal(none.vault, null);
  assert.deepEqual(none.vaults, []);
});

test('new --body-file writes the body under the template frontmatter, and --attach commits a file beside it', () => {
  const root = sandbox();
  const vault = join(root, 'tmp');
  call(['init', vault]);
  put(join(root, 'body.md'), '---\ntitle: ignored\n---\n## Findings\n\nThe 429s come from APIM.\n');
  put(join(root, 'flow.html'), '<html></html>');
  const result = call(['new', vault, 'research', 'Rate limits'], {
    'body-file': join(root, 'body.md'),
    attach: join(root, 'flow.html'),
    pinned: true,
  });

  const text = readFileSync(result.file, 'utf8');
  const data = readFrontmatter(text);
  assert.equal(data?.title, 'Rate limits');
  assert.equal(data?.kind, 'research');
  assert.equal(data?.pinned, 'true');
  // The body's own frontmatter is dropped; with no H1 it gets the title as one.
  assert.match(text, /\n# Rate limits\n\n## Findings\n\nThe 429s come from APIM\.\n$/);
  assert.equal(text.match(/^---$/gm)?.length, 2);
  assert.deepEqual(result.attached, ['research/rate-limits/flow.html']);
  assert.deepEqual(git(vault, ['log', '-1', '--name-only', '--format=']).split('\n').sort(), [
    'research/rate-limits/flow.html',
    'research/rate-limits/index.md',
  ]);

  assert.throws(() => call(['new', vault, 'research', 'Other'], { 'body-file': join(root, 'nope.md') }), /not a file/);
  assert.equal(existsSync(join(vault, 'research', 'other')), false);
  put(join(root, '.env'), 'SECRET=1\n');
  assert.throws(() => call(['new', vault, 'research', 'Leak'], { attach: join(root, '.env') }), /excludes/);
  assert.equal(existsSync(join(vault, 'research', 'leak')), false);
});

test('save commits an edit to one entry, stamps updated, and refuses what is not an entry', () => {
  const root = sandbox();
  const vault = join(root, 'tmp');
  call(['init', vault]);
  const made = call(['new', vault, 'plans', 'Rollout']);
  writeFileSync(
    made.file,
    readFileSync(made.file, 'utf8')
      .replace(/updated: .*/, 'updated: 2020-01-01')
      .concat('\nStep one.\n'),
  );
  put(join(vault, 'plans', 'draft.md'), 'mine\n');

  const saved = call(['save', vault, made.path]);
  const data = readFrontmatter(readFileSync(made.file, 'utf8'));
  assert.equal(data?.updated, saved.updated);
  assert.notEqual(saved.updated, '2020-01-01');
  assert.match(readFileSync(made.file, 'utf8'), /Step one\./);
  assert.match(git(vault, ['log', '-1', '--format=%s']), /^bundle: save — Rollout$/);
  // Only the saved entry is committed; a person's other work stays uncommitted.
  assert.equal(git(vault, ['status', '--porcelain']), '?? plans/draft.md');

  put(join(root, 'new-body.md'), '# Rollout\n\nRewritten.\n');
  call(['save', vault, made.file], { 'body-file': join(root, 'new-body.md') });
  const rewritten = readFileSync(made.file, 'utf8');
  assert.equal(readFrontmatter(rewritten)?.kind, 'plans');
  assert.match(rewritten, /\n# Rollout\n\nRewritten\.\n$/);
  assert.doesNotMatch(rewritten, /Step one/);

  assert.throws(() => call(['save', vault, 'plans/missing.md']), /not an entry/);
  assert.throws(() => call(['save', vault, '../outside.md']), /not an entry/);
  assert.throws(() => call(['save', vault, 'plans']), /not a Markdown entry/);
});

test('search finds text only in files ls lists, never in what .bundleignore hides', () => {
  const vault = messy();
  put(join(vault, 'research', 'apim.md'), '# APIM\n\nThe ZEBRAQUARTZ gateway.\n');
  put(join(vault, 'remotion', 'node_modules', 'pkg', 'README.md'), 'zebraquartz in a dependency\n');
  put(join(vault, 'setup', '.env.local'), 'ZEBRAQUARTZ=secret\n');
  call(['init', vault]);
  put(join(vault, 'research', 'second.md'), 'zebraquartz again\n');

  const found = call(['search', vault, 'zebraQuartz']);
  assert.deepEqual(
    found.hits.map((/** @type {any} */ hit) => hit.path),
    ['research/apim.md', 'research/second.md'],
  );
  assert.equal(
    readFileSync(join(vault, 'research', 'apim.md'), 'utf8').split('\n')[found.hits[0].line - 1],
    'The ZEBRAQUARTZ gateway.',
  );
  assert.equal(found.hits[0].kind, 'research');
  assert.match(found.hits[0].snippet, /ZEBRAQUARTZ gateway/);
  assert.equal(call(['search', vault, 'zebraquartz'], { limit: '1' }).hits.length, 1);
  assert.equal(call(['search', vault, 'no such words']).count, 0);
  assert.throws(() => call(['search', vault]), /needs <path> <query>/);
});

test('search --all and --vault reach every registered vault, tag each hit, and skip what is not a bundle', () => {
  const root = sandbox();
  const alpha = join(root, 'alpha', 'tmp');
  const beta = join(root, 'beta', 'tmp');
  call(['init', alpha], { 'no-git': true });
  call(['init', beta], { 'no-git': true });
  put(join(alpha, 'research', 'a.md'), '# A\n\nThe ZEBRAQUARTZ gateway.\n');
  put(join(beta, 'research', 'b.md'), '# B\n\nzebraquartz again.\n');
  put(join(beta, 'setup', '.env'), 'ZEBRAQUARTZ=secret\n');
  // The rows init wrote carry no repo (the sandbox is not a git repo), so give them one to
  // exercise the label. Then add a registered folder that is not a bundle, and one deleted
  // since it was registered.
  const registry = String(process.env.MY_COMMAND_BUNDLES_FILE);
  const data = JSON.parse(readFileSync(registry, 'utf8'));
  data.bundles[0].repo = join(root, 'alpha');
  data.bundles[1].repo = join(root, 'beta');
  const bare = join(root, 'gamma', 'tmp');
  put(join(bare, 'notes.md'), 'zebraquartz in a plain folder\n');
  data.bundles.push({ repo: join(root, 'gamma'), path: bare }, { repo: null, path: join(root, 'gone') });
  writeFileSync(registry, JSON.stringify(data));

  const everywhere = call(['search', 'zebraQuartz'], { all: true });
  assert.equal(everywhere.scope, 'all');
  assert.deepEqual(
    everywhere.hits.map((/** @type {any} */ hit) => `${hit.vault}:${hit.path}`),
    ['alpha/tmp:research/a.md', 'beta/tmp:research/b.md'],
  );
  assert.equal(everywhere.hits[0].vaultPath, alpha);
  assert.equal(everywhere.hits[0].repo, join(root, 'alpha'));
  assert.deepEqual(
    everywhere.skipped.map((/** @type {any} */ s) => [s.name, s.reason]),
    [
      ['gamma/tmp', 'no .bundleignore'],
      ['gone', 'missing'],
    ],
  );
  // The .env inside a searched vault stays hidden, as it does for a one-vault search.
  assert.equal(
    everywhere.hits.some((/** @type {any} */ hit) => hit.path.includes('.env')),
    false,
  );

  // Named by label, by repo folder, and by path; an unknown name is reported, not an error.
  const named = call(['search', 'zebraquartz'], { vault: `beta,${alpha},nope` });
  assert.equal(named.scope, 'named');
  assert.deepEqual(named.vaults.map((/** @type {any} */ v) => v.name).sort(), ['alpha/tmp', 'beta/tmp']);
  assert.deepEqual(named.unknown, ['nope']);
  assert.deepEqual(
    call(['search', 'zebraquartz'], { vault: 'alpha/tmp' }).hits.map((/** @type {any} */ h) => h.vault),
    ['alpha/tmp'],
  );

  assert.throws(() => call(['search', 'x'], { all: true, vault: 'alpha' }), /--all or --vault, not both/);
  assert.throws(() => call(['search'], { all: true }), /needs <query>/);
  // Without either flag, search still needs one vault path: nothing becomes cross-vault by default.
  assert.throws(() => call(['search']), /needs the vault <path>/);
});

test('ls --pinned lists only entries pinned in their frontmatter', () => {
  const vault = join(sandbox(), 'tmp');
  call(['init', vault]);
  call(['new', vault, 'research', 'Pinned one'], { pinned: true });
  call(['new', vault, 'research', 'Loose one']);
  const pinned = call(['ls', vault], { pinned: true });
  assert.deepEqual(
    pinned.entries.map((/** @type {any} */ entry) => entry.path),
    ['research/pinned-one/index.md'],
  );
  assert.equal(pinned.entries[0].pinned, true);
});

test('a subverb with no path, and an unknown one, are usage errors', () => {
  sandbox();
  assert.throws(() => call(['ls']), /needs the vault <path>/);
  assert.throws(() => call(['prune', 'tmp']), /unknown subcommand "prune"/);
});
