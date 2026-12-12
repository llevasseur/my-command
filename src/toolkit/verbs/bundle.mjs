// `bundle` — a gitignored scratch folder as an Obsidian vault with an agent-facing CLI.
//
// Obsidian is the human UI and this verb is the agent API; both read the same files, so the
// folder works with neither running. One file, `.bundleignore`, is the hard-exclude list for
// every reader: the walk here, Obsidian's excluded files, and the nested repo's `.gitignore`
// are all derived from it, so a `.env` cannot be hidden from one and visible to another.
//
// The nested repo exists to give agent writes history and undo. It has no remote, it is not a
// submodule, and only what this verb itself wrote is ever committed to it.
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { bool, list, str } from '../lib/flags.mjs';
import { asRecord } from '../lib/json.mjs';
import { run as exec, must, ToolkitError, UsageError } from '../lib/proc.mjs';

export const usage = `bundle <init|sync-ignore|where|new|save|ls|search|gap|gc|serve> [<path>] [...]

Turn a gitignored scratch folder into an Obsidian vault agents read and write through this verb.

  bundle init <path> [--layout <preset|file>] [--map <folder>=<kind>]... [--no-git] [--dry-run]
      Scaffold the vault: .bundleignore, the files generated from it, the Obsidian config, one
      folder and one template per kind, the index view, the gap log and a nested git repo.
      Backfills frontmatter on Markdown files already under a kind folder, never touching a
      body. Idempotent: a second run changes nothing. --dry-run writes nothing and reports the
      plan. Refuses to write when <path> sits in a git repo that does not ignore it.
      --map moves one existing top-level folder under a kind; nothing moves without it.
      --target takes \`obsidian\` (default) or \`app\`; both write the same vault.

  bundle sync-ignore <path>
      Regenerate the nested .gitignore and Obsidian's excluded files from .bundleignore.

  bundle where [<name|path>]
      The registered vaults that belong to the current repo, or that hold the current
      directory. Several can match; a <name|path> picks one. \`vault\` is set when exactly one does.

  bundle new <path> <kind> <title> [--tag <tag>]... [--source <text>] [--pinned]
             [--body-file <file>] [--attach <file>]...
      Create <kind>/<slug>/index.md from the kind's template and commit it in the nested repo.
      --body-file replaces the template's body; --attach copies a file into the entry's folder
      and commits it with the entry.

  bundle save <path> <entry> [--body-file <file>]
      Commit an edit to an existing Markdown entry and set its \`updated\` to today.
      --body-file replaces the body and keeps the frontmatter.

  bundle ls <path> [--kind <kind>] [--status <status>] [--tag <tag>] [--stale <days>] [--pinned]
      Every entry .bundleignore does not exclude, Markdown ones with their frontmatter.

  bundle search <path> <query> [--limit <n>]
      Case-insensitive full-text search over the entries \`ls\` lists, one snippet per file.

  bundle search --all <query> [--limit <n>]
  bundle search --vault <name|path>[,<name|path>...] <query> [--limit <n>]
      The same search over every registered vault, or the named ones, with no <path>. A name
      is a vault's label (<repo folder>/<vault folder>), its folder name, or its repo's folder
      name. Each hit carries \`vault\`, \`vaultPath\` and \`repo\`; --limit applies per vault.
      A registered vault with no .bundleignore is listed under \`skipped\`, not searched.

  bundle gap <path> "<text>"
      Append a dated row to _gaps.md and commit it.

  bundle serve [<path>] [--port <n>] [--open]
      Run the browser UI on 127.0.0.1 for <path> and every registered vault: entries by kind
      with filters, rendered Markdown, HTML, CSV and JSON, full-text search, the gap log, the
      gc report and the nested repo's history. Read-only. Port: --port, then $PORT, then 4317,
      then any free one. Stops on SIGINT or SIGTERM.

  bundle gc <path> [--top <n>] [--stale <days>]
      Report only: the heaviest ignored paths, files over the size ceiling, and stale entries.
      Never deletes anything.

Files over 50 MB are excluded unless a \`!\` rule in .bundleignore names them.`;

export const DEFAULT_IGNORE = `# Hard excludes for every reader of this vault, in gitignore syntax.
# \`my-command-tools bundle sync-ignore\` regenerates .gitignore and Obsidian's excluded files
# from this file. Files over 50 MB are excluded too, unless a \`!\` rule names them.
node_modules/
.env
.env.*
*.pem
*.key
*.p12
.DS_Store
dist/
build/
.next/
.turbo/
.git/
`;

/** `context` holds the standing business context `/use-bundle` loads on every run. */
export const DEFAULT_KINDS = ['context', 'research', 'plans', 'artifacts', 'demos', 'prompts', 'setup', 'archive'];

/** Layout presets, by name. `--layout <file>` takes a YAML of the same shape. */
const PRESETS = { default: DEFAULT_KINDS };

/** What a vault can be opened in. The files on disk are the same for both. */
const TARGETS = ['obsidian', 'app'];

/** Where `bundle serve` listens unless told otherwise. Falls back to any free port when taken. */
const DEFAULT_PORT = 4317;

/** 50 MB. A file past it is excluded unless a `!` rule matches it. */
export const SIZE_CEILING = 50 * 1024 * 1024;

/** Root-level files the vault itself is made of; `ls` lists entries, not these. */
const CONTROL = new Set(['.bundleignore', '.gitignore', 'layout.yaml', '_index.base', '_gaps.md', 'README.md']);

/**
 * JSON the way Obsidian writes its own config: two-space indent, no trailing newline. Matching
 * it byte for byte is what keeps the nested repo clean after the app saves a file unchanged.
 * @param {unknown} value
 */
const obsidianJson = (value) => JSON.stringify(value, null, 2);

/**
 * Every core plugin switch as Obsidian 1.15 writes it on first launch, with Bases and Templates
 * on. Seeding the whole set, in its order, is what keeps a first launch from rewriting the file.
 */
const CORE_PLUGINS = {
  'file-explorer': true,
  'global-search': true,
  switcher: true,
  graph: true,
  backlink: true,
  canvas: true,
  'outgoing-link': true,
  'tag-pane': true,
  properties: true,
  'page-preview': true,
  'daily-notes': true,
  templates: true,
  'note-composer': true,
  'command-palette': true,
  'editor-status': true,
  bookmarks: true,
  outline: true,
  'word-count': true,
  'file-recovery': true,
  bases: true,
  footnotes: false,
  'slash-command': false,
  'zk-prefixer': false,
  'random-note': false,
  slides: false,
  'audio-recorder': false,
  workspaces: false,
  publish: false,
  sync: true,
  webviewer: false,
};

// ---------------------------------------------------------------------------------------------
// .bundleignore

/**
 * @typedef {object} Rule
 * @property {string} source    The line as written.
 * @property {string} pattern   The line with `!`, the leading `/` and the trailing `/` removed.
 * @property {boolean} negated
 * @property {boolean} dirOnly
 * @property {boolean} anchored  Matches from the vault root rather than at any depth.
 * @property {boolean} wildcard
 * @property {RegExp} regex     Tests a whole vault-relative path.
 */

/** @param {string} s */
const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/**
 * One gitignore glob as a regex body: `**` crosses directories, `*` and `?` do not.
 * @param {string} glob
 * @returns {string}
 */
function globBody(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') {
        out += '(?:.*\\/)?';
        i += 2;
      } else {
        out += '.*';
        i += 1;
      }
    } else if (ch === '*') out += '[^\\/]*';
    else if (ch === '?') out += '[^\\/]';
    else if (ch === '[') {
      const close = glob.indexOf(']', i + 1);
      if (close === -1) out += '\\[';
      else {
        out += `[${glob.slice(i + 1, close).replace(/^!/, '^')}]`;
        i = close;
      }
    } else out += reEscape(ch);
  }
  return out;
}

/**
 * @param {string} text  The contents of a .bundleignore.
 * @returns {Rule[]}
 */
export function parseIgnore(text) {
  /** @type {Rule[]} */
  const rules = [];
  for (const raw of text.split(/\r?\n/)) {
    const source = raw.trimEnd();
    if (!source || source.startsWith('#')) continue;
    let pattern = source;
    const negated = pattern.startsWith('!');
    if (negated) pattern = pattern.slice(1);
    const dirOnly = pattern.endsWith('/');
    if (dirOnly) pattern = pattern.slice(0, -1);
    // A slash anywhere but the end pins the rule to the root, exactly as git reads it.
    const anchored = pattern.includes('/');
    if (pattern.startsWith('/')) pattern = pattern.slice(1);
    if (!pattern) continue;
    const body = globBody(pattern);
    rules.push({
      source,
      pattern,
      negated,
      dirOnly,
      anchored,
      wildcard: /[*?[]/.test(pattern),
      regex: new RegExp(anchored ? `^${body}$` : `^(?:.*\\/)?${body}$`),
    });
  }
  return rules;
}

/**
 * What the rules say about one path. The last matching rule wins, as in git.
 * @param {Rule[]} rules @param {string} path  Vault-relative, `/`-separated. @param {boolean} isDir
 * @returns {'ignored' | 'included' | null}
 */
export function verdictFor(rules, path, isDir) {
  /** @type {'ignored' | 'included' | null} */
  let verdict = null;
  for (const rule of rules) {
    if (rule.dirOnly && !isDir) continue;
    if (rule.regex.test(path)) verdict = rule.negated ? 'included' : 'ignored';
  }
  return verdict;
}

/**
 * The rules as Obsidian's `userIgnoreFilters`. Obsidian takes path prefixes and `/regex/`
 * entries, never gitignore globs. A rule pinned to the root with no wildcard becomes a prefix.
 * Everything else becomes a regex, including a bare `node_modules/`: gitignore matches that at
 * any depth and a prefix would only hide the top-level one. A `!` rule has no Obsidian form.
 * @param {Rule[]} rules
 * @returns {{filters: string[], unconverted: string[]}}
 */
export function obsidianFilters(rules) {
  /** @type {string[]} */
  const filters = [];
  /** @type {string[]} */
  const unconverted = [];
  for (const rule of rules) {
    if (rule.negated) {
      unconverted.push(rule.source);
      continue;
    }
    if (rule.anchored && !rule.wildcard) {
      filters.push(rule.dirOnly ? `${rule.pattern}/` : rule.pattern);
      continue;
    }
    const head = rule.anchored ? '^' : '(^|\\/)';
    // A directory rule needs the slash after it; a file rule also covers a folder of that name.
    const tail = rule.dirOnly ? '\\/' : '(\\/|$)';
    filters.push(`/${head}${globBody(rule.pattern)}${tail}/`);
  }
  return { filters: [...new Set(filters)], unconverted };
}

/**
 * The nested repo's .gitignore. The rules pass through as written, since the syntax is git's
 * own. Obsidian's per-session workspace files are added, and so is each file over the size
 * ceiling, which no glob can express.
 * @param {string} ignoreText @param {string[]} oversized
 * @returns {string}
 */
export function gitignoreFor(ignoreText, oversized) {
  const rules = ignoreText
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l && !l.startsWith('#'));
  const out = [
    '# Generated from .bundleignore by `my-command-tools bundle sync-ignore`.',
    '# Edit .bundleignore, then run that command. Changes made here are overwritten.',
    ...rules,
    '',
    '# Per-session Obsidian UI state.',
    '.obsidian/workspace*.json',
  ];
  if (oversized.length > 0) {
    out.push('', '# Over the size ceiling at the last sync.');
    for (const path of oversized) out.push(`/${path.replace(/[\\*?[]/g, '\\$&')}`);
  }
  return `${out.join('\n')}\n`;
}

// ---------------------------------------------------------------------------------------------
// Walking the vault

/**
 * @typedef {{path: string, bytes: number, mtimeMs: number}} VaultFile
 * @typedef {{files: VaultFile[], ignored: Array<{path: string, dir: boolean}>, oversized: Array<{path: string, bytes: number}>}} Scan
 */

/**
 * Every file the rules let through. An ignored directory is recorded and never entered, so a
 * 1 GB `node_modules` costs one `lstat`. Symlinks are not followed.
 * @param {string} vault @param {Rule[]} rules @param {number} [ceiling]
 * @returns {Scan}
 */
export function scan(vault, rules, ceiling = SIZE_CEILING) {
  /** @type {Scan} */
  const out = { files: [], ignored: [], oversized: [] };
  if (!existsSync(vault)) return out;
  const pending = [''];
  while (pending.length > 0) {
    const dir = /** @type {string} */ (pending.pop());
    /** @type {string[]} */
    let names;
    try {
      names = readdirSync(join(vault, dir));
    } catch {
      continue;
    }
    for (const name of names) {
      const path = dir ? `${dir}/${name}` : name;
      let stat;
      try {
        stat = lstatSync(join(vault, path));
      } catch {
        continue;
      }
      const isDir = stat.isDirectory();
      // The nested repo's own store is never an entry, whatever the rules were edited to say.
      const verdict = path === '.git' ? 'ignored' : verdictFor(rules, path, isDir);
      if (verdict === 'ignored') out.ignored.push({ path, dir: isDir });
      else if (isDir) pending.push(path);
      else if (stat.size > ceiling && verdict !== 'included') out.oversized.push({ path, bytes: stat.size });
      else out.files.push({ path, bytes: stat.size, mtimeMs: stat.mtimeMs });
    }
  }
  out.files.sort((a, b) => a.path.localeCompare(b.path));
  out.ignored.sort((a, b) => a.path.localeCompare(b.path));
  out.oversized.sort((a, b) => a.path.localeCompare(b.path));
  return out;
}

/**
 * Bytes and file count under one path, for the `gc` report.
 * @param {string} root
 * @returns {{bytes: number, files: number}}
 */
function weigh(root) {
  let bytes = 0;
  let files = 0;
  const pending = [root];
  while (pending.length > 0) {
    const path = /** @type {string} */ (pending.pop());
    let stat;
    try {
      stat = lstatSync(path);
    } catch {
      continue;
    }
    if (!stat.isDirectory()) {
      bytes += stat.size;
      files += 1;
      continue;
    }
    try {
      for (const name of readdirSync(path)) pending.push(join(path, name));
    } catch {
      // Unreadable: it weighs what could be read.
    }
  }
  return { bytes, files };
}

/**
 * @param {string} vault @param {Scan} scanned @param {number} top
 */
function heaviest(vault, scanned, top) {
  const weighed = scanned.ignored
    .filter((entry) => entry.path !== '.git')
    .map((entry) => ({ path: entry.path, ...weigh(join(vault, entry.path)) }))
    .sort((a, b) => b.bytes - a.bytes);
  return {
    paths: weighed.slice(0, top),
    totalBytes: weighed.reduce((sum, entry) => sum + entry.bytes, 0),
    count: weighed.length,
  };
}

// ---------------------------------------------------------------------------------------------
// Frontmatter

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** @param {number} ms */
function dateOf(ms) {
  const d = new Date(ms);
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** @param {string} raw */
function scalar(raw) {
  const value = raw.trim();
  if (value.startsWith('"') && value.endsWith('"') && value.length > 1) {
    try {
      return String(JSON.parse(value));
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'") && value.length > 1) return value.slice(1, -1);
  return value;
}

/**
 * The frontmatter block as flat keys. Values are strings, or string arrays for a list written
 * inline (`[a, b]`) or as a block of `- item` lines. Nested maps are not read.
 * @param {string} text
 * @returns {Record<string, string | string[]> | null}  null when the file has no block.
 */
export function readFrontmatter(text) {
  const found = text.match(FRONTMATTER);
  if (!found) return null;
  /** @type {Record<string, string | string[]>} */
  const data = {};
  /** @type {string | null} */
  let listKey = null;
  for (const line of found[1].split(/\r?\n/)) {
    const item = line.match(/^\s+-\s+(.*)$/) ?? line.match(/^-\s+(.*)$/);
    if (item && listKey) {
      /** @type {string[]} */ (data[listKey]).push(scalar(item[1]));
      continue;
    }
    const pair = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!pair) continue;
    const [, key, rest] = pair;
    const value = rest.trim();
    listKey = null;
    if (value === '') {
      data[key] = [];
      listKey = key;
    } else if (value.startsWith('[') && value.endsWith(']')) {
      const inner = value.slice(1, -1).trim();
      data[key] = inner ? inner.split(',').map(scalar) : [];
    } else data[key] = scalar(value);
  }
  // A key with nothing after it and no list under it is an empty string, not an empty list.
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value) && value.length === 0 && !new RegExp(`^${key}:\\s*\\[`, 'm').test(found[1])) {
      data[key] = '';
    }
  }
  return data;
}

/** @param {string} value */
function yamlString(value) {
  const plain = /^[A-Za-z0-9][A-Za-z0-9 _./()+-]*$/.test(value) && !/^(true|false|null|yes|no|~)$/i.test(value);
  return plain && value === value.trim() ? value : JSON.stringify(value);
}

/** @param {string | string[] | boolean} value */
function yamlValue(value) {
  if (Array.isArray(value)) return `[${value.map(yamlString).join(', ')}]`;
  if (value === true || value === false) return String(value);
  return yamlString(value);
}

/**
 * Set frontmatter keys without touching the body. A file with no block gets one prepended.
 * @param {string} text
 * @param {Record<string, string | string[] | boolean>} fields
 * @param {boolean} onlyMissing  Leave a key the file already has exactly as it is.
 * @returns {string}
 */
export function writeFrontmatter(text, fields, onlyMissing) {
  const found = text.match(FRONTMATTER);
  if (!found) {
    const block = Object.entries(fields).map(([key, value]) => `${key}: ${yamlValue(value)}`);
    const gap = text === '' || text.startsWith('\n') || text.startsWith('\r\n') ? '' : '\n';
    return `---\n${block.join('\n')}\n---\n${gap}${text}`;
  }
  const lines = found[1].split(/\r?\n/);
  for (const [key, value] of Object.entries(fields)) {
    const at = lines.findIndex((line) => line.startsWith(`${key}:`));
    if (at === -1) {
      lines.push(`${key}: ${yamlValue(value)}`);
      continue;
    }
    if (onlyMissing) continue;
    // A block list under the key belongs to it and goes with it.
    let end = at + 1;
    while (end < lines.length && /^(\s+|-\s)/.test(lines[end])) end++;
    lines.splice(at, end - at, `${key}: ${yamlValue(value)}`);
  }
  return `---\n${lines.join('\n')}\n---\n${text.slice(found[0].length)}`;
}

/**
 * @param {string} text @param {string} path  Vault-relative.
 */
function titleOf(text, path) {
  const body = text.replace(FRONTMATTER, '');
  const heading = body.match(/^#\s+(.+?)\s*#*\s*$/m);
  if (heading) return heading[1].trim();
  const name = basename(path).replace(/\.md$/i, '');
  // `<slug>/index.md` is named for its folder.
  return name.toLowerCase() === 'index' && path.includes('/') ? basename(dirname(path)) : name;
}

/** @param {string} title */
export function slugOf(title) {
  return title
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
}

// ---------------------------------------------------------------------------------------------
// Layout

/**
 * `kinds: [a, b]` or a block list under `kinds:`.
 * @param {string} text @param {string} from  Named in the error.
 * @returns {string[]}
 */
export function parseLayout(text, from) {
  const data = readFrontmatter(`---\n${text.trimEnd()}\n---\n`);
  const kinds = data?.kinds;
  if (!Array.isArray(kinds) || kinds.length === 0) {
    throw new ToolkitError(`${from} declares no kinds — expected \`kinds: [research, plans, …]\``, { layout: from });
  }
  for (const kind of kinds) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(kind)) {
      throw new ToolkitError(
        `${from} names the kind ${JSON.stringify(kind)} — a kind is a folder name of lowercase letters, digits and hyphens`,
        { layout: from, kind },
      );
    }
  }
  return [...new Set(kinds)];
}

/**
 * @param {string} vault @param {string | undefined} given  `--layout`. @param {string} cwd
 * @returns {{source: string, kinds: string[], explicit: boolean}}
 */
export function layoutFor(vault, given, cwd) {
  if (given !== undefined) {
    if (Object.hasOwn(PRESETS, given)) {
      return { source: `preset:${given}`, kinds: PRESETS[/** @type {keyof typeof PRESETS} */ (given)], explicit: true };
    }
    const file = resolve(cwd, given);
    if (!existsSync(file)) {
      throw new UsageError(
        `--layout ${JSON.stringify(given)} is neither a preset (${Object.keys(PRESETS).join(', ')}) nor a file`,
        { layout: given },
      );
    }
    return { source: file, kinds: parseLayout(readFileSync(file, 'utf8'), file), explicit: true };
  }
  const own = join(vault, 'layout.yaml');
  if (existsSync(own)) return { source: own, kinds: parseLayout(readFileSync(own, 'utf8'), own), explicit: false };
  return { source: 'preset:default', kinds: DEFAULT_KINDS, explicit: false };
}

// ---------------------------------------------------------------------------------------------
// Scaffold content

/** @param {string[]} kinds */
const layoutYaml = (kinds) =>
  `# The kinds this vault files entries under. One folder and one template each.\nkinds: [${kinds.join(', ')}]\n`;

/** @param {string} kind */
const templateFor = (kind) =>
  `---\nkind: ${kind}\ntitle: "{{title}}"\ntags: []\nstatus: active\ncreated: {{date}}\nupdated: {{date}}\ncanonical: false\n---\n\n# {{title}}\n`;

const INDEX_BASE = `filters:
  and:
    - file.ext == "md"
    - '!file.inFolder("_templates")'
    - 'kind != null'
views:
  - type: table
    name: Active
    filters:
      and:
        - 'status == "active"'
    groupBy:
      property: kind
      direction: ASC
    order:
      - file.name
      - title
      - tags
      - status
      - updated
    sort:
      - property: updated
        direction: DESC
  - type: table
    name: Stale
    filters:
      and:
        - 'status == "stale"'
    groupBy:
      property: kind
      direction: ASC
    order:
      - file.name
      - title
      - tags
      - updated
    sort:
      - property: updated
        direction: DESC
  - type: table
    name: All
    groupBy:
      property: kind
      direction: ASC
    order:
      - file.name
      - title
      - tags
      - status
      - updated
      - canonical
    sort:
      - property: updated
        direction: DESC
`;

const GAPS = `---
title: Gaps
description: Friction this vault's tooling did not cover, one row per occurrence.
---

# Gaps

Append with \`my-command-tools bundle gap <path> "<text>"\`. A gap that keeps recurring is the evidence for building something beyond Obsidian and the CLI.

| Date | Gap |
|---|---|
`;

/** @param {string} name  The vault folder's name. @param {string[]} kinds */
const readmeFor = (name, kinds) => `# ${name}

A local scratch vault. It is not a source of truth unless a person cites a path in it.

Open this folder in Obsidian as a vault. \`_index.base\` lists every entry by kind.

## Agent contract

- Read from here only when a person cites a path in it or runs \`/use-bundle\`.
- \`context/\` holds the standing context every \`/use-bundle\` run loads, and so does any entry with \`pinned: true\` in its frontmatter.
- Write session artifacts with \`my-command-tools bundle new <this folder> <kind> "<title>" --body-file <file>\`. It creates \`<kind>/<slug>/index.md\` from \`_templates/<kind>.md\` and commits it.
- Commit an edit to an entry with \`my-command-tools bundle save <this folder> <entry path>\`.
- Kinds: ${kinds.map((kind) => `\`${kind}\``).join(', ')}.
- List entries with \`my-command-tools bundle ls <this folder>\`, and search them with \`my-command-tools bundle search <this folder> "<words>"\`.
- Log friction with \`my-command-tools bundle gap <this folder> "<what was missing>"\`.

## What is excluded

\`.bundleignore\` is the one hard-exclude list. After editing it, run \`my-command-tools bundle sync-ignore <this folder>\` to regenerate \`.gitignore\` and Obsidian's excluded files. Files over 50 MB are excluded unless a \`!\` rule names them.

## History

This folder is its own git repository with no remote. The toolkit commits what it writes, so \`git log\` here shows agent writes and \`git revert\` undoes one. Edits made in Obsidian are not committed automatically.
`;

/**
 * @typedef {object} Planned
 * @property {string} path
 * @property {string} content
 * @property {'create' | 'update' | 'unchanged'} action
 */

/**
 * `.obsidian/app.json` with the excluded-files list replaced and every other key kept.
 * @param {string} file @param {string[]} filters
 * @returns {{content: string, same: boolean}}
 */
function mergedAppJson(file, filters) {
  const existing = readJsonObject(file);
  const merged = { ...existing, userIgnoreFilters: filters };
  return {
    content: obsidianJson(merged),
    same: existing !== null && JSON.stringify(existing) === JSON.stringify(merged),
  };
}

/**
 * `.obsidian/core-plugins.json` with Bases and Templates on. Obsidian has written this file
 * both as an object of switches and, in older versions, as an array of enabled ids.
 * @param {string} file
 * @returns {{content: string, same: boolean}}
 */
function mergedCorePlugins(file) {
  const existing = existsSync(file) ? readJson(file) : undefined;
  const record = asRecord(existing);
  /** @type {unknown} */
  let merged = CORE_PLUGINS;
  if (Array.isArray(existing)) merged = [...new Set([...existing, 'templates', 'bases'])];
  else if (record) merged = { ...record, templates: true, bases: true };
  return {
    content: obsidianJson(merged),
    same: existing !== undefined && JSON.stringify(existing) === JSON.stringify(merged),
  };
}

/**
 * @param {string} file
 * @returns {Record<string, unknown> | null}  null when the file is absent.
 */
function readJsonObject(file) {
  if (!existsSync(file)) return null;
  const record = asRecord(readJson(file));
  if (!record) throw new ToolkitError(`${file} is not a JSON object`, { file });
  return record;
}

/**
 * @param {string} file
 * @returns {unknown}
 */
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new ToolkitError(`${file} is not valid JSON`, { file, cause: String(err) });
  }
}

/**
 * The two files derived from .bundleignore.
 * @param {string} vault @param {string} ignoreText @param {Scan} scanned
 * @returns {Planned[]}
 */
function derived(vault, ignoreText, scanned) {
  const oversized = scanned.oversized.map((entry) => entry.path);
  const { filters } = obsidianFilters(parseIgnore(ignoreText));
  const app = mergedAppJson(join(vault, '.obsidian', 'app.json'), [...filters, ...oversized]);
  const gitignore = gitignoreFor(ignoreText, oversized);
  const gitignoreFile = join(vault, '.gitignore');
  const appFile = join(vault, '.obsidian', 'app.json');
  return [
    {
      path: '.gitignore',
      content: gitignore,
      action: !existsSync(gitignoreFile)
        ? 'create'
        : readFileSync(gitignoreFile, 'utf8') === gitignore
          ? 'unchanged'
          : 'update',
    },
    {
      path: '.obsidian/app.json',
      content: app.content,
      action: !existsSync(appFile) ? 'create' : app.same ? 'unchanged' : 'update',
    },
  ];
}

/**
 * Every file `init` owns, with what it would do to each. A seeded file (templates, README, the
 * index view, the gap log) is written once and never overwritten: a person edits those.
 * @param {string} vault @param {{kinds: string[], explicit: boolean}} layout
 * @param {string} ignoreText @param {Scan} scanned
 * @returns {Planned[]}
 */
function scaffold(vault, layout, ignoreText, scanned) {
  /** @param {string} path @param {string} content @returns {Planned} */
  const seed = (path, content) => ({ path, content, action: existsSync(join(vault, path)) ? 'unchanged' : 'create' });

  const plugins = mergedCorePlugins(join(vault, '.obsidian', 'core-plugins.json'));
  const layoutFile = join(vault, 'layout.yaml');
  const layoutText = layoutYaml(layout.kinds);
  /** @type {Planned['action']} */
  let layoutAction = 'unchanged';
  if (!existsSync(layoutFile)) layoutAction = 'create';
  // Only an explicit --layout replaces a layout the vault already has.
  else if (layout.explicit && parseLayout(readFileSync(layoutFile, 'utf8'), layoutFile).join() !== layout.kinds.join())
    layoutAction = 'update';

  return [
    seed('.bundleignore', ignoreText),
    ...derived(vault, ignoreText, scanned),
    {
      path: '.obsidian/core-plugins.json',
      content: plugins.content,
      action: !existsSync(join(vault, '.obsidian', 'core-plugins.json'))
        ? 'create'
        : plugins.same
          ? 'unchanged'
          : 'update',
    },
    seed('.obsidian/templates.json', obsidianJson({ folder: '_templates' })),
    { path: 'layout.yaml', content: layoutText, action: layoutAction },
    ...layout.kinds.map((kind) => seed(`_templates/${kind}.md`, templateFor(kind))),
    seed('_index.base', INDEX_BASE),
    seed('_gaps.md', GAPS),
    seed('README.md', readmeFor(basename(vault), layout.kinds)),
  ];
}

/** @param {string} vault @param {Planned[]} planned */
function writePlanned(vault, planned) {
  for (const file of planned) {
    if (file.action === 'unchanged') continue;
    const target = join(vault, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.content);
  }
}

// ---------------------------------------------------------------------------------------------
// The parent repo, the nested repo, the registry

/**
 * Whether the repo the vault sits in ignores it. Asked from the vault's parent directory, so a
 * vault that already holds its own nested repo still answers for the repo around it.
 * @param {string} vault
 * @returns {{repo: string | null, ignored: boolean | null}}
 */
function parentOf(vault) {
  let dir = dirname(vault);
  while (!existsSync(dir) && dirname(dir) !== dir) dir = dirname(dir);
  let real;
  try {
    real = realpathSync(dir);
  } catch {
    return { repo: null, ignored: null };
  }
  const top = exec('git', ['rev-parse', '--show-toplevel'], { cwd: real });
  if (!top.ok) return { repo: null, ignored: null };
  const target = relative(dir, vault) || '.';
  // Two spellings of "ignored" are in common use. `tmp/` ignores the folder, and the trailing
  // slash is what lets git match it before the folder exists. `tmp/*` with `!tmp/.gitkeep`
  // ignores the contents and keeps the folder, so the folder itself reads as not ignored and
  // a file inside it is what has to be asked about.
  const ignored = [`${target}/`, `${target}/.bundleignore`].some(
    (path) => exec('git', ['check-ignore', '-q', '--', path], { cwd: real }).code === 0,
  );
  return { repo: top.stdout, ignored };
}

/**
 * Git in the nested repo. Signing is off and hooks are skipped for these commits only: this is
 * a remote-less scratch history, and a signing prompt per agent write would make it unusable.
 * @param {string} vault @param {string[]} args
 */
function git(vault, args) {
  return must('git', ['-C', vault, '-c', 'commit.gpgsign=false', ...args]);
}

/** @param {string} vault */
const hasRepo = (vault) => existsSync(join(vault, '.git'));

/**
 * Stage exactly these paths and commit them. Nothing else in the vault is ever swept in.
 * @param {string} vault @param {string[]} paths @param {string} message
 * @returns {string | null}  The short sha, or null when there was nothing to commit or no repo.
 */
function commitPaths(vault, paths, message) {
  if (!hasRepo(vault) || paths.length === 0) return null;
  git(vault, ['add', '-A', '--', ...paths]);
  const staged = exec('git', ['-C', vault, 'diff', '--cached', '--quiet', '--', ...paths]);
  if (staged.code === 0) return null;
  // A device with no git identity (a CI runner) still gets its history.
  const identified = exec('git', ['-C', vault, 'config', 'user.email']).ok;
  const identity = identified
    ? []
    : ['-c', 'user.name=my-command-tools', '-c', 'user.email=my-command-tools@localhost'];
  git(vault, [...identity, 'commit', '--quiet', '--no-verify', '-m', message, '--', ...paths]);
  return git(vault, ['rev-parse', '--short', 'HEAD']);
}

/** @param {NodeJS.ProcessEnv} [env] */
export function registryPath(env = process.env) {
  const override = (env.MY_COMMAND_BUNDLES_FILE ?? '').trim();
  if (override) return override;
  const config = (env.CLAUDE_CONFIG_DIR ?? '').trim() || join(homedir(), '.claude');
  return join(config, 'my-command', 'bundles.json');
}

/**
 * Record the vault device-wide so a later cross-repo tool can find every one.
 * @param {string} vault @param {string | null} repo
 * @returns {{path: string, added: boolean}}
 */
function register(vault, repo) {
  const path = registryPath();
  const existing = readJsonObject(path);
  const bundles = Array.isArray(existing?.bundles) ? existing.bundles : [];
  if (bundles.some((/** @type {any} */ entry) => entry?.path === vault)) return { path, added: false };
  bundles.push({ repo, path: vault, createdAt: new Date().toISOString() });
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify({ ...existing, bundles }, null, 2)}\n`);
  return { path, added: true };
}

// ---------------------------------------------------------------------------------------------
// Subverbs

/**
 * @param {string} vault
 * @returns {{text: string, rules: Rule[]}}
 */
export function ignoreOf(vault) {
  const file = join(vault, '.bundleignore');
  if (!existsSync(file)) {
    throw new ToolkitError(
      `${vault} is not a bundle — it has no .bundleignore. Run \`my-command-tools bundle init\` on it first`,
      {
        vault,
      },
    );
  }
  const text = readFileSync(file, 'utf8');
  return { text, rules: parseIgnore(text) };
}

/**
 * `--map <folder>=<kind>` as moves, validated before anything is touched.
 * @param {string} vault @param {string[]} given @param {string[]} kinds
 * @returns {Array<{from: string, to: string}>}
 */
function movesFor(vault, given, kinds) {
  return given.map((pair) => {
    const [folder, kind, ...extra] = pair.split('=');
    if (!folder || !kind || extra.length > 0 || folder.includes('/')) {
      throw new UsageError(`--map takes <folder>=<kind>, one top-level folder per flag — got ${JSON.stringify(pair)}`, {
        map: pair,
      });
    }
    if (!kinds.includes(kind)) {
      throw new UsageError(`--map ${pair}: ${JSON.stringify(kind)} is not a kind of this vault (${kinds.join(', ')})`, {
        map: pair,
        kinds,
      });
    }
    if (kinds.includes(folder))
      throw new UsageError(`--map ${pair}: ${folder}/ is already a kind folder`, { map: pair });
    const from = join(vault, folder);
    if (!existsSync(from) || !lstatSync(from).isDirectory()) {
      throw new ToolkitError(`--map ${pair}: ${folder}/ is not a folder in ${vault}`, { map: pair });
    }
    const to = `${kind}/${folder}`;
    if (existsSync(join(vault, to))) throw new ToolkitError(`--map ${pair}: ${to}/ already exists`, { map: pair });
    return { from: folder, to };
  });
}

/**
 * The Markdown files under a kind folder whose frontmatter is missing something `init` fills.
 * @param {string} vault @param {Scan} scanned @param {string[]} kinds
 * @param {Array<{from: string, to: string}>} moves
 */
function backfillFor(vault, scanned, kinds, moves) {
  /** @type {Array<{from: string, path: string, add: string[], fields: Record<string, string>, mtimeMs: number}>} */
  const out = [];
  for (const file of scanned.files) {
    if (!/\.md$/i.test(file.path) || !file.path.includes('/')) continue;
    const top = file.path.slice(0, file.path.indexOf('/'));
    const move = moves.find((m) => m.from === top);
    const path = move ? `${move.to}${file.path.slice(top.length)}` : file.path;
    const kind = path.slice(0, path.indexOf('/'));
    if (!kinds.includes(kind)) continue;
    const text = readFileSync(join(vault, file.path), 'utf8');
    const have = readFrontmatter(text) ?? {};
    const day = dateOf(file.mtimeMs);
    /** @type {Record<string, string>} */
    const wanted = { kind, title: titleOf(text, path), status: 'active', created: day, updated: day };
    /** @type {Record<string, string>} */
    const fields = {};
    for (const [key, value] of Object.entries(wanted)) if (!(key in have)) fields[key] = value;
    const add = Object.keys(fields);
    if (add.length > 0) out.push({ from: file.path, path, add, fields, mtimeMs: file.mtimeMs });
  }
  return out;
}

/**
 * @param {import('../cli.mjs').Ctx} ctx @param {string} vault
 */
function init(ctx, vault) {
  const target = str(ctx.flags.target) ?? 'obsidian';
  // Both targets read the same vault, so both scaffold the same files. `app` differs only in
  // what the caller opens afterwards: `bundle serve` rather than Obsidian.
  if (!TARGETS.includes(target)) {
    throw new UsageError(`--target takes ${TARGETS.join(' or ')} — got ${JSON.stringify(target)}`, { target });
  }

  const dryRun = bool(ctx.flags['dry-run']);
  const useGit = !bool(ctx.flags['no-git']);
  const parent = parentOf(vault);
  const layout = layoutFor(vault, str(ctx.flags.layout), ctx.cwd);
  const ignoreFile = join(vault, '.bundleignore');
  const ignoreText = existsSync(ignoreFile) ? readFileSync(ignoreFile, 'utf8') : DEFAULT_IGNORE;
  const rules = parseIgnore(ignoreText);
  const scanned = scan(vault, rules);
  const moves = movesFor(vault, list(ctx.flags.map), layout.kinds);
  const backfill = backfillFor(vault, scanned, layout.kinds, moves);
  const planned = scaffold(vault, layout, ignoreText, scanned);

  const folders = existsSync(vault)
    ? readdirSync(vault).filter((name) => {
        if (name.startsWith('.') || name.startsWith('_')) return false;
        return lstatSync(join(vault, name)).isDirectory() && verdictFor(rules, name, true) !== 'ignored';
      })
    : [];
  const unmapped = folders.filter((name) => !layout.kinds.includes(name) && !moves.some((m) => m.from === name)).sort();
  const missingKinds = layout.kinds.filter((kind) => !existsSync(join(vault, kind)));
  const initRepo = useGit && !hasRepo(vault);

  /** @param {Planned['action']} action */
  const paths = (action) => planned.filter((file) => file.action === action).map((file) => file.path);
  const blocked =
    parent.repo && parent.ignored === false
      ? `${vault} is not gitignored by ${parent.repo}. Add it to that repo's .gitignore first — a vault holds scratch and secrets-adjacent files that must never reach the parent repo`
      : null;

  const report = {
    subcommand: 'init',
    vault,
    dryRun,
    target,
    parent,
    blocked,
    layout: { source: layout.source, kinds: layout.kinds },
    git: { enabled: useGit, exists: hasRepo(vault), init: initRepo },
    create: [...paths('create'), ...missingKinds.map((kind) => `${kind}/`), ...(initRepo ? ['.git/'] : [])],
    update: paths('update'),
    unchanged: paths('unchanged'),
    unmapped,
    moves,
    backfill: backfill.map(({ path, add }) => ({ path, add })),
    heavy: heaviest(vault, scanned, 10),
    oversized: scanned.oversized,
    unconverted: obsidianFilters(rules).unconverted,
  };

  if (dryRun) return { ...report, applied: false };
  if (blocked) throw new ToolkitError(blocked, { subcommand: 'init', vault, parent });

  mkdirSync(vault, { recursive: true });
  if (initRepo) git(vault, ['init', '--quiet']);
  // The ignore files land before the first `git add`, so nothing excluded can be staged.
  writePlanned(
    vault,
    planned.filter((file) => file.path === '.bundleignore' || file.path === '.gitignore'),
  );
  // The pre-backfill state goes in first: without it a backfill would have nothing to revert to.
  const baseline = commitPaths(
    vault,
    backfill.map((entry) => entry.from),
    'bundle: baseline before frontmatter backfill',
  );

  for (const move of moves) {
    mkdirSync(dirname(join(vault, move.to)), { recursive: true });
    renameSync(join(vault, move.from), join(vault, move.to));
  }
  writePlanned(vault, planned);
  for (const kind of layout.kinds) mkdirSync(join(vault, kind), { recursive: true });
  for (const entry of backfill) {
    const file = join(vault, entry.path);
    writeFileSync(file, writeFrontmatter(readFileSync(file, 'utf8'), entry.fields, true));
    // The file's age is what `created` was read from; a backfill is not an edit.
    const when = new Date(entry.mtimeMs);
    utimesSync(file, when, when);
  }

  const committed = [
    ...planned.map((file) => file.path),
    ...backfill.map((entry) => entry.path),
    // A moved file's old path has to be staged as a deletion once the baseline tracked it.
    ...(baseline ? backfill.filter((entry) => entry.from !== entry.path).map((entry) => entry.from) : []),
  ];
  const commit = commitPaths(vault, committed, 'bundle: init');

  return {
    ...report,
    applied: true,
    git: { enabled: useGit, exists: hasRepo(vault), init: initRepo },
    commits: { baseline, init: commit },
    registry: register(vault, parent.repo),
  };
}

/** @param {string} vault */
function syncIgnore(vault) {
  const { text, rules } = ignoreOf(vault);
  const scanned = scan(vault, rules);
  const planned = derived(vault, text, scanned);
  writePlanned(vault, planned);
  return {
    subcommand: 'sync-ignore',
    vault,
    rules: rules.length,
    written: planned.filter((file) => file.action !== 'unchanged').map((file) => file.path),
    unchanged: planned.filter((file) => file.action === 'unchanged').map((file) => file.path),
    oversized: scanned.oversized,
    unconverted: obsidianFilters(rules).unconverted,
    commit: commitPaths(vault, ['.bundleignore', ...planned.map((file) => file.path)], 'bundle: sync-ignore'),
  };
}

/**
 * @param {import('../cli.mjs').Ctx} ctx @param {string} vault @param {string[]} rest
 */
function create(ctx, vault, rest) {
  const [kind, ...words] = rest;
  const title = words.join(' ').trim();
  if (!kind || !title)
    throw new UsageError('bundle new needs <path> <kind> <title>', { subcommand: 'new', kind, title });
  ignoreOf(vault);
  const { kinds } = layoutFor(vault, undefined, ctx.cwd);
  if (!kinds.includes(kind)) {
    throw new ToolkitError(`${JSON.stringify(kind)} is not a kind of this vault — it has ${kinds.join(', ')}`, {
      subcommand: 'new',
      kind,
      kinds,
    });
  }
  const slug = slugOf(title);
  if (!slug)
    throw new UsageError(`the title ${JSON.stringify(title)} has no letters or digits to name a folder with`, {
      title,
    });
  const path = `${kind}/${slug}/index.md`;
  const file = join(vault, path);
  if (existsSync(file)) {
    throw new ToolkitError(`${path} already exists — pick another title, or edit that entry`, {
      subcommand: 'new',
      path,
    });
  }

  const templateFile = join(vault, '_templates', `${kind}.md`);
  const template = existsSync(templateFile) ? readFileSync(templateFile, 'utf8') : templateFor(kind);
  const day = dateOf(Date.now());
  // The template's own placeholders are the ones Obsidian's Templates plugin fills, so one file
  // serves both. The title is then set as data: a title with a quote in it cannot break YAML.
  const tags = list(ctx.flags.tag)
    .flatMap((tag) => tag.split(','))
    .map((tag) => tag.trim())
    .filter(Boolean);
  const source = str(ctx.flags.source);
  /** @type {Record<string, string | string[] | boolean>} */
  const fields = { kind, title, tags, created: day, updated: day };
  if (source) fields.source = source;
  if (bool(ctx.flags.pinned)) fields.pinned = true;
  const bodyFile = inputFile(ctx, str(ctx.flags['body-file']), '--body-file');
  // Every input is checked before the entry folder exists, so a refusal leaves nothing behind.
  const attach = list(ctx.flags.attach).map((given) => inputFile(ctx, given, '--attach'));
  const names = attach.map((from) => basename(/** @type {string} */ (from)));
  const clash = names.find((name, i) => name === 'index.md' || names.indexOf(name) !== i);
  if (clash) {
    throw new UsageError(`--attach ${clash}: two files would land at ${kind}/${slug}/${clash}`, { attach: clash });
  }
  const attached = names.map((name) => `${kind}/${slug}/${name}`);
  // Refuse an attachment .bundleignore would hide from every reader.
  const hidden = attached.filter((rel) => verdictFor(ignoreOf(vault).rules, rel, false) === 'ignored');
  if (hidden.length > 0) {
    throw new ToolkitError(`.bundleignore excludes ${hidden.join(', ')} — rename it or add a \`!\` rule`, {
      subcommand: 'new',
      path,
      hidden,
    });
  }

  let text = template.replaceAll('{{title}}', title).replaceAll('{{date}}', day);
  if (bodyFile) text = withBody(text, readFileSync(bodyFile, 'utf8'), title);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, writeFrontmatter(text, fields, false));
  for (const [i, from] of attach.entries()) copyFileSync(/** @type {string} */ (from), join(dirname(file), names[i]));

  return {
    subcommand: 'new',
    vault,
    path,
    file,
    kind,
    title,
    tags,
    attached,
    commit: commitPaths(vault, [path, ...attached], `bundle: new ${kind} — ${title}`),
  };
}

/**
 * A file a flag names, resolved against the caller's directory, or undefined when not given.
 * @param {import('../cli.mjs').Ctx} ctx @param {string | undefined} given @param {string} flag
 */
function inputFile(ctx, given, flag) {
  if (given === undefined) return undefined;
  const file = isAbsolute(given) ? given : resolve(ctx.cwd, given);
  if (!existsSync(file) || !lstatSync(file).isFile()) {
    throw new UsageError(`${flag} ${JSON.stringify(given)} is not a file`, { [flag.slice(2)]: given });
  }
  return file;
}

/**
 * A Markdown file with its body replaced and its frontmatter kept. A body with a frontmatter
 * block of its own loses that block, and one with no H1 gets the title as one.
 * @param {string} text @param {string} body @param {string} title
 */
function withBody(text, body, title) {
  const head = text.match(FRONTMATTER)?.[0] ?? '';
  const own = body.replace(FRONTMATTER, '').replace(/^\s*\n/, '');
  const titled = /^#\s+\S/m.test(own) ? own : `# ${title}\n\n${own}`;
  return `${head}${head ? '\n' : ''}${titled.endsWith('\n') ? titled : `${titled}\n`}`;
}

/**
 * Commit an edit to one Markdown entry and stamp `updated`. Only that file is staged.
 * @param {import('../cli.mjs').Ctx} ctx @param {string} vault @param {string[]} rest
 */
function save(ctx, vault, rest) {
  const [given] = rest;
  if (!given) throw new UsageError('bundle save needs <path> <entry>', { subcommand: 'save' });
  const path = (isAbsolute(given) ? relative(vault, given) : given).split('\\').join('/');
  if (!/\.md$/i.test(path)) throw new UsageError(`${path} is not a Markdown entry`, { subcommand: 'save', path });
  if (!readable(vault, path)) {
    // One answer for missing, ignored and out-of-vault alike, as the browser UI gives.
    throw new ToolkitError(`${path} is not an entry of this vault`, { subcommand: 'save', path });
  }
  const file = join(vault, path);
  const bodyFile = inputFile(ctx, str(ctx.flags['body-file']), '--body-file');
  let text = readFileSync(file, 'utf8');
  const title = asText(readFrontmatter(text)?.title) || titleOf(text, path);
  if (bodyFile) text = withBody(text, readFileSync(bodyFile, 'utf8'), title);
  const day = dateOf(Date.now());
  writeFileSync(file, writeFrontmatter(text, { updated: day }, false));
  return {
    subcommand: 'save',
    vault,
    path,
    file,
    title,
    updated: day,
    commit: commitPaths(vault, [path], `bundle: save — ${title}`),
  };
}

/** @param {string | string[] | undefined} value */
const asText = (value) => (Array.isArray(value) ? value.join(', ') : (value ?? null));

/**
 * Every entry, Markdown ones with their frontmatter. The vault's own machinery is left out.
 * @param {string} vault @param {string[]} kinds @param {Scan} scanned
 */
export function entries(vault, kinds, scanned) {
  const now = Date.now();
  return scanned.files
    .filter((file) => {
      if (file.path.startsWith('.obsidian/') || file.path.startsWith('_templates/')) return false;
      // A dotfile such as `.gitkeep` keeps a folder in place; it is not something anyone wrote.
      if (basename(file.path).startsWith('.')) return false;
      return !CONTROL.has(file.path);
    })
    .map((file) => {
      const top = file.path.includes('/') ? file.path.slice(0, file.path.indexOf('/')) : null;
      const folderKind = top && kinds.includes(top) ? top : null;
      const markdown = /\.md$/i.test(file.path);
      // A file that is not Markdown has no frontmatter and no sidecar: it is listed by path.
      const data = markdown ? (readFrontmatter(readFileSync(join(vault, file.path), 'utf8')) ?? {}) : {};
      const updated = asText(data.updated) || dateOf(file.mtimeMs);
      const age = Date.parse(updated);
      /** @type {string[]} */
      let tags = [];
      if (Array.isArray(data.tags)) tags = data.tags;
      else if (data.tags) tags = [data.tags];
      return {
        path: file.path,
        markdown,
        kind: asText(data.kind) || folderKind,
        title: asText(data.title),
        tags,
        status: asText(data.status),
        source: asText(data.source),
        created: asText(data.created),
        updated,
        canonical: data.canonical === 'true',
        pinned: data.pinned === 'true',
        days: Number.isNaN(age) ? null : Math.max(0, Math.floor((now - age) / 86_400_000)),
        bytes: file.bytes,
      };
    });
}

/**
 * @param {string | undefined} given @param {string} flag
 * @returns {number | undefined}
 */
function count(given, flag) {
  if (given === undefined) return undefined;
  const n = Number(given);
  if (!Number.isInteger(n) || n < 0)
    throw new UsageError(`--${flag} takes a whole number — got ${JSON.stringify(given)}`);
  return n;
}

/**
 * @param {import('../cli.mjs').Ctx} ctx @param {string} vault
 */
function ls(ctx, vault) {
  const { rules } = ignoreOf(vault);
  const { kinds } = layoutFor(vault, undefined, ctx.cwd);
  const kind = str(ctx.flags.kind);
  const status = str(ctx.flags.status);
  const tag = str(ctx.flags.tag);
  const stale = count(str(ctx.flags.stale), 'stale');
  const pinned = bool(ctx.flags.pinned);
  const found = entries(vault, kinds, scan(vault, rules)).filter((entry) => {
    if (pinned && !entry.pinned) return false;
    if (kind && entry.kind !== kind) return false;
    if (status && entry.status !== status) return false;
    if (tag && !entry.tags.includes(tag)) return false;
    if (stale !== undefined && (entry.days === null || entry.days < stale)) return false;
    return true;
  });
  return { subcommand: 'ls', vault, count: found.length, entries: found };
}

/** Files the search reads. Larger ones are skipped rather than read into memory. */
const SEARCH_LIMIT = 1024 * 1024;

/** @param {Buffer} bytes */
export const isText = (bytes) => !bytes.subarray(0, 8192).includes(0);

/**
 * Full-text search over the entries `ls` lists, case-insensitive, one snippet per file. The
 * CLI and the browser UI both call this, so neither can reach a file the other cannot.
 * @param {string} vault @param {string} query @param {number} [limit]
 */
export function searchVault(vault, query, limit = Number.POSITIVE_INFINITY) {
  const needle = query.toLowerCase();
  const { rules } = ignoreOf(vault);
  const { kinds } = layoutFor(vault, undefined, vault);
  /** @type {Array<{path: string, title: string | null, kind: string | null, updated: string, days: number | null, bytes: number, line: number, snippet: string}>} */
  const hits = [];
  for (const entry of entries(vault, kinds, scan(vault, rules))) {
    if (hits.length >= limit) break;
    if (entry.bytes > SEARCH_LIMIT) continue;
    const raw = readFileSync(join(vault, entry.path));
    if (!isText(raw)) continue;
    const lines = raw.toString('utf8').split(/\r?\n/);
    const at = lines.findIndex((line) => line.toLowerCase().includes(needle));
    if (at === -1) continue;
    hits.push({
      path: entry.path,
      title: entry.title,
      kind: entry.kind,
      updated: entry.updated,
      days: entry.days,
      bytes: entry.bytes,
      line: at + 1,
      snippet: lines[at].trim().slice(0, 240),
    });
  }
  return { query, hits };
}

/**
 * @param {import('../cli.mjs').Ctx} ctx @param {string} vault @param {string[]} rest
 */
function search(ctx, vault, rest) {
  const query = rest.join(' ').trim();
  if (!query) throw new UsageError('bundle search needs <path> <query>', { subcommand: 'search' });
  const limit = count(str(ctx.flags.limit), 'limit');
  const found = searchVault(vault, query, limit);
  return { subcommand: 'search', vault, ...found, count: found.hits.length };
}

/**
 * How a registered vault is named across repos. Most vaults are a folder called `tmp`, so the
 * folder name alone says nothing; `<repo folder>/<vault folder>` does.
 * @param {{path: string, repo: string | null}} entry
 */
export function vaultLabel(entry) {
  return entry.repo ? `${basename(entry.repo)}/${basename(entry.path)}` : basename(entry.path);
}

/**
 * Whether a `--vault` selector names this vault: its path, its label, its folder name, or the
 * folder name of the repo it belongs to.
 * @param {{path: string, repo: string | null}} entry @param {string} selector @param {string} cwd
 */
function selects(entry, selector, cwd) {
  if (selector === vaultLabel(entry) || selector === basename(entry.path)) return true;
  if (entry.repo && selector === basename(entry.repo)) return true;
  return real(isAbsolute(selector) ? selector : resolve(cwd, selector)) === real(entry.path);
}

/**
 * `search --all` and `search --vault a,b`: the same per-vault search over several registered
 * vaults, each hit tagged with where it came from. Opt-in only; a plain `search <path>` never
 * reaches here. A vault that cannot be searched is reported, never an error, so one stale
 * registry row cannot fail the rest.
 * @param {import('../cli.mjs').Ctx} ctx @param {string[]} words
 */
function searchAcross(ctx, words) {
  const all = bool(ctx.flags.all);
  const selectors = list(ctx.flags.vault)
    .flatMap((given) => given.split(','))
    .map((given) => given.trim())
    .filter(Boolean);
  if (all && selectors.length > 0) {
    throw new UsageError('bundle search takes --all or --vault, not both', { subcommand: 'search' });
  }
  const query = words.join(' ').trim();
  if (!query) {
    throw new UsageError('bundle search --all|--vault needs <query>, with no <path>', { subcommand: 'search' });
  }
  const limit = count(str(ctx.flags.limit), 'limit');
  const registered = registeredVaults();
  const chosen = all ? registered : registered.filter((entry) => selectors.some((s) => selects(entry, s, ctx.cwd)));
  const unknown = selectors.filter((s) => !registered.some((entry) => selects(entry, s, ctx.cwd)));

  /** @type {Array<{name: string, path: string, repo: string | null, count: number}>} */
  const searched = [];
  /** @type {Array<{name: string, path: string, repo: string | null, reason: string}>} */
  const skipped = [];
  /** @type {Array<Record<string, unknown>>} */
  const hits = [];
  for (const entry of chosen) {
    const name = vaultLabel(entry);
    const reason = !existsSync(entry.path)
      ? 'missing'
      : !existsSync(join(entry.path, '.bundleignore'))
        ? 'no .bundleignore'
        : null;
    if (reason) {
      skipped.push({ name, path: entry.path, repo: entry.repo, reason });
      continue;
    }
    const found = searchVault(entry.path, query, limit);
    searched.push({ name, path: entry.path, repo: entry.repo, count: found.hits.length });
    for (const hit of found.hits) hits.push({ vault: name, vaultPath: entry.path, repo: entry.repo, ...hit });
  }
  return {
    subcommand: 'search',
    scope: all ? 'all' : 'named',
    query,
    vaults: searched,
    skipped,
    unknown,
    hits,
    count: hits.length,
  };
}

/**
 * The main checkout's top level for any worktree of a repo, so a vault registered from the
 * main checkout is found from a linked worktree too.
 * @param {string} cwd
 * @returns {{top: string | null, main: string | null}}
 */
function repoOf(cwd) {
  const top = exec('git', ['rev-parse', '--show-toplevel'], { cwd });
  if (!top.ok) return { top: null, main: null };
  const common = exec('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd });
  const main = common.ok && basename(common.stdout) === '.git' ? dirname(common.stdout) : top.stdout;
  return { top: top.stdout, main };
}

/** @param {string} path */
function real(path) {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/**
 * The registered vaults that belong to the repo around the working directory, or that hold it.
 * @param {import('../cli.mjs').Ctx} ctx @param {string | undefined} given  A vault name or path.
 */
function where(ctx, given) {
  const cwd = real(ctx.cwd);
  const { top, main } = existsSync(cwd) ? repoOf(cwd) : { top: null, main: null };
  const repos = new Set([top, main].filter(Boolean).map((p) => real(/** @type {string} */ (p))));
  /** @param {string} parent @param {string} child */
  const holds = (parent, child) => child === parent || child.startsWith(`${parent}/`);
  const vaults = registeredVaults()
    .map((entry) => ({ ...entry, path: real(entry.path) }))
    .filter((entry) => (entry.repo && repos.has(real(entry.repo))) || holds(entry.path, cwd))
    .map((entry) => ({
      name: basename(entry.path),
      path: entry.path,
      repo: entry.repo,
      bundle: existsSync(join(entry.path, '.bundleignore')),
      readme: existsSync(join(entry.path, 'README.md')) ? join(entry.path, 'README.md') : null,
    }));
  let picked = vaults.filter((entry) => entry.bundle);
  if (given) {
    const path = real(isAbsolute(given) ? given : resolve(ctx.cwd, given));
    picked = picked.filter((entry) => entry.path === path || entry.name === given);
  }
  return {
    subcommand: 'where',
    cwd,
    repo: main ?? top,
    given: given ?? null,
    vaults,
    vault: picked.length === 1 ? picked[0].path : null,
    ambiguous: picked.length > 1,
  };
}

/**
 * @param {string} vault @param {string[]} rest
 */
function gap(vault, rest) {
  const text = rest.join(' ').trim();
  if (!text) throw new UsageError('bundle gap needs <path> "<text>"', { subcommand: 'gap' });
  ignoreOf(vault);
  const file = join(vault, '_gaps.md');
  if (!existsSync(file)) writeFileSync(file, GAPS);
  const day = dateOf(Date.now());
  // One row per gap: a pipe or a newline in the text would otherwise split the table.
  const cell = text.replace(/\r?\n/g, ' ').replaceAll('|', '\\|');
  const current = readFileSync(file, 'utf8');
  writeFileSync(file, `${current}${current.endsWith('\n') ? '' : '\n'}| ${day} | ${cell} |\n`);
  return {
    subcommand: 'gap',
    vault,
    file,
    date: day,
    text,
    commit: commitPaths(vault, ['_gaps.md'], `bundle: gap — ${cell.slice(0, 60)}`),
  };
}

/**
 * What `gc` reports, shared with the browser UI so the two cannot disagree.
 * @param {string} vault @param {string[]} kinds @param {Scan} scanned @param {number} top
 * @param {number} stale
 */
export function gcReport(vault, kinds, scanned, top, stale) {
  return {
    vault,
    // Stated in the payload because it is the verb's whole contract: this is a report.
    deleted: 0,
    ignored: heaviest(vault, scanned, top),
    oversized: scanned.oversized,
    staleDays: stale,
    stale: entries(vault, kinds, scanned)
      .filter((entry) => entry.days !== null && entry.days >= stale)
      .map((entry) => ({ path: entry.path, updated: entry.updated, days: entry.days })),
  };
}

/**
 * @param {import('../cli.mjs').Ctx} ctx @param {string} vault
 */
function gc(ctx, vault) {
  const { rules } = ignoreOf(vault);
  const { kinds } = layoutFor(vault, undefined, ctx.cwd);
  const top = count(str(ctx.flags.top), 'top') ?? 10;
  const stale = count(str(ctx.flags.stale), 'stale') ?? 30;
  return { subcommand: 'gc', ...gcReport(vault, kinds, scan(vault, rules), top, stale) };
}

// ---------------------------------------------------------------------------------------------
// The read side the browser UI shares with `ls`, `gap` and `gc`

/**
 * The rows of `_gaps.md`, oldest first.
 * @param {string} vault
 * @returns {Array<{date: string, text: string}>}
 */
export function gapRows(vault) {
  const file = join(vault, '_gaps.md');
  if (!existsSync(file)) return [];
  /** @type {Array<{date: string, text: string}>} */
  const rows = [];
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const row = line.match(/^\|\s*(\d{4}-\d\d-\d\d)\s*\|\s*(.*?)\s*\|\s*$/);
    if (row) rows.push({ date: row[1], text: row[2].replaceAll('\\|', '|') });
  }
  return rows;
}

/**
 * Commits in the nested repo, newest first: the whole vault, or the ones that touched one path.
 * Empty rather than an error for a vault with no repo or no commits yet.
 * @param {string} vault @param {string | null} path @param {number} limit
 * @returns {Array<{sha: string, date: string, author: string, subject: string}>}
 */
export function history(vault, path, limit) {
  if (!hasRepo(vault)) return [];
  const args = ['-C', vault, 'log', `-${limit}`, '--format=%h%x09%aI%x09%an%x09%s'];
  if (path) args.push('--follow', '--', path);
  const r = exec('git', args);
  if (!r.ok) return [];
  return r.stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [sha, date, author, ...subject] = line.split('\t');
      return { sha, date, author, subject: subject.join('\t') };
    });
}

/**
 * Every vault the device registry records, in registration order.
 * @returns {Array<{path: string, repo: string | null, createdAt: string | null}>}
 */
export function registeredVaults() {
  const existing = readJsonObject(registryPath());
  const bundles = Array.isArray(existing?.bundles) ? existing.bundles : [];
  /** @type {Array<{path: string, repo: string | null, createdAt: string | null}>} */
  const out = [];
  for (const raw of bundles) {
    const entry = asRecord(raw);
    if (!entry?.path) continue;
    out.push({
      path: String(entry.path),
      repo: entry.repo ? String(entry.repo) : null,
      createdAt: entry.createdAt ? String(entry.createdAt) : null,
    });
  }
  return out;
}

/**
 * Everything the UI shows for one vault, read the same way `ls`, `gap` and `gc` read it.
 * @param {string} vault
 */
export function snapshot(vault) {
  const { rules } = ignoreOf(vault);
  const { kinds } = layoutFor(vault, undefined, vault);
  const scanned = scan(vault, rules);
  return {
    vault,
    name: basename(vault),
    kinds,
    git: hasRepo(vault),
    entries: entries(vault, kinds, scanned),
    gaps: gapRows(vault),
    gc: gcReport(vault, kinds, scanned, 20, 30),
    commits: history(vault, null, 50),
    unconverted: obsidianFilters(rules).unconverted,
  };
}

/**
 * The file at one vault-relative path, or null unless the ignore-filtered walk lists it
 * exactly, which also rules out `..` and anything outside the vault.
 * @param {string} vault @param {string} path
 * @returns {VaultFile | null}
 */
export function readable(vault, path) {
  const { rules } = ignoreOf(vault);
  return scan(vault, rules).files.find((file) => file.path === path) ?? null;
}

/**
 * Run the browser UI in the foreground until it is signalled. The server lives in its own
 * module and is loaded only here, so every other subverb starts without it.
 * @param {import('../cli.mjs').Ctx} ctx @param {string | undefined} given
 */
async function serveVaults(ctx, given) {
  const extra = given ? [isAbsolute(given) ? resolve(given) : resolve(ctx.cwd, given)] : [];
  const vaults = [...new Set([...extra, ...registeredVaults().map((entry) => entry.path)])];
  if (vaults.length === 0) {
    throw new UsageError('no vault to serve — pass a <path>, or run `bundle init` on one first so it is registered', {
      subcommand: 'serve',
    });
  }
  const requested = count(str(ctx.flags.port) ?? process.env.PORT, 'port');
  const { startServer } = await import('../lib/bundle-server.mjs');
  const server = await startServer(vaults, requested ?? DEFAULT_PORT);
  // Printed before the wait: `app start` reads the port from this line.
  process.stdout.write(`bundle ui listening on ${server.url}\n`);
  if (bool(ctx.flags.open)) exec('open', [server.url]);
  await new Promise((done) => {
    for (const signal of /** @type {NodeJS.Signals[]} */ (['SIGTERM', 'SIGINT'])) process.once(signal, done);
  });
  await server.close();
  return { subcommand: 'serve', url: server.url, vaults, stopped: true };
}

/**
 * @param {import('../cli.mjs').Ctx} ctx
 */
export function run(ctx) {
  const [sub, given, ...rest] = ctx.positionals;
  const known = ['init', 'sync-ignore', 'where', 'new', 'save', 'ls', 'search', 'gap', 'gc', 'serve'];
  if (!sub || !known.includes(sub)) {
    throw new UsageError(`unknown subcommand ${JSON.stringify(sub ?? '')} — expected ${known.join(', ')}`, {
      subcommand: String(sub ?? ''),
    });
  }
  // These two read the registry rather than one vault, so neither requires a path.
  if (sub === 'serve') return serveVaults(ctx, given);
  if (sub === 'where') return where(ctx, given);
  // Across vaults, every positional is the query: there is no one <path> to name.
  if (sub === 'search' && (bool(ctx.flags.all) || list(ctx.flags.vault).length > 0)) {
    return searchAcross(
      ctx,
      [given, ...rest].filter((word) => word !== undefined),
    );
  }
  if (!given) throw new UsageError(`bundle ${sub} needs the vault <path>, such as ./tmp`, { subcommand: sub });
  const vault = isAbsolute(given) ? resolve(given) : resolve(ctx.cwd, given);

  if (sub === 'init') return init(ctx, vault);
  if (sub === 'sync-ignore') return syncIgnore(vault);
  if (sub === 'new') return create(ctx, vault, rest);
  if (sub === 'save') return save(ctx, vault, rest);
  if (sub === 'ls') return ls(ctx, vault);
  if (sub === 'search') return search(ctx, vault, rest);
  if (sub === 'gap') return gap(vault, rest);
  return gc(ctx, vault);
}
