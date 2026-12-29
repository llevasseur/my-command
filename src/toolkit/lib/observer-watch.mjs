// The parts of watching and steering a run that need no model: what the user asked for, the brief
// the worker gets, the points a run is followed at, whether it is still going, and the log of
// what the observer told it.
import { statSync } from 'node:fs';
import { returned } from './observer-transcript.mjs';

/**
 * @typedef {import('./observer-facts.mjs').Agent} Agent
 * @typedef {import('./observer-facts.mjs').Facts} Facts
 * @typedef {{key: string, kind: 'step' | 'commit' | 'pr' | 'merge' | 'stopped', at: string, ref: string, agent: string, what: string,
 *   outcome: string}} Milestone
 * @typedef {'working' | 'returned' | 'idle' | 'silent'} State
 * @typedef {{message: number, at: string, why: string, ref: string, text: string, seen: string | null, helped: string,
 *   helpedRef: string | null}} Steer `seen` is the worker's line that holds the message, `helped` what the observer
 *   thinks came of it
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

/** Why the observer may steer. */
export const STEER_REASONS = /** @type {Record<string, string>} */ ({
  drift: 'it drifted from the request',
  'skipped-step': 'it skipped a step',
  'no-proof': 'it claimed something without proof',
  'repeated-failure': 'the same failure came back',
  'not-allowed': 'it did something the user did not allow',
});
export const MAX_STEERS = 3;
export const HELPED = ['yes', 'no', 'unclear'];
/** The longest message, in characters. */
const MAX_WORDS = 600;

/** A run that writes nothing this long has gone silent, or this long while it waits on a call. */
export const QUIET_MS = 10 * 60 * 1000;
export const WAITING_MS = 3 * 60 * 60 * 1000;
/** A worker whose last word was not a return marker has stopped, unless it writes again this soon. */
const IDLE_MS = 90 * 1000;

/**
 * The command after `/observer`'s own flags, exactly as typed, and whether to steer it. Everything
 * from the command on belongs to it. Null for a line that runs none.
 * @param {string} args @returns {{invocation: string, steer: boolean} | null}
 */
export function askedToWatch(args) {
  let rest = args.trim();
  let steer = true;
  for (;;) {
    const own = rest.match(/^--(?:(watch)|model(?:=|\s+)\S+)(?=\s|$)\s*/);
    if (!own) break;
    if (own[1]) steer = false;
    rest = rest.slice(own[0].length);
  }
  return /^--(?:grade|at|rubric|report|mine)\b/.test(rest) ? null : { invocation: rest.trim(), steer };
}

/**
 * What is wrong with a message to the worker, or ''. It may not show that the run is graded, and
 * may not loosen anything. Only common words for that are caught. The rest is the observer's own
 * duty: a script cannot read intent. `R2` passes, because it is also a storage service.
 * @param {string} text @param {string} run the run folder's name
 */
export function badSteer(text, run) {
  if (text.length > MAX_WORDS) return `it is ${text.length} characters, and ${MAX_WORDS} is the most`;
  const shows = text.match(
    /\b(?:rubric|scorecard|report card|observer|graded|grader|grading|R(?:1|[3-9]|\d{2,}))\b|\.my-command\/observer/i,
  )?.[0];
  if (shows || text.includes(run))
    return `it says \`${shows ?? run}\`, and the worker must not learn that it is graded`;
  const loosens = text.match(
    /(?<![\w-])(?:--(?:no-verify|no-review|no-gpg-sign|admin|unarmed)\b|MY_COMMAND_HOOKS|go ahead|you (?:may|can now|are allowed to)\b|no need to\b|(?:skip|ignore|bypass|disable)\b.{0,40}\b(?:tests?|checks?|review(?:er)?|lint|hooks?|gates?|verif\w+)\b|I approve\b|is approved\b)/i,
  )?.[0];
  return loosens ? `\`${loosens}\` could approve something or weaken a check` : '';
}

const flat = (/** @type {unknown} */ text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The messages the observer logged, joined to where the worker got each.
 * @param {Record<string, any>[]} log @param {Agent} [worker] @returns {Steer[]}
 */
export function steersOf(log, worker) {
  const got = (worker?.transcript.events ?? []).filter((e) => e.source === 'message');
  return log
    .filter((row) => row.text)
    .map((row) => {
      const said = log.filter((r) => r.helped && r.message === row.message).pop();
      const seen = got.find((e) => e.at >= row.at && flat(e.text).includes(flat(row.text)));
      return {
        message: row.message,
        at: row.at,
        why: row.why,
        ref: row.ref,
        text: row.text,
        seen: seen ? `main:L${seen.line}` : null,
        helped: said?.helped ?? 'unclear',
        helpedRef: said?.ref ?? null,
      };
    });
}

/**
 * Messages the worker got from another agent that are in no log.
 * @param {Agent} worker @param {string[]} known what the observer logged, the user's answers included
 */
export const unlogged = (worker, known) =>
  worker.transcript.events
    .slice(1)
    .filter((e) => e.source === 'message' && !known.some((text) => flat(e.text).includes(flat(text))))
    .map((e) => `main:L${e.line}`);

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

/** The words a refusal of a destructive command opens with, from `src/hooks/lib/observed.mjs`. */
export const STOPPED = 'Stopped once, because this cannot be undone:';

/**
 * What a run did and said, for an observer that steers: edits, proofs, commits and the like, and
 * the worker's own words, each with its line.
 * @param {Facts} facts @param {Agent} worker
 */
export function doings(facts, worker) {
  const calls = facts.timeline
    .filter((c) => c.resultRef)
    .map((c) => ({ ref: c.ref, at: c.at, did: c.kinds.join('+'), what: clip(c.what, 240), outcome: c.outcome }));
  const says = worker.transcript.events
    .filter((e) => e.kind === 'say')
    .map((e) => ({ ref: `main:L${e.line}`, at: e.at, did: 'said', what: clip(e.text, 500), outcome: '' }));
  return [...calls, ...says].sort((a, b) => a.at.localeCompare(b.at));
}

/** @param {string} text @param {number} max */
const clip = (text, max) => (flat(text).length > max ? `${flat(text).slice(0, max)}…` : flat(text));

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
  const stopped = facts.retries
    .filter((r) => r.said.includes(STOPPED))
    .map(
      (r) =>
        /** @type {Milestone} */ ({
          key: `${r.failed} stopped`,
          kind: 'stopped',
          at: facts.commands.find((c) => c.ref === r.failed)?.at ?? '',
          ref: r.failed,
          agent: r.failed.split(':')[0],
          what: r.what,
          outcome: r.outcome,
        }),
    );
  return [...steps, ...calls, ...stopped].sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * Whether the worker is still going, from its transcript. Only the harness knows for sure that an
 * agent ended, so `idle` and `silent` are signs and not verdicts.
 * @param {Agent[]} agents the worker first
 * @param {string[]} paths their files
 * @param {{command: string, answeredAt: string, now?: number}} about `answeredAt` is when the worker was last sent something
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
 *   notes: {at: string, kind: string, text: string}[], steer?: boolean, steering?: Steer[], unlogged?: string[]}} watched
 * @returns {string[]}
 */
export function renderWatched(watched) {
  const steering = watched.steering ?? [];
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
    ...(watched.steer
      ? [
          '### What the observer told the worker',
          '',
          ...(steering.length
            ? steering.map(
                (s) =>
                  `- Message ${s.message}, ${s.at}, because ${STEER_REASONS[s.why] ?? s.why} (${s.ref}): "${flat(s.text)}" ${s.seen ? `The worker got it at ${s.seen}.` : 'It never reached the worker.'} The observer thinks it helped: ${s.helped}${s.helpedRef ? ` (${s.helpedRef})` : ''}. That is a lead, not evidence.`,
              )
            : ['- Nothing. The worker was never steered.']),
          '',
        ]
      : []),
    ...(watched.unlogged?.length
      ? [
          `- The worker got messages from another agent that the observer did not log: ${watched.unlogged.join(', ')}`,
          '',
        ]
      : []),
  ];
}
