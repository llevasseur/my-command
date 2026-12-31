// Hand-written guide content. Each command's description, steps, flags, summary and walkthrough
// path are generated into commands.generated.js by scripts/build-guide.mjs; everything here is
// curated. `pnpm check:guide` fails when a command in src/commands/ is missing from NAV or has no
// walkthrough, or when anything below names a command that does not exist.
//
// The Tools and Agents groups list one page per my-command-tools verb and per agents/*.md
// definition; their content is generated into reference.generated.js.
//
// Text fields accept three marks: `code`, **bold**, and [[name]] for a link to a command page.

window.MC_GUIDE_CURATED = {
  NAV: [
    { title: 'Start here', pages: ['', 'choose', 'ideas'] },
    { title: 'Request to pull request', pages: ['task', 'fb', 'review'] },
    { title: 'Single steps', pages: ['verify', 'clean', 'pr', 'mc', 'diagram', 'changelog'] },
    { title: 'Unattended', pages: ['god', 'merge-deps'] },
    { title: 'Larger goals', pages: ['manage', 'wayfinder', 'work', 'dev'] },
    { title: 'Ideas and suggestions', pages: ['ideate', 'improve', 'judge'] },
    { title: 'Docs and explainers', pages: ['docs', 'truncate', 'artifact', 'bundle', 'use-bundle'] },
    { title: 'Repo upkeep', pages: ['task-bootstrap', 'correct', 'sync', 'standup', 'revive', 'ticket', 'health'] },
    { title: 'Sessions', pages: ['cp', 'trim', 'warm', 'read-tweet', 'ab', 'observer'] },
    { title: 'Naming things', pages: ['teach', 'learn', 'lookup'] },
    {
      title: 'Tools',
      pages: [
        'tools/ab-diff',
        'tools/app',
        'tools/artifact',
        'tools/browser',
        'tools/bundle',
        'tools/claims',
        'tools/cleanup',
        'tools/commit',
        'tools/concepts',
        'tools/deploy-check',
        'tools/doctor',
        'tools/evidence',
        'tools/identity',
        'tools/jev-record',
        'tools/judge',
        'tools/observer',
        'tools/pr',
        'tools/prs',
        'tools/rules',
        'tools/sandbox',
        'tools/scope',
        'tools/section',
        'tools/shots',
        'tools/stash',
        'tools/state',
        'tools/trim',
        'tools/verify',
        'tools/workflow',
        'tools/worktree',
      ],
    },
    {
      title: 'Agents',
      pages: [
        'agents/mycommand-ab-judge',
        'agents/mycommand-ab-runner',
        'agents/mycommand-delegate',
        'agents/mycommand-doc-auditor',
        'agents/mycommand-finisher',
        'agents/mycommand-grader',
        'agents/mycommand-griller',
        'agents/mycommand-reviewer',
        'agents/mycommand-verifier',
      ],
    },
  ],

  STAGES: [
    'Workspace',
    'Build and test',
    'Try in the app',
    'Tidy comments',
    'Open PR',
    'Review',
    'Fix conflicts',
    'Wait for CI',
    'Merge',
  ],

  COVER: [
    { id: 'task', from: 1, to: 5, end: 'open', text: 'request to open PR' },
    { id: 'fb', from: 2, to: 5, end: 'open', text: 'feedback to updated PR' },
    { id: 'god', from: 1, to: 9, end: 'merged', text: 'request to merged, with nobody watching' },
    { id: 'manage', from: 1, to: 5, end: 'open', text: 'several /task runs side by side' },
    { id: 'verify', from: 3, to: 3, note: 'boots the app and fixes until the change works' },
    { id: 'clean', from: 4, to: 4, note: 'comments only, never code' },
    { id: 'pr', from: 5, to: 5, end: 'open', note: 'pushes and writes the description' },
    { id: 'review', from: 6, to: 6, note: 'a fresh reviewer, then [[fb]] applies the findings that hold' },
    { id: 'mc', from: 7, to: 7, note: "brings a branch up to date with its PR's base" },
  ],

  CHOOSE: [
    ['Build a change and open a PR for me to merge', 'task', ''],
    ['Build it and merge it without me', 'god', ''],
    ['Change a PR that already exists', 'fb', 'Add `-t <branch>` when you are not on that branch.'],
    ['Get a second opinion on a PR, and have the findings fixed', 'review', ''],
    ['Make several related changes at once', 'manage', 'Run it with `--dry-run` first to read the plan.'],
    ['Plan a multi-PR campaign as markdown in the repo', 'wayfinder', ''],
    ['Take one large idea all the way to merged', 'dev', ''],
    ['Build the ideas someone accepted on the dashboard', 'work', ''],
    ['Prove a branch works in the real app', 'verify', ''],
    ['Clear the conflicts on my open PRs', 'mc', ''],
    ['Merge the open Dependabot PRs', 'merge-deps', 'Run it with `--dry-run` first to see the list.'],
    ['Only trim the comments on my branch', 'clean', ''],
    ['Only push and open the PR', 'pr', ''],
    ['Add a changelog entry for what I just did', 'changelog', ''],
    ['Draw the architecture a change produces', 'diagram', ''],
    ['Explain how something works, step by step, in one HTML page', 'artifact', ''],
    ['Bring a doc bundle back in line with the code', 'docs', ''],
    ['Cut docs down without losing a claim', 'truncate', ''],
    ['Turn a scratch folder into a vault agents can use', 'bundle', ''],
    ['Do a request with that vault loaded as context', 'use-bundle', ''],
    ['Propose features worth building, with evidence', 'ideate', ''],
    [
      'Fix what my agent keeps doing the slow way',
      'improve',
      'It runs [[judge]] first; run that alone to only check the findings.',
    ],
    [
      'Stop agents repeating a mistake in this repo',
      'correct',
      'Describe the mistake, or leave it out to find repeated ones.',
    ],
    ['Teach my worktrees to set themselves up', 'task-bootstrap', 'Once per repo.'],
    ['Write down how to drive and prove my main features', 'task-bootstrap', 'It adds only what is missing.'],
    ['Update the installed commands', 'sync', ''],
    ['Catch up on what changed while I was away', 'standup', ''],
    ['Resume a session that stopped partway', 'revive', ''],
    ['Create or move a Jira ticket for this work', 'ticket', ''],
    ['Find out what is slowing my machine down', 'health', ''],
    ['Hand a request to another agent or session', 'cp', ''],
    ['Check whether it is safe to compact this conversation', 'trim', ''],
    ['Keep the prompt cache warm while I step away', 'warm', ''],
    ['Read a post on X', 'read-tweet', ''],
    ['Compare two versions of a command on the same task', 'ab', ''],
    ['Check how a finished run really did', 'observer', 'It needs the session id of the run.'],
    [
      'Run a command, have it kept on track, and graded',
      'observer',
      'Put the command after it. `--watch` leaves out the steering.',
    ],
    ['See which mistakes keep coming back across runs', 'observer', 'Use `--report`. It only reads.'],
    ['Check the grader against my own judgement', 'observer', 'Use `--mine` with the name of a graded run.'],
    [
      'Learn the real name for something I can only describe',
      'teach',
      'Run [[lookup]] first to see whether it is already taught.',
    ],
    ['Borrow a skill for one task and give it back', 'learn', ''],
  ],

  IDEAS: [
    [
      'Work happens in a worktree, not in your checkout',
      'A worktree is a second working folder for another branch of the same repository. Most commands make one, do everything inside it, and leave your current branch and uncommitted edits exactly as they were. Pass `--here` to a command when you would rather it used the branch you are on.',
    ],
    [
      'Whoever makes a workspace removes it',
      "The command that created a worktree is the one that deletes it, and it first confirms the branch reached GitHub. A command run inside someone else's workspace, such as [[pr]] inside [[task]], leaves it alone. If removal is refused, the run reports the path and never forces it.",
    ],
    [
      'A small CLI does the git work',
      'Branching, committing, pushing and opening PRs go through `my-command-tools`, a helper with guardrails built in. Its `commit` refuses the default branch outright and only stages the paths it is given. The agent is not left to type raw `git` and get it mostly right.',
    ],
    [
      'The check in the running app advises and never blocks',
      '[[verify]] reports whether the change works in the real app. A red verdict still opens the PR, and under [[god]] it still merges once CI is green, labelled “merged red” so a person knows to look. A check that can block shipping tends to get switched off; one that is always on and always visible catches more.',
    ],
    [
      'Every run ends by saying what happened',
      'The last message of any command is plain text with no tool call: shipped, already done, blocked or failed, and why. That holds for every exit, so the outcome is on record even when the session dies a moment later.',
    ],
  ],

  GLOSSARY: [
    ['Default branch', 'The branch new work is cut from and merged into. Usually `main`.'],
    ['Base branch', 'The branch a PR asks to be merged into.'],
    ['Stacked PR', 'A PR whose base is another feature branch, so the two land in order.'],
    ['Draft PR', 'A PR marked as unfinished. GitHub will not merge it until it is marked ready.'],
    ['CI', 'The automated checks GitHub runs on every PR.'],
    ['Subagent', 'A second agent started by the first to do one piece of work with a clean memory.'],
  ],

  // Per-command extras the sources cannot say. Every field is optional:
  //   example  an invocation shown in the prompt box (default: the command and its argument-hint)
  //   ends     [state, text] for the "Ends with" line; state is open, merged, failed, unsure or idle
  //   runs     commands this one runs;  runBy  commands that run this one
  //   note     [title, body] for a callout under the steps
  //   links    [{ href, label, text? }] extra links on the page; a relative href resolves against this folder.
  // The walkthrough each page embeds is docs/guide/walkthroughs/<name>.html, found by build-guide.
  PAGES: {
    task: {
      example: '/task add a dark-mode toggle to the settings page',
      ends: ['open', 'an open PR'],
      runs: ['verify', 'clean', 'pr'],
      runBy: ['fb', 'god', 'manage', 'wayfinder', 'docs', 'truncate', 'improve', 'work'],
    },
    fb: {
      example: '/fb -t feat/dark-mode the toggle should keep its state after a reload',
      ends: ['open', 'the same PR, updated'],
      runs: ['task'],
      runBy: ['review', 'god', 'manage'],
    },
    review: {
      example: '/review --target 214 look hard at the migration',
      ends: ['open', 'the same PR, reviewed and updated'],
      runs: ['fb'],
      runBy: ['god'],
    },
    verify: {
      example: '/verify the toggle switches the theme and survives a reload',
      ends: ['idle', 'a verdict, with screenshots saved for the PR'],
      runBy: ['task', 'correct'],
      note: [
        'Advisory by design',
        'A red verdict still opens the PR and is written into it. A check that can block shipping tends to get switched off, and one that is always on and always visible catches more over time.',
      ],
    },
    clean: {
      example: '/clean',
      ends: ['idle', 'uncommitted comment edits, for you or the calling command to commit'],
      runBy: ['task', 'task-bootstrap', 'correct', 'revive'],
    },
    pr: {
      example: '/pr --draft',
      ends: ['open', 'an open or updated PR'],
      runBy: ['task', 'task-bootstrap', 'correct', 'revive', 'wayfinder'],
    },
    mc: {
      example: '/mc -t feat/dark-mode',
      ends: ['idle', 'each branch pushed and current with its base'],
      runBy: ['god', 'merge-deps'],
    },
    diagram: {
      example: '/diagram -t 214 the new retry path',
      ends: ['idle', 'one Mermaid diagram in the PR description, no code changed'],
    },
    changelog: {
      example: '/changelog',
      ends: ['idle', 'one entry in CHANGELOG.md, uncommitted unless the repo commits it with the work'],
      runBy: ['task-bootstrap'],
    },
    god: {
      example: '/god --fix 2 raise the request timeout to 30 seconds',
      ends: ['merged', 'the PR merged and the target branch pulled locally'],
      runs: ['task', 'review', 'mc', 'fb'],
      runBy: ['manage', 'work', 'wayfinder', 'dev'],
      note: [
        'Merged red',
        'A red verdict from [[verify]] does not block the merge; green CI is enough. The closing report labels such a PR “merged red” so a person knows to look at it first. Nothing is merged with `--admin`, pushed straight to the target, or force-pushed.',
      ],
    },
    'merge-deps': {
      example: '/merge-deps --dry-run',
      ends: ['merged', 'each green Dependabot PR merged, and the red ones listed'],
      runs: ['mc'],
    },
    manage: {
      example: '/manage --dry-run add CSV export to the reports, usage and billing pages',
      ends: ['open', 'one PR per piece and a single combined report'],
      runs: ['task', 'god', 'fb', 'work'],
      runBy: ['dev'],
      note: [
        'Why /task is the default',
        'This command multiplies whatever it hands work to. Eight unattended merges from one line is a different risk from one, so `--delegate god` has to be typed.',
      ],
    },
    wayfinder: {
      example: '/wayfinder start auth-revamp move sessions to signed cookies',
      ends: ['open', 'the campaign map updated, and the PR for whichever step ran'],
      runs: ['task', 'god', 'pr'],
      runBy: ['dev'],
    },
    work: {
      example: '/work --area export',
      ends: ['open', 'one PR per accepted idea, each marked shipped in the ledger'],
      runs: ['task', 'god'],
      runBy: ['manage'],
    },
    dev: {
      example: '/dev add per-repo rate limits to the proxy',
      ends: ['merged', 'one campaign PR merged, with each decision recorded as an ADR'],
      runs: ['wayfinder', 'manage', 'god'],
    },
    ideate: {
      example: '/ideate --area export',
      ends: ['idle', 'up to three proposals recorded in the ledger, for a person to accept'],
      note: [
        'Proposal only',
        'It opens no branch and writes no code. A person accepts or rejects each proposal on the dashboard, and [[work]] builds the accepted ones.',
      ],
    },
    improve: {
      example: '/improve --range 2-9',
      ends: ['open', 'one PR per repo, with the shipped suggestions flagged done'],
      runs: ['judge', 'task'],
    },
    correct: {
      example: '/correct never import the sign-in code from the public page',
      ends: ['open', 'one PR with up to three proved checks'],
      runs: ['task'],
      note: [
        'How it differs from /improve',
        'This command reads git history, PR review comments and `AGENTS.md`, and changes the repo so the mistake fails a check. [[improve]] reads what claude-proxy found in recorded sessions, and mostly changes how agents are told to work.',
      ],
    },
    judge: {
      example: '/judge --range 2-9',
      ends: ['idle', 'a confirmed or dismissed verdict on every fired suggestion'],
      runBy: ['improve'],
    },
    docs: {
      example: '/docs --refresh --add',
      ends: ['open', 'one docs-only PR'],
      runs: ['task'],
    },
    truncate: {
      example: '/truncate --all',
      ends: ['open', 'one docs-only PR, every claim kept'],
      runs: ['task'],
    },
    artifact: {
      example: '/artifact --from src/server/stream.ts how a chat reply streams to the browser',
      ends: ['idle', 'one self-contained HTML file, nothing committed'],
      note: [
        'Walking a command run',
        '`--template command-run` fixes the panels to flow, code and what you see, and draws only the command, its `my-command-tools` verbs, `git`/`gh` calls and subagents. Every command page in this guide embeds a walkthrough built with it, this one included.',
      ],
    },
    bundle: {
      example: '/bundle ./tmp --apply',
      ends: ['idle', 'a vault in the scratch folder, or the plan for one'],
    },
    'use-bundle': {
      example: '/use-bundle draft the pricing FAQ from what we decided',
      ends: ['idle', 'the request done, and what it learned saved to the vault'],
    },
    'task-bootstrap': {
      example: '/task-bootstrap pnpm monorepo with prisma',
      ends: ['open', 'a PR adding the repo’s own worktree bootstrap'],
      runs: ['changelog', 'clean', 'pr'],
    },
    sync: {
      example: '/sync',
      ends: ['idle', 'the installed commands at the latest version'],
    },
    standup: {
      example: '/standup --since yesterday',
      ends: ['idle', 'a report of what changed and what to do next, nothing written'],
    },
    revive: {
      example: '/revive 7f3c2a10-…',
      ends: ['open', 'the interrupted run finished, usually as a PR'],
      runs: ['clean', 'pr'],
    },
    ticket: {
      example: '/ticket create story add CSV export to the reports page',
      ends: ['idle', 'a Jira item created, moved or linked'],
    },
    health: {
      example: '/health --fix',
      ends: ['idle', 'a ranked report by owner, and fixes applied only under `--fix`'],
    },
    cp: {
      example: '/cp task fix the flaky login test we just found',
      ends: ['idle', 'the finished command line on your clipboard'],
      note: [
        'Inside T3 Code',
        'The default changes: it starts a new thread with the composed line and replies with a link to it.',
      ],
    },
    trim: {
      example: '/trim',
      ends: ['idle', 'a TRIM or CONTINUE verdict, with a /compact line when it is safe'],
    },
    warm: {
      example: '/warm --TTL 12',
      ends: ['idle', 'this session registered with the proxy, armed by the reply'],
    },
    'read-tweet': {
      example: '/read-tweet https://x.com/someone/status/1234567890',
      ends: ['idle', 'the post’s text, verbatim'],
    },
    ab: {
      example: '/ab origin/main:src/commands/pr.md chore/pr-minimal:src/commands/pr.md --fixture feat/some-branch --',
      ends: ['idle', 'a side-by-side report, a blind verdict, and your pick recorded'],
    },
    observer: {
      example: '/observer /task add a dark-mode toggle',
      ends: ['idle', 'the command’s own result, plus a scorecard and a report card page on this machine'],
      note: [
        'It steers the run, and never fixes it',
        'The worker gets at most three short messages, and none with `--watch`. A bad grade reverts nothing and starts no fix. The scorecard suggests at most three next steps, and you decide whether to run them. `--report` and `--mine` only read scorecards and never change one.',
      ],
    },
    teach: {
      example: '/teach the bouncy thing when a popover opens',
      ends: ['idle', 'one sentence, printed and on your clipboard'],
      runs: ['lookup'],
    },
    learn: {
      example: '/learn -c "spring animation" build the drawer’s open gesture',
      ends: ['idle', 'the task done with the skill, and the skill returned'],
      runs: ['lookup'],
    },
    lookup: {
      example: '/lookup the bouncy thing when a popover opens',
      ends: ['idle', 'a term hit, a field hit or a miss, and nothing written'],
      runBy: ['teach', 'learn'],
    },
  },
};
