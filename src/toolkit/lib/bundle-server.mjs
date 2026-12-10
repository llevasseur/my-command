// The browser UI behind `my-command-tools bundle serve`: a read-only HTTP server over the
// vaults the device registry records, plus the one page in `bundle-page.mjs`.
//
// It reads through the verb's own functions (`snapshot`, `readable`, `history`), so the UI
// applies `.bundleignore` exactly as `ls` does and can never show a file the CLI would hide.
// Zero dependencies, like the rest of the toolkit: a plugin install has no build step, so a
// framework that needs one would not exist there.
//
// Three properties keep it from becoming a way out of the vault:
// - It binds 127.0.0.1 and answers only a Host of 127.0.0.1 or localhost, which shuts out a
//   page on another origin reaching it through DNS rebinding.
// - Every file it serves is looked up in the ignore-filtered walk by exact path. `..`, an
//   absolute path, and an ignored file are all simply not in that list.
// - It has no write route. Writing stays with the CLI, which commits what it writes.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, extname, join } from 'node:path';
import { history, readable, readFrontmatter, registeredVaults, snapshot } from '../verbs/bundle.mjs';
import { PAGE } from './bundle-page.mjs';

/** Text files past this are sent truncated; the raw route still serves them whole. */
const TEXT_LIMIT = 2 * 1024 * 1024;

/** Files the search reads. Larger ones are skipped rather than read into memory. */
const SEARCH_LIMIT = 1024 * 1024;

/** How a file is shown, by extension. Anything not here is sniffed for text. */
const VIEWS = {
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.html': 'html',
  '.htm': 'html',
  '.csv': 'csv',
  '.tsv': 'csv',
  '.json': 'json',
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.gif': 'image',
  '.webp': 'image',
  '.svg': 'image',
};

const TYPES = {
  '.md': 'text/markdown; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.tsv': 'text/tab-separated-values; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

/** @param {string} path */
export const vaultId = (path) => createHash('sha1').update(path).digest('hex').slice(0, 10);

/** @param {Buffer} bytes */
const isText = (bytes) => !bytes.subarray(0, 8192).includes(0);

/**
 * @param {string} path
 * @returns {string}
 */
function viewOf(path) {
  return VIEWS[/** @type {keyof typeof VIEWS} */ (extname(path).toLowerCase())] ?? 'text';
}

/**
 * The vaults this server answers for, keyed by a short id derived from the path, so a URL
 * never carries a filesystem path the server would then have to trust.
 * @param {string[]} paths
 */
function catalog(paths) {
  const repos = new Map(registeredVaults().map((entry) => [entry.path, entry.repo]));
  return paths.map((path) => ({
    id: vaultId(path),
    path,
    name: basename(path),
    repo: repos.get(path) ?? null,
    bundle: existsSync(join(path, '.bundleignore')),
  }));
}

/**
 * @param {import('node:http').ServerResponse} res @param {number} status @param {unknown} body
 */
function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(text);
}

/**
 * One file, as the page shows it: text for the views that render text, and history always.
 * @param {string} vault @param {string} path @param {number} bytes
 */
function fileView(vault, path, bytes) {
  const view = viewOf(path);
  const base = { path, view, bytes, history: history(vault, path, 30) };
  if (view === 'image' || view === 'html') return { ...base, text: null, truncated: false, frontmatter: null };
  const raw = readFileSync(join(vault, path));
  if (!isText(raw)) return { ...base, view: 'binary', text: null, truncated: false, frontmatter: null };
  const truncated = raw.length > TEXT_LIMIT;
  const text = raw.subarray(0, TEXT_LIMIT).toString('utf8');
  return { ...base, text, truncated, frontmatter: view === 'markdown' ? readFrontmatter(text) : null };
}

/**
 * Full-text search over the files the walk lets through, case-insensitive, one snippet per hit.
 * @param {string} vault @param {string} query
 */
function search(vault, query) {
  const needle = query.toLowerCase();
  const view = snapshot(vault);
  /** @type {Array<{path: string, title: string | null, line: number, snippet: string}>} */
  const hits = [];
  for (const entry of view.entries) {
    if (entry.bytes > SEARCH_LIMIT) continue;
    const raw = readFileSync(join(vault, entry.path));
    if (!isText(raw)) continue;
    const lines = raw.toString('utf8').split(/\r?\n/);
    const at = lines.findIndex((line) => line.toLowerCase().includes(needle));
    if (at === -1) continue;
    hits.push({ path: entry.path, title: entry.title, line: at + 1, snippet: lines[at].trim().slice(0, 240) });
  }
  return { query, hits };
}

/**
 * @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res
 * @param {ReturnType<typeof catalog>} vaults
 */
function handle(req, res, vaults) {
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '')) {
    json(res, 403, { error: 'this server answers only to 127.0.0.1 and localhost' });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    json(res, 405, { error: 'read-only: write with my-command-tools bundle new or gap' });
    return;
  }
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const route = url.pathname;

  if (route === '/') {
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      // The page is one file: nothing it needs lives anywhere but this server.
      'content-security-policy':
        "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; frame-src 'self'; connect-src 'self'",
    });
    res.end(PAGE);
    return;
  }
  if (route === '/api/health') {
    json(res, 200, { ok: true, vaults: vaults.length });
    return;
  }
  if (route === '/api/vaults') {
    json(res, 200, { vaults });
    return;
  }

  const vault = vaults.find((entry) => entry.id === url.searchParams.get('id'));
  if (!vault) {
    json(res, 404, { error: 'no such vault' });
    return;
  }
  if (!vault.bundle) {
    json(res, 409, { error: `${vault.path} is not a bundle — run \`my-command-tools bundle init\` on it` });
    return;
  }

  try {
    if (route === '/api/vault') {
      json(res, 200, { ...snapshot(vault.path), id: vault.id });
      return;
    }
    if (route === '/api/search') {
      const query = (url.searchParams.get('q') ?? '').trim();
      json(res, 200, query ? search(vault.path, query) : { query, hits: [] });
      return;
    }
    const path = url.searchParams.get('path') ?? '';
    const file = readable(vault.path, path);
    if (!file) {
      // One answer for missing, ignored and out-of-vault alike: which one it was is itself
      // something an ignored path should not reveal.
      json(res, 404, { error: 'no such file in this vault' });
      return;
    }
    if (route === '/api/file') {
      json(res, 200, fileView(vault.path, path, file.bytes));
      return;
    }
    if (route === '/raw') {
      const type =
        TYPES[/** @type {keyof typeof TYPES} */ (extname(path).toLowerCase())] ?? 'text/plain; charset=utf-8';
      res.writeHead(200, {
        'content-type': type,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        // An HTML artifact runs its own scripts, but in an opaque origin: it cannot read this
        // server's responses, reach the parent page, or submit anything.
        'content-security-policy': 'sandbox allow-scripts',
      });
      res.end(req.method === 'HEAD' ? undefined : readFileSync(join(vault.path, path)));
      return;
    }
  } catch (err) {
    json(res, 500, { error: err instanceof Error ? err.message : String(err) });
    return;
  }
  json(res, 404, { error: 'no such route' });
}

/**
 * @param {import('node:http').Server} server @param {number} port
 * @returns {Promise<number>}
 */
function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      // A pipe address is a string and carries no port, so `?.port` is the whole parse.
      resolve(Number(/** @type {{port?: number}} */ (server.address())?.port ?? port));
    });
  });
}

/**
 * Start the UI. A taken port falls back to any free one rather than failing: the URL printed
 * is the one that answers.
 * @param {string[]} paths @param {number} port
 * @returns {Promise<{url: string, port: number, close: () => Promise<void>}>}
 */
export async function startServer(paths, port) {
  const vaults = catalog(paths);
  const server = createServer((req, res) => handle(req, res, vaults));
  let bound;
  try {
    bound = await listen(server, port);
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code !== 'EADDRINUSE' || port === 0) throw err;
    bound = await listen(server, 0);
  }
  return {
    url: `http://127.0.0.1:${bound}`,
    port: bound,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
