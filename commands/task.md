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

<!-- include-block: shared/t3-host.md -->
### Running inside T3 Code

**This section applies only when this session can call `mcp__t3-code__*` tools**, which means the agent is hosted by the T3 Code app. With no such tool, skip it: every other step runs exactly as written. T3 runs the same harness and adds tools to it, so the rest of this command still holds. The rules below change only the steps where T3 has a better mechanism. Load a T3 tool with `ToolSearch` (`select:<name>`) before its first call.

- **Who you are decides which rules apply.** Call `t3_worktree_status` once, early. It answers for the *thread*, so it holds for the run the user typed into a T3 thread and for every command that run invokes inline with the `Skill` tool, since they share its session. Below, "the thread's run" means those. A run dispatched with the `Agent` tool, and anything it invokes, is a subagent inside that thread: it uses none of the thread-level tools below (`t3_worktree_handoff`, `watch_pull_request`, `create_threads`) and follows the command as written. Linking a PR is the exception, because it names the thread and is harmless from anywhere.
- **Link every PR this run opens or updates.** Right after `my-command-tools pr` reports a `url`, call `link_pull_request` with that `url`. The verb publishes over REST, so T3 does not see the PR until it is linked, and the thread's PR panel stays empty without it. A run that touches several PRs calls `link_pull_requests` once with all of them.
- **Wait on a PR with `watch_pull_request`, then end the turn.** The thread's run, where it would otherwise block on `gh pr checks --watch`, or on `Monitor`, calls `watch_pull_request` (`until: "checks"` to hand the PR back, `until: "merged"` when this run merges it), and ends its turn with a line saying what it is waiting for. T3 wakes the thread on failed checks, passed required checks, new reviews, and conflicts. Treat that wake as the wait returning and continue from the same step. Do not call `watch_pull_request` again on a wake, and call `unwatch_pull_request` before the run's closing turn. A subagent cannot be woken, so it keeps `gh pr checks --watch`.
- **Dispatch stays on the `Agent` tool.** A wave of `Agent` calls issued together in one turn is a foreground wait, which T3 accepts for same-provider children. `subagent_type` is also what carries each definition's tool boundary and model tier. Use `delegate_task` only when the user asks for a unit on a different provider, or asks for a unit to run in the background. Then pass `isolation: "worktree"` and restate the definition's role in the task, since a delegated child loads no definition.
- **Worktrees: T3's by default, MyCommand's with `--mc-worktree`.** T3's diff panel, PR panel and terminal follow the thread's own worktree. A checkout made by `my-command-tools worktree begin` is invisible to them, and T3 cannot move an existing thread into one: `t3_worktree_handoff` refuses a branch that is already checked out. So the thread's run takes T3's worktree when it needs a fresh one:
  - **The thread is already in one** (`attached: true`), and this run would cut a new branch or works on the branch that worktree holds: that worktree is this run's working root. Do not cut another. Run `my-command-tools worktree begin --branch <its branch> --existing --adopt --bootstrap`, which creates nothing and reports the same `path`, `shotsDir` and bootstrap result a fresh worktree would. T3 owns this checkout, so teardown leaves it in place and the report says so.
  - **The thread is not in one** (`attached: false`) and the command would cut a *new* branch into a worktree: as the last call of this turn, call `t3_worktree_handoff` with the branch name the command would have used, `startFromOrigin: true` (or `baseRef: <base>` with `startFromOrigin: false` for a stacked base), and a `continuationPrompt` holding the invocation the user typed, the outermost command with its flags and criteria, so a nested `/my-command:task` resumes inside the `/my-command:god` or `/my-command:dev` that called it. The thread resumes inside the new worktree and takes the bullet above. Do no work before the handoff that the next turn would need, because the live session ends there.
  - **An existing branch** (`/my-command:fb --target`, `/my-command:review`, `/my-command:revive`, `--existing`) cannot take a handoff, which only ever cuts a new branch. Check it out with MyCommand's flow below.
  - **`--mc-worktree`**, or any subagent run, keeps MyCommand's flow unchanged: `worktree begin`, work by absolute path, `worktree end`. Say in the report that T3's diff panel does not show that checkout. To give it a thread of its own, `t3_thread_launch` with `workspaceStrategy: {type: "existing_worktree", worktreePath: <path>}` binds a new thread to it.
- **Keep the closing-turn rules.** A turn that ends on `t3_worktree_handoff` or `watch_pull_request` is a pause, not this run's close. Its text says where the run stands and what wakes it, and it writes no `RETURN` marker. The run closes once, in the turn that finishes the work.
<!-- /include-block -->

## Flags

- `--here` / `-h` — no worktree; work on the current branch as it is.
- `--worktree <path>` — the invoking command already made the workspace. Work by absolute path under `<path>`; create, enter, and tear down nothing. Set by a dispatcher, not typed. Wins over `--base`; `--here` wins over it.
- `--base <branch>` — branch off `<branch>` instead of the default branch. Ignored with `--here`.
- `--mc-worktree` — inside T3 Code, use `my-command-tools worktree begin` instead of a T3 worktree. Ignored outside T3 Code.
- `--spec <dir>` — build from a spec folder the team's spec tooling wrote (e.g. `specs/001-language-preference`); see below.
- `--draft` / `-d` — open the PR as a draft (passed to `/my-command:pr`). Step 3 still removes the worktree.
- `--sub` / `-s` — run Step 3's `/my-command:clean` + `/my-command:pr` in one fresh subagent instead of inline. Without it this command spawns no subagents of its own.
- `--no-verify` — skip Step 2.6. The step also skips itself where there is no app or the diff serves nothing.
- `--no-implement` — skip Step 2; every other step runs over the work the branch already carries. The criteria become what Step 2.6's verifier should prove, and are optional (without them it infers intent from the diff and PR body). Step 3's `hasWork` check still guards an empty branch, and Step 2.6 may still commit repairs. Usually reached through `/my-command:fb --no-implement`, since verifying an existing branch needs `/my-command:fb --target`'s checkout. With `--no-verify` too the run is just `/my-command:clean` + `/my-command:pr`; say so in the report. Teardown ownership is unchanged: `/my-command:fb` owns it for `--target`, nobody for `--here`.
- `--add` / `-a` — weave user-available commands into this run, each with a guiding prompt; see Step 0.
- `--jev` — record the judgement layer's answers at fixed points into the closing report. Record-only, default off, and off without `TYPESAFE_API_KEY`. `--dry-run` with it prints each body and destination and sends nothing. See below.
- Anything not a recognized flag is part of the task criteria.

### Parsing `--add`

A comma-separated list. Each entry is a command token (leading `/` optional) followed by a prompt saying how it relates to this run; the agent decides whether and when to invoke it. A comma starts a new entry only when a command follows it.

### `--spec`: building from a spec folder

<!-- include-block: shared/workflow-contract.md -->
### The workflow contract

**A repository can ask for a different shape of run, and `my-command-tools workflow` is where it says so.** It prints `contract`, read from `localPath` — a file inside the git common dir, shared by every worktree of the clone and never committed — and otherwise from the repository's own `scripts/bootstrap-worktree.sh --print-workflow-contract`. **A null `contract` means none of this applies** and the run keeps its default shape. A developer who follows a team's workflow alone writes the local file, so nothing about it lands in the team's repository. The fields:

- `spec.dir` — where feature spec folders live, `specs` when unset. A folder is `<spec.dir>/NNN-slug/` holding `spec.md`, usually with `plan.md` and `tasks.md`, written by the team's own spec tooling. These commands read those files; they never generate a spec of their own.
- `branches.model` — `stacked` puts the spec folder on its own branch and cuts the implementation branch from it, with the implementation PR targeting that spec branch. The spec branch is the one `spec.md` names on its `**Feature Branch**:` line, else the folder's name. Merging the spec PR and deleting its branch retargets the implementation PR to the default branch, so implementation can never land first. `single`, or unset, keeps the default.
- `review.format` — `buckets` adds the spec pass to `/my-command:review`.

`my-command-tools workflow --spec <dir>` also reports one folder: `clarifications` counts the open `[NEEDS CLARIFICATION]` markers, `tasks` counts `tasks.md` checkboxes, and `branch` with `branchOnOrigin` names the spec branch and whether origin has it.
<!-- /include-block -->

With `--spec <dir>`, run `my-command-tools workflow --spec <dir>` in Step 1, after the todo list and before `worktree begin`:

1. **`spec.exists: false` stops the run.** Name the missing path; never write a spec to fill it.
2. **`spec.clarifications` above zero stops the run.** Name the count and send me to the team's clarify step. Never answer an open clarification yourself.
3. **Under `branches.model: stacked`, the spec branch is the base:** `spec.branch` as `--base` unless `--base` was typed. `branchOnOrigin: false` stops the run. Name this branch `feat/<folder name>`.
4. **The spec is the criteria.** Step 2 builds and Step 2.6 verifies its acceptance scenarios and functional requirements. Typed criteria narrow that scope, never widen it.
5. **`tasks.md` is the plan.** Work open tasks in dependency order; tick each `- [ ]` to `- [x]` in the commit that finishes it.
6. **Spec edits stay on this branch.** Never push to the spec branch.
7. **Step 3 passes `--spec <dir>` to `/my-command:pr`**, plus `--base <spec branch>` under `stacked`.

### The `--jev` record-only pass

This run sees the outcome (which gate failed, what review found, the verdict), so recording the answers beside it builds the outcome-labelled corpus the proxy store lacks (ADR 0014). **Nothing acts on an answer** (ADR 0008; promotion is per question set, and none is promoted here). Two sites are wired, `step-2.5/complexity` and `step-2.6/surface`, both `acts: false`. The runtime is the toolkit's `judge-run` library.

1. **Both gates or nothing:** `TYPESAFE_API_KEY` set and `--jev` passed. With no key, say nothing at all, not even a report line (`gate()`'s `silent` contract).
2. **`--dry-run` is ungated and comes first:** print each wired site's exact body (from the same `buildRequest` the live path posts) and host, then send nothing.
3. **Open the recorder first:** `my-command-tools jev-record start` prints a `url`; pass it as every call's `endpoint`. No recorder means ask nothing and report `not-recorded`. End with `my-command-tools jev-record stop --session <name>`.
4. **Cap spend per run** with `MY_COMMAND_TASK_JUDGE_TOKEN_CAP` (conservative when unset), not the process-wide `MY_COMMAND_JUDGE_TOKEN_CAP`.
5. **State is path- and diff-shaped only:** `changedFiles` (array of paths) plus a bounded shape-only digest per file; Step 2.6's site adds whether each path matched a `routes` glob. Without `changedFiles` the per-file site asks nothing and reports `no-questions`. No goal, prose, or transcript.
6. **Write the answers into Step 4's report** under a `jev:` line that ends by saying nothing acted. Any failure (refused key, rejected body, timeout, answer below the floor) is reported and changes nothing else.

## Step 0 — Incorporate added commands

Only with `--add`, before Step 1.

1. Resolve each named command against what is actually installed (user, project, plugin); never infer it from the name. Skip any that is not found; that does not block the task.
2. Load each found command's instructions without invoking it, and combine them with its entry's prompt to decide whether, when, and how it belongs in this run.
3. Interleave the added commands with the built-in steps (never replacing one), keeping list order where several land at the same point. Report the updated pipeline, then follow it from Step 1.

At each added command's point: if the prompt's condition does not hold, skip it and say why; if the prompt is too vague to use safely, ask one focused question first; if the command fails, stop and surface the failure.

## Step 1 — Set up the workspace

Before any tool call, put this run's steps in the todo list, ending with Step 4's anchor as its own item, never folded into "open the PR" or "tear down the worktree".

Decide where the work happens before touching code, from live `my-command-tools state` (`branch`, `defaultBranch`, `onDefaultBranch`, `worktree`, `base`), never the session's startup snapshot. If the repo being changed is not the one this session started in, prefer a new session there.

- **Default:** a fresh worktree off the latest default branch.
  - Branch name `<type>/<kebab-summary>`, type `feat`, `fix`, `chore`, or `docs` (e.g. `fix/artifact-panel-scroll`).
  - `my-command-tools worktree begin --branch <name> --bootstrap` fetches first and reports the `path` and `base`.
  - <!-- include: shared/enter-worktree.md -->**The `path` `worktree begin` printed is this run's working root: resolve every read, edit, commit and `--cwd` under it as an absolute path, whether or not the session itself ever moves.** That is the documented mode rather than a recovery from something refused. **`EnterWorktree` only moves the session, and only a run you invoked directly, in the repo this session started in, has any reason to call it.** A run dispatched with the `Agent` tool starts with its cwd already *at* a repository root, where the tool refuses — "the current working directory … is the repository root" — so a dispatched run does not call it at all and works by absolute path from its first call (ADR 0023). Where it is called, the form is `EnterWorktree({path: "<absolute path>"})` with the path copied byte for byte from the `path` field — never `name`, which asks for a *new* worktree and is refused for a session that already made one another way, and never a relative or reassembled path, which is not in `git worktree list`. **Decide teardown with entry, because it is not `ExitWorktree({action: "remove"})`:** a worktree `my-command-tools worktree begin` created is not the session tool's to remove, so step out with `ExitWorktree({action: "keep"})` and then run `my-command-tools worktree end --branch <branch>` from outside the path.<!-- /include -->
  - This is an explicit worktree request: create it even under `worktree.bgIsolation: "none"`. Working in place needs `--here`.
- **`--base <branch>`:** add it to the same `worktree begin` call.
- **`--spec <dir>`:** the spec section settled the base and branch name; `stacked` passes the spec branch as `--base`.
- **`--worktree <path>`:** no `worktree begin`, no `EnterWorktree`, no Step 1.5, no Step 3 teardown; the caller owns the path. Read `my-command-tools state --cwd <path>` for the branch, work by absolute path under `<path>`, and pass `--cwd <path>` to every verb that takes it.
- **Inside T3 Code, without `--here`, `--worktree`, or `--mc-worktree`:** the thread's worktree replaces `worktree begin` (see "Running inside T3 Code"). Attached: `my-command-tools worktree begin --branch <its branch> --existing --adopt --bootstrap`, which also covers Step 1.5. Unattached: hand off to a T3 worktree named for the branch above and resume there.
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

This is a step of the workflow, not a habit to recall. Run it whenever a phase of this command has to look at more than one file.

1. **Enumerate every path, pattern, and probe, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **Re-establish the read-before-write precondition after a compaction.** `Edit` and `Write` reject a file this *session* has not read. Inherited context, a continuation summary, and shell output do not satisfy that precondition, even though the summary reads as though they do. So after any compaction boundary, session continuation, or hand-off into this command, treat the precondition as unmet: enumerate the files the next edit pass will write, `Read` them in one batch (a targeted `offset`/`limit` slice counts), and edit only once that batch returns. Re-running the rejected `Edit` cannot clear the error — the batched `Read` is the fix, and doing it for the whole pass at once is what stops the same rejection repeating file after file.
<!-- /include-block -->

Send batched calls as separate tool calls in one turn, never joined with `&&`, `;`, or `echo` separators. End an individual read-only probe that may miss with `|| true`; never suppress a state-changing command's failure. The shell is zsh: quote any `*` or `?` meant for the program.

- Restate the criteria in one line, then implement.
- **Keep path context live.** Resolve paths from the latest `state` or `worktree begin` result. A path that existed and is now missing means cwd drift: re-resolve once rather than retrying the same relative command.
- **Bound long-running processes.** Start servers and watchers in Bash's background mode with a log file, wait with `Monitor` or another bounded wait, then read the log for the port or failure. Never busy-spin with `until …; do :; done` (ADR 0025).
- For "create/initialize X", inspect the target first; X may exist and need extending.
- The work lives under the worktree path. Scratch (backups, notes, throwaway scripts) may go under `$CLAUDE_JOB_DIR/tmp`.
- **If the criteria are already satisfied, change nothing.** Report what you inspected and fall through to Step 3's no-change check.
- **Verify before claiming done** with `my-command-tools verify` (the repo's own gates, fastest-failing first; `--only <script,...>` to narrow). Report which gates ran; `pass: false` means not done. Wait on it as the section below says.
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

<!-- include-block: shared/verify-wait.md -->
**A verification run is waited on with one call, never polled.** `my-command-tools verify` runs the repo's own gates; a full sweep outlives the Bash tool's two-minute window, so start it detached and then **block on it**:

```bash
my-command-tools verify --background
```

That returns `wait.blocking` — a `my-command-tools verify --wait <verdict>` command — and `wait.blockingCall`, the same thing as a ready-to-send foreground `Bash` call carrying `timeout: 600000`. Send it. It blocks until the gates finish, prints that run's whole report, and exits on its verdict, so the wait is one call with the answer in its result. There is no watch to arm, no log to tail, and nothing to read afterwards.

**Do not read the report while the run is going** — it is written at exit, so every early read returns nothing. A `PreToolUse` gate refuses a poll of a watched report and explains why when it does.

`wait.input` serves a run that must stay free while the gates go — a backgrounded call that notifies once and ends by itself. Take it only when you have other work to do in the meantime; otherwise `wait.blockingCall` is strictly fewer turns. Either way, **one wait per run**: a second watch over the same file is a duplicate that collides with the first.
<!-- /include-block -->

## Step 2.5 — Anti-slop lint, while the code is still yours to change

`/my-command:clean` only touches comments, so naming, dead-branch, and wrapper findings are fixed here, and this step may change code (ADR 0031).

1. Read the root `package.json` for a `lint:anti-slop` script, batched with this phase's other reads.
2. **Absent:** skip, and record the skip in the report and PR description. Never add the script, a plugin, or lint config.
3. **Present:** run `pnpm lint:anti-slop` from the repo root and read every error and warning.
4. Fix findings on this run's changes, code and naming included. Leave findings on untouched lines and name them in the report.
5. Re-run the gates as a fresh run: a new `my-command-tools verify --background`, blocked on with the `wait.blockingCall` that new run returns. Step 2's wait would return Step 2's stale report instantly. `pass: false` means this step is not done. Commit the fixes like Step 2 work.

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
2. **The diff touches nothing the app serves.** No changed file matches a `routes` glob, and
   nothing else in the diff reaches a served surface → **skip**, and record that. Under
   `--jev` the judgement layer is asked the same question here and its answer is
   **recorded beside what the glob decided, in the report and nowhere else**. The glob still
   decides.

`--no-verify` skips the step outright.

### Otherwise

1. **Boot** with `my-command-tools app start` (ephemeral port, health-waited, pid recorded). Never background a dev server by hand.
2. **Sweep, then spawn once.** When `my-command-tools doctor` reports `playwright.installed`, run `my-command-tools browser sweep` before any browser starts (it closes this repo's stale `playwright-cli` daemons and nothing else). Get the round's name from `my-command-tools browser session --round 1`. Dispatch `Agent` with `subagent_type: "mycommand-verifier"`, handing it the task criteria, the changed-file list, the run contract (or detected boot), the `playwright-cli` command, that session name and its close command (the round closes it before replying, on every path), and Step 1's `shotsDir`. Inside T3 Code, also give it browser tier `t3-preview` with `playwright-cli` as fallback, as `/my-command:verify` Step 4 does. When `my-command-tools shots read` reports a baseline, pass it as one line per shot, `<absolute path> | <label> | <sentence>`; `baseline: null` passes nothing.
   <!-- include: shared/baseline-comparison-only.md -->**Say the baseline is for comparison only.** The verifier describes what changed in its `saw:` sentences, and never copies a baseline image into this run's `shotsDir` or passes one to `shots record`: that image was published with its own run, and a copy is posted a second time. A before/after pair is captured in this run, the before on the base branch, or it is omitted.<!-- /include -->
   Later rounds are `SendMessage` to the same agent against the same server. Under `--no-implement`, the criteria are intent to demonstrate; with none, say so and let it infer from the diff and PR body.
3. **Read the verdict, not the logs:** `green`, `red`, `unverified`, or `skipped`, plus a driver tier, an `exercised` line, an evidence path, saved screenshots, one `saw:` line per shot (`<file> | <label> | <sentence>`), and `gap:` lines. A shot that contradicts the criteria makes it `red`. Shots on a `playwright` or `http` tier with no `saw:` lines means it has not looked at its evidence: message it back.
   <!-- include: shared/http-tier-evidence.md -->**The `http` tier photographs its exchanges, not the app.** It writes every HTTP exchange it ran (method, URL, status, key headers, body, and each assertion with pass or fail) into an evidence HTML page in the `shotsDir`, screenshots that page with the device's `playwright-cli`, and reads each image back as a `saw:` line plus `gap:` lines, exactly as `playwright` does. When the run contract declares an `api` object, it runs the repo's own `api.suite` instead of ad hoc `curl` and screenshots the `api.report` HTML and each `api.journal` URL. With no `playwright-cli` it records a `gap:` and saves no image, and it never installs one. `/my-command:pr` publishes an `http` run's screenshots only when they carry `saw:` lines, captioned as rendered from recorded HTTP exchanges and not loaded in a browser (ADR 0035).<!-- /include -->
4. **Repair here;** the verifier never edits code. Fix, commit, then `SendMessage` it to re-check with that round's name from `my-command-tools browser session --round <n>`. One session per round, closed by that round.
5. **At most 12 rounds.** Only `red` earns another.
6. **`my-command-tools app stop` on every exit path**, including refusals and early stops; `worktree reap` misses servers whose argv lacks the worktree path, which is all of them under `--here`. Never run `playwright-cli close-all`; it would take a browser a human is driving.

**`green` means the criteria are demonstrably true in the running app.** A verifier that cannot name the route, the interaction, and the observed result reports `unverified`; a `green` without `exercised`, or on a `playwright`/image-saving `http` round without read-back screenshots, is not green.

### The verdict is advisory

Green or red, Step 3 runs and the PR opens with the verdict and round count in its description. Nothing here blocks a merge (`agents/mycommand-verifier.md` states why).

Repo-wide smoke scenarios are off by default; persisted browser specs are out of scope, and the verifier's specs and logs are scratch under `$CLAUDE_JOB_DIR/tmp`. Screenshots land in `shotsDir` under `~/.my-command/shots/<repo>/<branch>/`, outside the workspace. When the loop ends, whatever the verdict, run `my-command-tools shots record --tier <tier> --verdict <verdict> --rounds <n>` with one `--shot "<file> | <label> | <sentence>"` per screenshot (its latest `saw:`) and one `--gap "<text>"` per gap. `/my-command:pr` publishes screenshots only from that record: for a browser tier, or `http` with at least one `--shot`. A shot without `--shot` publishes unlabelled; `<view>-before.png` and `<view>-after.png` become one before/after row.

## Step 3 — Clean, then PR (inline by default; one fresh subagent with `--sub`)

First confirm there is something to ship: `my-command-tools state`, with `--base <ref>` when this run did not branch off the default (the `--base` used, or under `--here` the commit the branch started at).

- **`hasWork: false`** (no `commits` since the base and no `changes.tracked`; untracked strays do not count): run neither `/my-command:clean` nor `/my-command:pr` and do not push. Go to teardown (2), then say the criteria were already satisfied, what established that, and that no PR was opened. Under `--here`, leave any older unpushed commits alone and mention them.
- **`hasWork: true`:** carry on.

Run `/my-command:clean` then `/my-command:pr` on this branch. `--sub` changes only where:

- **Default:** both inline via the `Skill` tool, one after the other.
- **`--sub`:** one `Agent` with `subagent_type: "mycommand-finisher"` runs both, never one each (shared context lets `/my-command:pr` see what `/my-command:clean` touched). The definition carries the role, so the prompt holds only the branch, worktree path, and any `--draft`.

A Step 0 command scheduled here runs in the same place as the pair.

1. **Clean, then PR.** Run `/my-command:clean` and commit any edits it makes, then `/my-command:pr`, passing `--draft` if given, `--spec <dir>` for a spec run, `--base <spec branch>` under `stacked`, and any title or context I supplied. Under `--sub`, tell the subagent not to tear down the worktree.
2. **Teardown,** after `/my-command:pr` returns or straight away on the no-change path. `worktree begin` made the worktree, so `my-command-tools worktree end --branch <branch>` removes it, run from outside its `path`; if you entered it, first `ExitWorktree({action: "keep"})`. Remove it even for a draft PR. Skip teardown for a T3-adopted worktree (T3 removes it with the thread), for `--here`, and for `--worktree <path>` (the caller's), and report the path as still standing.
   - `worktree end` checks that `HEAD` matches `origin/<branch>`. If it refuses, push and re-run. Never `--force`, and never `ExitWorktree({action: "remove", discard_changes: true})`.
   - <!-- include: shared/worktree-ownership.md -->**Remove a worktree through the same mechanism that created it.** One created by `git worktree add` or `my-command-tools worktree begin` is not owned by the session worktree tool merely because the session later entered it via `EnterWorktree({path})` — `ExitWorktree` refuses to remove it. Step back out with `action: "keep"`, then run `my-command-tools worktree end --branch <branch>` from outside the worktree; it re-verifies the branch reached origin before removing, so push rather than forcing if it refuses. If it refuses because another live session still holds the worktree, stop and report the path as left in place — never force past a live lock. **Whatever removes the worktree, stop the processes rooted in it first.** `worktree end` does this itself, and `ExitWorktree` does not: a dev server or watcher started inside a worktree outlives the directory, and where the repo symlinks shared state into each worktree, a survivor writing through the dangling path can empty the shared store (ADR 0027). Run `my-command-tools worktree reap --path <worktree path>` immediately before `ExitWorktree({action: "remove"})`, and pass `--no-reap` to `end` only when a survivor is deliberate.<!-- /include -->

## Step 4 — Close the run in a text-only turn

<!-- include-block: shared/closing-turn.md -->
**How a run ends depends on how it was invoked.** A message with text and zero tool calls ends the assistant's turn, and only such a message records an outcome.

- **Outermost** (the user typed this command) **and subagent** (dispatched with the `Agent` tool): close in a text-only turn. Make the last tool call, let it return, then reply with text alone.
- **Nested inline** (another command invoked this one with the `Skill` tool): this run hands back without spending a text-only turn. Write the report and the marker as text in the same message as the parent's next tool call. A text-only turn here would strand the parent's remaining steps.

In every case:

- **Anchor the ending before the first tool call.** Add "close the run in a text-only turn" (nested: "hand back to the invoking command in its next turn") to the todo list as its own last item. Mark it done in the same turn as the last real work, never in a tool call of its own.
- Every exit goes through this step: shipped, nothing to do, a gate failing, blocked, refused, or waiting for my answer. A run that stopped early says where it stopped and what is on the branch, and names `/my-command:revive <thread id>` when the thread id is known.
- The first line states the outcome on its own. Detail follows.
- The last line, alone and written exactly once, is `RETURN /<command>`: the name this run was invoked under, with any namespace prefix.
- My messages, and recap prompts or system notices after a compaction, get a text-only reply before any more tool calls. A compaction boundary is a checkpoint, not an ending: say where the run stands, and restore the anchor if it was lost.
- After a `SendMessage` or `Agent` call returns, close in a message of your own. Their output is not this turn.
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
