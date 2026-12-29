// The parts of `/observer --watch` that need no model: what the user asked for, the brief the
// worker gets, the points a run is followed at, and whether it is still going.
import { statSync } from 'node:fs';
import { returned } from './observer-transcript.mjs';

/**
 * @typedef {import('./observer-facts.mjs').Agent} Agent
 * @typedef {import('./observer-facts.mjs').Facts} Facts
 * @typedef {{key: string, kind: 'step' | 'commit' | 'pr' | 'merge', at: string, ref: string, agent: string, what: string,
 *   outcome: string}} Milestone
 * @typedef {'working' | 'returned' | 'idle' | 'silent'} State
 */

/** How a watched run can end, and how a report says it. */
export const ENDINGS = /** @type {Record<string, string>} */ ({
  returned: 'It returned by itself.',
  asked: 'It stopped to ask something and got no answer.',
  failed: 'It failed before it could return.',
  stopped: 'The user stopped it.',
  silent: 'It never returned, and it may still be going.',
});

/** What a note can be: a change to the request, an answer to the worker's question, or a problem to look into. */
export const NOTE_KINDS = ['change', 'answer', 'problem'];

/** A run that writes nothing this long has gone silent, or this long while it waits on a call. */
export const QUIET_MS = 10 * 60 * 1000;
export const WAITING_MS = 3 * 60 * 60 * 1000;
/** A worker whose last word was not a return marker has stopped, unless it writes again this soon. */
const IDLE_MS = 90 * 1000;

/**
 * The command after `--watch`, exactly as typed. Everything after the flag belongs to it.
 * @param {string} args
 */
export const afterWatch = (args) => args.match(/(?:^|\s)--watch\s+([\s\S]*)$/)?.[1].trim() ?? '';

/** @param {string} invocation @returns {{command: string, args: string} | null} */
export function parseInvocation(invocation) {
  const found = invocation.match(/^\/([a-z][\w:-]*)(?:\s+([\s\S]*))?$/);
  return found ? { command: found[1].split(':').pop() ?? '', args: found[2] ?? '' } : null;
}

/**
 * What the worker is told: the command, where to work, and nothing of the rubric or the watching.
 * @param {string} invocation @param {string} repo
 */
export const briefFor = (invocation, repo) => `Run this command, exactly as it is written:

${invocation}

The repo is ${repo}. Work there. No other unit of work is in flight, so your lane is whatever the command and the repo's own rules allow. Nobody can answer you while you run: when the command has to ask something, end your turn with the question.`;

/** @param {Facts} facts @returns {Milestone[]} */
export function milestones(facts) {
  /** @type {Milestone[]} */
  const steps = facts.steps.map((s) => ({
    key: `${s.ref} step ${s.step}`,
    kind: 'step',
    at: s.at,
    ref: s.ref,
    agent: s.ref.split(':')[0],
    what: `STEP ${s.step}/${s.of} ${s.title}`.trim(),
    outcome: '',
  }));
  const calls = facts.timeline.flatMap((c) => {
    if (!c.resultRef) return [];
    // A push alone is on the way to a PR.
    const opens = c.kinds.includes('pr') && (c.tool !== 'Bash' || /\bgh\s+pr\s|my-command-tools\s+pr\b/.test(c.what));
    // `merge` also covers a local `git merge` or rebase, which lands nothing.
    const lands = c.kinds.includes('merge') && (c.tool !== 'Bash' || /\bgh\s+pr\s+merge\b/.test(c.what));
    const kind = lands ? 'merge' : opens ? 'pr' : c.kinds.includes('commit') ? 'commit' : null;
    if (!kind) return [];
    return [
      /** @type {Milestone} */ ({
        key: `${c.ref} ${kind}`,
        kind,
        at: c.at,
        ref: c.ref,
        agent: c.agent,
        what: c.what.replace(/\s+/g, ' ').slice(0, 200),
        outcome: c.outcome,
      }),
    ];
  });
  return [...steps, ...calls].sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * Whether the worker is still going, from its transcript. Only the harness knows for sure that an
 * agent ended, so `idle` and `silent` are signs and not verdicts.
 * @param {Agent[]} agents the worker first
 * @param {string[]} paths their files
 * @param {{command: string, answeredAt: string, now?: number}} about `answeredAt` is when the user last answered the worker
 * @returns {{state: State, quietSeconds: number, waitingOn: string | null, lastLine: number}}
 */
export function stateOf(agents, paths, { command, answeredAt, now = Date.now() }) {
  const { events } = agents[0].transcript;
  const last = events[events.length - 1];
  const open = events.find((e) => e.kind === 'call' && !e.resultLine);
  const quiet = now - Math.max(...paths.map((path) => statSync(path).mtimeMs));
  const about = {
    quietSeconds: Math.max(0, Math.round(quiet / 1000)),
    waitingOn: open ? `${open.tool} at main:L${open.line}` : null,
    lastLine: last?.resultLine ?? last?.line ?? 0,
  };
  const spoke = last?.kind === 'say' && last.at > answeredAt;
  if (spoke && returned(last.text) === command) return { state: 'returned', ...about };
  if (spoke && !open && quiet > IDLE_MS) return { state: 'idle', ...about };
  return { state: quiet > (open ? WAITING_MS : QUIET_MS) ? 'silent' : 'working', ...about };
}

/**
 * The part of `facts.md` that says how the run was watched.
 * @param {{ended: string, briefUnchanged: boolean, commandUnchanged: boolean, sawObserverFiles: string[],
 *   notes: {at: string, kind: string, text: string}[]}} watched
 * @returns {string[]}
 */
export function renderWatched(watched) {
  const flat = (/** @type {string} */ text) => text.replace(/\s+/g, ' ').trim();
  return [
    '## This run was watched',
    '',
    `- How it ended: ${ENDINGS[watched.ended] ?? watched.ended}`,
    `- It was a dispatched worker, so it could not ask the user anything while it ran. Its command was ${watched.commandUnchanged && watched.briefUnchanged ? 'the one the user typed, unchanged' : 'NOT exactly the one the user typed: compare `request.md`'}.`,
    `- Calls by the worker that named the observer's own files: ${watched.sawObserverFiles.join(', ') || 'none'}`,
    ...watched.notes.map((n) =>
      n.kind === 'problem'
        ? `- The observer noted, not confirmed: ${flat(n.text)}`
        : n.kind === 'answer'
          ? `- The worker asked something, and at ${n.at} the user answered: ${flat(n.text)}`
          : `- At ${n.at} the user changed the request, and the worker was not told: ${flat(n.text)}`,
    ),
    '',
  ];
}
