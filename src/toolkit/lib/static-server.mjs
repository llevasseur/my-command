// The server behind `app start --static`: one directory, read-only, on 127.0.0.1.
//
// A changed `.html` page is opened in a browser by the people who read it, so a verification
// round loads it the same way. Browsers block much of a page opened from `file:`, so the page
// is served over HTTP instead, from a process `app` spawns, records and stops like any app.
// No dependency and no per-repo config: the directory and the port are its only inputs.
//
//   node static-server.mjs <dir> <port>
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

/** @type {Record<string, string>} */
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

/**
 * The file a request path names under `root`, or null when it names nothing there. A path that
 * resolves outside `root` is null, so `..` and an encoded `%2e%2e` reach nothing.
 * @param {string} root @param {string} url @returns {string | null}
 */
export function fileFor(root, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(url, 'http://127.0.0.1').pathname);
  } catch {
    return null;
  }
  const target = resolve(root, `.${pathname}`);
  if (target !== root && !target.startsWith(root + sep)) return null;
  if (!existsSync(target)) return null;
  if (statSync(target).isDirectory()) {
    const index = join(target, 'index.html');
    return existsSync(index) ? index : null;
  }
  return target;
}

/**
 * Serve `dir` on `port`, bound to 127.0.0.1. Resolves once listening.
 * @param {string} dir @param {number} port @returns {Promise<import('node:http').Server>}
 */
export function serveDir(dir, port) {
  const root = resolve(dir);
  const server = createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    const file = fileFor(root, req.url ?? '/');
    if (!file) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found\n');
      return;
    }
    res.writeHead(200, {
      'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).pipe(res);
  });
  return new Promise((done, fail) => {
    server.on('error', fail);
    server.listen(port, '127.0.0.1', () => done(server));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, port] = process.argv.slice(2);
  const server = await serveDir(dir, Number(port) || 0);
  const bound = /** @type {{port: number}} */ (server.address()).port;
  // `app start` reads this line back for the port, as it does a dev server's.
  console.log(`serving ${resolve(dir)} at http://127.0.0.1:${bound}/`);
}
