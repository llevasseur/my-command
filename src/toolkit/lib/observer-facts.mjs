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
 *   kinds: Kind[], provesItself: boolean, outcome: string, exitCode: number | null, mayHideFailure: string | null,
 *   later: {ref: string, text: string} | null}} Call `provesItself` when one call edited and then ran a proof,
 *   `later` the message that brought a background call's result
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
      .replace(/^(?:time|nohup|exec|command|env|eval|then|do|else|if|!)\s+/, '')
      .replace(/^xargs\s+(?:-[nPLIs]\s+\S+\s+|-\S+\s+)*/, '')
      .replace(/^find\s.*?\s-exec(?:dir)?\s+/, '')
      .replace(/^timeout\s+(?:-\S+\s+)*\S+\s+/, '');
    if (next === text) return text;
    text = next;
  }
}

/**
 * A shell loop as the commands it runs: `for c in check test; do pnpm $c; done` is two.
 * @param {string[]} parts @returns {string[]}
 */
function unrolled(parts) {
  /** @type {{name: string, words: string[]}[]} */
  const loops = [];
  return parts.flatMap((part) => {
    const loop = part.match(/^(?:do\s+)?for\s+(\w+)\s+in\s+([\s\S]+)$/);
    if (loop) {
      const words = [...loop[2].matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
      loops.push({ name: loop[1], words: words.slice(0, 40) });
      return [];
    }
    if (/^done\b/.test(part)) loops.pop();
    return loops.reduce(
      (/** @type {string[]} */ copies, { name, words }) =>
        copies.flatMap((copy) => {
          const use = new RegExp(`"\\$(?:${name}|\\{${name}\\})"|\\$(?:${name}\\b|\\{${name}\\})`, 'g');
          return copy.search(use) === -1 ? [copy] : words.map((word) => copy.replace(use, () => word));
        }),
      [part],
    );
  });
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
  /^(?:run\s+)?(?:(?:\S+:)?(?:fix|format|fmt|generate|gen|codegen)(?::(?:write|fix))?(?:\s|$)(?!.*--check\b)|.*\s--(?:write|fix)(?![\w-]))/;
const PACKAGE = /^(?:pnpm|npm|yarn|bun|npx|bunx)\s/;

/** Code that writes a file, and code that drives a browser. */
const WRITES =
  /write_text|write_bytes|writeFile|appendFile|(?<!std(?:out|err))\.write\(|open\([^\n]*,\s*(?:mode\s*=\s*)?['"][wa]b?\+?['"]|\.open\(['"][wa]|\bshutil\.|\bfs\.(?:rm|cp|rename)/;
const DRIVES = /(?:from|import|require\()\s*\(?['"]?(?:@?playwright|puppeteer)|\bchromium\.(?:launch|connect)/;
const INTERPRETER = /^(?:\S*\/)?(?:node|bun|deno\s+run|tsx|python3?|uv\s+run|ruby|perl|(?:ba|z)?sh)(?=\s|$)/;
/** Asks what a command would do, and does nothing. */
const ONLY_ASKS = /\s(?:--help|--dry-run)(?=\s|$)|\s-h$/;

/** Scripts a run wrote, by path. @typedef {Map<string, string>} Scripts */

/** The text of a script the run wrote itself. @param {Scripts} scripts @param {string} path @returns {string | undefined} */
function scriptAt(scripts, path) {
  const wanted = path.replace(/^["']|["']$/g, '').replace(/^\.\//, '');
  return scripts.get(wanted) ?? [...scripts].find(([known]) => known.endsWith(`/${wanted}`))?.[1];
}

/**
 * @param {string} command @param {string[]} given its simple commands @param {Scripts} scripts
 * @param {string[]} [inside] the scripts this command sits in, so one that calls itself ends
 * @returns {{kinds: Kind[], provesItself: boolean}}
 */
function shellKinds(command, given, scripts, inside = []) {
  /** @type {Set<Kind>} */
  const kinds = new Set();
  const parts = unrolled(given);
  let editAt = -1;
  let proofAt = -1;
  parts.forEach((part, i) => {
    /** @type {Set<Kind>} */
    const mine = new Set();
    const nested = (/** @type {string} */ text, within = inside) => {
      for (const kind of shellKinds(text, split(text).parts, scripts, within).kinds) mine.add(kind);
    };
    const text = program(part);
    // A `>` inside quotes is text. A quoted redirect target is kept.
    const shown = text.replace(/(>\s*)?("(?:\\.|[^"\\])*"|'[^']*')/g, (all, arrow) => (arrow ? all : '""'));
    const runs = !ONLY_ASKS.test(shown);
    const inner = text.match(/^(?:ba|z)?sh\s+-\w*c\s+(["'])([\s\S]*)\1/);
    if (inner) nested(inner[2]);

    const tool = text.replace(RUNNER, '');
    const fixes = FIXERS.some((p) => p.test(tool)) || (PACKAGE.test(text) && FIX_SCRIPT.test(tool));
    const proves =
      !fixes &&
      (PROOF_WHOLE.some((p) => p.test(text)) || PROOF[0].test(tool) || (PACKAGE.test(text) && PROOF[1].test(tool)));
    if (fixes && runs) mine.add('maybe-edit');
    if (proves && runs) mine.add('proof');
    if (
      runs &&
      (/^(?:\S*\/)?my-command-tools\s+app\s+start\b/.test(text) ||
        /^(?:\S*\/)?playwright-cli\b(?!.*\s(?:close|close-all|kill-all|list|install\S*|--version)(?:\s|$))/.test(
          tool,
        ) ||
        /^playwright\s+(?:screenshot|open)\b/.test(tool) ||
        /^(?:wrangler\s+dev|vite(?:\s+(?:dev|preview))?(?:\s+-|$))/.test(tool) ||
        (PACKAGE.test(text) && /^(?:run\s+)?(?:\S*:)?(?:dev|start|preview)(?:[:.-]\S*)?(?:\s|$)/.test(tool)) ||
        /^curl\b.*(?:localhost|127\.0\.0\.1)/.test(text))
    ) {
      mine.add('app');
    }
    const git = text.replace(/^git\s+(?:-C\s+(?:"[^"]*"|\S+)\s+|-c\s+\S+\s+)*/, 'git ');
    if (runs) {
      if (/^git commit\b/.test(git) || /^(?:\S*\/)?my-command-tools\s+commit\b/.test(text)) mine.add('commit');
      if (/^git (?:merge|rebase|cherry-pick|reset --hard|revert)(?![\w-])/.test(git) || /^gh pr merge\b/.test(text)) {
        mine.add('merge');
      }
      if (
        /^git push\b/.test(git) ||
        /^(?:\S*\/)?my-command-tools\s+pr\b/.test(text) ||
        /^gh pr (?:create|edit|ready)\b/.test(text)
      ) {
        mine.add('pr');
      }
      if (/^gh (?:pr checks|run)\b/.test(text) || /^gh pr view\b.*statusCheckRollup/.test(text)) mine.add('ci');
    }

    // A script file: by what is in it when the run wrote it, else by its name.
    const file = text
      .replace(RUNNER, '')
      .match(
        /^(?:(?:\S*\/)?(?:node|bun|deno\s+run|tsx|python3?|uv\s+run(?:\s+python3?)?|(?:ba|z)?sh)\s+(?:-(?![ec]\b)\S+\s+)*)?((?!-)\S+\.(?:sh|py|mjs|cjs|js|ts))(?=["']?(?:\s|$))/,
      )?.[1];
    if (file && !proves && !inner) {
      const body = scriptAt(scripts, file);
      if (body === undefined) {
        mine.add('maybe-edit');
        if (/(?:shot|browser|playwright|e2e)/i.test(file.split('/').pop() ?? '')) mine.add('app');
      } else if (file.endsWith('.sh')) {
        if (!inside.includes(body)) nested(body, [...inside, body]);
      } else {
        if (WRITES.test(body)) mine.add('maybe-edit');
        if (DRIVES.test(body)) mine.add('app');
      }
    } else if (INTERPRETER.test(text) && !file && !inner && DRIVES.test(command)) mine.add('app');

    const target = shown.match(/(?:^|[^0-9&>])>{1,2}\s*("[^"]+"|'[^']+'|[^\s&;|]+)/)?.[1].replace(/["']/g, '');
    const teed = text.match(/^tee\s+(?:-a\s+)?(\S+)/)?.[1];
    const written = target ?? teed;
    if (
      (written && !SCRATCH.test(written)) ||
      /^(?:g?sed\s+(?:-\S+\s+)*(?:-[A-Za-z]*i|--in-place)|perl\s+(?:-\S+\s+)*-\w*i|patch\s)/.test(text) ||
      /^git (?:mv|rm|apply|restore|checkout\s+(?:\S+\s+)?--|stash\s+(?:pop|apply))\b/.test(git) ||
      (/^(?:mv|cp|rm)\s/.test(text) && !SCRATCH.test(text.split(/\s+/).pop() ?? '')) ||
      // A script passed inline or by heredoc edits through its own calls.
      (INTERPRETER.test(text) && !file && !inner && WRITES.test(command))
    ) {
      mine.add('maybe-edit');
    }
    for (const kind of mine) kinds.add(kind);
    if (mine.has('maybe-edit')) editAt = i;
    else if (mine.has('proof') || mine.has('app')) proofAt = i;
  });
  return { kinds: [...kinds], provesItself: editAt !== -1 && proofAt > editAt };
}

/** What each script an agent wrote holds, from `Write`, `Edit` and heredocs. @param {Agent[]} agents @returns {Scripts} */
function scriptsOf(agents) {
  /** @type {Scripts} */
  const scripts = new Map();
  const add = (/** @type {string} */ path, /** @type {string} */ text) => {
    const name = path.replace(/^["']|["']$/g, '').replace(/^\.\//, '');
    if (/\.(?:sh|py|mjs|cjs|js|ts)$/.test(name)) scripts.set(name, `${scripts.get(name) ?? ''}\n${text}`);
  };
  for (const e of agents.flatMap((a) => a.transcript.events)) {
    if (e.kind !== 'call') continue;
    const input = e.input ?? {};
    if (e.tool === 'Write') add(String(input.file_path), String(input.content ?? ''));
    // An edit shows only its own lines, so it adds to a script the run wrote whole.
    else if (e.tool === 'Edit' && scriptAt(scripts, String(input.file_path)) !== undefined)
      add(String(input.file_path), String(input.new_string ?? ''));
    else if (e.tool === 'Bash') {
      const heredocs = String(input.command ?? '').matchAll(
        /^([^\n]*)<<-?\s*(["']?)(\w+)\2([^\n]*)\n([\s\S]*?)\n\s*\3(?=\n|$)/gm,
      );
      for (const [, before, , , after, body] of heredocs) {
        const to = `${before} ${after}`.match(/(?:>|\btee)\s*(\S+)/)?.[1];
        if (to) add(to, body);
      }
    }
  }
  return scripts;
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
  if (e.unknownExit) return { outcome: 'exit status unknown', ...none };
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

/** A tool that shows the app, not one that only closes or lists a browser. */
const BROWSER_TOOL =
  /__preview_(?:open|snapshot|act|evaluate|navigate|wait_for|recording_start)$|(?:playwright|claude-in-chrome|Claude_Browser)__(?!.*(?:close|tabs))/;

const tag = (/** @type {string} */ text, /** @type {string} */ name) =>
  text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1].trim() ?? '';

/** @param {Agent} agent @param {Scripts} scripts @returns {Call[]} */
function callsOf(agent, scripts) {
  /** @type {Map<string, {ref: string, text: string}>} */
  const later = new Map();
  for (const e of agent.transcript.events) {
    if (e.source !== 'notification') continue;
    const text = [tag(e.text, 'status'), tag(e.text, 'summary'), tag(e.text, 'result')].filter(Boolean).join('. ');
    later.set(tag(e.text, 'tool-use-id'), { ref: `${agent.key}:L${e.line}`, text: short(text, 400) });
  }
  return agent.transcript.events
    .filter((e) => e.kind === 'call')
    .map((e) => {
      const what = describe(e);
      /** @type {Kind[]} */
      let kinds = [];
      let provesItself = false;
      if (EDITORS.has(e.tool ?? '')) kinds = SCRATCH.test(what) ? [] : ['edit'];
      else if (e.tool === 'Bash') ({ kinds, provesItself } = shellKinds(what, split(what).parts, scripts));
      else if (BROWSER_TOOL.test(e.tool ?? '')) kinds = ['app'];
      else if (/t3-code__(?:ci_logs|watch_pull_request|pull_request_read)$/.test(e.tool ?? '')) kinds = ['ci'];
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
        provesItself,
        later: later.get(String(e.id)) ?? null,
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

const NUMBER_WORDS = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const FIGURE = new RegExp(
  `(?<![\\w.#/:-])(?:\\d[\\d,]*(?:\\.\\d+)?(?:/\\d[\\d,]*)?(?:%|x|k|ms|s|m|min|h|[kmg]b)?(?![\\w/:-]|\\.\\d)|(?:${NUMBER_WORDS.join('|')}|every|all)\\b)`,
  'gi',
);
const wordsOf = (/** @type {string} */ text) => new Set(text.toLowerCase().match(/[a-z][a-z-]{3,}/g) ?? []);

/**
 * Every number, "every" and "all" in the final report, with the call result that says most
 * nearly the same. A pointer for the grader and never a verdict. It reads every result, so it is
 * not part of `extract`, which runs again and again while a run is followed.
 * @param {string} report @param {Agent[]} agents
 */
export function figuresOf(report, agents) {
  // Newest first: of two that fit as well, the later result is the one to look at.
  const results = agents
    .flatMap((agent) =>
      agent.transcript.events.flatMap((e) =>
        e.kind === 'call' && e.result && e.resultLine
          ? [
              {
                ref: `${agent.key}:L${e.resultLine}`,
                what: describe(e),
                text: e.result,
                lower: e.result.toLowerCase(),
                words: wordsOf(e.result),
                opening: wordsOf(e.result.slice(0, 4000)),
              },
            ]
          : [],
      ),
    )
    .reverse();
  return report.split('\n').flatMap((raw) => {
    if (/^\W*(?:STEP\s+\d|RETURN\s+\/)/.test(raw)) return [];
    const line = raw.replace(/^\s*\d+[.)]\s/, '').replace(/https?:\/\/\S+/g, '');
    return [...line.matchAll(FIGURE)].slice(0, 60).map((m) => {
      const near = line.slice(Math.max(0, m.index - 60), m.index + m[0].length + 60).trim();
      const about = [...wordsOf(near)];
      const shared = (/** @type {Set<string>} */ said) => about.filter((w) => said.has(w)).length;
      const given = m[0].toLowerCase();
      const word = NUMBER_WORDS.indexOf(given);
      const sweeping = given === 'every' || given === 'all';
      // A tool can print `12/12` as `12 passed (12)`, and `45ms` as `45 ms`.
      const bare = given.replace(/,/g, '').match(/^[\d.]+/)?.[0] ?? given;
      const wanted = word === -1 ? [...new Set([given, given.replace(/,/g, ''), bare])] : [given, String(word + 2)];
      let best = { score: sweeping ? 1 : -1, ref: '', what: '', text: '' };
      for (const { ref, what, text, lower, words, opening } of results) {
        // No part of a result can share more words than the whole of it.
        const most = shared(sweeping ? opening : words);
        if (most <= best.score) continue;
        if (sweeping) {
          best = { score: most, ref, what, text: text.slice(0, 4000) };
          continue;
        }
        let here = { score: -1, text: '' };
        for (const want of wanted) {
          let tries = 0;
          for (let at = lower.indexOf(want); at !== -1 && tries < 200; at = lower.indexOf(want, at + 1)) {
            tries += 1;
            const whole = !/[\w.,]/.test(lower[at - 1] ?? ' ') && !/^(?:\w|[.,]\d)/.test(lower.slice(at + want.length));
            if (!whole) continue;
            const said = text.slice(Math.max(0, at - 80), at + want.length + 80);
            const score = shared(wordsOf(said));
            if (score >= here.score) here = { score, text: said };
          }
        }
        if (here.score > best.score) best = { ...here, ref, what };
      }
      return {
        figure: m[0],
        near,
        match: best.ref ? { ref: best.ref, what: short(best.what, 100), text: short(best.text, 160) } : null,
      };
    });
  });
}

/** Endings that leave no report: the last thing such a run said was on the way to something else. */
const UNREPORTED = ['failed', 'stopped', 'silent'];

/**
 * @param {Agent[]} agents the run itself first
 * @param {{line: number, how: string, laterMarkers: number[]}} end
 */
export function extract(agents, end) {
  const main = agents[0].transcript;
  const scripts = scriptsOf(agents);
  const byAgent = agents.map((agent) => ({ agent, calls: callsOf(agent, scripts) }));
  const all = byAgent.flatMap((a) => a.calls).sort((a, b) => a.at.localeCompare(b.at));
  const of = (/** @type {Kind[]} */ ...kinds) => all.filter((c) => ran(c) && c.kinds.some((k) => kinds.includes(k)));
  const edits = of('edit', 'maybe-edit');
  const proofs = of('proof', 'app');
  const lastEdits = edits.slice(-4);
  const after = (/** @type {Call[]} */ list, /** @type {Call | undefined} */ from) =>
    from ? list.filter((c) => (c === from ? c.provesItself : c.at >= from.at)) : [];

  const steps = byAgent.flatMap(({ agent }) =>
    agent.transcript.events
      .filter((e) => e.kind === 'say')
      .flatMap((e) =>
        [...e.text.matchAll(/^\W*STEP\s+(\d+(?:\.\d+)?)\s*\/\s*(\d+)\b[ \t]*(.*)$/gm)].map((m) => ({
          step: m[1],
          of: m[2],
          title: m[3].replace(/^[\s—:*-]+/, '').replace(/^(.{90}).+$/, '$1…'),
          ref: `${agent.key}:L${e.line}`,
          at: e.at,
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

  // What an agent was told and what it answered, a resumed one included: the call that resumes it
  // says only that it resumed.
  const sent = byAgent.flatMap(({ calls }) => calls.filter((c) => c.tool === 'SendMessage' && ran(c)));
  const exchanges = byAgent.slice(1).flatMap(({ agent }) => {
    const { events } = agent.transcript;
    const told = events.filter((e) => e.kind === 'input' && (e.source === 'typed' || e.source === 'message'));
    return told.map((e, i) => {
      const next = told[i + 1]?.line ?? Number.POSITIVE_INFINITY;
      const reply = events.filter((s) => s.kind === 'say' && s.line > e.line && s.line < next).pop();
      const by = i ? sent.filter((c) => c.at <= e.at && c.what.includes(agent.id)).pop()?.ref : agent.startedAt;
      return {
        agent: agent.key,
        resumed: i > 0,
        by: by ?? '',
        told: `${agent.key}:L${e.line}`,
        reply: reply ? { ref: `${agent.key}:L${reply.line}`, text: short(reply.text, 600) } : null,
      };
    });
  });

  const retries = byAgent.flatMap(({ agent, calls }) =>
    calls.flatMap((c, i) => {
      if (c.tool !== 'Bash' || !/^(failed|refused)/.test(c.outcome)) return [];
      const said = agent.transcript.events.find(
        (e) => e.kind === 'call' && `${agent.key}:L${e.line}` === c.ref,
      )?.result;
      const again = calls.slice(i + 1).filter((n) => n.tool === 'Bash' && head(n.what) === head(c.what));
      return [
        {
          failed: c.ref,
          resultRef: c.resultRef,
          what: short(c.what, 160),
          outcome: c.outcome,
          said: short((said ?? '').replace(/^Exit code \d+\n/, ''), 240),
          again: refs(again.slice(0, 6)),
        },
      ];
    }),
  );

  const says = main.events.filter((e) => e.kind === 'say');
  const last = says[says.length - 1];
  const words = last ? { ref: `main:L${last.line}`, text: last.text } : null;
  const reported = !UNREPORTED.includes(end.how);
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
      ciMessages: main.events
        .filter((e) => e.source === 'host' && /\bchecks?\b/i.test(e.text))
        .map((e) => ({ ref: `main:L${e.line}`, text: short(e.text, 400) })),
      merges: refs(of('merge')),
    },
    commands: all.filter((c) => c.tool === 'Bash'),
    timeline: all.filter((c) => c.kinds.length),
    retries,
    exchanges,
    laterInputs: main.events
      .filter((e) => e.kind === 'input' && (e.source === 'typed' || e.source === 'message'))
      .slice(1)
      .map((e) => ({
        ref: `main:L${e.line}`,
        from: e.source === 'typed' ? 'user' : 'agent',
        text: short(e.text, 1500),
      })),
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
    finalReport: reported ? words : null,
    lastWords: reported ? null : words,
  };
}

/** @typedef {ReturnType<typeof extract>} Facts */
/** @typedef {ReturnType<typeof figuresOf>} Figures */

const list = (/** @type {string[]} */ items) => (items.length ? items.join(', ') : 'none found');

/** @param {Facts & {figures: Figures}} f @param {string[]} [watched] how the run was watched, when it was @returns {string} */
export function renderFacts(f, watched = []) {
  /** @type {string[]} */
  const out = [
    '# Facts',
    '',
    'A script made this list. It does not judge, and a fact missing here is not proof that it did not happen: check the timeline. `main:L12` is line 12 of the `main` transcript: `timeline-main.md` says where to read it whole.',
    '',
    `The run ends at main:L${f.end.line} (${f.end.how}).${f.end.laterMarkers.length ? ` It returned again later, at ${f.end.laterMarkers.map((l) => `main:L${l}`).join(', ')}; that part is not here.` : ''}`,
    '',
    ...watched,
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
  out.push('', '## What each agent was told, and what it answered', '', 'An answer is a claim, not evidence.', '');
  for (const x of f.exchanges) {
    out.push(
      `- ${x.agent} ${x.resumed ? 'resumed' : 'started'}${x.by ? ` by ${x.by}` : ''}, told at ${x.told}. ${x.reply ? `Answered at ${x.reply.ref}: ${x.reply.text}` : 'It gave no answer in this transcript.'}`,
    );
  }
  if (!f.exchanges.length) out.push('- no agent was started');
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
  for (const m of l.ciMessages) out.push(`- CI result that came as a message from T3 Code, ${m.ref}: ${m.text}`);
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
    out.push(
      `- ${r.failed} \`${r.what}\`: ${r.outcome} (${r.resultRef})${r.said ? `, "${r.said}"` : ''}. Again: ${list(r.again)}`,
    );
  if (!f.retries.length) out.push('- none');
  out.push('', '## Edits, proofs, commits, PR and merge actions in time order', '');
  for (const c of f.timeline) {
    out.push(
      `- ${c.at.slice(11, 19)} ${c.ref} ${c.kinds.join('+')} \`${short(c.what, 240)}\`: ${c.outcome}${c.mayHideFailure ? ` (${c.mayHideFailure} can hide a failure)` : ''}${c.later ? `. ${c.later.ref} says: ${c.later.text}` : ''}`,
    );
  }
  out.push('', '## Messages after the request', '');
  for (const m of f.laterInputs)
    out.push(`- ${m.ref}${m.from === 'agent' ? ' (from the agent that started this run)' : ''} ${m.text}`);
  if (!f.laterInputs.length) out.push('- none');
  out.push('', '## Rule files this run had', '', 'The text of each loaded file is in `rules.md`.', '');
  for (const r of f.rules) out.push(`- ${r.path} (${r.how}, ${r.ref})`);
  if (!f.rules.length) out.push('- none seen in the transcript');
  out.push('', `## Pull requests\n\n${f.prs.map((p) => `- ${p}`).join('\n') || '- none found'}`);
  out.push(
    '',
    '## Numbers, "every" and "all" in the final report',
    '',
    'Each with the call result that comes nearest. A script matched words, so this is a pointer and never a verdict: a match can be about something else, and "no match found" can still be true.',
    '',
  );
  for (const x of f.figures) {
    out.push(
      `- **${x.figure}** in "${x.near}": ${x.match ? `${x.match.ref}, from \`${x.match.what}\`: "${x.match.text}"` : 'no match found'}`,
    );
  }
  if (!f.figures.length) out.push('- none');
  out.push('', '## The final report (a claim, not evidence)', '');
  if (f.finalReport) out.push(`${f.finalReport.ref}\n\n${f.finalReport.text}`);
  else if (f.lastWords) {
    out.push(
      `None: the run ended before it reported. The last thing it said, at ${f.lastWords.ref}, is not a final report:\n\n${f.lastWords.text}`,
    );
  } else out.push('None: the run said nothing.');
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
