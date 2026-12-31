---
description: Take a task from criteria to PR — set up an isolated branch/worktree, implement, then /my-command:clean and /my-command:pr (inline, or in one subagent with --sub)
argument-hint: "[--here|-h] [--base <branch>] [--spec <dir>] [--draft|-d] [--sub|-s] [--no-verify] [--no-implement] [--jev] [--add|-a <command + prompt>[, <command + prompt>]] <task criteria>"
---

Take a task from a plain-language description all the way to an open PR — feature, bug fix, update, refactor, anything. The end goal is always a PR, and I always run `/my-command:clean` before `/my-command:pr`.

The task is the text in the `<command-args>` block above. Parse leading flags off the front; everything else is the **task criteria**.

The git plumbing runs through `my-command-tools`, whose verbs print JSON: read its fields instead of re-deriving them with `git`. If the bare call answers `command not found`, use `~/.claude/my-command/toolkit/bin/my-command-tools` (or `~/.codex/…`), run `doctor` through it, and report the `onPath` fix it prints. Do not fall back to hand-rolled shell.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

Inside T3 Code (this session can call `mcp__t3-code__*` tools), run `my-command-tools section t3-host` before Step 1 and follow it alongside this command.

## Flags

- `--here` / `-h` — no worktree; work on the current branch as it is.
- `--worktree <path>` — the invoking command already made the workspace. Work by absolute path under `<path>`; create, enter, and tear down nothing. Set by a dispatcher, not typed. Wins over `--base`; `--here` wins over it.
- `--base <branch>` — branch off `<branch>` instead of the default branch, and target the PR at it. Ignored with `--here`.
- `--mc-worktree` — inside T3 Code, use `my-command-tools worktree begin` instead of a T3 worktree. Ignored outside T3 Code.
- `--spec <dir>` — build from a spec folder the team's spec tooling wrote (e.g. `specs/001-language-preference`). Run `my-command-tools section task-spec` and follow it.
- `--draft` / `-d` — open the PR as a draft (passed to `/my-command:pr`). Step 3 still removes the worktree.
- `--sub` / `-s` — run Step 3's `/my-command:clean` + `/my-command:pr` in one fresh subagent instead of inline. Without it, this command's only subagents are Step 2.6's verifier and Step 3's claim checker.
- `--defer-checks` — skip Step 3's claim check, because the caller checks this run's report later. Passed by `/my-command:god`, `/my-command:manage`, `/my-command:work` and `/my-command:dev`, directly or through `/my-command:fb` and `/my-command:review`; not typed.
- `--no-verify` — skip Step 2.6. The step also skips itself where there is no app or the diff serves nothing.
- `--no-implement` — skip Step 2; every other step runs over the work the branch already carries. The criteria become what Step 2.6's verifier should prove, and are optional (without them it infers intent from the diff and PR body). Step 3's `hasWork` check still guards an empty branch, and Step 2.6 may still commit repairs. Usually reached through `/my-command:fb --no-implement`, since verifying an existing branch needs `/my-command:fb --target`'s checkout. With `--no-verify` too the run is just `/my-command:clean` + `/my-command:pr`; say so in the report. Teardown ownership is unchanged: `/my-command:fb` owns it for `--target`, nobody for `--here`.
- `--add` / `-a` — weave user-available commands into this run, each with a guiding prompt. Run `my-command-tools section task-add` and follow it.
- `--jev` — record the judgement layer's answers at fixed points into the closing report. Record-only, default off, and off without `TYPESAFE_API_KEY`. `--dry-run` with it prints each body and destination and sends nothing. Run `my-command-tools section task-jev` and follow it.
- Anything not a recognized flag is part of the task criteria.

## Step 0 — Incorporate added commands

Only with `--add`, before Step 1: run `my-command-tools section task-add` and follow it.

## Step 1 — Set up the workspace

Before any tool call, put this run's steps in the todo list, ending with Step 4's anchor as its own item, never folded into "open the PR" or "tear down the worktree".

Decide where the work happens before touching code, from live `my-command-tools state` (`branch`, `defaultBranch`, `onDefaultBranch`, `worktree`, `base`), never the session's startup snapshot. If the repo being changed is not the one this session started in, prefer a new session there.

- **Default:** a fresh worktree off the latest default branch.
  - Branch name `<type>/<kebab-summary>`, type `feat`, `fix`, `chore`, or `docs` (e.g. `fix/artifact-panel-scroll`).
  - `my-command-tools worktree begin --branch <name> --bootstrap` fetches first and reports the `path` and `base`.
  - <!-- include: shared/enter-worktree.md -->**The `path` `worktree begin` printed is this run's working root: resolve every read, edit, commit and `--cwd` under it as an absolute path, whether or not the session itself ever moves.** That is the documented mode rather than a recovery from something refused. **`EnterWorktree` only moves the session, and only a run you invoked directly, in the repo this session started in, has any reason to call it.** A run dispatched with the `Agent` tool starts with its cwd already *at* a repository root, where the tool refuses — "the current working directory … is the repository root" — so a dispatched run does not call it at all and works by absolute path from its first call (ADR 0023). Where it is called, the form is `EnterWorktree({path: "<absolute path>"})` with the path copied byte for byte from the `path` field — never `name`, which asks for a *new* worktree and is refused for a session that already made one another way, and never a relative or reassembled path, which is not in `git worktree list`. **Decide teardown with entry, because it is not `ExitWorktree({action: "remove"})`:** a worktree `my-command-tools worktree begin` created is not the session tool's to remove, so step out with `ExitWorktree({action: "keep"})` and then run `my-command-tools worktree end --branch <branch>` from outside the path.<!-- /include -->
  - This is an explicit worktree request: create it even under `worktree.bgIsolation: "none"`. Working in place needs `--here`.
- **`--base <branch>`:** add it to the same `worktree begin` call.
- **`--spec <dir>`:** the `task-spec` section settled the base and branch name; `stacked` passes the spec branch as `--base`.
- **`--worktree <path>`:** no `worktree begin`, no `EnterWorktree`, no Step 1.5, no Step 3 teardown; the caller owns the path. Read `my-command-tools state --cwd <path>` for the branch, work by absolute path under `<path>`, and pass `--cwd <path>` to every verb that takes it.
- **Inside T3 Code, without `--here`, `--worktree`, or `--mc-worktree`:** the thread's worktree replaces `worktree begin` (see the `t3-host` section). Attached: `my-command-tools worktree begin --branch <its branch> --existing --adopt --bootstrap`, which also covers Step 1.5. Unattached: hand off to a T3 worktree named for the branch above and resume there.
- **`--here`:** no worktree. If `onDefaultBranch`, create a feature branch in place (`git checkout -b <type>/<kebab-summary>`) and tell me.

## Step 1.5 — Bootstrap the worktree

Skip for `--here` (already bootstrapped) and `--worktree <path>` (the dispatcher did it; a second install races its lockfile). A fresh worktree has no `node_modules`, `.env`, or generated code, so bootstrap before implementing. `--bootstrap` already ran the repo's `scripts/bootstrap-worktree.sh` if it has one:

- `bootstrapped.ok: true` → done.
- `bootstrapped.ok: false` → report `bootstrapped.output` and fix that; no generic fallback.
- `bootstrapScript: null` → follow a "Worktree Setup" section in `AGENTS.md`/`CLAUDE.md`, else the fallback below. Hardcode no repo's paths.

Generic fallback:

- **Symlink each gitignored `.env`** that exists in the main checkout to the same relative path. Never copy or edit one; I manage the values.
- **Install dependencies** at the worktree root (`pnpm install`, `npm ci`, …).
- **Regenerate only what the task touches** (Prisma clients, GraphQL `__generated__`, route trees) with the repo's `package.json` scripts. Never symlink or copy generated code in: it reflects the wrong branch or goes stale. Docs-only tasks skip this.

"Cannot find generated module" or a missing `*.gen.ts` is environment setup, not a code bug: bootstrap, then re-typecheck.

## Step 2 — Implement the task

**`--no-implement` skips this step.** Restate the criteria in one line as what the verifier will prove (or say none were given) and go to Step 2.5.

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

Whenever a phase of this command looks at more than one file:

1. **List every path, pattern, and probe first, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **After a compaction, continuation, or hand-off, `Read` every file the next edit pass will write, in one batch, before editing** (an `offset`/`limit` slice counts). `Edit` and `Write` reject a file this session has not read, and a summary or shell output does not count as a read. Re-running the rejected `Edit` cannot clear the error.
<!-- /include-block -->

Send batched calls as separate tool calls in one turn, never joined with `&&`, `;`, or `echo` separators. End an individual read-only probe that may miss with `|| true`; never suppress a state-changing command's failure. The shell is zsh: quote any `*` or `?` meant for the program.

- Restate the criteria in one line, then implement.
- **Keep path context live.** Resolve paths from the latest `state` or `worktree begin` result. A path that existed and is now missing means cwd drift: re-resolve once rather than retrying the same relative command.
- **Bound long-running processes.** Start servers and watchers in Bash's background mode with a log file, wait with `Monitor` or another bounded wait, then read the log for the port or failure. Never busy-spin with `until …; do :; done` (ADR 0025).
- For "create/initialize X", inspect the target first; X may exist and need extending.
- The work lives under the worktree path. Scratch (backups, notes, throwaway scripts) may go under `$CLAUDE_JOB_DIR/tmp`.
- **If the criteria are already satisfied, change nothing.** Report what you inspected and fall through to Step 3's no-change check.
- **Test what you changed, as you change it:** only the tests that cover it (`my-command-tools verify --only <script,...>` runs named gates). The one full sweep is Step 3's. A failing test means this step is not done.
- **Keep the feature map true.** When the repo has `docs/verify/features/README.md` and this change alters how a mapped feature is reached, driven or proved, update that feature's file in this PR. A new user-facing feature gets its own file in the same five parts, plus an index row. Step 2.6 follows the changed file in the app; when that step is skipped, mark the new steps **Not checked** in the file.
- **Commits are allowed** on this branch, never the default branch, in logical commits without asking again.
  - `my-command-tools commit --message <text> <path> [<path>...]`, one call per commit. For a multi-line message, `Write` a file and pass `--message-file <absolute path>`.
  - Paths are explicit and only yours: the verb refuses whole-tree staging and lists carried-over untracked files under `remaining`.
  - <!-- include: shared/signing-retry.md -->`1Password: failed to fill whole buffer` with `fatal: failed to write commit object` is an unapproved signing prompt, not a repository problem: the commit did not happen and the tree is untouched. Retry the same commit once after the prompt is approved. Never rewrite the commit, pass `--no-gpg-sign`, or change the repo's signing configuration to get around it.<!-- /include -->
- If the repo tracks a changelog, add an entry in the shape below.

<!-- include-block: shared/changelog-entry-shape.md -->
### The entry's shape

**The repo's own convention decides the shape.** Look for it in this order and follow the first source that states one:

1. **Written guidance:** `CLAUDE.md`, `AGENTS.md`, or `CONTRIBUTING.md` on how entries are written.
2. **A changelog skill or command the repo ships** (`.claude/commands/`, `.claude/skills/`, `.agents/skills/`). Its instructions are the repo's shape.
3. **The newest entries in `CHANGELOG.md`.** Match their heading format, grouping, length, and voice.

**Only when the repo states none, use this shape:**

- **One bullet per user-visible change.** Not one per file, and not one per decision made along the way.
- **A short bold lead naming the change**, then a sentence or two on what a reader sees, gets, or can stop doing once it ships.
- **At most one "because" clause, and no nested lists.** A bullet that needs sub-bullets is carrying two changes: split it, or cut the one nobody sees.
- **Internal wiring stays out** unless it changes behavior someone sees.
<!-- /include-block -->

<!-- include-block: shared/full-sweep.md -->
**One full sweep per change.** A full sweep is `my-command-tools verify` with no `--only`.

- **While changing code, run only the tests that cover the change:** the test runner on those files, plus the type check where the repo has one. Check a risky change, or a bug that is hard to reproduce, as much as it needs.
- **Reuse a passing sweep while the code it ran on is unchanged.** Note the commit it passed on and name it in the report. Comment-only edits from `/my-command:clean` do not call for another before the PR.
- **Once the branch has an open PR, CI does the full run.** After review fixes or a CI repair, run the targeted tests and push. That needs PR checks that run the repo's tests, so read its CI configuration rather than assuming. Where there are none, run one full sweep after the last fix.
<!-- /include-block -->

## Step 2.5 — Anti-slop lint, while the code is still yours to change

`/my-command:clean` only touches comments, so naming, dead-branch, and wrapper findings are fixed here, and this step may change code (ADR 0031).

1. Read the root `package.json` for a `lint:anti-slop` script, batched with this phase's other reads.
2. **Absent:** skip, and record the skip in the report and PR description. Never add the script, a plugin, or lint config.
3. **Present:** run `pnpm lint:anti-slop` from the repo root and read every error and warning.
4. Fix findings on this run's changes, code and naming included. Leave findings on untouched lines and name them in the report.
5. Run the tests that cover the fixes, then commit them like Step 2 work. A failing test means this step is not done.

The lint output is input, not a gate. A finding you leave standing (false positive, or overridden by repo convention) is reported with that reason, never silenced through config or the script.

### The pre-verify complexity triage, under `--jev`

After the lint and before Step 2.6, a `--jev` run asks the
`complexity-triage` set **one `noul` per changed file**: is the change to this file complex
enough to warrant a rework pass before it is verified? The site is `step-2.5/complexity`,
`acts: false`, and **nothing reads the answers back**. No rework pass
is scheduled and none is withheld. It is asked here so the answer reflects the code after the lint and before any verdict.

**A row nobody can attribute to its own file is dropped rather than scored** (ADR 0011): a red
verdict or a later repair commit can be about the run rather than the file. The triage asks about a bounded number of files per run, so a sweeping branch cannot compose a request the endpoint refuses whole.

This is the site that could act soonest, ahead of `step-2.6/surface`: a wrong answer would add a wasted rework pass the report shows, rather than skip one (ADR 0019, ADR 0020).

## Step 2.6 — Verify against the running app, while the code is still yours to change

Step 2.5 asked whether the code reads well; this asks whether it works in the repo's running app. Default-on and self-skipping.

### Skip conditions — check both first, and record whichever fired

1. **No run contract and nothing detectable:** `bash scripts/bootstrap-worktree.sh --print-verify-contract` prints nothing usable and `package.json` has no `dev`, `start`, or `preview` script. Skip and record it in the report and PR description. Never add a bootstrap, script, or install to make it runnable; that is `/my-command:task-bootstrap`.
2. **The diff touches nothing the app serves.** No changed file matches a `routes` glob, no
   changed `.html` page, and nothing else in the diff reaches a served surface → **skip**, and record that. Under
   `--jev` the judgement layer is asked the same question here and its answer is
   **recorded beside what the glob decided, in the report and nowhere else**. The glob still
   decides.

`--no-verify` skips the step outright. A changed `.html` page also keeps condition 1 from firing: a repo with no app still serves its pages.

<!-- include: shared/static-html-serve.md -->**A changed `.html` page is served, not skipped.** People open those pages in a browser, so a changed `.html` file that no `routes` glob matches is still served. Collect every such file the diff adds or modifies and run `my-command-tools app start --static <file> --static <file> …`. It serves the deepest directory that holds all of them, read-only, on an ephemeral `127.0.0.1` port, and prints one URL per page under `pages`. It needs no run contract and no repo config, and it runs beside a booted app rather than replacing it. Hand the verifier those URLs as routes beside any the contract mapped. A diff whose only served change is such pages boots nothing else, and `my-command-tools app stop` stops the static server along with the app.<!-- /include -->

### Otherwise

<!-- include-block: shared/feature-map.md -->
**A repo with `docs/verify/features/README.md` has a feature map:** an index, plus one file per main feature that says how to reach it, drive it and prove it works. Use it like this:

1. **Read the index before booting, then pick every file whose feature the change touches.** Match the changed files against the source paths under each file's **What it is**, and the changed routes against the index's **Start at** column. A shared module counts for each feature the change can affect through it.
2. **Boot the way the index's *Start the app* section says.** Shell exports do not carry over to the next call, so put them in the same call as `my-command-tools app start`. Run its setup only against services on this machine, and run its cleanup after `app stop` on every exit path.
3. **Give the verifier the absolute paths of the index and the picked files,** not their text. When no file matches, give it the index alone and say so in the report. Name the map files this branch added or changed, and ask it to follow each of those literally, in order.
4. **The criteria decide the verdict, and the map only says how to get there.** A map step the app no longer matches comes back as a `map: <file> | <what differs>` line. When this branch caused the difference, correct the file, commit it, and have the verifier follow it once more. When it did not, name it in the report and leave the file alone.

**Without a map nothing changes.** Only when the app was booted, add at most one line to the report suggesting `/my-command:task-bootstrap`.
<!-- /include-block -->

1. **Boot** with `my-command-tools app start` (ephemeral port, health-waited, pid recorded). Never background a dev server by hand. A diff of static pages alone skips the boot and uses `app start --static`, as above.
2. **Sweep, then spawn once.** When `my-command-tools doctor` reports `playwright.installed`, run `my-command-tools browser sweep` before any browser starts (it closes this repo's stale `playwright-cli` daemons and nothing else). Get the round's name from `my-command-tools browser session --round 1`. Dispatch `Agent` with `subagent_type: "mycommand-verifier"`, handing it the task criteria, the changed-file list, the run contract (or detected boot), the feature map paths picked above, the `pages` URLs `app start --static` printed, the `playwright-cli` command, that session name and its close command (the round closes it before replying, on every path), and Step 1's `shotsDir` (under `--here` there is none: ask `my-command-tools shots dir` first). Inside T3 Code, also give it browser tier `t3-preview`, with the `playwright-cli` command and session name for recording the clean pass and as the fallback, as `/my-command:verify` Step 4 does. When `my-command-tools shots read` reports a baseline, pass it as one line per shot, `<absolute path> | <label> | <sentence>`; `baseline: null` passes nothing.
   <!-- include: shared/baseline-comparison-only.md -->**Say the baseline is for comparison only.** The verifier describes what changed in its `saw:` sentences, and never copies a baseline image into this run's `shotsDir` or passes one to `shots record`: that image was published with its own run, and a copy is posted a second time. A before/after pair is captured in this run, the before on the base branch, or it is omitted.<!-- /include -->
   Later rounds are `SendMessage` to the same agent against the same server. Under `--no-implement`, the criteria are intent to demonstrate; with none, say so and let it infer from the diff and PR body.
3. **Read the verdict, not the logs:** `green`, `red`, `unverified`, or `skipped`, plus a driver tier, an `exercised` line, an evidence path, saved screenshots, one `saw:` line per shot (`<file> | <label> | <sentence>`), `gap:` lines, and `map:` lines. A shot that contradicts the criteria makes it `red`. Shots on a `playwright` or `http` tier with no `saw:` lines means it has not looked at its evidence: message it back.
   <!-- include: shared/clean-pass.md -->**A `green` on `playwright` or `t3-preview` comes with one short video of the whole feature.** After the round is green, the verifier plays one scripted pass from the starting route to the final result, at the pace of a person using the app, and saves it as `clean-pass.<ext>` in the `shotsDir`. It follows `my-command-tools section clean-pass` and records no other round, and `/my-command:pr` publishes only that file, from a run recorded as `green`. The reply names it on a `recording:` line, or carries a `gap:` line saying no video was recorded and why. When a green reply has neither, look for the file in the `shotsDir`, and when it is not there add `--gap "No video of the clean pass was recorded."` to `shots record`. A missing or failed recording never changes the verdict and never costs a round. `http` and `static` record nothing.<!-- /include -->
   <!-- include: shared/http-tier-evidence.md -->**The `http` tier photographs its exchanges, not the app.** It writes every HTTP exchange it ran (method, URL, status, key headers, body, and each assertion with pass or fail) into an evidence HTML page in the `shotsDir`, screenshots that page with the device's `playwright-cli`, and reads each image back as a `saw:` line plus `gap:` lines, exactly as `playwright` does. When the run contract declares an `api` object, it runs the repo's own `api.suite` instead of ad hoc `curl` and screenshots the `api.report` HTML and each `api.journal` URL. With no `playwright-cli` it records a `gap:` and saves no image, and it never installs one. `/my-command:pr` publishes an `http` run's screenshots only when they carry `saw:` lines, captioned as rendered from recorded HTTP exchanges and not loaded in a browser (ADR 0035).<!-- /include -->
4. **Repair here;** the verifier never edits code. Fix, run the tests that cover the fix, commit, then `SendMessage` it to re-check with that round's name from `my-command-tools browser session --round <n>`. One session per round, closed by that round.
5. **At most 12 rounds.** Only `red` earns another, apart from the one round that follows a corrected map file.
6. **`my-command-tools app stop` on every exit path**, including refusals and early stops; `worktree reap` misses servers whose argv lacks the worktree path, which is all of them under `--here`. A run stops only what `app start` recorded, never by name with `pkill`/`killall`. Never run `playwright-cli close-all`; it would take a browser a human is driving.

**`green` means the criteria are demonstrably true in the running app.** A verifier that cannot name the route, the interaction, and the observed result reports `unverified`; a `green` without `exercised`, or on a `playwright`/image-saving `http` round without read-back screenshots, is not green.

### The verdict is advisory

Green or red, Step 3 runs and the PR opens with the verdict and round count in its description. Nothing here blocks a merge (`agents/mycommand-verifier.md` states why).

Repo-wide smoke scenarios are off by default; persisted browser specs are out of scope, and the verifier's specs and logs are scratch under `$CLAUDE_JOB_DIR/tmp`. Screenshots land in `shotsDir` under `~/.my-command/shots/<repo>/<branch>/`, outside the workspace. When the loop ends, whatever the verdict, run `my-command-tools shots record --tier <tier> --verdict <verdict> --rounds <n> --saw-file <every round's reply, saved in round order>`, plus `--dir <path>` when the screenshots landed outside `shotsDir`. `/my-command:pr` publishes screenshots only from that record: for a browser tier, or `http` with at least one line. `<view>-before.png` and `<view>-after.png` become one before/after row.

<!-- include: shared/label-every-shot.md -->**Every screenshot has a label and a sentence before anything is published.** Save the verifier's reply, with its `saw:` and `gap:` lines unchanged, to a file with `Write`, and pass that file as `shots record --saw-file <path>` instead of retyping each line as a `--shot`. Lines go missing when a long round is retyped. While any image in the run has no line, `shots record` refuses and writes nothing. It lists each such image under `undescribed`, by its absolute path in the shots folder. For each one, open the image at that path with `Read` (in the shots folder, never on the PR) and write `--shot "<file> | <label> | <sentence>"` from what it shows: a label of a few words that names the view, and one sentence on what it proves, or a sentence that says it proves nothing. Then record again. To add a missing line to a run that is already recorded, use `shots describe --shot "<absolute path> | <label> | <sentence>"`.<!-- /include -->

## Step 3 — Sweep, clean, then PR

First confirm there is something to ship: `my-command-tools state`, with `--base <ref>` when this run did not branch off the default (the `--base` used, or under `--here` the commit the branch started at).

- **`hasWork: false`** (no `commits` since the base and no `changes.tracked`; untracked strays do not count): run neither `/my-command:clean` nor `/my-command:pr` and do not push. Go to the claim check, then the teardown, then say the criteria were already satisfied, what established that, and that no PR was opened. Under `--here`, leave any older unpushed commits alone and mention them.
- **`hasWork: true`:** carry on.

### The one full sweep

Run `my-command-tools verify`, the repo's own gates, over the committed work, and report which gates ran and the commit they passed on. `pass: false` means the task is not done: fix it, run the tests that cover the fix, commit, and sweep again with a new `--background` run, since the old wait returns the old report. A fix to something the app serves also goes back through Step 2.6.

Skip the sweep when a passing one already covers this commit, or when `my-command-tools prs view` shows the branch already has an open PR whose checks run the repo's tests. That is the `/my-command:fb` case after a review or a red check: the targeted tests are enough and CI does the full run.

<!-- include-block: shared/verify-wait.md -->
**A verification run is waited on with one call, never polled.** `my-command-tools verify` runs the repo's own gates; a full sweep outlives the Bash tool's two-minute window, so start it detached and then **block on it**:

```bash
my-command-tools verify --background
```

That returns `wait.blocking` — a `my-command-tools verify --wait <verdict>` command — and `wait.blockingCall`, the same thing as a ready-to-send foreground `Bash` call carrying `timeout: 600000`. Send it. It blocks until the gates finish, prints that run's whole report, and exits on its verdict, so the wait is one call with the answer in its result. There is no watch to arm, no log to tail, and nothing to read afterwards.

**Do not read the report while the run is going** — it is written at exit, so every early read returns nothing. A `PreToolUse` gate refuses a poll of a watched report and explains why when it does.

`wait.input` serves a run that must stay free while the gates go — a backgrounded call that notifies once and ends by itself. Take it only when you have other work to do in the meantime; otherwise `wait.blockingCall` is strictly fewer turns. Either way, **one wait per run**: a second watch over the same file is a duplicate that collides with the first.
<!-- /include-block -->

### Clean, then PR (inline by default; one fresh subagent with `--sub`)

Run `/my-command:clean` then `/my-command:pr` on this branch. `--sub` changes only where:

- **Default:** both inline via the `Skill` tool, one after the other.
- **`--sub`:** one `Agent` with `subagent_type: "mycommand-finisher"` runs both, never one each (shared context lets `/my-command:pr` see what `/my-command:clean` touched). The definition carries the role, so the prompt holds only the branch, worktree path, the base when it is not the default, any `--draft`, and the `--saw-file` path Step 2.6 recorded from, so a `shotsUnlabelled` pass in `/my-command:pr` starts from the verifier's own lines.

A Step 0 command scheduled here runs in the same place as the pair.

1. **Clean, then PR.** Run `/my-command:clean` and commit any edits it makes, then `/my-command:pr`, passing `--draft` if given, `--spec <dir>` for a spec run, `--base <branch>` whenever this run branched off something other than the default (the `--base` it was given, or the spec branch under `stacked`), and any title or context I supplied. Under `--sub`, tell the subagent not to tear down the worktree.

**When the criteria ask for something between the two,** such as a check that has to pass on the cleaned code, run the pair inline even under `--sub`. Do it once `/my-command:clean`'s edits are committed, and run `/my-command:pr` only when it passes. A fix it needs is Step 2 work: commit it, sweep again, and repeat it. Do it again before any later `/my-command:pr` in this run.

### Check the report's claims

**Skip this with `--defer-checks`,** and say in the report that its claims are not checked yet. Otherwise it runs once `/my-command:pr` has returned, and on the no-change path, before the teardown: the branch can still be fixed.

Draft the closing report and save it with `Write` as `~/.my-command/claims/<repo>-<PR number, or the branch with - for />.md`. There is no deploy to check, because nothing has merged.

<!-- include-block: shared/claim-check.md -->
**A report's claims are checked once, by an agent that took no part.** It did not write, prepare or review the change, and it reads a record of what the run's calls returned.

1. `my-command-tools claims record` makes a private folder and prints its `dir` and a `brief`. Give it `--report <draft file>` for this run, which it removes from the claims folder once recorded, or `--unit <agent id>` for a run this session dispatched.
2. Dispatch one fresh `Agent` with `subagent_type: "mycommand-grader"` and that `brief` word for word. Add no opinion, summary or hint.
3. For each item under `unsupported`, run the check that settles it, take the claim out, or reword it to what the record shows. A guess is marked as a guess. This is the only round: afterwards the report gains nothing but the results of those checks.
4. **`codeWrong: true` says the change itself is wrong.** Open the quoted evidence first. When it holds, the report says so near the top, in plain words.
5. `my-command-tools claims end --dir <dir>` deletes the folder.

The report says how many claims were checked and how many were corrected. **When the check cannot run** (no `Agent` tool, no `mycommand-grader` installed, a verb that refuses, no JSON in the reply), it says the claims were not checked, and why. The check never blocks or undoes a merge.
<!-- /include-block -->

**Here wrong code is fixed, once,** because the PR is still open. Fix it on this branch, run the tests that cover it, send a change the app serves back through Step 2.6, commit, and run `/my-command:pr` again. Then report what was wrong and what fixed it. If it is still wrong, say so and leave the PR open.

### Teardown

`worktree begin` made the worktree, so `my-command-tools worktree end --branch <branch>` removes it, run from outside its `path`; if you entered it, first `ExitWorktree({action: "keep"})`. Remove it even for a draft PR. Skip teardown for a T3-adopted worktree, for `--here`, and for `--worktree <path>` (the caller's), and report the path as still standing. T3 does not remove its worktree when the thread is deleted: say it is still there and has to be removed by hand.
- **On the no-change path** the new branch was never pushed, so `worktree end` refuses it, and pushing an empty branch helps nobody. When `state` reports `hasWork: false` and `git status --porcelain` prints nothing, run `my-command-tools worktree end --branch <branch> --force`, then `my-command-tools cleanup --branch <branch> --keep-remote`, each in its own call. When this run branched off something other than the default, pass that branch as `--base` to `state` and to `cleanup`. Any commit or changed file, untracked ones included: leave the worktree and report its path.
- `worktree end` checks that `HEAD` matches `origin/<branch>`. If it refuses an unpushed `HEAD`, push and re-run. If it refuses uncommitted changes, commit and push the ones that belong to this work and re-run; otherwise leave the worktree and report its path and the files. After either push, run `my-command-tools evidence <branch>` before the re-run. Outside the case above never `--force`, and never `ExitWorktree({action: "remove", discard_changes: true})`.
- <!-- include: shared/worktree-ownership.md -->**Remove a worktree through the same mechanism that created it.** One created by `git worktree add` or `my-command-tools worktree begin` is not owned by the session worktree tool merely because the session later entered it via `EnterWorktree({path})` — `ExitWorktree` refuses to remove it. Step back out with `action: "keep"`, then run `my-command-tools worktree end --branch <branch>` from outside the worktree; it re-verifies the branch reached origin before removing, so push rather than forcing if it refuses. If it refuses uncommitted changes, commit and push the ones that belong to the work, or leave the worktree and report its path. After either push, run `my-command-tools evidence <branch>` so the PR's evidence stays on its head. If it refuses because another live session still holds the worktree, stop and report the path as left in place — never force past a live lock. **Whatever removes the worktree, stop the processes rooted in it first.** `worktree end` does this itself, and `ExitWorktree` does not: a dev server or watcher started inside a worktree outlives the directory, and where the repo symlinks shared state into each worktree, a survivor writing through the dangling path can empty the shared store (ADR 0027). Run `my-command-tools worktree reap --path <worktree path>` immediately before `ExitWorktree({action: "remove"})`, and pass `--no-reap` to `end` only when a survivor is deliberate.<!-- /include -->

## Step 4 — Close the run in a text-only turn

<!-- include-block: shared/closing-turn.md -->
Only a message with text and zero tool calls ends the turn and records an outcome.

- **Typed by the user, or dispatched with the `Agent` tool:** after the last tool call returns, close in a text-only turn.
- **Invoked by another command with the `Skill` tool:** this run hands back without spending a text-only turn, which would strand the parent's remaining steps. Put the report and marker as text in the same message as the parent's next tool call.

Either way:

- Anchor it before the first tool call: make "close the run in a text-only turn" (nested: "hand back to the invoking command in its next turn") the last todo item. Mark it done alongside the last real work, never in a call of its own.
- Every exit closes this way: shipped, nothing to do, a failed gate, blocked, refused, or waiting for my answer. An early stop says where, what is on the branch, and `/my-command:revive <thread id>` when known.
- The first line states the outcome on its own. The last line, alone and written once, is `RETURN /<command>`, the name this run was invoked under, with any namespace prefix.
- Answer my messages, and recap prompts or notices after a compaction, in text before more tool calls: say where the run stands, and restore a lost anchor. A compaction is not an ending.
- A `SendMessage` or `Agent` result is not this close. Write your own.
<!-- /include-block -->

Here the run is not over when the PR opens or the worktree goes. Lead with what shipped, the branch, and the PR number/URL, or what stopped the run. Under `--sub` the subagent's report is not this turn. Close even if the anchor was lost to a compaction. Under `--jev`, the `jev:` lines come after what shipped.

## Notes

- Never implement or commit on the default branch.
- If the criteria are too vague to act on, ask one focused question before making a worktree.
- Never wait by sleeping: use `Monitor` with an until-loop or a blocking tool (`gh pr checks --watch`; `watch_pull_request` inside T3 Code).
- <!-- include: shared/approval-own-call.md -->**A command that may need approval goes in its own Bash call** — `git fetch`, `git config`, and, as a narrow exception to the general rule to chain dependent mutations, branch-lifecycle operations such as checkout/switch, pull, remote-branch inspection, and local branch deletion. Folding one into an `&&` chain escalates approval to the whole compound command and costs a turn plus a retry. Put status output, pipes, and follow-up verification in separate read-only calls.<!-- /include -->
- <!-- include: shared/classifier-refusal.md -->A classifier refusal is not evidence that repository protections should be weakened. Inspect the refused command first; when the intended operation is safe and the refusal looks incidental to the command's shape — an over-broad chain, pipe, or extra flag — retry only the smallest exact command, never an allowlisted Bash pattern or a permission-settings change. **The remedy is always the command's form, and the two common refused shapes each have one:** a chained read-only probe (`head <file>; ls -l <dir>`) is refused as one command and succeeds when reissued as the single bare command you actually needed, so drop the chain rather than the intent — and where the probe was reading a file, `Read` answers it with no shell to judge; a heredoc composing a file is refused wholesale inside an isolated worktree, which is exactly where these runs work, so compose it with `Write` and change it with `Edit` instead of reaching for a quoting trick. **One refusal in this family is correct and stays correct:** a probe that names a `.env` file is refused because of the file, not the shape, and no smaller form of it is the fix — never rewrite it, never allowlist it, and never work around it. If you need a value from `.env`, ask me to run the command myself with `! <command>`.<!-- /include -->
- <!-- include: shared/gh-identity.md -->This device is logged in as more than one GitHub account, and `gh`'s GraphQL-backed writes (`gh pr create`, `gh pr edit`) authenticate as whichever one is active — so on a repo owned by another of them GitHub answers `must be a collaborator`. That is the wrong identity, not a permission to request, and the right account is not a guess: it is the remote's owner. `my-command-tools pr` resolves it internally and reports the `identity` that worked, so nothing extra is needed there. For any other `gh` write, ask the toolkit — `my-command-tools identity` names the `owner`, the `active` account, and the one plain `select` command, and `my-command-tools identity --select` runs it. **Never compose `GH_TOKEN="$(gh auth token --user <login>)" <command>`**: an assignment wrapping a command substitution is refused on shape, and it guesses at a login the remote already states.<!-- /include -->
- Completion means the PR exists and any dedicated worktree is removed. A failed or interrupted run says where it stopped and offers `/my-command:revive <thread id>` when known.
- Report the branch up front and the PR at the end, or why no PR was opened. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->
