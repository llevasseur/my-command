// The guide's tool and agent pages, generated so they cannot drift from what they describe.
//
// A tool page is one `my-command-tools` verb: its `usage` export, the same text `<verb> --help`
// prints, read by importing src/toolkit/verbs/<verb>.mjs, plus the opening comment of that file
// and the commands whose source calls it. An agent page is one agents/<name>.md: its frontmatter,
// the first paragraph of its role, and the commands whose source names it.
//
// build-guide writes both into docs/guide/reference.generated.js, and `--check` fails when that
// file is stale.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const REFERENCE_PATH = join('docs', 'guide', 'reference.generated.js');
// One walkthrough per tool that has one, relative to docs/guide/.
export const toolWalkthroughHref = (verb) => `walkthroughs/tools/${verb}.html`;

const names = (dir, keep) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter(keep)
        .map((f) => f.replace(/\.(mjs|md)$/, ''))
        .sort()
    : [];

/** Verb names, one per src/toolkit/verbs/<verb>.mjs that is not a test. */
export const listVerbs = (root) =>
  names(join(root, 'src', 'toolkit', 'verbs'), (f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs'));

/** Agent names, one per agents/<name>.md. */
export const listAgents = (root) => names(join(root, 'agents'), (f) => f.endsWith('.md'));

// Each verb's `usage`, read the way the CLI reads it: by importing the module. One child process
// for all of them keeps the build synchronous. Some usage text embeds `homedir()`, so the child
// runs under a placeholder HOME that is written back as `~`; otherwise the page differs per machine.
const HOME_MARK = '/__guide_home__';
const readUsages = (root, verbs) => {
  if (!verbs.length) return {};
  const dir = pathToFileURL(join(root, 'src', 'toolkit', 'verbs')).href;
  const code = `const out = {};
for (const v of ${JSON.stringify(verbs)}) out[v] = (await import(${JSON.stringify(dir)} + '/' + v + '.mjs')).usage ?? '';
process.stdout.write(JSON.stringify(out));`;
  const env = { ...process.env, HOME: HOME_MARK, USERPROFILE: HOME_MARK };
  const out = JSON.parse(
    execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: root, encoding: 'utf8', env }),
  );
  for (const v of Object.keys(out)) out[v] = String(out[v]).replaceAll(HOME_MARK, '~');
  return out;
};

const tidy = (text) => text.replace(/\s+/g, ' ').trim();

/** A module's opening `//` comment as plain lines, without the comment marks. */
const headerComment = (source) => {
  const lines = source.split('\n');
  const out = [];
  for (let k = lines[0]?.startsWith('#!') ? 1 : 0; k < lines.length && lines[k].startsWith('//'); k++) {
    out.push(lines[k].replace(/^\/\/\s?/, ''));
  }
  return out.join('\n');
};

/** The first paragraph of a module's opening `//` comment, without its "`verb` — " lead. */
export const headerSummary = (source) => {
  const lines = source.split('\n');
  let k = lines[0]?.startsWith('#!') ? 1 : 0;
  const para = [];
  for (; k < lines.length && lines[k].startsWith('//'); k++) {
    const text = lines[k].replace(/^\/\/\s?/, '');
    if (!text.trim()) {
      if (para.length) break;
      continue;
    }
    para.push(text);
  }
  const out = tidy(para.join(' ')).replace(/^`[^`]+`\s*[—–-]\s*/, '');
  return out ? out[0].toUpperCase() + out.slice(1) : '';
};

/**
 * The flags a usage text documents, as `[term, description]`: an indented `--flag` row with two
 * or more spaces before its description (one, when the description opens with a capital), and
 * the lines under that description joined to it. A flag indented under a subcommand row
 * (`  begin   …`) is named with that subcommand first.
 */
export const parseUsageFlags = (usage) => {
  const lines = usage.split('\n');
  const rows = [];
  let sub = '';
  for (let k = 0; k < lines.length; k++) {
    const line = lines[k];
    const subRow = line.match(/^ {2}([a-z][\w-]*)(?:\s{2,}|\s(?=[A-Z]))\S/);
    if (subRow) sub = subRow[1];
    else if (/^\S/.test(line)) sub = '';
    const m = line.match(/^(\s+)(--[a-z][\w-]*(?:[ =]\[?<[^>]+>\]?)?(?:,\s*-\w)?)(?:\s{2,}|\s(?=[A-Z]))(\S.*)$/);
    if (!m) continue;
    const col = line.length - m[3].length;
    const desc = [m[3]];
    while (k + 1 < lines.length) {
      const next = lines[k + 1];
      const indent = next.length - next.trimStart().length;
      if (!next.trim() || indent < col - 1 || next.trim().startsWith('--')) break;
      desc.push(next.trim());
      k++;
    }
    // Only a flag indented under a subcommand row belongs to it; one at the rows' own depth is global.
    rows.push([sub && m[1].length > 2 ? `${sub} ${m[2]}` : m[2], tidy(desc.join(' '))]);
  }
  return rows;
};

/**
 * The JSON fields a verb's help or opening comment names: a camelCase or dotted `code` span that
 * is not a file name, or one the text says the verb reports.
 */
export const parseOutputFields = (usage) => {
  const fields = new Set();
  for (const [, name] of usage.matchAll(/`([a-z][a-zA-Z0-9]*(?:\.[a-zA-Z][a-zA-Z0-9]*)*)`/g)) {
    if (/[A-Z.]/.test(name) && !/\.(?:m?js|json|md|html|sh|ts)$/.test(name)) fields.add(name);
  }
  for (const [, name] of usage.matchAll(
    /\b(?:[Rr]eports?|[Rr]eported as|[Rr]eturns?|sets?)\s+`([a-z][a-zA-Z0-9.]*)`/g,
  )) {
    fields.add(name);
  }
  return [...fields].sort();
};

const synopsis = (usage) => {
  const lines = usage.split('\n');
  const end = lines.findIndex((l) => !l.trim());
  return (end === -1 ? lines : lines.slice(0, end)).join('\n');
};

const commandSources = (root) => {
  const dir = join(root, 'src', 'commands');
  return names(dir, (f) => f.endsWith('.md')).map((name) => [name, readFileSync(join(dir, `${name}.md`), 'utf8')]);
};

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mentions = (sources, phrase) => {
  const re = new RegExp(`${escapeRe(phrase)}(?![\\w-])`);
  return sources.filter(([, text]) => re.test(text)).map(([name]) => name);
};

/** Everything a tool page shows, keyed by verb. */
export const collectTools = (root) => {
  const verbs = listVerbs(root);
  const usages = readUsages(root, verbs);
  const sources = commandSources(root);
  const out = {};
  for (const verb of verbs) {
    const usage = String(usages[verb] ?? '').replace(/\s+$/, '');
    const source = readFileSync(join(root, 'src', 'toolkit', 'verbs', `${verb}.mjs`), 'utf8');
    const href = toolWalkthroughHref(verb);
    out[verb] = {
      summary: headerSummary(source),
      synopsis: synopsis(usage),
      flags: parseUsageFlags(usage),
      fields: parseOutputFields(`${usage}\n${headerComment(source)}`),
      help: usage,
      usedBy: mentions(sources, `my-command-tools ${verb}`),
      walkthrough: existsSync(join(root, 'docs', 'guide', href)) ? href : null,
    };
  }
  return out;
};

const frontmatter = (source) => {
  const m = source.match(/^---\n([\s\S]*?)\n---\n/);
  const fields = {};
  for (const line of m ? m[1].split('\n') : []) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (kv) fields[kv[1]] = kv[2].trim();
  }
  return { fields, body: m ? source.slice(m[0].length) : source };
};

/** Everything an agent page shows, keyed by name. */
export const collectAgents = (root) => {
  const sources = commandSources(root);
  const out = {};
  for (const name of listAgents(root)) {
    const { fields, body } = frontmatter(readFileSync(join(root, 'agents', `${name}.md`), 'utf8'));
    const role = body
      .trim()
      .split(/\n\s*\n/)
      .find((p) => p.trim() && !p.startsWith('#'));
    out[name] = {
      description: fields.description ?? '',
      model: fields.model ?? '',
      // `inherit` is how the strong tier is spelled on Claude Code; a named model is the cheap one.
      tier: fields.model === 'inherit' ? 'strong' : 'cheap',
      tools: (fields.tools ?? '')
        .split(',')
        .map((t) => t.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean),
      role: tidy(role ?? ''),
      dispatchedBy: mentions(sources, name),
    };
  }
  return out;
};

/** The text of docs/guide/reference.generated.js. */
export const renderReference = (tools, agents) =>
  '// Generated by scripts/build-guide.mjs from src/toolkit/verbs/*.mjs and agents/*.md.\n' +
  '// Do not edit: run `pnpm build:guide`.\n' +
  '// biome-ignore-all format: generated output; build-guide --check compares it byte for byte\n' +
  `window.MC_GUIDE_TOOLS = ${JSON.stringify(tools, null, 2)};\n` +
  `window.MC_GUIDE_AGENTS = ${JSON.stringify(agents, null, 2)};\n`;
