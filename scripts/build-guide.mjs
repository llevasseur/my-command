#!/usr/bin/env node
// Generate the guide's per-command data, docs/guide/commands.generated.js, from the sources a
// command already has: the frontmatter `description` and `argument-hint`, the `## Step`
// headings and the `## Flags` section of src/commands/<name>.md, and the `## Summary` of
// docs/features/<name>.md, plus the path of its walkthrough page, docs/guide/walkthroughs/<name>.html,
// which the command page embeds. The guide's curated content (NAV, STAGES, COVER, CHOOSE, IDEAS,
// GLOSSARY and the per-command PAGES extras) stays hand-written in docs/guide/curated.js. The
// tool and agent pages come from src/toolkit/verbs/*.mjs and agents/*.md, written to
// docs/guide/reference.generated.js (scripts/guide-reference.mjs).
//
// It also keeps each command's walkthrough, Codex skill and feature doc linked to its source
// (scripts/guide-links.mjs): a build moves every walkthrough claim to its marker's line and
// refreshes the full copy of each file a walkthrough quotes, its copy of the player
// (scripts/guide-player.mjs) and the page each of its boxes links to (scripts/guide-nodes.mjs),
// and `--stamp <name>...` (or `--stamp-all`) records the four files as reviewed together. A tool
// with a walkthrough is stamped as `tools/<verb>`, tying its verb source to that walkthrough.
//
// `--check` writes nothing and exits 1 when a command, tool or agent is missing from the guide,
// a command has no walkthrough, a curated entry names a page that does not exist, a generated
// file is out of date, a walkthrough quotes text its source no longer has or carries a stale
// full copy of it, a stale player or a box that does not link to its page, the guide breaks the
// motion rule, or one of a command's four files changed since its stamp.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import {
  fillSources,
  fixClaims,
  LINKS_PATH,
  linkHashes,
  linkProblems,
  readLinks,
  renderLinks,
  walkthroughProblems,
} from './guide-links.mjs';
import { nodeLinkProblems, syncNodeLinks } from './guide-nodes.mjs';
import { motionProblems, playerProblems, syncPlayer } from './guide-player.mjs';
import {
  collectAgents,
  collectTools,
  REFERENCE_PATH,
  renderReference,
  toolWalkthroughHref,
} from './guide-reference.mjs';

const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

export const GENERATED_PATH = join('docs', 'guide', 'commands.generated.js');
export const CURATED_PATH = join('docs', 'guide', 'curated.js');
// One /artifact --template command-run page per command, relative to docs/guide/.
export const walkthroughHref = (name) => `walkthroughs/${name}.html`;
// Pages the guide renders itself rather than from a command.
export const SPECIAL_PAGES = ['', 'choose', 'ideas'];

const stripComments = (text) => text.replace(/<!--[\s\S]*?-->/g, '');

const unquote = (value) => {
  const v = value.trim();
  if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.at(-1) === v[0]) {
    return v[0] === '"' ? v.slice(1, -1).replace(/\\"/g, '"') : v.slice(1, -1).replace(/''/g, "'");
  }
  return v;
};

/** The `key: value` pairs of a Markdown file's leading frontmatter block; `>` and `|` blocks are joined. */
export const parseFrontmatter = (source) => {
  const match = source.match(/^---\n([\s\S]*?)\n---\n/);
  const fields = {};
  if (!match) return fields;
  const lines = match[1].split('\n');
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([\w-]+):\s*(.*)$/);
    if (!kv) continue;
    const block = kv[2].match(/^([>|])[-+\d]*$/);
    if (!block) {
      fields[kv[1]] = unquote(kv[2]);
      continue;
    }
    const body = [];
    while (i + 1 < lines.length && (lines[i + 1].trim() === '' || /^\s/.test(lines[i + 1]))) {
      body.push(lines[++i].trim());
    }
    fields[kv[1]] = body.filter(Boolean).join(block[1] === '>' ? ' ' : '\n');
  }
  return fields;
};

/** The body under `## <title>`, up to the next `## ` heading, with HTML comments removed. */
export const section = (source, title) => {
  const lines = source.split('\n');
  const start = lines.findIndex((line) => line.trim() === `## ${title}`);
  if (start === -1) return '';
  const end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
  return stripComments(lines.slice(start + 1, end === -1 ? undefined : end).join('\n')).trim();
};

/** `## Step 1.5 — Bootstrap` → `{ n: "1.5", title: "Bootstrap" }`, in file order. */
export const parseSteps = (source) =>
  [...source.matchAll(/^## Step (\S+?)(?:\s+[—–:-]\s+|\s*[—–:]\s*|\s+)(.+)$/gm)].map(([, n, title]) => ({
    n,
    title: title.trim(),
  }));

// Index just past the first sentence end that is outside a `code` span, or -1.
const sentenceEnd = (text) => {
  let inCode = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '`') inCode = !inCode;
    else if (!inCode && c === '.' && (i === text.length - 1 || text[i + 1] === ' ')) {
      const before = text.slice(Math.max(0, i - 4), i + 1);
      if (!/\b(e\.g|i\.e|etc|vs)\.$/.test(before)) return i + 1;
    }
  }
  return -1;
};

// Plain-text cleanup for the guide's three marks: `code`, **bold**, [[name]]. Markdown links
// keep their text, and an unbalanced mark left by truncation is dropped.
const tidy = (text) => {
  let out = text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if ((out.match(/\*\*/g) ?? []).length % 2) out = out.replace(/\*\*/g, '');
  if ((out.match(/`/g) ?? []).length % 2) out = out.replace(/`/g, '');
  return out;
};

const firstSentence = (text) => {
  const end = sentenceEnd(text);
  return tidy(end === -1 ? text : text.slice(0, end));
};

/**
 * The flag bullets of a `## Flags` section as `[term, description]` pairs: top-level bullets
 * before the first `### ` subsection that open with a `code` span or "Free text". The term is the
 * text before the first ` — `; the description is the first sentence after it. Prose bullets
 * are left out.
 */
export const parseFlags = (body) => {
  const bullets = [];
  for (const line of body.split('\n')) {
    if (line.startsWith('###')) break;
    if (/^[-*] /.test(line)) bullets.push(line.slice(2));
    else if (/^\s+\S/.test(line) && bullets.length && !/^\s+[-*] /.test(line)) {
      bullets[bullets.length - 1] += ` ${line.trim()}`;
    } else if (!/^\s/.test(line)) bullets.push(null);
  }
  return bullets
    .filter((bullet) => bullet && /^(`|Free text\b)/.test(bullet))
    .map((bullet) => {
      const text = bullet.replace(/\s+/g, ' ').trim();
      const dash = text.search(/ [—–] /);
      if (dash === -1) return [firstSentence(text), ''];
      return [tidy(text.slice(0, dash)), firstSentence(text.slice(dash + 3))];
    });
};

/** The `## Summary` of a feature doc as one paragraph of plain text. */
export const parseSummary = (doc) =>
  tidy(
    section(doc, 'Summary')
      .split(/\n\s*\n/)
      .join(' '),
  );

/** Everything the guide reads about one command, from its two source files. */
export const describeCommand = (commandSource, featureDoc) => {
  const front = parseFrontmatter(commandSource);
  return {
    description: tidy(front.description ?? ''),
    argumentHint: front['argument-hint'] ?? '',
    summary: parseSummary(featureDoc),
    steps: parseSteps(commandSource),
    flags: parseFlags(section(commandSource, 'Flags')),
  };
};

/** Command names in src/commands, sorted. */
export const listCommands = (root) =>
  readdirSync(join(root, 'src', 'commands'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => f.slice(0, -3))
    .sort();

/**
 * The generated data for every command, keyed by name: its parsed sources plus `walkthrough`, the
 * page's href when docs/guide/walkthroughs/<name>.html exists and null otherwise. Throws when a
 * feature doc is missing.
 */
export const collect = (root) => {
  const data = {};
  for (const name of listCommands(root)) {
    const docPath = join(root, 'docs', 'features', `${name}.md`);
    if (!existsSync(docPath)) throw new Error(`docs/features/${name}.md is missing; the guide reads its Summary`);
    const href = walkthroughHref(name);
    data[name] = {
      ...describeCommand(
        readFileSync(join(root, 'src', 'commands', `${name}.md`), 'utf8'),
        readFileSync(docPath, 'utf8'),
      ),
      walkthrough: existsSync(join(root, 'docs', 'guide', href)) ? href : null,
    };
  }
  return data;
};

/** The text of docs/guide/commands.generated.js for this data. */
export const render = (data) =>
  '// Generated by scripts/build-guide.mjs from src/commands/*.md and docs/features/*.md.\n' +
  '// Do not edit: run `pnpm build:guide`. Hand-written guide content lives in curated.js.\n' +
  '// biome-ignore-all format: generated output; build-guide --check compares it byte for byte\n' +
  `window.MC_GUIDE_COMMANDS = ${JSON.stringify(data, null, 2)};\n`;

/** Evaluate docs/guide/curated.js the way the browser does, and return its data. */
export const loadCurated = (root) => {
  const path = join(root, CURATED_PATH);
  if (!existsSync(path)) throw new Error(`${CURATED_PATH} is missing`);
  const window = {};
  runInNewContext(readFileSync(path, 'utf8'), { window }, { filename: path });
  if (!window.MC_GUIDE_CURATED) throw new Error(`${CURATED_PATH} does not set window.MC_GUIDE_CURATED`);
  return window.MC_GUIDE_CURATED;
};

/**
 * Problems with the curated data against the command, tool and agent lists: a page missing from
 * NAV, and any page, COVER row, CHOOSE row, PAGES entry, runs/runBy name or [[name]] mark that
 * names a command, tool or agent which does not exist.
 */
export const curatedProblems = (curated, commands, { tools = [], agents = [] } = {}) => {
  const known = new Set(commands);
  const problems = [];
  const navPages = (curated.NAV ?? []).flatMap((group) => group.pages);
  for (const name of commands) {
    if (!navPages.includes(name)) problems.push(`/${name} is missing from NAV in ${CURATED_PATH}`);
  }
  for (const verb of tools) {
    if (!navPages.includes(`tools/${verb}`)) problems.push(`tools/${verb} is missing from NAV in ${CURATED_PATH}`);
  }
  for (const name of agents) {
    if (!navPages.includes(`agents/${name}`)) problems.push(`agents/${name} is missing from NAV in ${CURATED_PATH}`);
  }
  const ref = (name, where) => {
    if (!known.has(name)) problems.push(`${where} names /${name}, which is not in src/commands/`);
  };
  for (const page of navPages) {
    const [kind, rest] = page.includes('/') ? page.split('/') : [null, page];
    if (kind === 'tools') {
      if (!tools.includes(rest)) problems.push(`NAV names ${page}, which is not in src/toolkit/verbs/`);
    } else if (kind === 'agents') {
      if (!agents.includes(rest)) problems.push(`NAV names ${page}, which is not in agents/`);
    } else if (!SPECIAL_PAGES.includes(page)) ref(page, 'NAV');
  }
  for (const row of curated.COVER ?? []) ref(row.id, 'COVER');
  for (const row of curated.CHOOSE ?? []) ref(row[1], 'CHOOSE');
  for (const [name, page] of Object.entries(curated.PAGES ?? {})) {
    ref(name, 'PAGES');
    for (const r of page.runs ?? []) ref(r, `PAGES.${name}.runs`);
    for (const r of page.runBy ?? []) ref(r, `PAGES.${name}.runBy`);
  }
  for (const [, name] of JSON.stringify(curated).matchAll(/\[\[([a-z-]+)\]\]/g)) ref(name, 'A [[name]] mark');
  return [...new Set(problems)];
};

/** Every linked subject: each command, and `tools/<verb>` for each tool with a walkthrough. */
export const linkedNames = (root, commands = listCommands(root), tools = collectTools(root)) => [
  ...commands,
  ...Object.keys(tools)
    .filter((verb) => tools[verb].walkthrough)
    .map((verb) => `tools/${verb}`),
];

/** Build or check the guide under `root`. Returns `{ ok, problems, wrote }`. */
export const buildGuide = (root, { check = false, stamp = [] } = {}) => {
  const commands = listCommands(root);
  const tools = collectTools(root);
  const agents = collectAgents(root);
  const pages = { commands, tools: Object.keys(tools), agents: Object.keys(agents) };
  const problems = curatedProblems(loadCurated(root), commands, pages);
  const data = collect(root);
  // Every walkthrough, command or tool, goes through the same repairs and checks. `key` is the
  // page's name under walkthroughs/ and its guide route; `depth` is how far it sits below docs/guide/.
  const walk = (key, href, depth) => {
    const pagePath = join(root, 'docs', 'guide', href);
    let html = readFileSync(pagePath, 'utf8');
    if (!check) {
      const fixed = syncNodeLinks(syncPlayer(root, fillSources(root, fixClaims(root, html))), pages, depth, key);
      if (fixed !== html) writeFileSync(pagePath, fixed);
      html = fixed;
    }
    problems.push(
      ...walkthroughProblems(root, key, html),
      ...playerProblems(root, key, html),
      ...nodeLinkProblems(`docs/guide/${href}`, html, pages, depth, key),
    );
  };
  for (const [name, c] of Object.entries(data)) {
    if (c.walkthrough) walk(name, c.walkthrough, 1);
    else problems.push(`/${name} has no walkthrough at docs/guide/${walkthroughHref(name)}`);
  }
  for (const [verb, t] of Object.entries(tools)) if (t.walkthrough) walk(`tools/${verb}`, toolWalkthroughHref(verb), 2);
  problems.push(...motionProblems(root));
  const linked = linkedNames(root, commands, tools);
  const links = readLinks(root);
  for (const name of stamp) {
    if (!linked.includes(name)) {
      throw new Error(
        name.startsWith('tools/')
          ? `--stamp ${name}: no walkthrough at docs/guide/walkthroughs/${name}.html`
          : `--stamp ${name}: no src/commands/${name}.md`,
      );
    }
    links[name] = linkHashes(root, name);
  }
  if (stamp.length) writeFileSync(join(root, LINKS_PATH), renderLinks(links));
  let wrote = false;
  for (const [path, text] of [
    [GENERATED_PATH, render(data)],
    [REFERENCE_PATH, renderReference(tools, agents)],
  ]) {
    const target = join(root, path);
    const current = existsSync(target) ? readFileSync(target, 'utf8') : null;
    if (current === text) continue;
    if (check) problems.push(`${path} is out of date; run \`pnpm build:guide\``);
    else {
      writeFileSync(target, text);
      wrote = true;
    }
  }
  problems.push(...linkProblems(root, linked, links));
  return { ok: problems.length === 0, problems, wrote };
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const stamp = args.includes('--stamp-all')
    ? linkedNames(REPO_ROOT)
    : args.includes('--stamp')
      ? args.slice(args.indexOf('--stamp') + 1).filter((a) => !a.startsWith('--'))
      : [];
  try {
    const { ok, problems, wrote } = buildGuide(REPO_ROOT, { check, stamp });
    for (const p of problems) console.error(`build-guide: ${p}`);
    if (!check)
      console.log(wrote ? 'build-guide: wrote the generated guide data' : 'build-guide: generated data up to date');
    else if (ok) console.log('build-guide: guide is in sync');
    process.exit(ok ? 0 : 1);
  } catch (error) {
    console.error(`build-guide: ${error.message}`);
    process.exit(1);
  }
}
