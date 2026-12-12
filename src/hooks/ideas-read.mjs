#!/usr/bin/env node
// ideas-read — read the hosted ideas ledger. The dedupe read `/ideate` runs before it
// composes anything, and the available set `/work` picks from.
//
// Usage: ideas-read.mjs [--available] [--repo <owner/name>] [--area <area>] [--status <a,b>]
//
// Prints the status line first and, on success only, the ledger's JSON after it. A caller
// reads line 1 because **an empty ledger and an unread one are indistinguishable from the
// rows alone**, and only the unread one means a following write may duplicate.
//
// **`--available` is answered by the Worker**, which knows which claims have gone stale.
// Re-deriving it here would be a second implementation of the ledger's staleness rule.
import { guard, request, resolve, say, unresolved } from './lib/store.mjs';

const args = process.argv.slice(2);

guard('not read', async () => {
  const store = resolve();
  if (unresolved(store)) return say(`not read: ${store.missing}`);

  const query = new URLSearchParams();
  if (args.includes('--available')) query.set('available', 'true');
  for (const name of ['repo', 'area', 'status']) {
    const value = flagValue(name);
    if (value) query.set(name, value);
  }

  const result = await request(store, `/api/ideas${query.size ? `?${query}` : ''}`);
  if (!result.ok) return say(`not read: ${result.reason}`);

  const rows = rowsOf(result.data);
  const count = rows ? `${rows.length} ${rows.length === 1 ? 'idea' : 'ideas'}` : 'count unknown';
  say(`read: ${result.status} (${count})`, JSON.stringify(result.data));
});

/**
 * The ledger rows in a response, or undefined for a shape this hook does not know. The Worker
 * answers `{ rows, counts, areas, total }`. An unknown shape reports no count rather than 0,
 * because a false "0 ideas" reads as an empty ledger and skips the dedupe.
 * @param {unknown} data @returns {unknown[] | undefined}
 */
function rowsOf(data) {
  if (Array.isArray(data)) return data;
  const body = /** @type {{ rows?: unknown, ideas?: unknown } | null} */ (data);
  if (Array.isArray(body?.rows)) return body.rows;
  if (Array.isArray(body?.ideas)) return body.ideas;
  return undefined;
}

/** The value following `--<name>`, or undefined. @param {string} name @returns {string | undefined} */
function flagValue(name) {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? undefined : args[at + 1];
}
