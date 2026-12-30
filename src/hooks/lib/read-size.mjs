// How much file text a call is about to put into a subagent's context, counted from disk before it
// runs. Covers `Read` and the shell commands that print a file. A command whose output cannot be
// worked out this way is not judged.
import { readFileSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { pipelines, stageWords } from './bash-shapes.mjs';

/** Bytes one file may put into context in one call: about 250 lines of code, or 3,000 tokens. */
export const MAX_FILE_BYTES = 12_000;

/** Bytes one shell call may print from several files that each fit on their own. */
export const MAX_CALL_BYTES = 24_000;

/** Above this a file is not opened to count a slice of it. */
const MAX_COUNTED_BYTES = 5_000_000;

/** Files `Read` renders rather than returning as text, so their size on disk says nothing. */
const NOT_TEXT = /\.(png|jpe?g|gif|webp|bmp|ico|pdf|ipynb)$/i;

/** Commands that print their whole input. */
const WHOLE = new Set(['cat', 'nl']);

/** Characters the shell expands, which leave the real path unknown here. */
const EXPANDS = /[$`*?[\]{}~]/;

/** A redirect that only silences or joins a stream, and so leaves the output on screen. */
const HARMLESS_REDIRECT = /\s(?:2>\s*\/dev\/null|2>&1)(?=\s|$)/g;

/** A fallback that prints nothing, so the command before it still prints what it would. */
const HARMLESS_FALLBACK = /\|\|\s*(?:true|:)(?=\s*(?:[;&\n]|$))/g;

/**
 * Shell that may skip a command or send its output elsewhere: a group, a substitution, a loop, a
 * condition, a heredoc, a comment, `||`, `|&`, or a command continued on the next line.
 */
const UNJUDGED = [
  /[(){}`]|<<|\|\||\|&|\|\s*\n|\\\n/,
  /(?:^|\s)#/,
  /(?:^|[;&|\n])\s*(?:for|while|until|if|case|select|test|\[\[?)\s/,
];

/**
 * @typedef {object} Printed
 * @property {string} path  Absolute.
 * @property {number} bytes What the call would print from it.
 */

/** @typedef {{from: number, to: number}} Range 1-based and inclusive. */

/** @param {string} path @returns {number | null} null when it is not a readable text file */
function sizeOf(path) {
  if (NOT_TEXT.test(path)) return null;
  try {
    const stat = statSync(path);
    return stat.isFile() ? stat.size : null;
  } catch {
    return null;
  }
}

/**
 * The bytes some line ranges of a file hold. `ranges` is given the line count, since `tail` and
 * `$` count from the end.
 * @param {string} path @param {(lines: number) => Range[]} ranges
 * @returns {number | null}
 */
function bytesIn(path, ranges) {
  const size = sizeOf(path);
  if (size === null || size > MAX_COUNTED_BYTES) return null;
  // No slice of a file this small can be over the limit.
  if (size <= MAX_FILE_BYTES) return size;
  const lines = readFileSync(path, 'utf8').split('\n');
  let bytes = 0;
  for (const { from, to } of ranges(lines.length)) {
    for (const line of lines.slice(Math.max(0, from - 1), Math.max(0, to))) bytes += Buffer.byteLength(line) + 1;
  }
  return bytes;
}

/**
 * What a `Read` would return.
 * @param {Record<string, any>} input @param {string} path @param {string} cwd
 * @returns {Printed | null}
 */
export function readBytes(input, path, cwd) {
  if (input.pages !== undefined) return null;
  const target = isAbsolute(path) ? path : resolve(cwd, path);
  const from = input.offset === undefined ? 1 : Math.max(1, Number(input.offset));
  const count = input.limit === undefined ? Number.POSITIVE_INFINITY : Number(input.limit);
  if (Number.isNaN(from) || Number.isNaN(count)) return null;
  const whole = from === 1 && count === Number.POSITIVE_INFINITY;
  const bytes = whole ? sizeOf(target) : bytesIn(target, () => [{ from, to: from + count - 1 }]);
  return bytes === null ? null : { path: target, bytes };
}

/**
 * The ranges a `sed -n` script prints, or null when it does anything besides print line ranges.
 * @param {string} script
 * @returns {((lines: number) => Range[]) | null}
 */
function sedRanges(script) {
  /** @type {{from: number, to: number | '$'}[]} */
  const found = [];
  for (const part of script.split(';')) {
    const m = /^\s*(\d+)(?:,(\d+|\$))?p\s*$/.exec(part);
    if (!m) return null;
    const from = Number(m[1]);
    found.push({ from, to: m[2] === '$' ? '$' : Number(m[2] ?? m[1]) });
  }
  return (lines) => found.map(({ from, to }) => ({ from, to: to === '$' ? lines : to }));
}

/**
 * The files and ranges a `head` or `tail` prints, or null when a flag makes that unknown.
 * @param {string[]} words
 * @returns {{files: string[], ranges: (lines: number) => Range[]} | null}
 */
function headOrTail(words) {
  let count = '10';
  /** @type {string[]} */
  const files = [];
  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    if (word === '-n') {
      count = words[i + 1] ?? '';
      i += 1;
    } else if (/^-n?[+-]?\d+$/.test(word)) count = word.replace(/^-n?/, '');
    else if (word === '-q') continue;
    else if (word.startsWith('-')) return null;
    else files.push(word);
  }
  const m = /^(\+?)(\d+)$/.exec(count);
  if (!m) return null;
  const n = Number(m[2]);
  if (words[0] === 'head') return m[1] ? null : { files, ranges: () => [{ from: 1, to: n }] };
  return { files, ranges: (lines) => [{ from: m[1] ? n : Math.max(1, lines - n), to: lines }] };
}

/**
 * The files one command prints and how much of each, or null when it is not one of the known
 * printers or its output cannot be worked out.
 * @param {string[]} words
 * @returns {{files: string[], ranges: ((lines: number) => Range[]) | null} | null}
 */
function printer(words) {
  const bin = words[0];
  if (WHOLE.has(bin)) return { files: words.slice(1).filter((w) => !w.startsWith('-')), ranges: null };
  if (bin === 'head' || bin === 'tail') return headOrTail(words);
  if (bin !== 'sed' || words[1] !== '-n' || words[2] === undefined) return null;
  const ranges = sedRanges(words[2]);
  return ranges ? { files: words.slice(3), ranges } : null;
}

/**
 * What a shell command would print from files, one entry per file it prints. A `cd` to a literal
 * path moves the ones after it.
 * @param {string} command @param {string} cwd
 * @returns {Printed[]}
 */
export function printedFiles(command, cwd) {
  /** @type {Map<string, number>} */
  const out = new Map();
  let dir = cwd;
  const plain = command.trim().replace(HARMLESS_REDIRECT, '').replace(HARMLESS_FALLBACK, '');
  if (UNJUDGED.some((shape) => shape.test(plain))) return [];
  for (const stages of pipelines(plain)) {
    const words = stageWords(stages[0]);
    if (words[0] === 'cd') {
      // An unknown directory makes every relative path after it unknown too.
      if (words.length !== 2 || EXPANDS.test(words[1])) return [...out].map(([path, bytes]) => ({ path, bytes }));
      dir = resolve(dir, words[1]);
      continue;
    }
    // Piped onward, or into a file: the next program decides what reaches the context.
    if (stages.length > 1 || /[<>]/.test(stages[0])) continue;
    const printed = printer(words);
    if (!printed) continue;
    for (const file of printed.files) {
      if (EXPANDS.test(file)) continue;
      const path = resolve(dir, file);
      const bytes = printed.ranges ? bytesIn(path, printed.ranges) : sizeOf(path);
      if (bytes !== null) out.set(path, (out.get(path) ?? 0) + bytes);
    }
  }
  return [...out].map(([path, bytes]) => ({ path, bytes }));
}
