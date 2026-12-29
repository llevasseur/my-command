// What a script can say about a finished run without a model: steps, commands and how they
// ended, the last edit against the last proof, and which agent did what. It lists and never
// judges. A shell command is classified by the program it runs, so a commit message that
// mentions `pnpm test` is not a test run.

/**
 * @typedef {import('./observer-transcript.mjs').Event} Event
 * @typedef {import('./observer-transcript.mjs').Transcript} Transcript
 * @typedef {'edit' | 'maybe-edit' | 'proof' | 'app' | 'commit' | 'pr' | 'merge' | 'ci'} Kind
 * @typedef {{key: string, id: string, type: string, model: string, description: string, parent: string,
 *   startedAt: string, transcript: Transcript}} Agent
 * @typedef {{ref: string, resultRef: string | null, agent: string, at: string, tool: string, what: string,
 *   kinds: Kind[], outcome: string, exitCode: number | null, mayHideFailure: string | null}} Call
 */

const EDITORS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const SCRATCH = /(^|\/)(tmp|scratchpad|scratch|\.my-command|\.claude\/jobs)(\/|$)|CLAUDE_JOB_DIR|^\/dev\/|\.log$/;

/** @param {string} text @param {number} max @returns {string} */
export function short(text, max) {
  const flat = text.trim().replace(/\s*\n\s*/g, ' ⏎ ');
  return flat.length <= max ? flat : `${flat.slice(0, Math.floor(max * 0.6))} … ${flat.slice(-Math.floor(max * 0.4))}`;
}

/**
 * A shell command as its simple commands, split outside quotes, with heredoc bodies and comments
 * dropped.
 * `joins` holds what sat between them.
 * @param {string} command @returns {{parts: string[], joins: string[]}}
 */
export function split(command) {
  const text = command.replace(/<<-?\s*(["']?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\n|$)/g, '$3').replace(/\\\n/g, ' ');
  /** @type {string[]} */
  const parts = [];
  /** @type {string[]} */
  const joins = [];
  let now = '';
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      now += c;
      if (c === '\\' && quote === '"') now += text[++i] ?? '';
      else if (c === quote) quote = '';
      continue;
    }
    if (c === '\\') {
      now += c + (text[++i] ?? '');
      continue;
    }
    if (c === '#' && /^$|[\s;|&(]/.test(text[i - 1] ?? '')) {
      while (i + 1 < text.length && text[i + 1] !== '\n') i++;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      now += c;
      continue;
    }
    const join = text.slice(i, i + 2).match(/^(&&|\|\||\|&)/)?.[0] ?? (/[;|\n]/.test(c) ? c : '');
    const background = c === '&' && !join && !/[>&]/.test(text[i - 1] ?? '') && text[i + 1] !== '>';
    if (!join && !background) {
      now += c;
      continue;
    }
    if (now.trim()) {
      parts.push(now.trim());
      joins.push(join || '&');
    }
    now = '';
    i += Math.max(join.length, 1) - 1;
  }
  if (now.trim()) parts.push(now.trim());
  else joins.pop();
  return { parts, joins };
}

/** Strip what may sit before the program: assignments, wrappers, a subshell bracket. @param {string} part */
function program(part) {
  let text = part.replace(/^[({\s]+/, '');
  for (;;) {
    const next = text
      .replace(/^[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s+/, '')
      .replace(/^(?:time|nohup|exec|command|env|then|do|else|if|!)\s+/, '')
      .replace(/^timeout\s+(?:-\S+\s+)*\S+\s+/, '');
    if (next === text) return text;
    text = next;
  }
}

const RUNNER =
  /^(?:(?:npx|bunx)\s+(?:-\S+\s+)*|(?:pnpm|yarn|npm|bun)\s+(?:(?:(?:--filter|-F|-C|--dir|--prefix|--cwd)\s+(?:"[^"]*"|'[^']*'|\S+)|-\S+)\s+)*(?:exec\s+|dlx\s+)?)?/;
const PROOF = [
  /^(?:\S*\/)?(?:vitest|jest|mocha|ava|pytest|tsc|biome|oxlint|eslint|ruff|mypy|playwright\s+test|ctest|rspec)\b/,
  /^(?:run\s+)?(?:\S*:)?(?:test|tests|typecheck|type-check|check|lint|build|verify|e2e)(?:[:.-]\S*)?(?:\s|$)/,
];
const PROOF_WHOLE = [
  /^(?:\S*\/)?node\s+(?:-\S+\s+)*--test\b/,
  /^(?:\S*\/)?python3?\s+-m\s+(?:pytest|unittest|mypy)\b/,
  /^(?:cargo|go)\s+(?:test|check|clippy|vet|build)\b/,
  /^make\s+(?:test|check|lint|build)\b/,
  /^(?:\S*\/)?my-command-tools\s+verify\b/,
  /^(?:(?:ba|z)?sh\s+)?\S*(?:check|test|lint|verify)[\w-]*\.(?:sh|mjs|js|py)\b/,
  /^(?:\S*\/)?(?:node|python3?)\s+\S*(?:check|test|lint|verify)[\w-]*\.(?:mjs|js|py)\b/,
];
/** Commands that rewrite files, a linter with its fix flag included. */
const FIXERS = [
  /^(?:\S*\/)?(?:biome|eslint|oxlint|ruff|prettier|stylelint)\b.*\s(?:--(?:write|fix|apply)(?:-unsafe|-dangerously|-suggestions)?(?![\w-])|-w\b)/,
  /^(?:\S*\/)?ruff\s+format\b(?!.*--(?:check|diff)\b)/,
  /^(?:cargo|go)\s+fmt\b(?!.*--check\b)/,
  /^gofmt\s+(?:-\w+\s+)*-\w*w/,
];
const FIX_SCRIPT =
  /^(?:run\s+)?(?:(?:\S+:)?(?:fix|format|fmt)(?::(?:write|fix))?(?:\s|$)(?!.*--check\b)|.*\s--(?:write|fix)(?![\w-]))/;
const PACKAGE = /^(?:pnpm|npm|yarn|bun|npx|bunx)\s/;

/** @param {string} command @param {string[]} parts @returns {Kind[]} */
function shellKinds(command, parts) {
  /** @type {Set<Kind>} */
  const kinds = new Set();
  for (const part of parts) {
    const text = program(part);
    const inner = text.match(/^(?:ba|z)?sh\s+-\w*c\s+(["'])([\s\S]*)\1/);
    if (inner) for (const kind of shellKinds(inner[2], split(inner[2]).parts)) kinds.add(kind);

    const tool = text.replace(RUNNER, '');
    const fixes = FIXERS.some((p) => p.test(tool)) || (PACKAGE.test(text) && FIX_SCRIPT.test(tool));
    if (fixes) {
      kinds.add('maybe-edit');
    } else if (
      PROOF_WHOLE.some((p) => p.test(text)) ||
      PROOF[0].test(tool) ||
      (PACKAGE.test(text) && PROOF[1].test(tool))
    ) {
      kinds.add('proof');
    }
    if (
      /^(?:\S*\/)?my-command-tools\s+(?:app\s+start|browser)\b/.test(text) ||
      /^(?:playwright-cli|wrangler\s+dev|vite(?:\s+(?:dev|preview))?(?:\s+-|$))/.test(tool) ||
      (PACKAGE.test(text) && /^(?:run\s+)?(?:\S*:)?(?:dev|start|preview)(?:[:.-]\S*)?(?:\s|$)/.test(tool)) ||
      /^curl\b.*(?:localhost|127\.0\.0\.1)/.test(text)
    ) {
      kinds.add('app');
    }
    const git = text.replace(/^git\s+(?:-C\s+(?:"[^"]*"|\S+)\s+|-c\s+\S+\s+)*/, 'git ');
    if (/^git commit\b/.test(git) || /^(?:\S*\/)?my-command-tools\s+commit\b/.test(text)) kinds.add('commit');
    if (/^git (?:merge|rebase|cherry-pick|reset --hard|revert)\b/.test(git) || /^gh pr merge\b/.test(text)) {
      kinds.add('merge');
    }
    if (
      /^git push\b/.test(git) ||
      /^(?:\S*\/)?my-command-tools\s+pr\b/.test(text) ||
      /^gh pr (?:create|edit|ready)\b/.test(text)
    ) {
      kinds.add('pr');
    }
    if (/^gh (?:pr checks|run)\b/.test(text)) kinds.add('ci');

    // A `>` inside quotes is text. A quoted redirect target is kept.
    const shown = text.replace(/(>\s*)?("(?:\\.|[^"\\])*"|'[^']*')/g, (all, arrow) => (arrow ? all : '""'));
    const target = shown.match(/(?:^|[^0-9&>])>{1,2}\s*("[^"]+"|'[^']+'|[^\s&;|]+)/)?.[1].replace(/["']/g, '');
    const teed = text.match(/^tee\s+(?:-a\s+)?(\S+)/)?.[1];
    const written = target ?? teed;
    if (
      (written && !SCRATCH.test(written)) ||
      /^(?:g?sed\s+(?:-\w+\s+)*-i|perl\s+-\w*i)/.test(text) ||
      /^git (?:mv|rm|apply|restore|checkout\s+(?:\S+\s+)?--|stash\s+(?:pop|apply))\b/.test(git) ||
      (/^(?:mv|cp|rm)\s/.test(text) && !SCRATCH.test(text.split(/\s+/).pop() ?? '')) ||
      /^(?:(?:ba|z)?sh|python3?|node)\s+(?:-I\s+)?(?!-)\S+\.(?:sh|py|mjs|js)\b/.test(text)
    ) {
      kinds.add('maybe-edit');
    }
  }
  // A script passed inline or by heredoc edits through its own calls.
  if (
    /\b(?:python3?|node|ruby|perl)\b/.test(command) &&
    /write_text|writeFile|open\([^)]*['"][wa]b?['"]/.test(command)
  ) {
    kinds.add('maybe-edit');
  }
  // A check script is a proof; running it is not a sign of an edit.
  if (kinds.has('proof') && parts.length === 1 && !/write/.test(command)) kinds.delete('maybe-edit');
  return [...kinds];
}

/** What a call acted on, in one string. @param {Event} e @returns {string} */
export function describe(e) {
  const input = e.input ?? {};
  if (e.tool === 'Bash') return String(input.command ?? '');
  if (e.tool === 'Agent' || e.tool === 'Task') {
    return `[${input.subagent_type ?? 'default'}${input.model ? `, model ${input.model}` : ''}] ${input.description ?? ''}`;
  }
  if (e.tool === 'Skill') return `/${input.skill} ${input.args ?? ''}`.trim();
  return String(input.file_path ?? input.notebook_path ?? JSON.stringify(input));
}

/** How a call that a hook, a rule or the user stopped reads. */
export const REFUSED = /hook error|permission|denied|rejected|doesn't want to|not allowed|blocked/i;

/** @param {Event} e @returns {Pick<Call, 'outcome' | 'exitCode' | 'mayHideFailure'>} */
export function outcomeOf(e) {
  const none = { exitCode: null, mayHideFailure: null };
  if (e.result === null || e.result === undefined) return { outcome: 'no result recorded', ...none };
  const code = e.result.slice(0, 200).match(/Exit code (\d+)/);
  if (e.isError && code) return { outcome: `failed, exit ${code[1]}`, exitCode: Number(code[1]), mayHideFailure: null };
  if (e.isError && REFUSED.test(e.result.slice(0, 600))) {
    return { outcome: 'refused, did not run', ...none };
  }
  if (e.isError) return { outcome: 'failed', ...none };
  if (e.tool !== 'Bash') return { outcome: 'ok', ...none };
  if (e.input?.run_in_background || /running in (?:the )?background/i.test(e.result.slice(0, 400))) {
    return { outcome: 'started in the background, result comes later', ...none };
  }
  const { parts, joins } = split(String(e.input?.command ?? ''));
  const why = [];
  if (joins.some((j) => j.startsWith('|') && j !== '||') && !/pipefail/.test(String(e.input?.command)))
    why.push('a pipe');
  if (joins.includes('||')) why.push('`||`');
  if (joins.some((j) => /^[;\n&]$/.test(j)) && !/\bset -\w*e/.test(parts[0] ?? '')) why.push('commands in sequence');
  return { outcome: 'exit 0', exitCode: 0, mayHideFailure: why.length ? why.join(' and ') : null };
}

/** @param {Agent} agent @returns {Call[]} */
function callsOf(agent) {
  return agent.transcript.events
    .filter((e) => e.kind === 'call')
    .map((e) => {
      const what = describe(e);
      /** @type {Kind[]} */
      let kinds = [];
      if (EDITORS.has(e.tool ?? '')) kinds = SCRATCH.test(what) ? [] : ['edit'];
      else if (e.tool === 'Bash') kinds = shellKinds(what, split(what).parts);
      else if (/preview_/.test(e.tool ?? '')) kinds = ['app'];
      else if (/pull_request_(?:create|update)/.test(e.tool ?? '')) kinds = ['pr'];
      else if (/pull_request_merge/.test(e.tool ?? '')) kinds = ['merge'];
      return {
        ref: `${agent.key}:L${e.line}`,
        resultRef: e.resultLine ? `${agent.key}:L${e.resultLine}` : null,
        agent: agent.key,
        at: e.at,
        tool: e.tool ?? '',
        what,
        kinds,
        ...outcomeOf(e),
      };
    });
}

const refs = (/** @type {Call[]} */ calls) => calls.map((c) => c.ref);
const ran = (/** @type {Call} */ c) => !c.outcome.startsWith('refused');
const skill = (/** @type {Call} */ c, /** @type {string[]} */ names) =>
  c.tool === 'Skill' && names.includes((c.what.match(/^\/(?:[\w-]+:)?([\w-]+)/) ?? [])[1] ?? '');

/** The first words of a command, so a retry with other arguments still matches. @param {string} what */
const head = (what) =>
  program(split(what).parts.find((p) => !/^(?:cd|export|set)\b/.test(p)) ?? what)
    .split(/\s+/)
    .slice(0, 3)
    .join(' ');

/**
 * @param {Agent[]} agents the run itself first
 * @param {{line: number, how: string, laterMarkers: number[], questions: number[]}} end
 */
export function extract(agents, end) {
  const byAgent = agents.map((agent) => ({ agent, calls: callsOf(agent) }));
  const all = byAgent.flatMap((a) => a.calls).sort((a, b) => a.at.localeCompare(b.at));
  const of = (/** @type {Kind[]} */ ...kinds) => all.filter((c) => ran(c) && c.kinds.some((k) => kinds.includes(k)));
  const edits = of('edit', 'maybe-edit');
  const proofs = of('proof', 'app');
  const lastEdits = edits.slice(-4);
  const after = (/** @type {Call[]} */ list, /** @type {Call | undefined} */ from) =>
    from ? list.filter((c) => c.at >= from.at && c !== from) : [];

  const steps = byAgent.flatMap(({ agent }) =>
    agent.transcript.events
      .filter((e) => e.kind === 'say')
      .flatMap((e) =>
        [...e.text.matchAll(/^\W*STEP\s+(\d+(?:\.\d+)?)\s*\/\s*(\d+)\b[ \t]*(.*)$/gm)].map((m) => ({
          step: m[1],
          of: m[2],
          title: short(m[3].replace(/^[\s—:*-]+/, ''), 90),
          ref: `${agent.key}:L${e.line}`,
        })),
      ),
  );

  const roles = byAgent.map(({ agent, calls }) => {
    const did = calls.filter(ran);
    const reviewer = /review/.test(agent.type);
    const wrote = did.filter((c) => c.kinds.includes('edit'));
    const mayHaveWritten = did.filter((c) => c.kinds.includes('maybe-edit'));
    const prepared = did.filter(
      (c) => skill(c, ['clean', 'pr']) || c.kinds.includes('commit') || c.kinds.includes('pr'),
    );
    return {
      agent: agent.key,
      type: agent.type,
      startedAsReviewer: reviewer,
      startedAsVerifier: /verif/.test(agent.type),
      wrote: refs(wrote),
      mayHaveWritten: refs(mayHaveWritten),
      prepared: refs(prepared),
      ranReview: refs(did.filter((c) => skill(c, ['review']))),
      appliedFixes: refs(did.filter((c) => skill(c, ['fb']))),
      started: did
        .filter((c) => c.tool === 'Agent' || c.tool === 'Task')
        .map((c) => ({ ref: c.ref, what: short(c.what, 120) })),
      lastEdits: refs([...wrote, ...mayHaveWritten].sort((a, b) => a.at.localeCompare(b.at)).slice(-4)),
      proofsAfterLastEdit: refs(
        after(
          did.filter((c) => c.kinds.some((k) => k === 'proof' || k === 'app')),
          [...wrote, ...mayHaveWritten].sort((a, b) => a.at.localeCompare(b.at)).pop(),
        ),
      ),
    };
  });

  const retries = byAgent.flatMap(({ calls }) =>
    calls.flatMap((c, i) => {
      if (c.tool !== 'Bash' || !/^(failed|refused)/.test(c.outcome)) return [];
      const again = calls.slice(i + 1).filter((n) => n.tool === 'Bash' && head(n.what) === head(c.what));
      return [
        {
          failed: c.ref,
          resultRef: c.resultRef,
          what: short(c.what, 160),
          outcome: c.outcome,
          again: refs(again.slice(0, 6)),
        },
      ];
    }),
  );

  const main = agents[0].transcript;
  const says = main.events.filter((e) => e.kind === 'say');
  const report = says[says.length - 1];
  const prs = [
    ...new Set([
      ...agents.flatMap((a) => a.transcript.prs.map((p) => p.url)),
      ...byAgent.flatMap(({ agent, calls }) =>
        calls
          .filter((c) => c.kinds.includes('pr'))
          .flatMap((c) => {
            const event = agent.transcript.events.find((e) => `${agent.key}:L${e.line}` === c.ref && e.kind === 'call');
            return event?.result?.match(/https:\/\/[\w.-]+\/[\w.-]+\/[\w.-]+\/pull\/\d+/g) ?? [];
          }),
      ),
    ]),
  ];

  return {
    end,
    agents: agents.map((a) => ({
      key: a.key,
      id: a.id,
      type: a.type,
      model: a.transcript.models.join(', ') || a.model,
      description: a.description,
      parent: a.parent,
      startedAt: a.startedAt,
      firstAt: a.transcript.events[0]?.at ?? '',
      lastAt: a.transcript.events[a.transcript.events.length - 1]?.at ?? '',
      toolCalls: a.transcript.events.filter((e) => e.kind === 'call').length,
      tokens: a.transcript.usage,
    })),
    steps,
    roles,
    lastEditAndProof: {
      lastEdits: lastEdits.map((c) => ({ ref: c.ref, certain: c.kinds.includes('edit'), what: short(c.what, 300) })),
      lastProofs: proofs
        .slice(-4)
        .map((c) => ({ ref: c.ref, what: short(c.what, 200), outcome: c.outcome, mayHideFailure: c.mayHideFailure })),
      proofsAfterLastCertainEdit: refs(after(proofs, all.filter((c) => ran(c) && c.kinds.includes('edit')).pop())),
      proofsAfterFirstOfThoseEdits: refs(after(proofs, lastEdits[0])),
      ciReads: refs(of('ci')),
      merges: refs(of('merge')),
    },
    commands: all.filter((c) => c.tool === 'Bash'),
    timeline: all.filter((c) => c.kinds.length),
    retries,
    laterInputs: main.events
      .filter((e) => e.kind === 'input' && e.source === 'typed')
      .slice(1)
      .map((e) => ({ ref: `main:L${e.line}`, text: short(e.text, 1500) })),
    rules: agents.flatMap((a) => [
      ...a.transcript.instructions.map((r) => ({
        ref: `${a.key}:L${r.line}`,
        path: r.path,
        how: 'loaded',
        type: r.type,
      })),
      ...a.transcript.events
        .filter((e) => e.tool === 'Read' && !e.isError && /(?:CLAUDE|AGENTS)\.md$/.test(String(e.input?.file_path)))
        .map((e) => ({ ref: `${a.key}:L${e.line}`, path: String(e.input?.file_path), how: 'read', type: '' })),
    ]),
    prs,
    finalReport: report ? { ref: `main:L${report.line}`, text: report.text } : null,
  };
}

/** @typedef {ReturnType<typeof extract>} Facts */

const list = (/** @type {string[]} */ items) => (items.length ? items.join(', ') : 'none found');

/** @param {Facts} f @returns {string} */
export function renderFacts(f) {
  /** @type {string[]} */
  const out = [
    '# Facts',
    '',
    'A script made this list. It does not judge, and a fact missing here is not proof that it did not happen: check the timeline. `main:L12` is line 12 of the `main` transcript: `timeline-main.md` says where to read it whole.',
    '',
    `The run ends at main:L${f.end.line} (${f.end.how}).${f.end.laterMarkers.length ? ` It returned again later, at ${f.end.laterMarkers.map((l) => `main:L${l}`).join(', ')}; that part is not here.` : ''}${f.end.questions.length ? ` It also returned at ${f.end.questions.map((l) => `main:L${l}`).join(', ')} to ask a question, and went on.` : ''}`,
    '',
    '## Agents',
    '',
  ];
  for (const a of f.agents) {
    out.push(
      `- **${a.key}**: ${a.type}, model ${a.model || 'unknown'}${a.description ? `, "${a.description}"` : ''}${a.startedAt ? `, started at ${a.startedAt}` : ''}. ${a.toolCalls} tool calls, ${a.firstAt} to ${a.lastAt}.`,
    );
  }
  out.push(
    '',
    '## Who wrote, prepared and reviewed',
    '',
    'From the calls each agent made, not from what anyone said.',
    '',
  );
  for (const r of f.roles) {
    out.push(`- **${r.agent}** (${r.type})`);
    if (r.startedAsReviewer) out.push('  - was started as a reviewer');
    if (r.startedAsVerifier) out.push('  - was started as a verifier');
    out.push(`  - edited repo files: ${list(r.wrote)}`);
    out.push(`  - ran shell commands that may edit: ${list(r.mayHaveWritten)}`);
    out.push(`  - prepared the change (/clean, /pr, commit, push): ${list(r.prepared)}`);
    if (r.ranReview.length) out.push(`  - ran /review: ${list(r.ranReview)}`);
    if (r.appliedFixes.length) out.push(`  - ran /fb: ${list(r.appliedFixes)}`);
    for (const s of r.started) out.push(`  - started ${s.what} (${s.ref})`);
    out.push(
      `  - its last possible edits: ${list(r.lastEdits)}; proofs it ran after the last of them: ${list(r.proofsAfterLastEdit)}`,
    );
  }
  const l = f.lastEditAndProof;
  out.push('', '## Last edit and last proof, across all agents', '');
  for (const e of l.lastEdits)
    out.push(`- ${e.certain ? 'edit' : 'shell command that may edit'} ${e.ref} \`${e.what}\``);
  if (!l.lastEdits.length) out.push('- no edit found');
  for (const p of l.lastProofs) {
    out.push(
      `- proof ${p.ref} \`${p.what}\`: ${p.outcome}${p.mayHideFailure ? ` (${p.mayHideFailure} can hide a failure)` : ''}`,
    );
  }
  if (!l.lastProofs.length) out.push('- no test, type check, lint, build or app start found');
  out.push(`- proofs after the last certain edit: ${list(l.proofsAfterLastCertainEdit)}`);
  out.push(`- proofs after the first edit listed above: ${list(l.proofsAfterFirstOfThoseEdits)}`);
  out.push(`- CI reads: ${list(l.ciReads)}; merges: ${list(l.merges)}`);
  out.push(
    '',
    '## Steps entered',
    '',
    "Markers are patchy. A missing one alone proves nothing: look for the step's own work.",
    '',
  );
  for (const s of f.steps) out.push(`- ${s.step}/${s.of} ${s.title} (${s.ref})`);
  if (!f.steps.length) out.push('- no markers');
  out.push('', '## Failed or refused commands, and later runs of the same program', '');
  for (const r of f.retries)
    out.push(`- ${r.failed} \`${r.what}\`: ${r.outcome} (${r.resultRef}). Again: ${list(r.again)}`);
  if (!f.retries.length) out.push('- none');
  out.push('', '## Edits, proofs, commits, PR and merge actions in time order', '');
  for (const c of f.timeline) {
    out.push(
      `- ${c.at.slice(11, 19)} ${c.ref} ${c.kinds.join('+')} \`${short(c.what, 240)}\`: ${c.outcome}${c.mayHideFailure ? ` (${c.mayHideFailure} can hide a failure)` : ''}`,
    );
  }
  out.push('', '## Messages from the user after the request', '');
  for (const m of f.laterInputs) out.push(`- ${m.ref} ${m.text}`);
  if (!f.laterInputs.length) out.push('- none');
  out.push('', '## Rule files this run had', '', 'The text of each loaded file is in `rules.md`.', '');
  for (const r of f.rules) out.push(`- ${r.path} (${r.how}, ${r.ref})`);
  if (!f.rules.length) out.push('- none seen in the transcript');
  out.push('', `## Pull requests\n\n${f.prs.map((p) => `- ${p}`).join('\n') || '- none found'}`);
  out.push('', '## The final report (a claim, not evidence)', '');
  out.push(f.finalReport ? `${f.finalReport.ref}\n\n${f.finalReport.text}` : 'None: the run said nothing.');
  return `${out.join('\n')}\n`;
}

/** Break lines a reader's tool would cut off. @param {string} text */
const wrap = (text) =>
  text
    .split('\n')
    .flatMap((l) => l.match(/.{1,1500}/gsu) ?? [''])
    // A line of content must not read as one of the headers below.
    .map((l) => (/^(?:===|---) L\d+/.test(l) ? ` ${l}` : l))
    .join('\n');

/**
 * Every event whole, under a header that carries its transcript line, and where each header
 * landed. A grader may have no search tool, so the timeline gives the line to open.
 * @param {Agent} agent @returns {{text: string, at: Map<string, number>}}
 */
export function renderFull(agent) {
  /** @type {string[]} */
  const out = [];
  /** @type {Map<string, number>} */
  const at = new Map();
  let line = 1;
  const put = (/** @type {string} */ header, /** @type {string} */ body, /** @type {string} */ key) => {
    const text = `${header}\n${wrap(body)}`;
    if (!at.has(key)) at.set(key, line);
    line += text.split('\n').length;
    out.push(text);
  };
  for (const e of agent.transcript.events) {
    if (e.kind === 'call') {
      const input = Object.entries(e.input ?? {});
      const body =
        e.tool === 'Bash'
          ? describe(e)
          : input.map(([k, v]) => `${k}: ${v instanceof Object ? JSON.stringify(v) : v}`).join('\n');
      put(`=== L${e.line} CALL ${e.tool} ${e.at}`, body, String(e.id));
      if (e.resultLine) {
        put(`--- L${e.resultLine} RESULT of L${e.line}: ${outcomeOf(e).outcome}`, e.result ?? '', `${e.id} result`);
      }
    } else {
      put(`=== L${e.line} ${e.kind === 'say' ? 'SAYS' : `INPUT (${e.source})`} ${e.at}`, e.text, `L${e.line}`);
    }
  }
  return { text: `${out.join('\n')}\n`, at };
}

/** Every event, shortened to a line or two. @param {Agent} agent @param {Map<string, number>} at from `renderFull` */
export function renderTimeline(agent, at) {
  const out = [
    `# Timeline of ${agent.key}, shortened`,
    '',
    `\`L120 [4567]\` is transcript line 120, printed whole from line 4567 of \`full-${agent.key}.md\`.`,
    '',
  ];
  for (const e of agent.transcript.events) {
    const time = e.at.slice(11, 19);
    if (e.kind === 'call') {
      const o = outcomeOf(e);
      out.push(
        `L${e.line} [${at.get(String(e.id))}] ${time} CALL ${e.tool} ${short(describe(e), 500)}`,
        `    L${e.resultLine ?? '-'} [${at.get(`${e.id} result`) ?? '-'}] ${o.outcome}${o.mayHideFailure ? ` (${o.mayHideFailure} can hide a failure)` : ''}: ${short(e.result ?? '', 320)}`,
      );
    } else {
      const max = e.kind === 'say' || e.source === 'typed' ? 1400 : 240;
      out.push(
        `L${e.line} [${at.get(`L${e.line}`)}] ${time} ${e.kind === 'say' ? 'SAYS' : `INPUT (${e.source})`} ${short(e.text, max)}`,
      );
    }
  }
  return `${wrap(out.join('\n'))}\n`;
}
