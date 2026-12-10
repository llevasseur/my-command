// `artifact` — the /artifact store: one directory of HTML files and the index that says which of
// them are throwaway and when they go.
//
// The store replaces writing to `$TMPDIR`, which macOS empties after a few days unused, without
// warning and with no way to hold on to a page worth keeping. Here a page has a stated expiry, a
// banner that names it, and one command that keeps it. Expiry is enforced by `gc`, which /artifact
// runs at the start of every build, so nothing runs in the background.
//
// The store lives under ~/.claude (or $CLAUDE_CONFIG_DIR) for the same reason the /cp stash does:
// nothing is written into the repository the session is in, and every call is one allowlisted
// `my-command-tools` command.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { bool, list as listOf, str } from '../lib/flags.mjs';
import { asRecord } from '../lib/json.mjs';
import { ToolkitError } from '../lib/proc.mjs';

export const usage = `artifact <new|list|keep|extend|gc> [<slug or words>] [options]

Own the /artifact store: <slug>.html files and one index.json under ~/.claude/my-command/artifacts.

  artifact new --subject <text> [--slug <slug>] [--from <source>]... [--ttl <dur> | --out <path>]
      Register the artifact a build is about to write, and answer with the path to write it to,
      its expiry, and the command that keeps it. Without --out it is throwaway: the file goes in
      the store and expires after --ttl (default 7d). With --out it is durable: the file goes to
      that path (a .html file, or a directory that receives index.html) and never expires. A slug
      already taken gets a numeric suffix rather than overwriting an earlier page.

  artifact list [--all]
      Every entry, newest first, with whether its file exists and when it expires. Expired
      entries that gc has not removed yet are listed only with --all.

  artifact keep <slug | words from its subject> [--out <path>]
      Clear the entry's expiry so gc never removes it. With --out the file also moves to that
      durable path; without it the kept file stays in the store.

  artifact extend <slug | words from its subject> [--by <dur>]
      Push a throwaway entry's expiry out by --by (default 7d), counted from now or from its
      current expiry, whichever is later.

  artifact gc [--dry-run]
      Delete every expired throwaway file and drop its entry. A kept entry is never touched, and
      nothing outside the store directory is ever deleted.

A duration is a number and a unit: 30m, 12h, 7d, 2w. Words match an entry when every one of them
appears in its slug or subject; more than one match is refused with the candidates listed.`;

/** The default lifetime of a throwaway artifact. */
export const DEFAULT_TTL = '7d';

const UNITS = /** @type {const} */ ({ m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 });

/**
 * @typedef {object} Entry
 * @property {string} slug
 * @property {string} subject
 * @property {string} created   ISO timestamp.
 * @property {string | null} expires  ISO timestamp, or null when the artifact is kept.
 * @property {string} path      Absolute path of the HTML file.
 * @property {string[]} from    The --from sources the build read.
 */

/**
 * The store directory. `$CLAUDE_CONFIG_DIR` wins where it is set, as for every other install path.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function storeDir(env = process.env) {
  const configured = (env.CLAUDE_CONFIG_DIR ?? '').trim();
  return join(configured || join(homedir(), '.claude'), 'my-command', 'artifacts');
}

/**
 * Milliseconds in a duration such as `7d`.
 * @param {string} text
 * @returns {number}
 */
export function parseDuration(text) {
  const m = /^(\d+)\s*([mhdw])$/.exec(String(text).trim());
  const n = m ? Number(m[1]) : 0;
  if (!m || n <= 0) {
    throw new ToolkitError(
      `duration ${JSON.stringify(text)} is not one — write a number and a unit: 30m, 12h, 7d, 2w`,
      {
        duration: text,
      },
    );
  }
  return n * UNITS[/** @type {keyof typeof UNITS} */ (m[2])];
}

/**
 * A slug from a subject: lowercase words joined by hyphens, short enough to read in a path.
 * @param {string} text
 * @returns {string}
 */
export function slugify(text) {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return slug || 'artifact';
}

/** @param {string} dir */
const indexPath = (dir) => join(dir, 'index.json');

/**
 * The index, or an empty one when there is none yet. An index that is not valid JSON is refused
 * rather than overwritten, because writing over it would forget every kept artifact.
 * @param {string} dir
 * @returns {Entry[]}
 */
export function readIndex(dir) {
  const path = indexPath(dir);
  if (!existsSync(path)) return [];
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new ToolkitError(`${path} is not valid JSON — fix or remove it; nothing was changed`, {
      index: path,
      reason: err instanceof Error ? err.message : String(err),
    });
  }
  const artifacts = asRecord(parsed)?.artifacts;
  return (Array.isArray(artifacts) ? artifacts : []).map(toEntry).filter((e) => e !== null);
}

/**
 * One index row decoded into an entry, or null for a row with no slug or path to act on.
 * @param {unknown} raw
 * @returns {Entry | null}
 */
function toEntry(raw) {
  const r = asRecord(raw);
  if (!r?.slug || !r.path) return null;
  return {
    slug: String(r.slug),
    subject: String(r.subject ?? ''),
    created: String(r.created ?? ''),
    expires: r.expires === null || r.expires === undefined ? null : String(r.expires),
    path: String(r.path),
    from: Array.isArray(r.from) ? r.from.map(String) : [],
  };
}

/**
 * Write the index through a temporary file, so a crash mid-write cannot leave half of it.
 * @param {string} dir @param {Entry[]} entries
 */
function writeIndex(dir, entries) {
  mkdirSync(dir, { recursive: true });
  const path = indexPath(dir);
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ artifacts: entries }, null, 2)}\n`);
  renameSync(tmp, path);
}

/**
 * Where a durable --out lands: a path ending in .html is the file, anything else a directory
 * that receives index.html.
 * @param {string} out @param {string} cwd
 */
function durablePath(out, cwd) {
  const abs = resolve(cwd, out);
  return extname(abs).toLowerCase() === '.html' ? abs : join(abs, 'index.html');
}

/** @param {string} dir @param {string} path */
const insideStore = (dir, path) => resolve(path).startsWith(resolve(dir) + sep);

/** @param {Entry} entry */
const keepCommand = (entry) => `my-command-tools artifact keep ${entry.slug}`;

/**
 * The one entry a slug or a handful of subject words names.
 * @param {Entry[]} entries @param {string[]} words
 * @returns {Entry}
 */
export function findEntry(entries, words) {
  if (words.length === 0) {
    throw new ToolkitError('name the artifact — its slug, or words from its subject', { query: '' });
  }
  const query = words.join(' ');
  const bySlug = entries.find((e) => e.slug === query);
  if (bySlug) return bySlug;
  const terms = words.flatMap((w) => w.toLowerCase().split(/\s+/)).filter(Boolean);
  const matches = entries.filter((e) => {
    const hay = `${e.slug} ${e.subject}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
  if (matches.length === 1) return matches[0];
  if (matches.length === 0) {
    throw new ToolkitError(
      `no artifact matches ${JSON.stringify(query)} — \`artifact list\` shows what the store holds`,
      {
        query,
        matches: [],
      },
    );
  }
  throw new ToolkitError(`${matches.length} artifacts match ${JSON.stringify(query)} — name one by its slug`, {
    query,
    matches: matches.map((e) => ({ slug: e.slug, subject: e.subject })),
  });
}

/**
 * @param {string} dir
 * @param {{subject?: string, slug?: string, from: string[], ttl?: string, out?: string, cwd: string}} opts
 * @param {number} now
 */
export function create(dir, opts, now) {
  const subject = (opts.subject ?? '').trim();
  if (!subject) throw new ToolkitError('artifact new needs --subject <text>', { subcommand: 'new' });
  if (opts.out && opts.ttl) {
    throw new ToolkitError('--out and --ttl are exclusive — an --out file is durable and has no expiry', {
      subcommand: 'new',
    });
  }
  const ttlMs = opts.out ? 0 : parseDuration(opts.ttl ?? DEFAULT_TTL);

  const entries = readIndex(dir);
  const base = slugify(opts.slug || subject);
  const taken = new Set(entries.map((e) => e.slug));
  let slug = base;
  for (let n = 2; taken.has(slug) || (!opts.out && existsSync(join(dir, `${slug}.html`))); n++) slug = `${base}-${n}`;

  /** @type {Entry} */
  const entry = {
    slug,
    subject,
    created: new Date(now).toISOString(),
    expires: opts.out ? null : new Date(now + ttlMs).toISOString(),
    path: opts.out ? durablePath(opts.out, opts.cwd) : join(dir, `${slug}.html`),
    from: opts.from,
  };
  writeIndex(dir, [...entries, entry]);
  mkdirSync(dirname(entry.path), { recursive: true });
  return { subcommand: 'new', dir, ...entry, throwaway: entry.expires !== null, keep: keepCommand(entry) };
}

/**
 * @param {string} dir @param {boolean} all @param {number} now
 */
export function list(dir, all, now) {
  const entries = readIndex(dir)
    .map((e) => ({
      ...e,
      exists: existsSync(e.path),
      expired: e.expires !== null && Date.parse(e.expires) <= now,
    }))
    .filter((e) => all || !e.expired)
    .sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
  return { subcommand: 'list', dir, artifacts: entries };
}

/**
 * @param {string} dir @param {string[]} words @param {string | undefined} out @param {string} cwd
 */
export function keep(dir, words, out, cwd) {
  const entries = readIndex(dir);
  const entry = findEntry(entries, words);
  const wasExpiring = entry.expires;
  /** @type {{from: string, to: string} | null} */
  let moved = null;

  if (out) {
    const to = durablePath(out, cwd);
    if (!existsSync(entry.path)) {
      throw new ToolkitError(`${entry.path} is gone, so there is nothing to move to ${to}`, {
        subcommand: 'keep',
        slug: entry.slug,
      });
    }
    if (to !== entry.path) {
      if (existsSync(to)) {
        throw new ToolkitError(`${to} already exists — pick another --out; nothing was moved`, {
          subcommand: 'keep',
          slug: entry.slug,
          out: to,
        });
      }
      mkdirSync(dirname(to), { recursive: true });
      // copy then remove rather than rename: --out may be on another volume than ~/.claude.
      copyFileSync(entry.path, to);
      rmSync(entry.path);
      moved = { from: entry.path, to };
      entry.path = to;
    }
  }

  entry.expires = null;
  writeIndex(dir, entries);
  return { subcommand: 'keep', dir, ...entry, wasExpiring, moved };
}

/**
 * @param {string} dir @param {string[]} words @param {string | undefined} by @param {number} now
 */
export function extend(dir, words, by, now) {
  const ms = parseDuration(by ?? DEFAULT_TTL);
  const entries = readIndex(dir);
  const entry = findEntry(entries, words);
  if (entry.expires === null) {
    return { subcommand: 'extend', dir, ...entry, previous: null, changed: false };
  }
  const previous = entry.expires;
  entry.expires = new Date(Math.max(now, Date.parse(previous)) + ms).toISOString();
  writeIndex(dir, entries);
  return { subcommand: 'extend', dir, ...entry, previous, changed: true };
}

/**
 * @param {string} dir @param {boolean} dryRun @param {number} now
 */
export function gc(dir, dryRun, now) {
  const entries = readIndex(dir);
  /** @type {Entry[]} */
  const kept = [];
  /** @type {Array<{slug: string, path: string, expires: string | null, deleted: boolean}>} */
  const removed = [];
  for (const e of entries) {
    const expired = e.expires !== null && Date.parse(e.expires) <= now;
    if (!expired) {
      kept.push(e);
      continue;
    }
    // A throwaway path is always inside the store; anything else is left on disk, never deleted.
    const deletable = insideStore(dir, e.path) && existsSync(e.path) && statSync(e.path).isFile();
    if (deletable && !dryRun) rmSync(e.path);
    removed.push({ slug: e.slug, path: e.path, expires: e.expires, deleted: deletable && !dryRun });
  }
  if (!dryRun && removed.length > 0) writeIndex(dir, kept);
  return { subcommand: 'gc', dir, dryRun, removed, remaining: kept.length };
}

/**
 * The one-line status every caller reads; `--json` asks the CLI for the payload instead.
 * @param {any} r @returns {string}
 */
export function line(r) {
  switch (r.subcommand) {
    case 'new':
      return r.throwaway
        ? `write ${r.path} — throwaway until ${r.expires}; keep it with \`${r.keep}\``
        : `write ${r.path} — durable, no expiry`;
    case 'list':
      if (r.artifacts.length === 0) return `the store at ${r.dir} holds no artifacts`;
      return r.artifacts
        .map(
          (/** @type {any} */ e) =>
            `${e.slug}  ${e.expires === null ? 'kept' : `${e.expired ? 'expired' : 'expires'} ${e.expires}`}${e.exists ? '' : ' (file missing)'}  ${e.path}`,
        )
        .join('\n');
    case 'keep':
      return `kept ${r.slug} at ${r.path}${r.moved ? ` (moved from ${r.moved.from})` : ''}`;
    case 'extend':
      return r.changed ? `${r.slug} now expires ${r.expires}` : `${r.slug} is kept and has no expiry to extend`;
    case 'gc':
      return r.removed.length === 0
        ? 'nothing in the store has expired'
        : `${r.dryRun ? 'would remove' : 'removed'} ${r.removed.length} expired artifact(s): ${r.removed.map((/** @type {any} */ e) => e.slug).join(', ')}`;
    default:
      return JSON.stringify(r);
  }
}

/**
 * @param {import('../cli.mjs').Ctx} ctx
 */
export function run(ctx) {
  const [sub, ...words] = ctx.positionals;
  const dir = storeDir();
  const now = Date.now();

  if (sub === 'new') {
    return create(
      dir,
      {
        subject: str(ctx.flags.subject),
        slug: str(ctx.flags.slug),
        from: listOf(ctx.flags.from),
        ttl: str(ctx.flags.ttl),
        out: str(ctx.flags.out),
        cwd: ctx.cwd,
      },
      now,
    );
  }
  if (sub === 'list') return list(dir, bool(ctx.flags.all), now);
  if (sub === 'keep') return keep(dir, words, str(ctx.flags.out), ctx.cwd);
  if (sub === 'extend') return extend(dir, words, str(ctx.flags.by), now);
  if (sub === 'gc') return gc(dir, bool(ctx.flags['dry-run']), now);

  throw new ToolkitError(`unknown subcommand ${JSON.stringify(sub ?? '')} — expected new, list, keep, extend, or gc`, {
    subcommand: String(sub ?? ''),
  });
}
