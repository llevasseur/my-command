// Keep each command's four faces in step: the Claude command (src/commands/<name>.md), the
// Codex skill (skills/<name>/SKILL.md), the feature doc (docs/features/<name>.md) and the guide
// walkthrough (docs/guide/walkthroughs/<name>.html). A tool with a walkthrough has two: its verb
// source (src/toolkit/verbs/<verb>.mjs) and docs/guide/walkthroughs/tools/<verb>.html, linked
// under the name `tools/<verb>`. build-guide.mjs calls these.
//
// Two kinds of check:
// - Content: a walkthrough quotes its sources, so every excerpt line and code marker must still
//   occur in the file its steps cite, every claim must point at the line of its first marker,
//   and every `STEP n/N` must name a real step of the command. Beside each excerpt sits the whole
//   file it quotes, which the player expands an elision from. Claim lines and those full copies
//   are mechanical and `build-guide` rewrites them; the rest needs the walkthrough rebuilt.
// - Links: docs/guide/links.json holds a hash of each of the four files. Changing any one of
//   them fails the check until someone has reviewed the other three and re-stamped with
//   `node scripts/build-guide.mjs --stamp <name>`.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { stripNodeLinks } from './guide-nodes.mjs';
import { playerParts } from './guide-player.mjs';

export const LINKS_PATH = join('docs', 'guide', 'links.json');

/**
 * The files that describe one linked subject, relative to the repo root: a command's four, or a
 * tool's two, its verb source and its walkthrough, for a name of the form `tools/<verb>`.
 */
export const linkedPaths = (name) => {
  if (name.startsWith('tools/')) {
    const verb = name.slice('tools/'.length);
    return {
      source: join('src', 'toolkit', 'verbs', `${verb}.mjs`),
      walkthrough: join('docs', 'guide', 'walkthroughs', 'tools', `${verb}.html`),
    };
  }
  return {
    command: join('src', 'commands', `${name}.md`),
    skill: join('skills', name, 'SKILL.md'),
    doc: join('docs', 'features', `${name}.md`),
    walkthrough: join('docs', 'guide', 'walkthroughs', `${name}.html`),
  };
};

// How a problem names its subject: `/task` for a command, `tools/worktree` for a tool.
const subject = (name) => (name.startsWith('tools/') ? name : `/${name}`);

const unescapeHtml = (text) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const STEPS_RE = /const STEPS = (\[[\s\S]*?\n\]);/;
const blockRe = (prefix) =>
  new RegExp(`^<script type="text\\/plain" id="${prefix}-([\\w-]+)">\\n?([\\s\\S]*?)<\\/script>`, 'gm');

/** A walkthrough's STEPS array, its `src-<key>` excerpt blocks and its `full-<key>` source copies, unescaped. */
export const parseWalkthrough = (html) => {
  const match = html.match(STEPS_RE);
  const steps = match ? runInNewContext(`(${match[1]})`) : [];
  const read = (prefix) =>
    Object.fromEntries([...html.matchAll(blockRe(prefix))].map(([, key, body]) => [key, unescapeHtml(body)]));
  return { steps, blocks: read('src'), full: read('full') };
};

/** The `full-<key>` block that carries a whole source file, escaped as the page stores it. */
const fullBlock = (key, source) => `<script type="text/plain" id="full-${key}">\n${escapeHtml(source)}</script>`;

/** Which repo file each code key quotes, read off the claims of the steps that show it. */
const keyPaths = (steps) => {
  const paths = {};
  for (const s of steps) {
    const ref = s.claim?.ref;
    if (s.code?.f && ref && !paths[s.code.f]) paths[s.code.f] = ref.replace(/:\d+$/, '');
  }
  return paths;
};

// An excerpt line, with the `…` that marks a cut at either end removed; elision lines are dropped.
const excerptLines = (block) =>
  block
    .split('\n')
    .map((line) =>
      line
        .replace(/\s*[…\uFFFD]+\s*$/, '')
        .replace(/^…\s+/, '')
        .trim(),
    )
    .filter((line) => line && line !== '…' && !/^(\/\/|#|<!--)\s*…/.test(line));

const lineOf = (source, marker) => source.split('\n').findIndex((line) => line.includes(marker)) + 1;

/** Content problems with one walkthrough against the files it quotes. */
export const walkthroughProblems = (root, name, html) => {
  const where = `docs/guide/walkthroughs/${name}.html`;
  const { steps, blocks, full } = parseWalkthrough(html);
  if (!steps.length) return [`${where} has no STEPS array`];
  const problems = [];
  const sources = {};
  for (const [key, path] of Object.entries(keyPaths(steps))) {
    if (!existsSync(join(root, path))) {
      problems.push(`${where} quotes ${path}, which does not exist`);
      continue;
    }
    const source = readFileSync(join(root, path), 'utf8');
    sources[key] = { path, source };
    // An excerpt shows what a reader sees, so an expanded snippet reads without its include tags.
    const shown = source.replace(/<!-- \/?include(?:-block)?(?:: [^>]+)? -->/g, '');
    const gone = excerptLines(blocks[key] ?? '').filter((line) => !source.includes(line) && !shown.includes(line));
    for (const line of gone) problems.push(`${where} quotes a line ${path} no longer has: "${line.slice(0, 80)}"`);
    if (full[key] !== source) {
      problems.push(
        `${where} ${key in full ? 'embeds a stale copy of' : 'does not embed'} ${path}; run \`node scripts/build-guide.mjs\``,
      );
    }
  }
  steps.forEach((s, i) => {
    const src = s.code && sources[s.code.f];
    if (!src) return;
    for (const marker of s.code.m ?? []) {
      if (!src.source.includes(marker))
        problems.push(`${where} step ${i + 1} marks "${marker.slice(0, 60)}", not in ${src.path}`);
      // The player lights a marker in the page's own excerpt, so it must be quoted there too.
      else if (!(blocks[s.code.f] ?? '').includes(marker))
        problems.push(`${where} step ${i + 1} marks "${marker.slice(0, 60)}", which its excerpt does not quote`);
    }
    const first = s.code.m?.[0];
    const line = first ? lineOf(src.source, first) : 0;
    if (line && s.claim?.ref !== `${src.path}:${line}`) {
      problems.push(`${where} step ${i + 1} claims ${s.claim?.ref}, but its marker is at ${src.path}:${line}`);
    }
  });
  // Only a command has `## Step` headings to hold a STEP marker to; a tool walkthrough shows none.
  const command = linkedPaths(name).command;
  const commandPath = command && join(root, command);
  if (commandPath && existsSync(commandPath)) {
    const numbers = [...readFileSync(commandPath, 'utf8').matchAll(/^## Step (\d+(?:\.\d+)?)/gm)].map((m) => m[1]);
    for (const [, n, total] of html.matchAll(/STEP ([\d.]+)\/(\d+)/g)) {
      if (+total !== numbers.length || !numbers.includes(n)) {
        problems.push(`${where} shows STEP ${n}/${total}, but /${name} has steps ${numbers.join(', ')}`);
      }
    }
  }
  return [...new Set(problems)];
};

/** The walkthrough with every claim line moved to its first marker's line. */
export const fixClaims = (root, html) => {
  const { steps } = parseWalkthrough(html);
  const paths = keyPaths(steps);
  const cache = {};
  const read = (path) => {
    if (!(path in cache)) cache[path] = existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null;
    return cache[path];
  };
  // One step per line, as /artifact writes them; a line that is not one parses as nothing.
  return html.replace(STEPS_RE, (whole) =>
    whole
      .split('\n')
      .map((text) => {
        let step;
        try {
          step = JSON.parse(text.trim().replace(/,$/, ''));
        } catch {
          return text;
        }
        const path = step?.code && paths[step.code.f];
        const source = path && read(path);
        const line = source && step.code.m?.[0] ? lineOf(source, step.code.m[0]) : 0;
        if (!line || !step.claim?.ref) return text;
        return text.replace(`"ref":"${step.claim.ref}"`, `"ref":"${path}:${line}"`);
      })
      .join('\n'),
  );
};

/**
 * The walkthrough with a current `full-<key>` copy of every file its excerpts quote, each placed
 * right after that key's excerpt block. A key whose file is missing keeps what it has.
 */
export const fillSources = (root, html) => {
  const { steps } = parseWalkthrough(html);
  let out = html;
  for (const [key, path] of Object.entries(keyPaths(steps))) {
    if (!existsSync(join(root, path))) continue;
    const block = fullBlock(key, readFileSync(join(root, path), 'utf8'));
    const existing = [...out.matchAll(blockRe('full'))].find((m) => m[1] === key);
    if (existing) {
      out = out.slice(0, existing.index) + block + out.slice(existing.index + existing[0].length);
      continue;
    }
    const excerpt = [...out.matchAll(blockRe('src'))].find((m) => m[1] === key);
    if (!excerpt) continue;
    const at = excerpt.index + excerpt[0].length;
    out = `${out.slice(0, at)}\n${block}${out.slice(at)}`;
  }
  return out;
};

// What a link hash covers. Shared-snippet text expanded into a command is left out, so editing
// a snippet that every command includes does not ask for 37 reviews; claim line numbers and the
// full source copies are left out of a walkthrough, so a change `build-guide` repairs does not either.
// So are its style and player, which `build-guide` copies from the template, and its node links,
// which `build-guide` derives from the pages the guide has.
const normalise = {
  command: (text) => text.replace(/(<!-- include(?:-block)?: [^>]+ -->)[\s\S]*?<!-- \/include(?:-block)? -->/g, '$1'),
  skill: (text) => text,
  doc: (text) => text,
  source: (text) => text,
  walkthrough: (text) =>
    stripNodeLinks(text)
      .replace(/("ref":"[^":]+):\d+"/g, '$1"')
      .replace(/\n?<script type="text\/plain" id="full-[\w-]+">[\s\S]*?<\/script>/g, '')
      .split(playerParts(text).style ?? '\0')
      .join('')
      .split(playerParts(text).player ?? '\0')
      .join(''),
};

/** The current hash of each of a subject's linked files, or null for one that is missing. */
export const linkHashes = (root, name) => {
  const out = {};
  for (const [kind, path] of Object.entries(linkedPaths(name))) {
    const full = join(root, path);
    out[kind] = existsSync(full)
      ? createHash('sha256')
          .update(normalise[kind](readFileSync(full, 'utf8')))
          .digest('hex')
          .slice(0, 12)
      : null;
  }
  return out;
};

export const readLinks = (root) => {
  const path = join(root, LINKS_PATH);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
};

export const renderLinks = (links) =>
  `${JSON.stringify(
    Object.fromEntries(
      Object.keys(links)
        .sort()
        .map((k) => [k, links[k]]),
    ),
    null,
    2,
  )}\n`;

/**
 * Link problems: a subject never stamped, a stamp for a subject that is gone, or a changed file.
 * `names` holds every command and every tool with a walkthrough (`tools/<verb>`).
 */
export const linkProblems = (root, names, links) => {
  const problems = [];
  for (const name of names) {
    const stamp = links[name];
    if (!stamp) {
      problems.push(
        `${subject(name)} has no entry in ${LINKS_PATH}; check its ${name.startsWith('tools/') ? 'two' : 'four'} files agree, then run \`node scripts/build-guide.mjs --stamp ${name}\``,
      );
      continue;
    }
    const now = linkHashes(root, name);
    const changed = Object.keys(now).filter((kind) => now[kind] !== stamp[kind]);
    if (!changed.length) continue;
    const paths = linkedPaths(name);
    const others = Object.keys(paths).filter((kind) => !changed.includes(kind));
    problems.push(
      `${subject(name)}: ${changed.map((k) => paths[k]).join(', ')} changed since its last stamp. ` +
        `Bring ${others.length ? others.map((k) => paths[k]).join(', ') : `its ${name.startsWith('tools/') ? 'two' : 'four'} files`} in line with it, ` +
        `then run \`node scripts/build-guide.mjs --stamp ${name}\``,
    );
  }
  for (const name of Object.keys(links)) {
    if (names.includes(name)) continue;
    problems.push(
      name.startsWith('tools/')
        ? `${LINKS_PATH} stamps ${name}, which has no walkthrough at docs/guide/walkthroughs/${name}.html`
        : `${LINKS_PATH} stamps /${name}, which is not in src/commands/`,
    );
  }
  return problems;
};
