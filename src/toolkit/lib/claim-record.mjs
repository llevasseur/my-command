// The evidence a claim check reads: what a run's calls did and what they returned. What the run
// and its agents said along the way is a claim and is left out. A brief, a notice and an agent's
// result stay in, each labelled as no proof.
import { describe, extract, outcomeOf, short } from './observer-facts.mjs';

/**
 * @typedef {import('./observer-facts.mjs').Agent} Agent
 * @typedef {import('./observer-transcript.mjs').Event} Event
 */

/** Calls that only look, or that move the run along. Their results stay in the full files. */
const QUIET = /^(?:Read|Grep|Glob|LS|ToolSearch|Skill|TodoWrite|SendMessage|Task(?:Create|Update|List|Get))$/;
const EDITS = /^(?:Edit|Write|MultiEdit|NotebookEdit)$/;
const RESULT_SIZES = [700, 450, 300, 200, 120, 70];

/** What to call each input. An agent's words must not pass for the user's. @type {Record<string, string>} */
const LABELS = {
  typed: 'MESSAGE',
  brief: 'BRIEF (an agent wrote it, not proof)',
  message: 'MESSAGE FROM ANOTHER AGENT (not proof)',
  notification: "NOTICE (an agent's words in it are not proof)",
  host: 'HOST (a notice T3 Code wrote)',
};

/** What a run said is a claim, and a loaded command text or a compaction summary is not a result. @param {Event} e */
const isEvidence = (e) => e.kind === 'call' || (e.kind === 'input' && e.source in LABELS);

/** @param {Agent} agent @param {boolean} fromUser whether a person typed its messages @returns {Agent} */
export const evidenceOnly = (agent, fromUser) => ({
  ...agent,
  transcript: {
    ...agent.transcript,
    events: agent.transcript.events
      .filter(isEvidence)
      .map((e) => (e.source === 'typed' && !fromUser ? { ...e, source: 'brief' } : e)),
  },
});

/**
 * @param {Agent} agent @param {number} max characters of each result
 * @param {Map<string, number>} at where each result starts in the agent's full file
 * @param {Set<string>} acts the shell calls that tested, built, committed, merged or edited
 */
function entries(agent, max, at, acts) {
  /** @type {string[]} */
  const out = [];
  let quiet = 0;
  for (const e of agent.transcript.events) {
    const time = e.at.slice(11, 19);
    if (e.kind === 'input') {
      out.push(`L${e.line} ${time} ${LABELS[e.source]} ${short(e.text, max * 2)}`);
      continue;
    }
    const tool = e.tool ?? '';
    if (QUIET.test(tool)) {
      quiet += 1;
      continue;
    }
    const { outcome, mayHideFailure } = outcomeOf(e);
    if (EDITS.test(tool)) {
      out.push(`L${e.line} ${time} ${tool} ${short(describe(e), 160)}: ${outcome}`);
      continue;
    }
    const reported = tool === 'Agent' || tool === 'Task' ? ' (what that agent said, not proof of it)' : '';
    // A shell call that only looks at files gets the least room.
    const room = tool !== 'Bash' || acts.has(`${agent.key}:L${e.line}`) ? max * 2 : Math.ceil(max / 3);
    const hidden = mayHideFailure ? ` (${mayHideFailure} can hide a failure)` : '';
    out.push(
      `L${e.line} ${time} ${tool} ${short(describe(e), Math.max(120, room))}`,
      `  L${e.resultLine ?? '-'} [${at.get(`${e.id} result`) ?? '-'}] ${outcome}${hidden}${reported}: ${short(e.result ?? '', room)}`,
    );
  }
  if (quiet) out.push(`(${quiet} calls that only read, searched or tracked work are in the full file.)`);
  return out;
}

/**
 * Every call of every agent on a line or two, with results cut until the whole fits `budget`.
 * @param {Agent[]} agents from `evidenceOnly`, the run itself first
 * @param {Map<string, Map<string, number>>} positions per agent key, from `renderFull`
 * @param {string} request @param {number} budget characters
 * @returns {string}
 */
export function renderRecord(agents, positions, request, budget) {
  const facts = extract(agents, { line: 0, how: 'now', laterMarkers: [] });
  const last = facts.lastEditAndProof;
  const acts = new Set(facts.commands.filter((c) => c.kinds.length).map((c) => c.ref));
  const list = (/** @type {string[]} */ refs) => refs.join(', ') || 'none found';
  const head = [
    '# Record',
    '',
    'Made by a script from the transcripts. `main:L120` is line 120 of `main`. `…` marks a cut. `L120 [4567]` says that result starts at line 4567 of `full-<agent>.md`.',
    '',
    `- Last edits: ${list(last.lastEdits.map((e) => (e.certain ? e.ref : `${e.ref} (may edit)`)))}`,
    `- Tests, checks, builds and app runs after the last certain edit: ${list(last.proofsAfterLastCertainEdit)}`,
    `- CI reads: ${list(last.ciReads)}. Merges: ${list(last.merges)}`,
    '',
    '## What was asked',
    '',
    short(request, 4000),
  ];
  let text = '';
  for (const max of RESULT_SIZES) {
    const body = agents.flatMap((agent) => [
      '',
      `## ${agent.key}: ${agent.type}${agent.description ? `, "${agent.description}"` : ''}`,
      '',
      ...entries(agent, max, positions.get(agent.key) ?? new Map(), acts),
    ]);
    text = `${[...head, ...body].join('\n')}\n`;
    if (text.length <= budget) return text;
  }
  const half = Math.floor(budget / 2);
  return `${text.slice(0, half)}\n\n[The middle did not fit. It is in the full files.]\n\n${text.slice(-half)}`;
}

const NUMBER = /(?<![\w.#/-])\d[\d,]*(?:\.\d+)?(?![\w/-])/g;
/** Calls that print back what the run itself wrote. */
const OWN_WORDS = /\b(?:git commit|my-command-tools (?:commit|pr)\b|gh pr (?:create|edit|view))/;

/**
 * Where each number in the draft turns up in a call's result. It points at claims and settles
 * none: a match can be a coincidence, and a count need not be printed anywhere.
 * @param {string} draft @param {Agent[]} agents @param {string} draftPath
 * @returns {{number: string, line: number, seen: string[]}[]}
 */
export function numbersIn(draft, agents, draftPath) {
  const results = agents.flatMap((agent) =>
    agent.transcript.events
      .filter((e) => e.kind === 'call' && e.result && !OWN_WORDS.test(describe(e)))
      .filter((e) => !draftPath || !JSON.stringify(e.input).includes(draftPath))
      .map((e) => ({ ref: `${agent.key}:L${e.resultLine}`, text: String(e.result) })),
  );
  /** @type {Map<string, {number: string, line: number, seen: string[]}>} */
  const found = new Map();
  draft.split('\n').forEach((text, i) => {
    for (const [number] of text.matchAll(NUMBER)) {
      if (number.length < 2 || found.has(number)) continue;
      const same = new RegExp(`(?<![\\d.])${number.replace(/\./g, '\\.')}(?!\\d|\\.\\d)`);
      const seen = results.flatMap((r) => {
        const at = r.text.search(same);
        return at === -1 ? [] : [`${r.ref} "${short(r.text.slice(Math.max(0, at - 60), at + 60), 130)}"`];
      });
      found.set(number, { number, line: i + 1, seen: seen.slice(-2) });
    }
  });
  return [...found.values()];
}

/** The draft with its lines numbered, then its numbers. @param {string} draft @param {ReturnType<typeof numbersIn>} numbers */
export function renderDraft(draft, numbers) {
  const lines = draft
    .trimEnd()
    .split('\n')
    .map((text, i) => `${i + 1} | ${text}`);
  const rows = numbers.map((n) => `- ${n.number} (draft line ${n.line}): ${n.seen.join('; ') || 'in no result'}`);
  return [
    '# The draft report: every line is a claim',
    '',
    ...lines,
    '',
    '## Its numbers, and results that hold the same digits',
    '',
    'A script matched digits only. A match can be a coincidence, and a number in no result can be a correct count.',
    '',
    ...(rows.length ? rows : ['- none']),
    '',
  ].join('\n');
}
