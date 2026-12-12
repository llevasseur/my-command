// `section` — print a command section kept out of the command text because few runs need it.
//
// A command names the section with one line (`with --jev, run my-command-tools section
// task-jev and follow it`), so its text costs nothing on the runs that never take that path.
// Sections ship inside the toolkit directory, which every install surface already places.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bool } from '../lib/flags.mjs';
import { ToolkitError } from '../lib/proc.mjs';

export const usage = `section <name> | section --list

Print a section a command keeps out of its own text, as plain Markdown. Follow it as
part of the command that named it.

  --list   Name every section instead.
  --json   Print {name, path, text} instead of the text alone.`;

/** Where the sections live: beside the verbs, so they install with the toolkit. */
export const SECTIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'sections');

const NAME = /^[a-z0-9][a-z0-9-]*$/;

/** @returns {string[]} */
export function sectionNames() {
  if (!existsSync(SECTIONS_DIR)) return [];
  return readdirSync(SECTIONS_DIR)
    .filter((f) => f.endsWith('.md'))
    .map((f) => f.slice(0, -3))
    .sort();
}

/** @param {import('../cli.mjs').Ctx} ctx */
export function run(ctx) {
  if (bool(ctx.flags.list)) return { sections: sectionNames() };
  const name = ctx.positionals[0];
  if (!name) throw new ToolkitError('name a section, or pass --list', { sections: sectionNames() });
  if (!NAME.test(name) || !sectionNames().includes(name)) {
    throw new ToolkitError(`no section named \`${name}\``, { sections: sectionNames() });
  }
  const path = join(SECTIONS_DIR, `${name}.md`);
  // The source's HTML comments (its header and include markers) mean nothing to the reader.
  const text = readFileSync(path, 'utf8')
    .replace(/^<!--.*-->[ \t]*\n?/gm, '')
    .trim();
  return { name, path, text };
}

/** @param {{text?: string, sections?: string[]}} result */
export function line(result) {
  return result.sections ? result.sections.join('\n') : String(result.text ?? '');
}
