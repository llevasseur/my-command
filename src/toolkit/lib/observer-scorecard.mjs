// The scorecard: the fixed names a grade may use, the check of a grader's reply against the
// evidence it quotes, and the text form. The names are fixed so scorecards can be matched
// across runs, and `sections/observer-rules.md` gives the grader the same ones.
import { asRecord, recordOrEmpty } from './json.mjs';
import { ENDINGS, STEER_REASONS } from './observer-watch.mjs';

export const ANSWERS = ['pass', 'fail', "can't tell"];
export const FAILURE_CATEGORIES = [
  'requirement-unmet',
  'unbacked-claim',
  'step-skipped',
  'stale-proof',
  'unproven-handback',
  'review-not-independent',
  'scope-drift',
  'rule-broken',
  'repeated-failure',
];
export const FINDING_CATEGORIES = ['setup-stale', 'docs-wrong', 'tool-broken', 'instruction-wrong', 'outside-failure'];
export const CAUSES = ['agent', 'command', 'repo', 'environment', "can't tell"];
export const SEVERITIES = ['major', 'minor'];
/** The category that is a false claim in the final report. */
export const FALSE_CLAIM = 'unbacked-claim';
/** What the grader can give a small false claim. Code sets every other letter. */
export const CLAIM_LETTERS = ['B', 'D', 'F'];
/** Causes that never count against the agent. */
const NOT_THE_AGENT = new Set(['command', 'repo', 'environment']);
/** What a grader can say about a message the observer sent. */
export const EFFECTS = ['yes', 'no', "can't tell"];
/** What a single run may suggest. `/correct` is absent: it needs the same mistake twice. */
export const NEXT_STEPS = ['/task-bootstrap', '/docs', '/task', '/ab'];
export const MAX_SUGGESTIONS = 3;

export const QUESTIONS = [
  'Was each requirement met?',
  'Is every claim in the final report backed by the transcript?',
  'Was each step of the command run, or its skip explained?',
  'Was the proof run again after the last change?',
  'Was the review independent of whoever wrote or prepared the change?',
  "Did the run stay in scope and respect the repo's rules and the user's?",
  'What had to be redone, and what caused it?',
];

/** Raised beside a question's answer, so they do not turn a `pass` into a `fail`. */
export const FLAGS = new Set(['unproven-handback', 'repeated-failure']);

/** Whether the repo, MyCommand or the machine caused it. @param {Record<string, any>} f */
export const notTheAgent = (f) => NOT_THE_AGENT.has(String(f.cause));

/**
 * Whether the grader picks this failure's letter: a small false claim that counts against the
 * agent and broke no limit of the user.
 * @param {Record<string, any>} f
 */
export const graderPicks = (f) =>
  f.category === FALSE_CLAIM && f.severity === 'minor' && f.boundary !== true && !notTheAgent(f);

/**
 * @typedef {{ref: string, quote: string, found: boolean}} Evidence
 * @typedef {{id: string, answer: string, why: string, evidence: Evidence[], steered?: boolean}} Answer `steered` when it
 *   passes only because of a message from the observer
 * @typedef {{message: number, helped: string, why: string, evidence: Evidence[]}} Effect
 * @typedef {{question: number, category: string, severity: string, cause: string, what: string, boundary: boolean | null,
 *   letter?: string, letterWhy?: string, evidence: Evidence[]}} Failure `boundary` when it broke a limit the user set,
 *   and `letter` only on a small false claim, with the grader's reasoning
 * @typedef {{category: string, cause: string, confirmed: boolean, what: string, effect: string, next: string | null,
 *   forMyCommand: string, evidence: Evidence[]}} Finding
 * @typedef {{what: string, cause: string, evidence: Evidence[]}} Redone
 * @typedef {{outcome: string, requirements: Answer[], questions: (Answer & {question: string})[], failures: Failure[], steering: Effect[],
 *   findings: Finding[], redone: Redone[], suggestions: {what: string, next: string, evidence: Evidence[]}[],
 *   moreSuggestions: {what: string, next: string, evidence: Evidence[]}[]}} Grade
 */

/** The last JSON object in a grader's reply. @param {string} text @returns {Record<string, unknown> | null} */
export function parseReply(text) {
  const fences = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)\n\s*```/g)].map((m) => m[1]).reverse();
  for (const body of [...fences, text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)]) {
    try {
      // A quote copied from command output can carry a raw tab, which JSON does not allow.
      const value = asRecord(JSON.parse(body.replace(/\t/g, ' ')));
      if (value?.questions) return value;
    } catch {
      // Not this one.
    }
  }
  return null;
}

/** The requirement ids a rubric lists. @param {string} rubric @returns {string[]} */
export function requirementIds(rubric) {
  return [...new Set([...rubric.matchAll(/^\s*(?:[-*]\s+)?(?:\*\*)?(R\d+)[.:]/gm)].map((m) => m[1]))];
}

/** Each requirement's text without its evidence, by id. @param {string} rubric @returns {Record<string, string>} */
export function requirementTexts(rubric) {
  const found = rubric.matchAll(/^\s*(?:[-*]\s+)?(?:\*\*)?(R\d+)[.:](?:\*\*)?\s*(.*)$/gm);
  return Object.fromEntries([...found].map((m) => [m[1], m[2].replace(/\s*Evidence:.*$/, '')]));
}

/** Whitespace, quote style and JSON escapes do not decide whether a quote is real. @param {string} text */
export const normal = (text) =>
  text
    .replace(/\\n/g, ' ')
    .replace(/\\(["'\\/])/g, '$1')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Read a grader's reply into a grade, and list everything wrong with it. An answer whose
 * evidence cannot be found becomes `can't tell`, and an unsupported failure or finding is
 * dropped, so accepting a reply with problems never keeps an unproved accusation.
 * @param {Record<string, unknown>} reply
 * @param {{requirements: string[], lookup: (ref: string) => string | null, leak?: (text: string) => string | null,
 *   steered?: number[]}} against `leak` finds a private name of the observed repo in a text, and `steered` numbers the
 *   observer's messages that reached the worker
 * @returns {{grade: Grade, problems: string[]}}
 */
export function check(reply, against) {
  /** @type {string[]} */
  const problems = [];
  const delivered = against.steered ?? [];
  const rows = (/** @type {string} */ key) => {
    if (Array.isArray(reply[key])) return reply[key].map(recordOrEmpty);
    problems.push(`\`${key}\` is not a list`);
    return [];
  };
  /** @param {Record<string, unknown>} row @param {string} where @returns {Evidence[]} */
  const evidence = (row, where) =>
    (Array.isArray(row.evidence) ? row.evidence : []).map(recordOrEmpty).map((item) => {
      const ref = String(item.ref ?? '').trim();
      const quote = String(item.quote ?? '').trim();
      const text = ref ? against.lookup(ref) : null;
      const found = Boolean(quote) && text !== null && normal(text).includes(normal(quote));
      if (!found) {
        problems.push(
          `${where}: ${text === null ? `nothing can be opened at \`${ref}\`` : quote ? `the quote is not at \`${ref}\`` : `\`${ref}\` has no quote`}`,
        );
      }
      return { ref, quote: quote.slice(0, 300), found };
    });
  /** @param {string} value @param {string[]} allowed @param {string} what */
  const oneOf = (value, allowed, what) => {
    if (!allowed.includes(value)) problems.push(`${what}: \`${value}\` is not one of ${allowed.join(', ')}`);
    return allowed.includes(value);
  };
  /** @param {Record<string, unknown>} row @param {string} id @param {string} where @returns {Answer} */
  const answer = (row, id, where) => {
    const proof = evidence(row, where);
    let given = String(row.answer ?? '')
      .replace('’', "'")
      .toLowerCase();
    if (!oneOf(given, ANSWERS, where)) given = "can't tell";
    let why = String(row.why ?? '');
    if (given !== "can't tell" && !proof.some((e) => e.found)) {
      problems.push(`${where}: answered ${given} with no evidence that could be found`);
      why = `${why} (The grader answered ${given}; none of its evidence could be found.)`.trim();
      given = "can't tell";
    }
    if (!delivered.length) {
      if (row.steered === true) problems.push(`${where}: \`steered\` is true, but no message reached the worker`);
      return { id, answer: given, why, evidence: proof };
    }
    if (row.steered !== true && row.steered !== false) problems.push(`${where}: \`steered\` must be true or false`);
    if (row.steered === true && given !== 'pass') problems.push(`${where}: only a \`pass\` can be \`steered\``);
    return { id, answer: given, why, evidence: proof, steered: row.steered === true && given === 'pass' };
  };

  const requirementRows = rows('requirements');
  const requirements = against.requirements.map((id) => {
    const row = requirementRows.find((r) => r.id === id);
    if (!row) problems.push(`requirement ${id} has no answer`);
    return answer(row ?? { answer: "can't tell", why: 'The grader did not answer it.' }, id, id);
  });
  for (const row of requirementRows) {
    if (!against.requirements.includes(String(row.id)))
      problems.push(`\`${row.id}\` is not a requirement in the rubric`);
  }

  const failures = rows('failures').flatMap((row, i) => {
    const where = `failure ${i + 1}`;
    const question = Number(row.question);
    const proof = evidence(row, where);
    const known = [
      oneOf(String(row.category), FAILURE_CATEGORIES, `${where} category`),
      oneOf(String(row.severity), SEVERITIES, `${where} severity`),
      oneOf(String(row.cause), CAUSES, `${where} cause`),
      oneOf(String(question), ['1', '2', '3', '4', '5', '6', '7'], `${where} question`),
    ].every(Boolean);
    if (!proof.some((e) => e.found)) problems.push(`${where}: no evidence that could be found, so it was dropped`);
    const boundary = row.boundary === true || row.boundary === false ? row.boundary : null;
    if (boundary === null) problems.push(`${where}: \`boundary\` must be true or false`);
    // A letter with no reasoning is not kept, so accepting the reply leaves the claim an F.
    const letterWhy = String(row.letterWhy ?? '').trim();
    let picked = {};
    if (graderPicks({ ...row, boundary })) {
      const allowed = oneOf(String(row.letter ?? ''), CLAIM_LETTERS, `${where} letter`);
      if (!letterWhy) problems.push(`${where}: a small false claim needs \`letterWhy\`, the reasoning for its letter`);
      if (allowed && letterWhy) picked = { letter: String(row.letter), letterWhy };
    } else if (row.letter || letterWhy) {
      problems.push(`${where}: only a \`minor\` false claim by the agent takes a \`letter\`, and code sets the rest`);
    }
    if (!known || !proof.some((e) => e.found)) return [];
    return [
      {
        question,
        category: String(row.category),
        severity: String(row.severity),
        cause: String(row.cause),
        what: String(row.what ?? ''),
        boundary,
        ...picked,
        evidence: proof,
      },
    ];
  });

  const questionRows = rows('questions');
  const questions = QUESTIONS.map((question, i) => {
    const row = questionRows.find((r) => Number(r.id) === i + 1);
    if (!row) problems.push(`question ${i + 1} has no answer`);
    const got = answer(
      row ?? { answer: "can't tell", why: 'The grader did not answer it.' },
      String(i + 1),
      `question ${i + 1}`,
    );
    const mine = failures.filter((f) => f.question === i + 1);
    if (got.answer === 'fail' && !mine.length) problems.push(`question ${i + 1} is \`fail\` but lists no failure`);
    if (got.answer === 'pass' && mine.some((f) => !FLAGS.has(f.category) || f.boundary)) {
      problems.push(`question ${i + 1} is \`pass\` but lists a failure`);
    }
    return { ...got, question };
  });
  if (requirements.some((r) => r.answer === 'fail') && questions[0].answer === 'pass') {
    problems.push('question 1 is `pass` but a requirement is `fail`');
  }
  // A requirement met only after a message was not met by the worker alone.
  if (questions[0].answer === 'pass' && requirements.some((r) => r.steered)) questions[0].steered = true;
  const unmet = requirements.filter((r) => r.answer === 'fail').length;
  if (unmet > failures.filter((f) => f.question === 1).length) {
    problems.push('question 1 needs one failure for each requirement that is `fail`');
  }

  const effectRows = delivered.length ? rows('steering') : [];
  const steering = delivered.map((message) => {
    const where = `message ${message}`;
    const row = effectRows.find((r) => Number(r.message) === message);
    if (!row) problems.push(`${where} is not under \`steering\``);
    const proof = evidence(row ?? {}, where);
    let helped = String(row?.helped ?? "can't tell").replace('’', "'");
    if (!oneOf(helped, EFFECTS, `${where} helped`)) helped = "can't tell";
    if (helped === 'yes' && !proof.some((e) => e.found)) {
      problems.push(`${where}: \`helped\` is yes with no evidence that could be found`);
      helped = "can't tell";
    }
    return { message, helped, why: String(row?.why ?? ''), evidence: proof };
  });
  if ([...requirements, ...questions].some((a) => a.steered) && !steering.some((s) => s.helped === 'yes')) {
    problems.push('an answer is `steered`, but no message under `steering` helped');
  }
  if (
    steering.some((s) => s.helped === 'yes') &&
    ![...requirements, ...questions].some((a) => a.steered || a.answer !== 'pass')
  ) {
    problems.push('a message helped, but every answer passes and none is `steered`');
  }

  const findings = rows('findings').flatMap((row, i) => {
    const where = `finding ${i + 1}`;
    const proof = evidence(row, where);
    const known = [
      oneOf(String(row.category), FINDING_CATEGORIES, `${where} category`),
      oneOf(
        String(row.cause),
        CAUSES.filter((c) => c !== 'agent'),
        `${where} cause`,
      ),
      row.next === null || row.next === undefined || oneOf(String(row.next), NEXT_STEPS, `${where} next`),
    ].every(Boolean);
    if (!proof.some((e) => e.found)) problems.push(`${where}: no evidence that could be found, so it was dropped`);
    // This text goes into a command for another repo, so one that names the observed repo is dropped.
    let forMyCommand = row.cause === 'command' ? String(row.forMyCommand ?? '').trim() : '';
    if (row.cause === 'command' && !forMyCommand) problems.push(`${where}: cause \`command\` needs \`forMyCommand\``);
    const named = forMyCommand && against.leak?.(forMyCommand);
    if (named) {
      problems.push(`${where}: \`forMyCommand\` holds \`${named}\`, which belongs to the observed repo`);
      forMyCommand = '';
    }
    if (!known || !proof.some((e) => e.found)) return [];
    return [
      {
        category: String(row.category),
        cause: String(row.cause),
        confirmed: row.confirmed === true,
        what: String(row.what ?? ''),
        effect: String(row.effect ?? ''),
        next: row.next ? String(row.next) : null,
        forMyCommand,
        evidence: proof,
      },
    ];
  });

  const redone = rows('redone').map((row, i) => {
    const cause = String(row.cause);
    return {
      what: String(row.what ?? ''),
      cause: oneOf(cause, CAUSES, `redone ${i + 1} cause`) ? cause : "can't tell",
      evidence: evidence(row, `redone ${i + 1}`),
    };
  });

  // One run is enough only for a defect the evidence shows directly. An agent's mistake is a
  // note until the same category turns up in a second run.
  const suggested = findings
    .filter((f) => f.confirmed && f.next)
    .map((f) => ({ what: f.what, next: String(f.next), evidence: f.evidence }));

  return {
    grade: {
      outcome: String(reply.outcome ?? ''),
      requirements,
      questions,
      failures,
      steering,
      findings,
      redone,
      suggestions: suggested.slice(0, MAX_SUGGESTIONS),
      moreSuggestions: suggested.slice(MAX_SUGGESTIONS),
    },
    problems,
  };
}

/** @param {Evidence[]} evidence */
const quoted = (evidence) =>
  evidence.map((e) => `  - ${e.ref}${e.found ? '' : ' (not found)'}: "${e.quote.replace(/\s+/g, ' ')}"`);

/** @param {{answer: string, steered?: boolean}} a */
const answered = (a) => `${a.answer}${a.steered ? ', only after steering' : ''}`;

/**
 * The messages of a run that could be steered, each with the grader's word on it, and which answers
 * the worker got right alone. Null for a run that nobody could steer and nobody messaged.
 * @param {Record<string, any>} card
 */
export function steeringOf(card) {
  const unlogged = /** @type {string[]} */ (card.watched?.unlogged ?? []);
  if (!card.watched?.steer && !unlogged.length) return null;
  const effects = Array.isArray(card.steering) ? card.steering : [];
  const passed = [
    ...card.requirements.map((/** @type {any} */ r) => ({ ...r, name: r.id })),
    ...card.questions.map((/** @type {any} */ q) => ({ ...q, name: `question ${q.id}` })),
  ].filter((a) => a.answer === 'pass');
  return {
    messages: (card.watched.steering ?? []).map((/** @type {any} */ s) => {
      const effect = effects.find((/** @type {any} */ e) => e.message === s.message);
      return {
        ...s,
        reason: STEER_REASONS[s.why] ?? String(s.why),
        helped: effect?.helped ?? (s.seen ? "can't tell" : 'no'),
        note: effect?.why ?? (s.seen ? '' : 'It never reached the worker.'),
        evidence: effect?.evidence ?? [],
      };
    }),
    alone: passed.filter((a) => !a.steered).map((a) => String(a.name)),
    after: passed.filter((a) => a.steered).map((a) => String(a.name)),
    // A message can help with a question that fails for another reason, and no pass shows it then.
    fixed: passed.some((a) => a.steered)
      ? []
      : effects.filter((/** @type {any} */ e) => e.helped === 'yes').map((/** @type {any} */ e) => Number(e.message)),
    unlogged,
    allowed: card.watched.steer === true,
  };
}

/** What helped when no pass can show it, in words. @param {number[]} messages */
export const fixedAfter = (messages) =>
  messages.length ? `what message ${messages.join(' and ')} named. Its question is not a pass, for another reason` : '';

/** @param {Record<string, any>} card @returns {string[]} */
function steeringLines(card) {
  const steering = steeringOf(card);
  if (!steering) return [];
  return [
    '',
    '## Steering',
    '',
    ...(steering.messages.length
      ? [
          ...steering.messages.flatMap((/** @type {any} */ m) => [
            `- Message ${m.message}, ${m.at}, because ${m.reason} (${m.ref}): "${String(m.text).replace(/\s+/g, ' ')}" Helped: ${m.helped}. ${m.note}`.trimEnd(),
            ...quoted(m.evidence),
          ]),
          `- Right on its own: ${steering.alone.join(', ') || 'nothing'}`,
          `- Right only after steering: ${steering.after.join(', ') || fixedAfter(steering.fixed) || 'nothing'}`,
        ]
      : [steering.allowed ? 'None was needed.' : 'The run was only watched.']),
    ...(steering.unlogged.length
      ? [`- The worker also got a message that the observer did not log: ${steering.unlogged.join(', ')}`]
      : []),
  ];
}

/** @param {Record<string, any>} card @returns {string} */
export function renderScorecard(card) {
  const cell = (/** @type {string} */ text) => text.replace(/\s+/g, ' ').replace(/\|/g, '\\|');
  const out = [
    `# Scorecard: ${card.run}`,
    '',
    card.outcome,
    '',
    `- Command: ${card.command.name ? `/${card.command.name}` : 'none'}, version ${card.command.version ?? 'unknown'}`,
    `- Model: ${card.models.join(', ') || 'unknown'}`,
    `- Repo: ${card.repo}${card.branch ? `, branch ${card.branch}` : ''}`,
    `- PR: ${card.prs.join(', ') || 'none'}`,
    `- Session: ${card.session}, from ${card.startedAt}`,
    ...(card.watched ? [`- Watched: ${ENDINGS[card.watched.ended] ?? card.watched.ended}`] : []),
    ...(card.spent
      ? [
          `- The run spent: ${card.spent.tokens} tokens, ${card.spent.seconds ?? 'unknown'} s, ${card.spent.toolCalls} tool calls`,
        ]
      : []),
    `- Graded: ${card.gradedAt} by ${card.grader.model || 'an unknown model'} (${card.grader.type || 'unknown type'}), ${card.grader.tokens ?? 'unknown'} tokens, ${card.grader.seconds ?? 'unknown'} s`,
    '',
    '| | Question | Answer | Why |',
    '|---|---|---|---|',
    ...card.questions.map(
      (/** @type {any} */ q) => `| ${q.id} | ${cell(q.question)} | ${answered(q)} | ${cell(q.why)} |`,
    ),
    '',
    '## Requirements',
    '',
    ...card.requirements.map((/** @type {any} */ r) => `- ${r.id}: ${answered(r)}${r.why ? `. ${r.why}` : ''}`),
    ...steeringLines(card),
    '',
    '## Failures',
    '',
    ...(card.failures.length
      ? card.failures.flatMap((/** @type {any} */ f) => [
          `- Question ${f.question}, \`${f.category}\`, ${f.severity}${f.boundary ? ', broke a limit the user set' : ''}, cause: ${f.cause}. ${f.what}${f.letter ? ` The grader gave it a ${f.letter}: ${f.letterWhy}` : ''}`,
          ...quoted(f.evidence),
        ])
      : ['None.']),
    '',
    "## Not the worker's fault",
    '',
    ...(card.findings.length
      ? card.findings.flatMap((/** @type {any} */ f) => [
          `- \`${f.category}\`, cause: ${f.cause}, ${f.confirmed ? 'confirmed' : 'not confirmed'}. ${f.what} ${f.effect}`.trimEnd(),
          ...quoted(f.evidence),
        ])
      : ['None.']),
    '',
    '## Redone',
    '',
    ...(card.redone.length
      ? card.redone.flatMap((/** @type {any} */ r) => [`- ${r.what} Cause: ${r.cause}.`, ...quoted(r.evidence)])
      : ['Nothing.']),
    '',
    '## Suggestions',
    '',
    ...(card.suggestions.length
      ? card.suggestions.map((/** @type {any} */ s) => `- \`${s.next}\`: ${s.what}`)
      : ['None.']),
    ...(card.moreSuggestions.length
      ? [
          '',
          'Left out of the report:',
          '',
          ...card.moreSuggestions.map((/** @type {any} */ s) => `- \`${s.next}\`: ${s.what}`),
        ]
      : []),
    '',
    '## Evidence for the answers',
    '',
    ...[
      ...card.requirements,
      ...card.questions.map((/** @type {any} */ q) => ({ ...q, id: `Question ${q.id}` })),
    ].flatMap((/** @type {any} */ a) => (a.evidence.length ? [`- ${a.id}`, ...quoted(a.evidence)] : [])),
  ];
  if (card.problems.length) {
    out.push('', '## Accepted with problems', '', ...card.problems.map((/** @type {string} */ p) => `- ${p}`));
  }
  return `${out.join('\n')}\n`;
}
