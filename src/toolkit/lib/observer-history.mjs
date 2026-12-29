// What several scorecards say together: the failures that came back, how a command did before and
// after its text changed, and how often the user agrees with the grader. Everything is counted
// here, with the number of runs behind it. No model works out a figure, and nothing is averaged.
import { asRecord } from './json.mjs';
import { MYCOMMAND, plain, repoName } from './observer-card.mjs';
import { gradeCard, LABELS, REDONE_LABEL, rows } from './observer-grades.mjs';
import {
  ANSWERS,
  CAUSES,
  FAILURE_CATEGORIES,
  FINDING_CATEGORIES,
  NEXT_STEPS,
  notTheAgent,
  QUESTIONS,
} from './observer-scorecard.mjs';

/** Fewer settled answers than this on either side of a version change say nothing about it. */
export const ENOUGH = 5;
/** The same category and cause in this many runs is a suggestion. */
const REPEATED = 2;
const SCHEMA = 1;
const CANT_TELL = "can't tell";
const IDS = QUESTIONS.map((_, i) => i + 1);

const KINDS = /** @type {const} */ (['observed', 'steered', 'graded']);
const KIND_WORDS = {
  observed: 'observed with no message',
  steered: 'steered',
  graded: 'graded afterwards with `--grade`',
};
const CAUSE_WORDS = /** @type {Record<string, string>} */ ({
  agent: 'the agent',
  command: 'MyCommand',
  repo: 'the repo',
  environment: 'the machine or an outside service',
  [CANT_TELL]: 'not settled',
});

/** Mistakes that a check in the repo can catch. The steps of a command should prevent the others. */
const REPO_CAN_CHECK = new Set(['rule-broken', 'repeated-failure']);

/**
 * @typedef {typeof KINDS[number]} Kind
 * @typedef {{run: string, grade: number, card: Record<string, any> | null, version: string | null, watched: boolean,
 *   messaged: boolean}} Saved one scorecard file. `card` is null when it cannot be read, `version` is the hash of the
 *   command text kept beside it, and `watched` and `messaged` come from the run folder
 * @typedef {Saved & {card: Record<string, any>}} Usable
 * @typedef {{run: string, at: string, seen: boolean, answers: Record<string, {answer: string, why: string}>}} Mine
 *   what the user answered. `seen` when they had seen the grader's answers before
 * @typedef {{name: string, folders: string[], kind: Kind, couldSteer: boolean, command: string | null,
 *   version: string | null, repo: string | null, startedAt: string, gradings: number, card: Record<string, any>,
 *   disagree: {question: number, answers: string[]}[]}} Run
 * @typedef {{run: string, repo: string | null, command: string | null, what: string, severity?: string,
 *   confirmed?: boolean, next?: string | null}} Seen
 * @typedef {{type: string, category: string, cause: string, runs: string[], of: number,
 *   kinds: Record<Kind, number>, seen: Seen[], next: string | null, do: string}} Group
 * @typedef {{fail: number, notAgent: number, cantTell: number, steered: number, of: number}} Count failures that the
 *   agent did not cause are in both `fail` and `notAgent`
 * @typedef {{version: string, firstRun: string, runs: string[], questions: Record<string, Count>,
 *   letters: Record<string, number>}} Version
 * @typedef {{from: string, to: string, runs: [number, number], enough: number[], tooFew: number[],
 *   alsoChanged: string[]}} Change
 */

/** @template T @param {T[]} items @returns {T[]} */
const unique = (items) => [...new Set(items)];

/** The valid answers of a scorecard, by question. @param {Record<string, any>} card */
function answersOf(card) {
  /** @type {Record<string, {answer: string, steered: boolean, why: string}>} */
  const out = {};
  for (const q of rows(card.questions)) {
    if (IDS.includes(Number(q.id)) && ANSWERS.includes(String(q.answer))) {
      out[String(Number(q.id))] = { answer: String(q.answer), steered: q.steered === true, why: plain(q.why) };
    }
  }
  return out;
}

/** Why a scorecard cannot be used at all, or ''. @param {Record<string, any> | null} card */
function unusable(card) {
  if (!card) return 'it cannot be read';
  if (Number(card.schema ?? SCHEMA) > SCHEMA) return 'its format is newer than this toolkit';
  const empty = !Object.keys(answersOf(card)).length && !Array.isArray(card.failures);
  return empty ? 'it holds no answers and no failures' : '';
}

/**
 * What makes two folders the same run. A session can hold several runs, told apart by when each
 * started. An agent's transcript is one run.
 * @param {Record<string, any>} card
 */
function identity(card) {
  const session = String(card.session ?? '');
  const isSession = /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(session);
  if (!session || (isSession && !card.startedAt)) return null;
  return isSession ? `${session} ${card.startedAt}` : session;
}

/**
 * Every scorecard as runs: each run once, by its newest grading that can be read.
 * @param {Saved[]} saved
 */
export function runsOf(saved) {
  /** @type {{run: string, grade: number, why: string}[]} */
  const leftOut = [];
  /** @type {Map<string, {ids: Set<string>, entries: Usable[]}>} */
  const folders = new Map();
  for (const entry of saved) {
    const { card } = entry;
    const why = unusable(card);
    if (why || !card) {
      leftOut.push({ run: entry.run, grade: entry.grade, why });
      continue;
    }
    const folder = folders.get(entry.run) ?? { ids: new Set(), entries: [] };
    const id = identity(card);
    if (id) folder.ids.add(id);
    folder.entries.push({ ...entry, card });
    folders.set(entry.run, folder);
  }
  // One run can be graded in two folders, such as once while watched and once with `--grade`.
  /** @type {{ids: Set<string>, entries: Usable[]}[]} */
  const groups = [];
  for (const { ids, entries } of folders.values()) {
    const same = groups.find((g) => [...ids].some((id) => g.ids.has(id)));
    if (same) {
      same.entries.push(...entries);
      for (const id of ids) same.ids.add(id);
    } else groups.push({ ids, entries });
  }
  const runs = groups.map(({ entries }) => toRun(entries)).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  return { runs, leftOut };
}

/** @param {Usable[]} entries @returns {Run} */
function toRun(entries) {
  const sorted = [...entries].sort(
    (a, b) => String(a.card.gradedAt ?? '').localeCompare(String(b.card.gradedAt ?? '')) || a.grade - b.grade,
  );
  const newest = sorted[sorted.length - 1];
  const { card } = newest;
  const watched = entries.map((e) => asRecord(e.card.watched)).filter((w) => w !== null);
  // A message from anyone that reached the worker makes it no clean baseline.
  const steered =
    watched.some((w) => rows(w.steering).some((s) => s.seen) || (Array.isArray(w.unlogged) && w.unlogged.length > 0)) ||
    entries.some((e) => e.messaged && !asRecord(e.card.watched));
  const observed = watched.length > 0 || entries.some((e) => e.watched);
  const given = sorted.map((e) => answersOf(e.card));
  return {
    name: newest.run,
    folders: unique(sorted.map((e) => e.run)),
    kind: steered ? 'steered' : observed ? 'observed' : 'graded',
    couldSteer: !steered && watched.some((w) => w.steer === true),
    command: plain(asRecord(card.command)?.name) || null,
    version: newest.version ?? (plain(asRecord(card.command)?.version) || null),
    repo: card.repo ? plain(repoName(String(card.repo))) : null,
    startedAt: String(card.startedAt ?? card.gradedAt ?? ''),
    gradings: entries.length,
    card,
    disagree: IDS.flatMap((question) => {
      const answers = given.flatMap((g) => (g[question] ? [g[question].answer] : []));
      return unique(answers).length > 1 ? [{ question, answers }] : [];
    }),
  };
}

/** @param {Seen[]} seen */
const reposOf = (seen) => unique(seen.map((s) => s.repo ?? 'a repo the scorecard does not name')).join(' and ');

const UNSETTLED = 'The cause was not settled, so find it first. ';

/**
 * What to do about a failure that came back. A check in the repo is the fix for what one repo can
 * check. For the rest, and for a mistake that crosses repos, it is what MyCommand tells the agent.
 * @param {string} category @param {string} cause @param {Seen[]} seen
 * @returns {{next: string | null, do: string}}
 */
function nextStep(category, cause, seen) {
  const wording = seen.some((s) => s.next === '/ab');
  if (cause === 'environment') {
    return { next: null, do: 'Fix it on the machine or with the outside service: no repo holds it.' };
  }
  const first = cause === CANT_TELL ? UNSETTLED : '';
  const oneRepo = unique(seen.map((s) => s.repo)).length === 1;
  if (cause === 'repo' && !wording) {
    return { next: '/correct', do: `Run \`/correct\` in ${reposOf(seen)}, so that the repo checks for it.` };
  }
  if (cause !== 'command' && REPO_CAN_CHECK.has(category) && oneRepo) {
    return {
      next: '/correct',
      do: `${first}Run \`/correct\` in ${reposOf(seen)}, so that the repo checks for it. Where the rule is MyCommand's own, change its wording in ${MYCOMMAND} instead, and test that with \`/ab\`.`,
    };
  }
  const ran = unique(seen.flatMap((s) => (s.command ? [`\`/${s.command}\``] : []))).join(' and ');
  return {
    next: '/ab',
    do: `${first}Change what MyCommand tells the agent${ran ? ` (${ran} ran)` : ''}, in ${MYCOMMAND}, then test the new wording against the old with \`/ab\`.`,
  };
}

/**
 * The next step the graders named for a finding, when they named one. A failure has none.
 * @param {string} cause @param {Seen[]} seen
 */
function namedStep(cause, seen) {
  const steps = unique(seen.flatMap((s) => (s.next ? [s.next] : [])));
  // `nextStep` says what `/ab` needs first, and an outside cause has no repo to run anything in.
  if (!steps.length || steps.includes('/ab') || cause === 'environment') return null;
  const where = cause === 'command' ? MYCOMMAND : reposOf(seen);
  const first = cause === CANT_TELL ? UNSETTLED : '';
  return { next: steps.join(', '), do: `${first}Run ${steps.map((s) => `\`${s}\``).join(' or ')} in ${where}.` };
}

/** @param {Run[]} runs */
export function repeats(runs) {
  /** @type {Map<string, Group>} */
  const groups = new Map();
  /** @type {string[]} */
  const unmatched = [];
  const sources = [
    { type: 'failure', key: 'failures', categories: FAILURE_CATEGORIES },
    { type: 'finding', key: 'findings', categories: FINDING_CATEGORIES },
  ];
  for (const { type, key, categories } of sources) {
    const holding = runs.filter((r) => Array.isArray(r.card[key]));
    for (const run of holding) {
      for (const row of rows(run.card[key])) {
        const category = String(row.category);
        const cause = String(row.cause);
        if (!categories.includes(category) || !CAUSES.includes(cause)) {
          unmatched.push(run.name);
          continue;
        }
        const id = `${type} ${category} ${cause}`;
        /** @type {Group} */
        const group = groups.get(id) ?? {
          type,
          category,
          cause,
          runs: [],
          of: holding.length,
          kinds: { observed: 0, steered: 0, graded: 0 },
          seen: [],
          next: null,
          do: '',
        };
        groups.set(id, group);
        if (!group.runs.includes(run.name)) {
          group.runs.push(run.name);
          group.kinds[run.kind] += 1;
        }
        const about = { run: run.name, repo: run.repo, command: run.command, what: plain(row.what) };
        group.seen.push(
          type === 'failure'
            ? { ...about, severity: plain(row.severity) }
            : {
                ...about,
                confirmed: row.confirmed === true && notTheAgent(row),
                next: NEXT_STEPS.includes(String(row.next)) ? String(row.next) : null,
              },
        );
      }
    }
  }
  /** @type {Group[]} */
  const suggestions = [];
  /** @type {Group[]} */
  const notes = [];
  for (const group of groups.values()) {
    const confirmed = group.seen.filter((s) => s.confirmed);
    if (group.runs.length < REPEATED && !confirmed.length) {
      notes.push(group);
      continue;
    }
    const step =
      namedStep(group.cause, confirmed.length ? confirmed : group.seen) ??
      nextStep(group.category, group.cause, group.seen);
    suggestions.push({ ...group, ...step });
  }
  suggestions.sort((a, b) => b.runs.length - a.runs.length);
  return { suggestions, notes, unmatched: unique(unmatched) };
}

/** What else can differ between the two sides of a version change, by its name in the report. */
const ALSO = /** @type {{name: string, of: (run: Run) => unknown}[]} */ ([
  { name: 'the repo', of: (r) => r.repo },
  { name: 'the model that did the work', of: (r) => r.card.models },
  { name: 'the model that graded', of: (r) => asRecord(r.card.grader)?.model },
  { name: 'the grading rules', of: (r) => r.card.rules },
  { name: 'whether the run could be steered', of: (r) => r.couldSteer },
]);

/** @param {Run[]} runs @param {(run: Run) => unknown} of */
const valuesOf = (runs, of) =>
  unique(runs.map((r) => JSON.stringify(of(r) ?? null)))
    .sort()
    .join();

/** Whether everything that failed a question was caused by the repo, MyCommand or the machine. @param {Record<string, any>} card @param {number} id */
const excused = (card, id) =>
  gradeCard(card).questions.some((q) => q.id === id && q.external.length > 0 && q.letter === 'A');

/** @param {Run[]} runs @param {number} id @returns {Count} */
function countOf(runs, id) {
  const given = runs.flatMap((r) => answersOf(r.card)[id] ?? []);
  return {
    fail: given.filter((a) => a.answer === 'fail').length,
    notAgent: runs.filter((r) => answersOf(r.card)[id]?.answer === 'fail' && excused(r.card, id)).length,
    cantTell: given.filter((a) => a.answer === CANT_TELL).length,
    steered: given.filter((a) => a.answer === 'pass' && a.steered).length,
    of: given.length,
  };
}

/** Why a run says nothing about a version, or ''. @param {Run} run */
function noVersion(run) {
  if (!run.command) return 'the scorecard names no command';
  if (!run.version) return 'the scorecard does not say which version of the command ran';
  return Object.keys(answersOf(run.card)).length ? '' : 'the scorecard holds no answers';
}

/**
 * Each command's versions in the order they first ran. Runs of different kinds are never put together.
 * @param {Run[]} runs
 */
export function versionsOf(runs) {
  /** @type {{run: string, why: string}[]} */
  const leftOut = [];
  /** @type {Map<string, Run[]>} */
  const groups = new Map();
  for (const run of runs) {
    const why = noVersion(run);
    if (why) {
      leftOut.push({ run: run.name, why });
      continue;
    }
    const key = `${run.command} ${run.kind}`;
    groups.set(key, [...(groups.get(key) ?? []), run]);
  }
  const commands = [...groups.values()].map((group) => {
    const sides = unique(group.map((r) => String(r.version))).map((version) => {
      const of = group.filter((r) => r.version === version);
      /** @type {Record<string, number>} */
      const letters = {};
      for (const { card } of of) {
        const { letter } = gradeCard(card).overall;
        letters[letter] = (letters[letter] ?? 0) + 1;
      }
      /** @type {Version} */
      const counted = {
        version,
        firstRun: of[0].startedAt,
        runs: of.map((r) => r.name),
        questions: Object.fromEntries(IDS.map((id) => [String(id), countOf(of, id)])),
        letters,
      };
      return { of, counted };
    });
    /** @type {Change[]} */
    const changes = sides.slice(1).map((after, i) => {
      const before = sides[i];
      const enough = IDS.filter((id) =>
        [before, after].every(({ counted }) => counted.questions[id].of - counted.questions[id].cantTell >= ENOUGH),
      );
      return {
        from: before.counted.version,
        to: after.counted.version,
        runs: [before.of.length, after.of.length],
        enough,
        tooFew: IDS.filter((id) => !enough.includes(id)),
        alsoChanged: ALSO.filter((a) => valuesOf(before.of, a.of) !== valuesOf(after.of, a.of)).map((a) => a.name),
      };
    });
    return {
      command: String(group[0].command),
      kind: group[0].kind,
      runs: group.length,
      couldSteer: group.filter((r) => r.couldSteer).length,
      versions: sides.map((s) => s.counted),
      changes,
    };
  });
  return { commands, leftOut };
}

const GIVEN = "(?:q(?:uestion)?\\s*)?([1-7])\\s*[.):=-]?\\s*(pass|fail|can['’]?t tell|cannot tell|\\?)(?![\\w-])";
const ANSWER = new RegExp(`^${GIVEN}`, 'i');
const ONLY_ANSWER = new RegExp(`^${GIVEN}[.!]?$`, 'i');
const SEEN_LINE = /^seen\s*[:=]?\s*(yes|no)[.!]?$/i;
/** A second answer inside a reason. It could be either, so the line is not read. */
const ANOTHER = new RegExp(`(?:^|[,;.]\\s*|\\band\\s+)${GIVEN}`, 'i');
/** A line that may be meant as an answer, though it is not written as one. */
const MEANT = new RegExp(`^(?:(?:q(?:uestion)?\\s*)?\\d|seen\\b|all\\b)|${GIVEN}|\\d.*\\b(?:pass|fail)`, 'i');

/**
 * The answers in one message of the user: a line for each, such as `2 fail it never ran the tests`,
 * or several bare ones with commas, and `seen yes` or `seen no`. A line that may hold an answer and
 * cannot be read for certain goes under `unread`, and is never guessed at.
 * @param {string} text
 */
export function parseMine(text) {
  /** @type {Mine['answers']} */
  const answers = {};
  /** @type {string[]} */
  const twice = [];
  /** @type {string[]} */
  const unread = [];
  /** @type {boolean | null} */
  let seen = null;
  let last = '';
  /** @param {RegExpMatchArray} m @param {string} why */
  const keep = (m, why) => {
    if (answers[m[1]]) twice.push(m[1]);
    const said = m[2].toLowerCase();
    answers[m[1]] = { answer: ANSWERS.includes(said) ? said : CANT_TELL, why };
    last = m[1];
  };
  for (const raw of text.split('\n')) {
    const line = raw
      .replace(/\s+/g, ' ')
      .replace(/^ ?(?:[-*] )?/, '')
      .trim();
    if (!line) continue;
    const parts = line.split(/[,;]/).flatMap((part) => part.trim() || []);
    if (parts.every((part) => ONLY_ANSWER.test(part) || SEEN_LINE.test(part))) {
      for (const part of parts) {
        const m = part.match(ONLY_ANSWER);
        if (m) keep(m, '');
        else seen = /yes/i.test(part);
      }
      continue;
    }
    const m = line.match(ANSWER);
    const why = m ? line.slice(m[0].length).replace(/^[\s.,:;—–-]+/, '') : '';
    if (m && !ANOTHER.test(why)) keep(m, why);
    else if (MEANT.test(line)) unread.push(line);
    else if (last) answers[last].why = `${answers[last].why} ${line}`.trim();
  }
  return { answers, seen, twice, unread };
}

/**
 * What the user's messages say together. A message with a problem is dropped with all before it once
 * a later one holds an answer, so sending the answers again is always enough.
 * @param {string[]} texts in the order they were typed
 */
export function readMine(texts) {
  const parsed = texts.map(parseMine);
  const bad = parsed.map((p) => p.twice.length > 0 || p.unread.length > 0).lastIndexOf(true);
  const after = parsed.slice(bad + 1);
  const replaced = after.some((p) => Object.keys(p.answers).length > 0);
  const used = replaced || bad === -1 ? after : [];
  /** @type {Mine['answers']} */
  const answers = Object.assign({}, ...used.map((p) => p.answers));
  const seen = used.flatMap((p) => (p.seen === null ? [] : [p.seen])).pop() ?? null;
  const { twice, unread } = parsed[bad] ?? { twice: [], unread: [] };
  return replaced ? { answers, seen, twice: [], unread: [] } : { answers, seen, twice, unread };
}

/**
 * Whether two command texts differ only in the arguments of each run, which the harness writes into
 * a text that names them.
 * @param {{text: string, args: string}} a @param {{text: string, args: string}} b
 */
export function sameCommand(a, b) {
  let i = 0;
  let j = 0;
  for (;;) {
    let same = 0;
    while (i + same < a.text.length && a.text[i + same] === b.text[j + same]) same += 1;
    if (i + same === a.text.length && j + same === b.text.length) return true;
    // The arguments can start alike, so look for where they begin at or before the difference.
    let back = 0;
    while (
      back <= same &&
      !(a.text.startsWith(a.args, i + same - back) && b.text.startsWith(b.args, j + same - back))
    ) {
      back += 1;
    }
    if (back > same || a.args === b.args) return false;
    i += same - back + a.args.length;
    j += same - back + b.args.length;
  }
}

/** @typedef {'agree' | 'differ' | 'graderCantTell' | 'youCantTell' | 'bothCantTell'} Outcome */

/** @param {string} grader @param {string} you @returns {Outcome} */
function outcomeOf(grader, you) {
  if (grader === CANT_TELL) return you === CANT_TELL ? 'bothCantTell' : 'graderCantTell';
  if (you === CANT_TELL) return 'youCantTell';
  return grader === you ? 'agree' : 'differ';
}

/** @returns {Record<Outcome, number>} */
const tally = () => ({ agree: 0, differ: 0, graderCantTell: 0, youCantTell: 0, bothCantTell: 0 });

/**
 * How often the user and the grader agree. `can't tell` on either side settles nothing, so it is
 * neither agreement nor disagreement. The user's newest answer to a question counts.
 * @param {Run[]} runs @param {Mine[]} mine
 */
export function agreement(runs, mine) {
  const blind = tally();
  const afterSeeing = tally();
  const questions = Object.fromEntries(IDS.map((id) => [String(id), tally()]));
  /** @type {{run: string, question: number, outcome: Outcome, grader: string, you: string, graderWhy: string, yourWhy: string}[]} */
  const compared = [];
  let noGrade = 0;
  const graded = new Set(runs.flatMap((r) => r.folders));
  const groups = [
    ...runs.map((r) => ({ name: r.name, folders: r.folders, given: answersOf(r.card) })),
    ...unique(mine.map((m) => m.run))
      .filter((name) => !graded.has(name))
      .map((name) => ({ name, folders: [name], given: answersOf({}) })),
  ];
  for (const { name, folders, given } of groups) {
    const own = mine.filter((m) => folders.includes(m.run)).sort((a, b) => a.at.localeCompare(b.at));
    for (const id of IDS) {
      const last = own.filter((m) => m.answers[id]).pop();
      if (!last) continue;
      const grader = given[id];
      if (!grader) {
        noGrade += 1;
        continue;
      }
      const you = last.answers[id];
      const outcome = outcomeOf(grader.answer, you.answer);
      (last.seen ? afterSeeing : blind)[outcome] += 1;
      questions[id][outcome] += 1;
      compared.push({
        run: name,
        question: id,
        outcome,
        grader: grader.answer,
        you: you.answer,
        graderWhy: grader.why,
        yourWhy: plain(you.why),
      });
    }
  }
  return {
    runs: unique(compared.map((c) => c.run)).length,
    answers: compared.length,
    noGrade,
    blind,
    afterSeeing,
    questions,
    differ: compared.filter((c) => c.outcome === 'differ'),
    unsettled: compared.filter((c) => c.outcome !== 'differ' && c.outcome !== 'agree'),
  };
}

const many = (/** @type {number} */ n, /** @type {string} */ one) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const labelOf = (/** @type {number} */ id) => LABELS[/** @type {keyof typeof LABELS} */ (id)] ?? REDONE_LABEL;
const clip = (/** @type {string} */ text) => (text.length > 240 ? `${text.slice(0, 240)}…` : text);

/** @param {Record<Kind, number>} kinds */
const kindList = (kinds) =>
  KINDS.filter((k) => kinds[k])
    .map((k) => `${kinds[k]} ${KIND_WORDS[k]}`)
    .join(', ');

/** Each reason once, with how many it holds for. @param {{why: string}[]} items */
const reasons = (items) =>
  unique(items.map((i) => i.why))
    .map((why) => `${items.filter((i) => i.why === why).length} because ${why}`)
    .join(', ');

/** @param {Group} g @returns {string[]} */
const groupLines = (g) => [
  `- \`${g.category}\`, cause: ${CAUSE_WORDS[g.cause]}. In ${g.runs.length} of ${many(g.of, 'run')} (${kindList(g.kinds)}).${g.do ? ` Next: ${g.do}` : ''}`,
  ...g.seen.map((s) => {
    const confirmed = s.confirmed === undefined ? '' : s.confirmed ? ', confirmed' : ', not confirmed';
    return `  - \`${s.run}\`${s.repo ? ` in ${s.repo}` : ''}${s.severity ? `, ${s.severity}` : ''}${confirmed}: ${clip(s.what)}`;
  }),
];

/** @param {Count} c */
const failed = (c) =>
  c.of
    ? [
        `${c.fail} of ${c.of}`,
        c.notAgent ? `${c.notAgent} not the agent's` : '',
        c.cantTell ? `${c.cantTell} ?` : '',
        c.steered ? `${c.steered} after steering` : '',
      ]
        .filter(Boolean)
        .join(', ')
    : 'no answer';

/** @param {ReturnType<typeof versionsOf>['commands'][number]} c @returns {string[]} */
function commandLines(c) {
  const lines = [
    '',
    `### /${c.command}, ${KIND_WORDS[c.kind]}: ${many(c.runs, 'run')}`,
    '',
    `| Version | First run | Runs | ${IDS.join(' | ')} | Overall |`,
    `|---|---|---|${'---|'.repeat(IDS.length)}---|`,
    ...c.versions.map((v) => {
      const letters = Object.entries(v.letters)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([letter, n]) => `${n} ${letter}`);
      const counts = IDS.map((id) => failed(v.questions[id]));
      return `| \`${v.version}\` | ${v.firstRun.slice(0, 10) || 'unknown'} | ${v.runs.length} | ${counts.join(' | ')} | ${letters.join(', ')} |`;
    }),
    '',
  ];
  if (!c.changes.length) lines.push('Only one version ran, so there is nothing to compare.');
  for (const [i, change] of c.changes.entries()) {
    const verdict = change.enough.length
      ? 'these are counts, and not proof that the new text made the difference.'
      : `too few runs to conclude anything. It takes ${ENOUGH} settled answers on each side.`;
    lines.push(
      `- \`${change.from}\` (${many(change.runs[0], 'run')}) to \`${change.to}\` (${many(change.runs[1], 'run')}): ${verdict}${change.alsoChanged.length ? ` Also different: ${change.alsoChanged.join(', ')}.` : ''}`,
      ...change.enough.map(
        (id) =>
          `  - ${id}, ${labelOf(id)}: failed in ${failed(c.versions[i].questions[id])} before, and in ${failed(c.versions[i + 1].questions[id])} after.`,
      ),
    );
    if (change.enough.length && change.tooFew.length) {
      lines.push(`  - Too few settled answers to compare question ${change.tooFew.join(', ')}.`);
    }
  }
  if (c.couldSteer) {
    lines.push(
      `- ${c.couldSteer} of these ${many(c.runs, 'run')} could have been steered and got no message. Those that got one are counted as steered, so this group can look better than runs started with \`--watch\`.`,
    );
  }
  return lines;
}

/** @param {ReturnType<typeof agreement>} a @returns {string[]} */
export function renderAgreement(a) {
  if (!a.answers) return ['None of your answers has a graded answer to compare with yet.'];
  const line = (/** @type {Record<Outcome, number>} */ t, /** @type {string} */ when) => {
    const settled = t.agree + t.differ;
    const open = t.graderCantTell + t.youCantTell + t.bothCantTell;
    if (!settled && !open) return [];
    const sides = [
      t.graderCantTell ? `${t.graderCantTell} from the grader` : '',
      t.youCantTell ? `${t.youCantTell} from you` : '',
      t.bothCantTell ? `${t.bothCantTell} from both` : '',
    ].filter(Boolean);
    return [
      `- ${when}: you agree on ${t.agree} of ${many(settled, 'settled answer')} and differ on ${t.differ}.${open ? ` Kept apart, because at least one of you can't tell: ${sides.join(', ')}.` : ''}`,
    ];
  };
  const row = (/** @type {typeof a.differ[number]} */ d) =>
    `- \`${d.run}\`, question ${d.question} (${labelOf(d.question)}): the grader says ${d.grader}, you say ${d.you}.${d.graderWhy ? ` Grader: ${clip(d.graderWhy)}` : ''}${d.yourWhy ? ` You: ${clip(d.yourWhy)}` : ''}`;
  return [
    `From ${many(a.runs, 'run')} and ${many(a.answers, 'answer')}.${a.noGrade ? ` ${many(a.noGrade, 'more answer')} of yours had no graded answer to compare with.` : ''}`,
    '',
    ...line(a.blind, "Answered before you saw the grader's answers"),
    ...line(a.afterSeeing, 'Answered after you had seen them'),
    '',
    ...(a.differ.length ? ['Where you differ:', '', ...a.differ.map(row)] : ['You differ on no settled answer.']),
    ...(a.unsettled.length ? ['', "Where one of you can't tell:", '', ...a.unsettled.map(row)] : []),
  ];
}

/**
 * Everything the scorecards say together, counted, and the same as text.
 * @param {Saved[]} saved @param {Mine[]} mine @param {{notGraded: number, unreadableMine: number}} more
 */
export function historyOf(saved, mine, more) {
  const { runs, leftOut } = runsOf(saved);
  const { suggestions, notes, unmatched } = repeats(runs);
  const versions = versionsOf(runs);
  const agreed = mine.length ? agreement(runs, mine) : null;
  const kinds = { observed: 0, steered: 0, graded: 0 };
  for (const run of runs) kinds[run.kind] += 1;
  const again = runs.filter((r) => r.gradings > 1);

  const about = [
    leftOut.length ? `- Left out: ${many(leftOut.length, 'scorecard')}, ${reasons(leftOut)}.` : '',
    more.notGraded ? `- Not graded: ${many(more.notGraded, 'run folder')}.` : '',
    again.length ? `- Graded more than once: ${many(again.length, 'run')}. The newest grading counts.` : '',
    ...again.flatMap((r) =>
      r.disagree.map(
        (d) => `  - \`${r.name}\`: the gradings differ on question ${d.question} (${d.answers.join(', then ')}).`,
      ),
    ),
    unmatched.length
      ? `- In ${many(unmatched.length, 'run')}, a failure or a problem has no known category or cause. It cannot be matched, so it is left out below.`
      : '',
    more.unreadableMine ? `- Your own answers: ${many(more.unreadableMine, 'saved line')} cannot be read.` : '',
  ].filter(Boolean);
  const text = [
    '# Observer history',
    '',
    `${many(runs.length, 'run')} from ${many(saved.length - leftOut.length, 'scorecard')}${runs.length ? `: ${kindList(kinds)}` : ''}.`,
    ...(about.length ? ['', ...about] : []),
    '',
    '## Suggestions',
    '',
    `The same category and cause in ${REPEATED} runs or more, or a problem outside the agent that a grader confirmed. One category can hold different mistakes, so read them first. Nothing was started.`,
    '',
    ...(suggestions.length ? suggestions.flatMap(groupLines) : ['None.']),
    '',
    '## Notes',
    '',
    'Seen in one run and not confirmed as a defect outside the agent, so nothing is suggested.',
    '',
    ...(notes.length ? notes.flatMap(groupLines) : ['None.']),
    '',
    '## Versions of each command',
    '',
    `How many runs failed each question, by the command text that ran. "Not the agent's" is how many of those failures the repo, MyCommand or the machine caused. \`?\` is can't tell. The questions: ${IDS.map((id) => `${id} ${labelOf(id)}`).join(', ')}.`,
    ...(versions.commands.length ? versions.commands.flatMap(commandLines) : ['', 'None.']),
    ...(versions.leftOut.length
      ? ['', `Left out here: ${many(versions.leftOut.length, 'run')}, ${reasons(versions.leftOut)}.`]
      : []),
    ...(agreed ? ['', '## You and the grader', '', ...renderAgreement(agreed)] : []),
  ].join('\n');
  return {
    runs: runs.map(({ name, kind, command, version, gradings, disagree }) => ({
      run: name,
      kind,
      command,
      version,
      gradings,
      disagree,
    })),
    leftOut,
    notGraded: more.notGraded,
    unmatched,
    suggestions,
    notes,
    versions,
    agreement: agreed,
    text,
  };
}
