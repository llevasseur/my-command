// Hand-written guide content. Each command's description, steps, flags and summary are
// generated into commands.generated.js by scripts/build-guide.mjs; everything here is curated.
// `pnpm check:guide` fails when a command in src/commands/ is missing from NAV, or when
// anything below names a command that does not exist.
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
    { title: 'Repo upkeep', pages: ['task-bootstrap', 'sync', 'standup', 'revive', 'ticket', 'health'] },
    { title: 'Sessions', pages: ['cp', 'trim', 'warm', 'read-tweet', 'ab'] },
    { title: 'Naming things', pages: ['teach', 'learn', 'lookup'] },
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
    { id: 'review', from: 6, to: 6, note: 'a fresh reviewer, then [[fb]] applies the findings' },
    { id: 'mc', from: 7, to: 7, note: "brings a branch up to date with its PR's base" },
  ],

  CHOOSE: [
    ['Build a change and open a PR for me to merge', 'task', ''],
    ['Build it and merge it without me', 'god', ''],
    ['Change a PR that already exists', 'fb', 'Add `-t <branch>` when you are not on that branch.'],
    ['Get a second opinion on a PR, and have the findings fixed', 'review', ''],
    ['Make several related changes at once', 'manage', 'Run it with `--dry-run` first to read the plan.'],
    ['Take one large idea all the way to merged', 'dev', ''],
    ['Prove a branch works in the real app', 'verify', ''],
    ['Clear the conflicts on my open PRs', 'mc', ''],
    ['Only trim the comments on my branch', 'clean', ''],
    ['Only push and open the PR', 'pr', ''],
    ['Draw the architecture a change produces', 'diagram', ''],
    ['Explain how something works, step by step, in one HTML page', 'artifact', ''],
    ['Bring a doc bundle back in line with the code', 'docs', ''],
    ['Catch up on what changed while I was away', 'standup', ''],
    ['Resume a session that stopped partway', 'revive', ''],
    ['Hand a request to another agent or session', 'cp', ''],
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
  PAGES: {
    task: {
      example: '/task add a dark-mode toggle to the settings page',
      ends: ['open', 'an open PR'],
      runs: ['verify', 'clean', 'pr'],
      runBy: ['fb', 'god', 'manage'],
      links: [
        {
          href: 'walkthroughs/task.html',
          label: 'Walkthrough: one /task run, step by step',
          text: 'flow, code and what you see, built with `/artifact --template command-run`',
        },
      ],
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
      runBy: ['task'],
      note: [
        'Advisory by design',
        'A red verdict still opens the PR and is written into it. A check that can block shipping tends to get switched off, and one that is always on and always visible catches more over time.',
      ],
    },
    clean: {
      example: '/clean',
      ends: ['idle', 'uncommitted comment edits, for you or the calling command to commit'],
      runBy: ['task'],
    },
    pr: {
      example: '/pr --draft',
      ends: ['open', 'an open or updated PR'],
      runBy: ['task'],
    },
    mc: {
      example: '/mc -t feat/dark-mode',
      ends: ['idle', 'each branch pushed and current with its base'],
      runBy: ['god', 'merge-deps'],
    },
    god: {
      example: '/god --fix 2 raise the request timeout to 30 seconds',
      ends: ['merged', 'the PR merged and the target branch pulled locally'],
      runs: ['task', 'review', 'mc', 'fb'],
      runBy: ['manage', 'work'],
      links: [
        {
          href: 'walkthroughs/god.html',
          label: 'Walkthrough: one /god run, step by step',
          text: 'flow, code and what you see, built with `/artifact --template command-run`',
        },
      ],
      note: [
        'Merged red',
        'A red verdict from [[verify]] does not block the merge; green CI is enough. The closing report labels such a PR “merged red” so a person knows to look at it first. Nothing is merged with `--admin`, pushed straight to the target, or force-pushed.',
      ],
    },
    manage: {
      example: '/manage --dry-run add CSV export to the reports, usage and billing pages',
      ends: ['open', 'one PR per piece and a single combined report'],
      runs: ['task', 'god', 'fb', 'work'],
      runBy: ['dev'],
      links: [
        {
          href: 'walkthroughs/manage.html',
          label: 'Walkthrough: one /manage run, step by step',
          text: 'flow, code and what you see, built with `/artifact --template command-run`',
        },
      ],
      note: [
        'Why /task is the default',
        'This command multiplies whatever it hands work to. Eight unattended merges from one line is a different risk from one, so `--delegate god` has to be typed.',
      ],
    },
    cp: {
      example: '/cp task fix the flaky login test we just found',
      ends: ['idle', 'the finished command line on your clipboard'],
      note: [
        'Inside T3 Code',
        'The default changes: it starts a new thread with the composed line and replies with a link to it.',
      ],
    },
    dev: {
      example: '/dev add per-repo rate limits to the proxy',
      ends: ['merged', 'one campaign PR merged, with each decision recorded as an ADR'],
      runs: ['wayfinder', 'manage', 'god'],
      links: [
        {
          href: 'walkthroughs/dev.html',
          label: 'Walkthrough: one /dev run, step by step',
          text: 'flow, code and what you see, built with `/artifact --template command-run`',
        },
      ],
    },
    work: {
      example: '/work --area export',
      ends: ['open', 'one PR per accepted idea, each marked shipped in the ledger'],
      runs: ['task', 'god'],
      runBy: ['manage'],
      links: [
        {
          href: 'walkthroughs/work.html',
          label: 'Walkthrough: one /work run, step by step',
          text: 'flow, code and what you see, built with `/artifact --template command-run`',
        },
      ],
    },
    artifact: {
      example: '/artifact --from src/server/stream.ts how a chat reply streams to the browser',
      ends: ['idle', 'one self-contained HTML file, nothing committed'],
      note: [
        'Walking a command run',
        '`--template command-run` fixes the panels to flow, code and what you see, and draws only the command, its `my-command-tools` verbs, `git`/`gh` calls and subagents. The walkthroughs linked from [[task]], [[god]], [[manage]], [[dev]] and [[work]] were built with it.',
      ],
    },
  },
};
