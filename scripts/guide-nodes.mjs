// Link each walkthrough box to the guide page that describes it. A node's `kind` and label name
// its subject: a `command` node labelled `/clean` is the /clean page, a `verb` node labelled
// `my-command-tools worktree end` is the worktree tool page, and an `agent` node labelled
// `mycommand-delegate · unit 1` is that agent's page. A `git` node has no page.
//
// build-guide writes the result into each walkthrough as a `node-links` JSON block, which the
// player reads, so no walkthrough is edited by hand and a page added later links itself in.
import { runInNewContext } from 'node:vm';

const BLOCK_RE = /\n?<script type="application\/json" id="node-links">[\s\S]*?<\/script>/;
const NODES_RE = /const NODES = (\[[\s\S]*?\n\]);/g;

// Quoted source is text, not page data: blank it but keep every offset, so an index found in the
// blanked text is the same index in the page.
const blankQuoted = (html) =>
  html.replace(/<script type="text\/plain"[\s\S]*?<\/script>/g, (block) => block.replace(/[^\n]/g, ' '));

/** The page's own NODES array and the offset of the `<script>` that holds it, or null. */
export const parseNodes = (html) => {
  const text = blankQuoted(html).replace(BLOCK_RE, (b) => b.replace(/[^\n]/g, ' '));
  const match = [...text.matchAll(NODES_RE)].at(-1);
  if (!match) return null;
  return { nodes: runInNewContext(`(${match[1]})`), at: text.lastIndexOf('<script>', match.index) };
};

/** The guide page id a node names, or null: `clean`, `tools/worktree`, `agents/mycommand-verifier`. */
export const nodeTarget = (node, pages) => {
  const label = String(node.label ?? '').trim();
  if (node.kind === 'command') {
    const name = label.match(/^\/([a-z][\w-]*)/)?.[1];
    return name && pages.commands.includes(name) ? name : null;
  }
  if (node.kind === 'verb') {
    const verb = label.match(/^my-command-tools\s+([a-z][\w-]*)/)?.[1];
    return verb && pages.tools.includes(verb) ? `tools/${verb}` : null;
  }
  if (node.kind === 'agent') {
    const agent = label.match(/^([a-z][\w-]*)/)?.[1];
    return agent && pages.agents.includes(agent) ? `agents/${agent}` : null;
  }
  return null;
};

/**
 * `{ nodeId: href }` for every node with a page, relative to a walkthrough `depth` folders under
 * docs/guide. The walkthrough's own subject, `self`, is left out: that page is the one embedding it.
 */
export const nodeLinks = (html, pages, depth, self) => {
  const parsed = parseNodes(html);
  if (!parsed) return {};
  const up = '../'.repeat(depth);
  const links = {};
  for (const node of parsed.nodes) {
    const target = nodeTarget(node, pages);
    if (target !== null && target !== self) links[node.id] = `${up}index.html#/${target}`;
  }
  return links;
};

const renderBlock = (links) =>
  `<script type="application/json" id="node-links">${JSON.stringify(links).replace(/</g, '\\u003c')}</script>\n`;

/** The `node-links` block the page carries now, parsed, or null when it has none. */
export const currentLinks = (html) => {
  const m = html.match(BLOCK_RE);
  if (!m) return null;
  try {
    return JSON.parse(m[0].replace(/^\n?<script[^>]*>/, '').replace(/<\/script>$/, ''));
  } catch {
    return {};
  }
};

/** The walkthrough with its `node-links` block written just before its data script, or removed when no node has a page. */
export const syncNodeLinks = (html, pages, depth, self) => {
  const links = nodeLinks(html, pages, depth, self);
  const without = html.replace(BLOCK_RE, '');
  if (!Object.keys(links).length) return without;
  const parsed = parseNodes(without);
  if (!parsed || parsed.at < 0) return without;
  return without.slice(0, parsed.at) + renderBlock(links) + without.slice(parsed.at);
};

/** A walkthrough whose boxes do not link to exactly the pages that exist for them. */
export const nodeLinkProblems = (where, html, pages, depth, self) => {
  const want = nodeLinks(html, pages, depth, self);
  const have = currentLinks(html) ?? {};
  const missing = Object.keys(want).filter((id) => have[id] !== want[id]);
  const extra = Object.keys(have).filter((id) => !(id in want));
  if (!missing.length && !extra.length) return [];
  const parts = [];
  if (missing.length) parts.push(`does not link ${missing.map((id) => `"${id}"`).join(', ')} to its page`);
  if (extra.length) parts.push(`links ${extra.map((id) => `"${id}"`).join(', ')} to a page that does not exist`);
  return [`${where} ${parts.join(' and ')}; run \`node scripts/build-guide.mjs\``];
};

/** The page without its `node-links` block, so a link hash ignores what build-guide writes. */
export const stripNodeLinks = (html) => html.replace(BLOCK_RE, '');
