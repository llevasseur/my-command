---
description: Take a task from criteria to PR — set up an isolated branch/worktree, implement, then /my-command:clean and /my-command:pr (inline, or in one subagent with --sub)
argument-hint: "[--here|-h] [--base <branch>] [--spec <dir>] [--draft|-d] [--sub|-s] [--no-verify] [--no-implement] [--jev] [--add|-a <command + prompt>[, <command + prompt>]] <task criteria>"
---

Take a task from a plain-language description all the way to an open PR — feature, bug fix, update, refactor, anything. The end goal is always a PR, and I always run `/my-command:clean` before `/my-command:pr`.

The task is the text in the `<command-args>` block above. Parse leading flags off the front; everything else is the **task criteria**.

**The git plumbing runs through `my-command-tools`.** Every verb prints JSON on stdout — read the fields rather than re-deriving them with your own `git` calls. If the bare call answers `command not found`, the shim is not linked onto PATH — reach the same CLI at `~/.claude/my-command/toolkit/bin/my-command-tools` (or `~/.codex/my-command/toolkit/bin/my-command-tools`), run `doctor` through that path, and report the `onPath` fix it prints. Do not fall back to hand-rolled shell.

<!-- include-block: shared/step-marker.md -->
### Mark each step as you enter it

**Open every step with its marker, on the first line of the message that enters it:** the word `STEP` in capitals, the number written in the `## Step …` heading you are entering, a slash, and how many `## Step …` headings this command declares — `STEP <n>/<N>`. The marker states the step outright, so the record of this run anchors it exactly instead of inferring it from the words around it.

- **Take `<n>` from the heading, not from a count of the steps you have finished.** `## Step 1.5 — …` writes `1.5` and keeps the fraction. A command whose headings start at `## Step 0 — …` writes `0` for its first step. `<N>` is the number of `## Step …` headings in this command, counting a `Step 0` and a `Step 1.5` like any other.
- **A command with no `## Step …` headings has no marker to write.** A single `## Steps` list declares nothing to anchor against, so open those runs in prose alone.
- **Write the marker on entry, once.** Continuing inside a step you already opened writes nothing. Re-entering a step after a correction writes it again, because that is an entry.
- **Keep naming the step in prose as well.** The prose is the only reading for any message the marker is missing from (ADR 0024). Dropping it to save a line costs the fallback and buys nothing.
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

- `--here` / `-h` — do NOT create a worktree. Work on the **current branch** as it is now.
- `--worktree <path>` — the workspace already exists; whoever invoked this run made it. Work through absolute paths under `<path>` and create nothing, enter nothing, and tear nothing down. This is set by a dispatching command rather than typed by hand. It wins over `--base`, since the branch is already cut, and `--here` wins over it, since `--here` names the current checkout outright.
- `--base <branch>` — branch off `<branch>` instead of the default branch. Ignored when `--here` is set.
- `--mc-worktree` — inside T3 Code, make the worktree with `my-command-tools worktree begin` as everywhere else, instead of moving the thread into a T3 worktree. Ignored outside T3 Code. See "Running inside T3 Code" above.
- `--spec <dir>` — build from a spec folder the team's spec tooling wrote, such as `specs/001-language-preference`. Its acceptance scenarios become the criteria and its `tasks.md` becomes the plan; see the section below.
- `--draft` / `-d` — open the resulting PR as a draft. Passed straight through to `/my-command:pr` in step 3. Default is **not** draft. It does **not** keep the worktree around — step 3's teardown still removes it.
- `--sub` / `-s` — run Step 3's `/my-command:clean` + `/my-command:pr` stage in **one fresh subagent** instead of inline. Default is **inline**: this command spawns no subagents of its own unless you ask for one.
- `--no-verify` — skip Step 2.6's closed-loop check against the running app. Default is **on**, and the step skips itself anyway where the repo has no app to boot or the diff serves nothing.
- `--no-implement` — the mirror of `--no-verify`: skip Step 2 and implement nothing. Steps 1, 1.5, 2.5, 2.6, 3 and 4 run unchanged over the work the branch already carries. **The task criteria change meaning under this flag:** they are no longer what to build but what the verifier should prove, and Step 2.6 hands them to the `mycommand-verifier` subagent as the intent to demonstrate. They are optional — with none supplied, the verifier infers intent from the diff and the PR body, as `/my-command:verify` does. Step 3's `hasWork` check is still the guard: a branch with commits gets `/my-command:clean` and `/my-command:pr`, which is what attaches the screenshots Step 2.6 recorded, and a branch with none stops without opening an empty PR — no second bail-out. Step 2.6 may still commit repairs, as it always could. The flag is normally reached through `/my-command:fb --no-implement` rather than typed here: `/my-command:task` can only cut a new branch (`--base`) or stay on the current one (`--here`), and verifying existing work means checking an *existing* branch out into a worktree, which is what `/my-command:fb --target <branch>` does and this command cannot. With `--no-verify` as well, the run does nothing but `/my-command:clean` and `/my-command:pr` — legal, but say so in the report. Teardown ownership does not change: `/my-command:fb` owns it for `--target`, nobody does for `--here`.
- `--add` / `-a` — register one or more commands available to the user for the agent to weave into this `/my-command:task` run, each paired with a prompt that guides its use. See Step 0 below.
- `--jev` — ask the judgement layer a question set at chosen points in this run and write the answers into the closing report beside what the run actually did. **Record-only: nothing it says changes anything.** Default off, and off again without a `TYPESAFE_API_KEY` in the environment. It implies recording, so the run opens a `jev-record` session and every call goes through it. `--dry-run` alongside it prints the exact body and destination and sends nothing. See the section below.
- Anything not a recognized flag is part of the task criteria.

### Parsing `--add`

`--add` takes a **comma-separated list** of entries. Each entry names a user-available command followed by a plain-language prompt describing how it relates to this run. There is no separate timing flag; the agent running `/my-command:task` interprets the prompt and decides whether and when to invoke the command.

- The leading command token identifies the command to invoke; a leading `/` is optional. The rest of the entry is the prompt associated with that command.
- Entries are separated by a comma that precedes the next command. A comma inside an associated prompt (not followed by a command) stays part of that prompt.

### `--spec`: building from a spec folder

<!-- include-block: shared/workflow-contract.md -->
### The workflow contract

**A repository can ask for a different shape of run, and `my-command-tools workflow` is where it says so.** It prints `contract`, read from `localPath` — a file inside the git common dir, shared by every worktree of the clone and never committed — and otherwise from the repository's own `scripts/bootstrap-worktree.sh --print-workflow-contract`. **A null `contract` means none of this applies** and the run keeps its default shape. A developer who follows a team's workflow alone writes the local file, so nothing about it lands in the team's repository. The fields:

- `spec.dir` — where feature spec folders live, `specs` when unset. A folder is `<spec.dir>/NNN-slug/` holding `spec.md`, usually with `plan.md` and `tasks.md`, written by the team's own spec tooling. These commands read those files; they never generate a spec of their own.
- `branches.model` — `stacked` puts the spec folder on its own branch and cuts the implementation branch from it, with the implementation PR targeting that spec branch. The spec branch is the one `spec.md` names on its `**Feature Branch**:` line, else the folder's name. Merging the spec PR and deleting its branch retargets the implementation PR to the default branch, so implementation can never land first. `single`, or unset, keeps the default.
- `review.format` — `buckets` adds the spec pass to `/my-command:review`.

`my-command-tools workflow --spec <dir>` also reports one folder: `clarifications` counts the open `[NEEDS CLARIFICATION]` markers, `tasks` counts `tasks.md` checkboxes, and `branch` with `branchOnOrigin` names the spec branch and whether origin has it.
<!-- /include-block -->

With `--spec <dir>`, run `my-command-tools workflow --spec <dir>` in Step 1, after the todo list and before `worktree begin`, and read it:

1. **`spec.exists: false` stops the run.** Say which path was missing; never write a spec to fill it.
2. **`spec.clarifications` above zero stops the run.** Name the count and tell me to settle them with the team's clarify step. Never answer an open clarification yourself: the decision belongs to whoever owns the spec, and an answer guessed here reads as one they made.
3. **Under `branches.model: stacked`, the spec branch is the base.** Use `spec.branch` as `--base` unless `--base` was typed, which wins. `branchOnOrigin: false` stops the run: the spec branch has to be pushed before anything can stack on it. Name this run's branch `feat/<folder name>`.
4. **The spec is the criteria.** Its acceptance scenarios and functional requirements are what Step 2 builds and what Step 2.6 verifies. Criteria typed after the flags narrow that scope, never widen it.
5. **`tasks.md` is the plan.** Work its open tasks in dependency order, and tick each `- [ ]` to `- [x]` in the same commit as the work that finishes it.
6. **Spec edits found during implementation stay on this branch.** Never push to the spec branch from this run.
7. **Step 3 passes `--spec <dir>` to `/my-command:pr`,** and under `stacked` also `--base <spec branch>`, so the PR targets the spec branch rather than the default branch.

### The `--jev` record-only pass

**This run is where the outcome is known.** `/my-command:task` watches a branch from criteria to an open PR, so it sees which gate failed, what the review found, and whether the verdict came back green — minutes after the question could have been asked, and on the same branch. That is the thing the proxy transcript store does not have: ADR 0014 abandoned an eval subject at 3 labels against a floor of 200 because that store records calls and no outcomes. Asking here and writing the answer down beside what the run did is how the outcome-labelled corpus gets made. Collecting it is the entire point; acting on it is not part of this.

**Nothing acts on an answer.** ADR 0008 still holds, and this flag does not touch it — promotion is per question set, never per flag, so a set let through later would be that set's change and not this one's. No set is promoted here. **Two sites are wired** — `step-2.5/complexity` and `step-2.6/surface` — and each carries `acts: false`, so a run under `--jev` opens a session, asks at both, writes what came back into the report, and changes nothing about what the run does.

The runtime is the toolkit's `judge-run` library; this section is what the run does with it.

1. **Both gates, or nothing happens.** A `TYPESAFE_API_KEY` in the environment means the layer *can* run; `--jev` on the invocation means it *does*. Neither alone sends anything. **With no key, say nothing at all** — not an error, not a warning, not a mention, and not a line in the report. A run on a device without a key is byte-identical to one without the flag, which is `gate()`'s existing `silent` contract rather than a promise made here.
2. **`--dry-run` is ungated and comes first.** With it, print the exact request body for every wired site and the host each would reach, then send nothing. It reads the gates not at all, because requiring the opt-in in order to read what the opt-in would send would invert what the dry run is for. The body is composed through the same `buildRequest` the live path posts, so there is no second path that could print one thing and send another.
3. **Open the recorder before asking anything.** `my-command-tools jev-record start` prints a `url`; every call this run makes goes to it, through the `endpoint` parameter the client already takes. An answer nobody wrote down is not a corpus, so this is not separately optional — a run with no recorder asks nothing and reports `not-recorded`. Close it at the end of the run with `my-command-tools jev-record stop --session <name>`.
4. **Cap this run's spend.** The budget is the run's own, not the process-wide `MY_COMMAND_JUDGE_TOKEN_CAP` default: `MY_COMMAND_TASK_JUDGE_TOKEN_CAP` sets it and it is conservative unset. A process can carry many runs; the number a person authorises is a run's.
5. **Compose the state the sites are asked about, and nothing more.** Both wired sites ask about files, so the state is an object carrying **`changedFiles`** — this run's changed paths, as an array of strings — and a bounded shape-only digest of what the diff changed in each of them; Step 2.6's site additionally carries whether each path matched a `routes` glob. **`changedFiles` is not optional for the per-file site**: without it the triage expands to no questions, asks nothing, and reports `no-questions`, which is indistinguishable from an empty diff. Keep the state path-shaped and diff-shaped — no goal, no prose, no transcript — which is what makes it printable with `--dry-run`.
6. **Write the answers into Step 4's report**, beside what the run actually did, under a `jev:` line that ends by saying nothing acted. On any failure — a refused key, a rejected body, a timeout, an answer below the floor — the run reports the failure and carries on unchanged. There is no failure here that alters an outcome.

## Step 0 — Incorporate added commands

Run this step only when `--add` / `-a` is present, before setting up the workspace or starting the task pipeline.

1. Use the command discovery available in the current session and on the user's device to resolve every command named in the `--add` list, including user, project, and plugin commands. Base the result on what is actually installed and available; do not infer availability from a command's name.
2. Skip any list entry whose command cannot be found. An unavailable added command does not block the task.
3. Load each available command's instructions into the current context without invoking it. Combine those instructions with the prompt associated with that list entry so the agent running `/my-command:task` can determine whether, when, and how the command belongs in this run.
4. Update the pipeline in context with the resulting command steps. Added commands interleave with the built-in steps and never replace them. Preserve list order when multiple added commands belong at the same point.
5. Report the updated pipeline, including where each available added command fits. Then continue with Step 1 and follow the updated pipeline through completion.

Honor any condition implied by an associated prompt at the relevant point. If it does not hold, skip that command and say why. If the prompt is too vague to determine safe usage, ask one focused question before invoking that command. If an available command is invoked and fails, stop and surface the failure rather than silently continuing.

## Step 1 — Set up the workspace

Put this run's steps in the harness's todo/task list first, before `state`, before the worktree, before anything. <!-- include: shared/closing-turn-anchor.md -->**Before the first tool call, anchor the way this run ends.** Put "close the run in a text-only turn" in the harness todo/task list as its own final item — worded on its own, never folded into the work it follows. The todo list is live session state that a compaction carries forward; this prompt is not, so once this run is summarized that item is the only surviving record that an outcome is still owed. **A run another command invoked inline with the `Skill` tool anchors its handback instead**, worded as "hand back to the invoking command in its next turn": a nested run that spends a text-only turn ends the whole assistant turn and strands every step its parent still owes, so the item it carries must not tell it to. A run the user invoked directly, and one dispatched as a subagent, both anchor the text-only close. **Resolve the item in the same tool-call turn as the run's last piece of real work** — the teardown, the final `verify`, the closing `gh` call — so the anchor is already marked completed when that turn returns and the only thing left for the run to do is speak. **Never leave marking it as a call of its own after the work ends.** A run whose last scheduled action is a bookkeeping tool call ends on that call: the mark lands, the message that was meant to follow it does not, and the run records no outcome — the exact failure this anchor exists to prevent, arriving through the anchor itself. Compose the closing message against a task list that is already clean, and if the anchor somehow survives the work, close it alongside whatever you are already calling rather than scheduling a turn for it — a still-open anchor is never a reason to end the run on a tool call.<!-- /include --> Here that item is Step 4, never folded into "open the PR" or "tear down the worktree".

Decide where the work happens **before** touching any code. Base every workspace decision on **live** git state — `my-command-tools state` — never the session's startup snapshot, which can be stale. It reports `branch`, `defaultBranch`, `onDefaultBranch`, `worktree`, and the `base` it resolved.

**`worktree begin` reports a `path`, and that path is this run's working root.** Resolve every read, edit, commit, and `--cwd` under it, as an absolute path. That is the normal way this command works — not a fallback after something was refused — and it is the only way that works for a run dispatched as a subagent or started in a different repo than the one being changed. Tear down with `my-command-tools worktree end`, which re-verifies the branch reached origin before removing it.

`EnterWorktree` moves the *session* into that path. It is optional, it is available to exactly one kind of run — one **you** invoked directly, in the repo this session started in — and it changes nothing about the paths above, which stay correct either way. If the repo being changed is not the repo this session started in, prefer starting a new session in the target repo.

- **Default (no flags):** create a fresh worktree branched off the latest default branch — the `defaultBranch` `my-command-tools state` reports.
  - Derive a branch name from the criteria: `<type>/<kebab-summary>`, where `<type>` is `feat` (new feature), `fix` (bug fix), `chore` (maintenance/refactor), or `docs` (docs only). Keep the summary short and specific (e.g. `fix/artifact-panel-scroll`).
  - `my-command-tools worktree begin --branch <name> --bootstrap`. It fetches first, so the branch lands on the freshest `origin/<default-branch>` rather than a stale local ref, and it reports the `path` it created and the `base` it used.
  - Work under that `path` from here on, by absolute path. <!-- include: shared/enter-worktree.md -->**The `path` `worktree begin` printed is this run's working root: resolve every read, edit, commit and `--cwd` under it as an absolute path, whether or not the session itself ever moves.** That is the documented mode rather than a recovery from something refused. **`EnterWorktree` only moves the session, and only a run you invoked directly, in the repo this session started in, has any reason to call it.** A run dispatched with the `Agent` tool starts with its cwd already *at* a repository root, where the tool refuses — "the current working directory … is the repository root" — so a dispatched run does not call it at all and works by absolute path from its first call (ADR 0023). Where it is called, the form is `EnterWorktree({path: "<absolute path>"})` with the path copied byte for byte from the `path` field — never `name`, which asks for a *new* worktree and is refused for a session that already made one another way, and never a relative or reassembled path, which is not in `git worktree list`. **Decide teardown with entry, because it is not `ExitWorktree({action: "remove"})`:** a worktree `my-command-tools worktree begin` created is not the session tool's to remove, so step out with `ExitWorktree({action: "keep"})` and then run `my-command-tools worktree end --branch <branch>` from outside the path.<!-- /include -->
  - **This counts as an explicit worktree request.** ALWAYS create the worktree, even in a background/in-place session under `worktree.bgIsolation: "none"`. Do not work in place on the default path — that requires the explicit `--here` / `-h` flag.
- **`--base <branch>` given:** add `--base <branch>` to the same `worktree begin` call, then work under its `path` as above.
- **`--spec <dir>` given:** the spec section above has already settled the base and the branch name. A `stacked` contract passes the spec branch to `worktree begin` as `--base`.
- **`--worktree <path>` given:** the workspace is already there and is not this run's to manage. Do not call `worktree begin`, do not call `EnterWorktree`, and skip Step 1.5 — the dispatcher bootstrapped it. Read `my-command-tools state --cwd <path>` to learn the branch you are on, resolve every read, edit, and commit as an absolute path under `<path>`, and pass `--cwd <path>` to every toolkit verb that takes it. Step 3's teardown is skipped for the same reason: the caller owns the path and removes it after collecting this run.
- **Inside T3 Code, without `--here`, `--worktree` or `--mc-worktree`:** the thread's worktree replaces `worktree begin`, as "Running inside T3 Code" above sets out. An attached thread adopts its worktree with `my-command-tools worktree begin --branch <its branch> --existing --adopt --bootstrap`, which covers Step 1.5 as well. An unattached one hands off to a T3 worktree named for the branch derived above and resumes there.
- **`--here` / `-h` given:** stay on the current branch — no worktree.
  - Check `state` first. If `onDefaultBranch` is true, don't implement on the default branch — create a feature branch in place (`git checkout -b <type>/<kebab-summary>`) and tell me you did.

## Step 1.5 — Bootstrap the worktree

**Skip this entirely for `--here`** (the current checkout is already bootstrapped) **and for `--worktree <path>`** (the dispatcher bootstrapped it when it made the path, and re-running an install underneath a workspace someone else owns is how two concurrent units end up fighting over one lockfile). A fresh worktree has no `node_modules`, no `.env` files, and no generated code — without them `tsc`/`biome`/tests silently under-check or fail outright, so do this **before** implementing.

`--bootstrap` in Step 1 already ran the repo's own `scripts/bootstrap-worktree.sh` if it has one. Read the result off that same JSON:

- `bootstrapScript` is a path and `bootstrapped.ok` is true → the repo bootstrapped itself. Nothing more to do.
- `bootstrapped.ok` is false → the repo's own bootstrap failed. Report `bootstrapped.output` and fix that; don't paper over it with the generic fallback.
- `bootstrapScript` is `null` → the repo has no bootstrap of its own. Check for a "Worktree Setup" section in `AGENTS.md`/`CLAUDE.md` and follow it; if there's nothing there either, do the generic equivalent below. This command must not hardcode any one repo's paths.

The generic fallback:

- **Symlink the gitignored `.env` files** from the main checkout so env stays a single source of truth (never copy or edit — I manage the values). The main checkout is the repo root the worktree branched from; link each `.env` that exists there at the same relative path.
- **Install dependencies:** run the repo's install (`pnpm install` / `npm ci` / etc.) at the worktree root.
- **Generate lazily — only what the task touches.** Generated code (Prisma clients, GraphQL `__generated__` types, route trees) is derived from schema files in *this* worktree, so regenerate it here — **never symlink or copy it in** (a symlink reflects the wrong branch or corrupts the main checkout when written through; a copy goes stale and hides schema drift). Find the repo's generate commands in its `package.json` scripts. Docs-only tasks can skip generation.

Treat typecheck errors like "cannot find generated module" or a missing `*.gen.ts` as environment setup, not code bugs — bootstrap, then re-typecheck.

## Step 2 — Implement the task

**`--no-implement` skips this step whole.** Write nothing, commit nothing, run no `verify` here — the branch already carries the work, and Step 2.5 onward verifies it as it stands. Restate the criteria in one line as what the verifier will be asked to prove, or say none were given, then go straight to Step 2.5.

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

This is a step of the workflow, not a habit to recall. Run it whenever a phase of this command has to look at more than one file.

1. **Enumerate every path, pattern, and probe, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **Re-establish the read-before-write precondition after a compaction.** `Edit` and `Write` reject a file this *session* has not read. Inherited context, a continuation summary, and shell output do not satisfy that precondition, even though the summary reads as though they do. So after any compaction boundary, session continuation, or hand-off into this command, treat the precondition as unmet: enumerate the files the next edit pass will write, `Read` them in one batch (a targeted `offset`/`limit` slice counts), and edit only once that batch returns. Re-running the rejected `Edit` cannot clear the error — the batched `Read` is the fix, and doing it for the whole pass at once is what stops the same rejection repeating file after file.
<!-- /include-block -->

Issue the batched calls as separate tool calls in one turn, never chained with `&&` or `;` and never stitched together with `echo` separators — one no-match or approval must not taint the others. Where a miss is expected for an individual read-only probe, end that probe with `|| true`; never suppress a corrective or state-changing command's failure. The shell is zsh, so quote any `*` or `?` the invoked program rather than the shell should expand.

- Restate the criteria in one line so we agree on scope, then implement it.
- **Keep path context live.** Before a relative or path-dependent command, use the root/path from the latest `my-command-tools state` or `worktree begin` result and confirm the live cwd when needed. A missing `logs/`, `.env`, or worktree path after it existed is evidence of cwd/worktree drift: re-resolve the path once instead of retrying the same relative command.
- **Bound long-running processes.** Start a dev server or watcher with Bash's background mode and a log file; do not run it as a foreground command that can consume the tool's two-minute window. Wait through the harness's `Monitor` tool or another bounded wait, then inspect the startup log for the actual port or failure. Never busy-spin with `until …; do :; done`: a foreground loop outlives the tool window and is killed (ADR 0025).
- For "create/initialize X" criteria, inspect the target path first — X may already exist, and the real work is extending it rather than scaffolding greenfield.
- Once isolated in a worktree, the worktree directory is where **the work** lives — resolve every read/edit/commit path under it, never the original shared checkout. Scratch is the exception the harness itself prescribes: a backup, a note, a throwaway script may go under `$CLAUDE_JOB_DIR/tmp`, which is outside the repo, cannot touch this worktree's index, and is cleaned up with the job. Nothing gates that path.
- Follow the repo's own conventions (read `CLAUDE.md`/`AGENTS.md` and match surrounding code — style, naming, tests).
- For anything non-trivial or ambiguous, plan before coding; for a bug, reproduce before fixing. Use the relevant superpowers skills (brainstorming, systematic-debugging, TDD) rather than guessing.
- **If the criteria are already satisfied, change nothing.** Some criteria are conditional ("do X if it isn't already the case"). When inspection shows the repo already meets them, do not manufacture edits to justify the run — report what you inspected and what you found, and fall through to Step 3's no-change check.
- **Verify before claiming done** — `my-command-tools verify`. It discovers the repo's own gates and runs them fastest-failing first, returning no log for a gate that passed and a bounded tail for one that failed. Narrow it with `--only <script,...>` when only part of the repo was touched. Report which gates ran; `pass: false` means you are not done. A full sweep outlives the Bash tool's window, so start it detached and **block on it with one call** — the section below this list is how.
- **Commits are explicitly allowed here.** Invoking `/my-command:task` is your standing permission to commit **on this branch** (never on the default branch) — commit the work in logical commits with clear messages without asking again.
  - `my-command-tools commit --message <text> <path> [<path>...]`, one call per logical commit. **For a multi-line message, `Write` it to a file and pass `--message-file <absolute path>`**; a `PreToolUse` gate refuses `--message -` and a heredoc, and explains why when it does.
  - Paths are always explicit, and the verb refuses `.`/`-A`-style whole-tree staging: only commit files **you** created or changed for this task. Pre-existing untracked files carried over from the original workspace are not yours to ship — the verb reports them under `remaining` so you can confirm they stayed put.
  - <!-- include: shared/signing-retry.md -->`1Password: failed to fill whole buffer` with `fatal: failed to write commit object` is an unapproved signing prompt, not a repository problem: the commit did not happen and the tree is untouched. Retry the same commit once after the prompt is approved. Never rewrite the commit, pass `--no-gpg-sign`, or change the repo's signing configuration to get around it.<!-- /include -->
- If the repo tracks a changelog (e.g. a `changelog` command or `CHANGELOG.md`), add an entry held to the shape below.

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

Run the repo's own anti-slop lint over what Step 2 produced, before `/my-command:clean` and `/my-command:pr` ever see the branch. `/my-command:clean` only deletes and tightens comments, so a finding about a name, a dead branch, or a redundant wrapper has nowhere to land there (ADR 0031). Here it does: **this step may change code to clear a finding**, and that is the whole reason it lives here.

1. **Read the repo root `package.json` for a `lint:anti-slop` script.** One read, batched with whatever else this phase needs, and it settles whether the step runs at all.
2. **Script absent — skip the step and record it as skipped** in this run's report and in the PR description. Never add the script, install a plugin, or edit lint config to make it runnable: a repo without the plugin has not opted in, and opting it in is its own task, not a side effect of this one.
3. **Script present — run `pnpm lint:anti-slop` from the repo root** and read every error and warning it reports.
4. **Fix what it reports on this run's own changes.** Code, structure, and naming are all in scope here, unlike in `/my-command:clean`. A finding on a line this run never touched is pre-existing: leave it and name it in the report rather than widening the diff into unrelated cleanup.
5. **Re-run the repo's gates afterwards, as a fresh run** — a new `my-command-tools verify --background`, blocked on with the `wait.blockingCall` **that new run returns**, never polled. Step 2's verdict file is already written, so re-sending Step 2's wait comes back instantly carrying Step 2's pre-fix report and verifies nothing at all; the one-wait-per-run rule bars a second watch over the *same* run, not a second run. The lint fixes are code changes, so `pass: true` on that new run is what proves they broke nothing; `pass: false` means this step is not finished. Commit them on this branch like any other Step 2 work.

The lint's output is input, not a gate. A finding you deliberately leave standing — a false positive, or a rule the repo's own conventions override — is reported with that reason, never silenced by editing lint config or the script.

### The pre-verify complexity triage, under `--jev`

Once the lint is clear and before Step 2.6 boots anything, a run carrying `--jev` asks the
`complexity-triage` set **one `noul` per changed file**: is the change to this file complex
enough to warrant a rework pass before it is verified? The site is `step-2.5/complexity`, it
carries `acts: false` like every other, and **nothing reads the answers back**. No rework pass
is scheduled and none is withheld. A run without the flag, or on a device with no key, reaches
Step 2.6 having done exactly what it does today.

It is asked here rather than inside Step 2.6 because the question is about the code as Step 2.5
leaves it — after the lint fixes are in, and before a verifier's verdict exists to colour the
answer.

**A row nobody can attribute to its own file is dropped rather than scored.** The labels come
after the fact and some of them are about the run instead of the file: Step 2.6 goes red against
a run, and a later commit may touch one file to repair another. A row whose only positive signal
cannot be pinned to the file it was asked about leaves the corpus, which is the treatment
ADR 0011 gives
a pre-filtered comment. The triage also asks about a bounded number of files per run, so a
sweeping branch cannot compose one request large enough for the endpoint to refuse whole.

**This is the site that could act soonest, ahead of `step-2.6/surface`**, and its labels are the
worse of the two. Its answer would ADD a rework pass rather than skip one, so a wrong answer
costs a wasted pass that the run report shows;
ADR 0020 records why that
outranks a cleaner label, and
ADR 0019 states the other
half of the ordering.

## Step 2.6 — Verify against the running app, while the code is still yours to change

Step 2.5 asked whether the code reads well. This asks whether it **works** — in the repo's own
app, exercised, not inferred from a green build. Default-on and self-skipping, exactly like
Step 2.5.

### Skip conditions — check both first, and record whichever fired

1. **No run contract and nothing detectable.** `bash scripts/bootstrap-worktree.sh
   --print-verify-contract` prints nothing usable, and `package.json` has no `dev`, `start`, or
   `preview` script → **skip**. Record it in this run's report and in the PR description. Never
   write a bootstrap, add a script, or install anything to make this step runnable; a repo
   without an app has not opted in, and opting it in is `/my-command:task-bootstrap`, not a side effect
   here.
2. **The diff touches nothing the app serves.** No changed file matches a `routes` glob, no
   changed `.html` page, and nothing else in the diff reaches a served surface → **skip**, and
   record that. Under
   `--jev` the judgement layer is asked this same question at this point and the answer is
   **recorded beside what the glob decided, in the report and nowhere else**. The glob still
   decides. Nothing reads the answer back, no skip is taken or withheld because of it, and a
   run without the flag or without a key reaches this line unchanged.

`--no-verify`, if the invocation carried it, skips the step outright. A changed `.html` page
also keeps condition 1 from firing: a repo with no app still serves its pages.

<!-- include: shared/static-html-serve.md -->**A changed `.html` page is served, not skipped.** People open those pages in a browser, so a changed `.html` file that no `routes` glob matches is still served. Collect every such file the diff adds or modifies and run `my-command-tools app start --static <file> --static <file> …`. It serves the deepest directory that holds all of them, read-only, on an ephemeral `127.0.0.1` port, and prints one URL per page under `pages`. It needs no run contract and no repo config, and it runs beside a booted app rather than replacing it. Hand the verifier those URLs as routes beside any the contract mapped. A diff whose only served change is such pages boots nothing else, and `my-command-tools app stop` stops the static server along with the app.<!-- /include -->

### Otherwise

1. **Boot:** `my-command-tools app start`. Ephemeral port, health-waited, pid recorded. Never
   background a dev server by hand. A diff of static pages alone skips the boot and serves them
   with `app start --static`, as above.
2. **Sweep, then spawn once.** When `my-command-tools doctor` reports `playwright.installed`,
   run `my-command-tools browser sweep` **before any browser starts**: it closes the
   `playwright-cli` daemons older than an hour whose session name matches this repo's own
   scheme, and leaves every other session alone. Teardown cannot be left to the previous round,
   because the leak happens precisely when a round dies before its own close. Then
   `my-command-tools browser session --round 1` for the name this round opens under. `Agent`
   with `subagent_type: "mycommand-verifier"`, handed the **task criteria**, the changed-file
   list, the run contract (or the detected boot), the `pages` URLs `app start --static` printed,
   the `playwright-cli` command, **that session
   name and its close command** — the round closes the session by name before it replies, on
   every exit path — and the `shotsDir` Step 1's `worktree begin` reported. Under `--here` there
   is none, so ask `my-command-tools shots dir` for it before the verifier captures anything. Inside T3 Code, also
   tell it its browser tier is `t3-preview`, exactly as `/my-command:verify` Step 4 does, with the
   `playwright-cli` command kept as its fallback. Hand it the **baseline** too when
   `my-command-tools shots read` reports one: the newest earlier run on this branch that
   photographed something, as one line per shot, `<absolute path> | <label> | <sentence>`. That
   is what lets a round on an already-verified branch say what changed rather than describe a
   fresh capture alone, and `baseline: null` means pass nothing.
   <!-- include: shared/baseline-comparison-only.md -->**Say the baseline is for comparison only.** The verifier describes what changed in its `saw:` sentences, and never copies a baseline image into this run's `shotsDir` or passes one to `shots record`: that image was published with its own run, and a copy is posted a second time. A before/after pair is captured in this run, the before on the base branch, or it is omitted.<!-- /include -->
   Once — every later round is a
   `SendMessage` to that same live agent, against that same booted server. Under
   `--no-implement` the criteria are the intent to demonstrate rather than a build spec, and
   when none were given, say so and let the verifier infer intent from the diff and the PR
   body.
3. **Read the verdict**, not the logs. It replies with `green`, `red`, `unverified`, or
   `skipped`, a driver tier, an `exercised` line, an evidence path, and the screenshots it
   saved. Open the path only if you need it. On `playwright` it also reads each of those
   screenshots back, one `saw:` line per shot above the verdict, as `<file> | <label> | <one
   sentence on what it proves>` — a `green` on that tier is not reachable without it, and a
   shot that contradicts the criteria makes the verdict `red`. It lists what the round could
   not prove as `gap:` lines. Shots plus a `playwright` or `http` tier plus no `saw:` lines
   means it has not looked at its own evidence; message it back for them.
   <!-- include: shared/http-tier-evidence.md -->**The `http` tier photographs its exchanges, not the app.** It writes every HTTP exchange it ran (method, URL, status, key headers, body, and each assertion with pass or fail) into an evidence HTML page in the `shotsDir`, screenshots that page with the device's `playwright-cli`, and reads each image back as a `saw:` line plus `gap:` lines, exactly as `playwright` does. When the run contract declares an `api` object, it runs the repo's own `api.suite` instead of ad hoc `curl` and screenshots the `api.report` HTML and each `api.journal` URL. With no `playwright-cli` it records a `gap:` and saves no image, and it never installs one. `/my-command:pr` publishes an `http` run's screenshots only when they carry `saw:` lines, captioned as rendered from recorded HTTP exchanges and not loaded in a browser (ADR 0035).<!-- /include -->
4. **Repair here.** This context holds the criteria; the verifier does not and never edits code.
   Fix, commit on this branch, then `SendMessage` the same verifier to re-check, carrying that
   round's own name from `my-command-tools browser session --round <n>`. One session per round,
   each closed by the round that opened it.
5. **Loop to at most 12 rounds.** `green`, `unverified`, and `skipped` all end it — only `red`
   is worth another round.
6. **`my-command-tools app stop`, always.** Every exit path, including a refusal or an early
   stop. A booted server outlives this run otherwise, and `worktree reap` misses one whose argv
   does not carry the worktree path — which under `--here` is every one of them. The browser is
   the verifier's to close and the next run's sweep to catch; `playwright-cli close-all` is
   never used here or there, since it would take a browser a human is driving.

**`green` means the task criteria are demonstrably true in the running app.** Not that nothing
crashed. A verifier that cannot name the route, the interaction, and the observed result must
report `unverified`, and a `green` without a filled `exercised` field is not one. On
`playwright` and on an `http` round that saved images, neither is a `green` reached without the
round's screenshots having been read back and described.

### The verdict is advisory

**Green or red, Step 3 runs and the PR opens.** The verdict and the round count go into the PR
description; nothing here blocks a merge, and `/my-command:god`, `/my-command:manage` and `/my-command:dev` are unchanged — a red
loop merges like any other. The tradeoff is deliberate and it is stated with the verdict
vocabulary in `agents/mycommand-verifier.md`: a verification loop that can block shipping is one
people switch off, and an advisory loop that is always on catches more than a blocking one that
is not.

Repo-wide smoke scenarios are optional and off by default — this step exercises the diff.
Persisted browser spec files are out of scope; the specs and logs the verifier writes are
scratch under `$CLAUDE_JOB_DIR/tmp`. Its **screenshots** are not scratch: they land in the
`shotsDir`, which is this run's own directory under `~/.my-command/shots/<repo>/<branch>/` and
outside the workspace, so Step 3's teardown cannot take them however it is done. **Record the
loop's outcome when it ends** —
`my-command-tools shots record --tier <tier> --verdict <verdict> --rounds <n>`, with one
`--shot "<file> | <label> | <sentence>"` per screenshot carrying the verifier's latest `saw:`
payload for it and one `--gap "<text>"` per `gap:` line, plus `--dir <path>` when the
screenshots landed anywhere but the `shotsDir`, whatever the verdict — because that record is what lets Step 3's `/my-command:pr` publish the screenshots: it does so when the recorded tier is
a browser, or `http` with at least one `--shot` read-back, and publishes nothing without it. A shot recorded with no `--shot` is published as
unlabelled. A pair captured as `<view>-before.png` and `<view>-after.png` becomes a
before/after row rather than two loose cells.

## Step 3 — Clean, then PR (inline by default; one fresh subagent with `--sub`)

**First, confirm this run actually produced changes — if it did not, skip this stage.** On an empty diff `/my-command:pr` would push a branch and open a PR with no content.

`my-command-tools state` settles this in one call. Pass `--base <ref>` when this run didn't branch off the default — the `--base <branch>` you used, or for `--here` the commit the branch was at when this run started. Then read:

- **`hasWork: false`** — nothing to ship. It already accounts for both halves: `commits` since the base, and `changes.tracked`. Untracked strays are reported separately under `changes.untracked` and deliberately don't count, since they're the carryover files Step 2 forbids committing.
- **`hasWork: true`** — carry on below.

On `false`, **run neither `/my-command:clean` nor `/my-command:pr`, and do not push.** Go straight to teardown (2), then tell me the criteria were already satisfied, what you checked to establish that, and that no PR was opened. Under `--here`, if the branch carries unpushed commits from *before* this run, leave them alone and say they are there — they are not this run's work to ship.

Otherwise run `/my-command:clean` then `/my-command:pr` in sequence on this branch. `--sub` changes **where** they run and nothing else — same commands, same order, same verification, same teardown:

- **Default (no `--sub`):** run both **inline in this session**, via the `Skill` tool, one after the other. No subagent is dispatched.
- **`--sub` / `-s`:** dispatch **one fresh subagent** via the `Agent` tool, with **`subagent_type: "mycommand-finisher"`**, to run both. That definition already carries the finisher's role — the order, the no-teardown rule, and the ban on implementing anything — so the prompt you write is this run's specifics alone: the branch name, the worktree path, and any `--draft`. It shares this worktree but not this conversation. **One subagent for both**, never one each: the shared context is what lets `/my-command:pr`'s description pick up whatever `/my-command:clean` touched.

Either way it is one continuous stage: a Step 0 added command scheduled at this point runs in the same place the pair does — inline here by default, inside that same subagent under `--sub`.

1. **Clean, then PR.** Run **`/my-command:clean`** on this branch first, commit any edits it makes (`/my-command:clean` is branch-aware — committed + staged + unstaged — so it picks up step 2's commits; if nothing changes, there's nothing to commit), then, in the same run, run **`/my-command:pr`** — push and open (or update) the PR with a concise bulleted description, passing `--draft` when `--draft`/`-d` was given, `--spec <dir>` when this run built from a spec, and `--base <spec branch>` when its contract is `stacked`, plus any title/context I supplied. Teardown is not part of this stage; it is (2) below. Under `--sub`, tell the subagent that explicitly — **not** to tear down the worktree. `/my-command:pr` skips teardown on its own for a worktree its session didn't create, so this is a reminder, not the only safeguard.
2. **Teardown.** After `/my-command:pr` returns — from the subagent under `--sub`, or inline — or straight away on the no-change path above, remove a dedicated worktree. Step 1 created it with `my-command-tools worktree begin`, so `worktree end` is what removes it in **both** cases and `ExitWorktree` only moves this session back out of it. For a cross-repo run you never entered it: run `my-command-tools worktree end --branch <branch>` from outside its returned `path`. For a same-repo run you entered it with `EnterWorktree({path})`: call `ExitWorktree` with `action: "keep"` to step back to the original checkout, then run `my-command-tools worktree end --branch <branch>` from there. Either way the verb re-verifies that `HEAD` reached origin before removal. **Remove it even when the PR is a draft** — `--draft`/`-d` controls the PR's review state on GitHub, not the local workspace. Skip teardown for a worktree this run adopted from T3 Code: the thread is still bound to it, and T3 cleans it up with the thread. Skip it too for `--here`, and for `--worktree <path>`: that path is the dispatcher's, removing it would pull the ground out from under a caller still collecting the wave, and `worktree end` would in any case refuse while the caller's lock is live. Report the path as still standing instead.
   - **Expect `worktree end` to check origin rather than to discard.** Once `/my-command:pr` has pushed, confirm the work is on origin — `my-command-tools state` reports `head`, and it must match `origin/<branch>`. If the verb refuses because HEAD is ahead of origin, push and re-run it; never reach for `--force`, and never route around the refusal with `ExitWorktree({action: "remove", discard_changes: true})` — that is the wrong mechanism for a worktree `begin` created, and `discard_changes` throws away the very commits the refusal is protecting.
   - <!-- include: shared/worktree-ownership.md -->**Remove a worktree through the same mechanism that created it.** One created by `git worktree add` or `my-command-tools worktree begin` is not owned by the session worktree tool merely because the session later entered it via `EnterWorktree({path})` — `ExitWorktree` refuses to remove it. Step back out with `action: "keep"`, then run `my-command-tools worktree end --branch <branch>` from outside the worktree; it re-verifies the branch reached origin before removing, so push rather than forcing if it refuses. If it refuses because another live session still holds the worktree, stop and report the path as left in place — never force past a live lock. **Whatever removes the worktree, stop the processes rooted in it first.** `worktree end` does this itself, and `ExitWorktree` does not: a dev server or watcher started inside a worktree outlives the directory, and where the repo symlinks shared state into each worktree, a survivor writing through the dangling path can empty the shared store (ADR 0027). Run `my-command-tools worktree reap --path <worktree path>` immediately before `ExitWorktree({action: "remove"})`, and pass `--no-reap` to `end` only when a survivor is deliberate.<!-- /include -->

## Step 4 — Close the run in a text-only turn

<!-- include-block: shared/closing-turn.md -->
**Every run states its outcome on the way out, and *how* it states it depends on how this run was invoked.** One mechanic decides all three cases: in Claude Code an assistant message carrying text and **zero tool calls** ends the assistant's turn and hands control back to the user. That is what records a run's outcome — and it is also what strands a parent pipeline when a nested run spends one, because the parent's remaining steps never get a turn to run in.

**Tell which of the three cases this run is in before composing anything, from how it was invoked:**

- **Outermost** — the user invoked this command directly, as the prompt this turn is answering. No other command run encloses it. It **closes in a text-only turn**.
- **Nested inline** — another command invoked this one with the `Skill` tool in this same session, as a step of its own pipeline, and that parent still has steps owed once this one returns. It **hands back without spending a text-only turn**.
- **Subagent** — this run was dispatched with the `Agent` tool (`--sub`, a delegated unit, any Agent-tool dispatch). It has its own conversation, and its final message is a report *to* the parent session rather than a turn *in* the parent's conversation, so nothing of the parent's is waiting behind it. It **closes in a text-only turn**, exactly like an outermost run.

**Outermost and subagent: close in a text-only turn. Never skipped, never delegated.** The run is over when this session sends **one message carrying text and zero tool calls** — not when the work lands. That is the mechanic, not a style preference: a run's outcome is recorded only from a message with no tool call in it, so a message carrying the report *and* a tool call is recorded as a decision mid-run, and a run whose last message is a tool call records no outcome at all. Make the last tool call, let it return, then reply with text alone.

**Nested inline: hand back without spending a text-only turn.** Emit the report and the return marker as **text in the same assistant message that carries the parent's next tool call**, so the turn continues into the parent's next step instead of ending and returning control to the user. A nested run that closes in a text-only turn strands every step its parent still owes, including the next child, the teardown, and the parent's own outcome, so a live run reads as abandoned (ADR 0022). So do not compose a message of text alone here, and do not stop to let the parent speak: say what this run did, write the marker, and make the parent's next call in that same message. The parent's own closing turn is the one that records the outcome for both.

- **Every exit routes here, not just the shipped one.** Finished; nothing to do; a gate still failing; a step blocked, refused, or awaiting my answer; the request abandoned as wrong. The wording changes; which of the three cases applies does not. A run that stopped early says where it stopped and what is on the branch, and leaves `/my-command:revive <thread id>` as the recovery path when the proxy thread id is available. A nested run that stopped early still hands back in the parent's turn — it reports the stop as text beside the parent's next call, and the parent decides whether to carry on.
- **Say it in one self-contained line first**, then any detail. Someone who never saw the request should be able to read that line alone.
- **End the message with this run's return marker, alone on the last line, in all three cases:** the word `RETURN` in capitals, a space, then the name this run was invoked under, leading slash and all — `RETURN /<command>`, carrying whatever namespace prefix that invocation carried. Written **exactly once**, on the last line of the message that hands control back, whether that message is a text-only close or a nested handback riding the parent's next tool call. The marker is the only record of where a run handed control back, so it is never weakened, deferred to a later message, or dropped because the turn continues: without it a nested run's span runs on to the next nested invocation, or to the end of the transcript for the last one, and that run is charged with everything its host did after it returned. **A run that ends abnormally never reaches this step and writes no marker**, so its span still runs to the end of the transcript: the marker makes the normal exit exact and leaves the abnormal one exactly as it already was.
- **A compaction boundary is a checkpoint, not an ending.** A recap prompt ("The user stepped away and is coming back…"), a `[SYSTEM NOTIFICATION - NOT USER INPUT]` event, or a session-continuation preamble each mean the run is still owed its turn: answer that prompt in text alone, say where the run actually stands, and restore the anchor todo item if it did not survive. A session is likeliest to die just after a compaction, so that answer is often the only outcome the run ever records. **Each side of the boundary records its own standing**, because a run split across two transcripts is two runs to the record: one that carried a PR across a boundary and closed on neither side reads as two abandoned runs, not one shipped one.
- **Every prompt from me opens a task, and only a text-only reply closes it.** The transcript starts a new `## Task:` at each of my messages — a mid-run question, a correction, a recap prompt, a change of direction — and writes `- done:` only when a reply carries text and no tool call. So answer my message in text alone *before* returning to tool calls. That is true even inside a nested run: my message is addressed to the session, not to whichever command currently holds it. A run that reads the message and keeps working straight through leaves that task, and every task before it, with no outcome line. There is no `- done:` marker to type: that line is written for you from any text-only turn, and skipped entirely from a turn that carries a tool call.
- **A reply to another session is not this turn either.** `SendMessage` is a tool call, so a run whose whole job was answering another agent records no outcome when that reply is the last thing it sends. Send the reply, let it return, then close in text alone — even when the closing message says much what the reply already said.
- **A subagent's report is never the dispatching run's turn.** The outcome belongs to the session the run started in, so after an `Agent` call returns, close that run in a message of your own.
- **Resolve the anchor before the message is composed, never as a call after it.** Mark the anchor todo item completed in the same tool-call turn as the run's last piece of real work, so nothing is left scheduled when that turn returns and the run's next action is the message itself. A standalone final mark lands and the message never follows, so the run records no outcome (ADR 0022). Handing back with it still open reads as abandoned, so close it — alongside a call you were already making, never as a turn of its own.
- **Do not tack the report onto the tool call before it — in the two closing cases.** `ExitWorktree`, `worktree end`, `verify`, and a closing `gh` call are exactly the calls that sit at the end of an outermost or subagent run and swallow the outcome. The nested handback is the deliberate exception and the only one: there the report rides the parent's **next** call, which is what keeps the parent's turn alive.
<!-- /include-block -->

For this pipeline: the run is not over when the PR opens or the worktree is removed. Lead with what shipped, the branch, and the PR number/URL — or what stopped the run. `--sub` does not move this step: the subagent runs `/my-command:clean` + `/my-command:pr` and reports back here, and its report is not this turn. If the Step 1 todo item went with a compaction, close the run anyway — any run that reached this far owes a closing turn, and a redundant one costs nothing while a skipped one loses the record.

**Under `--jev`, the report carries the `jev:` lines too**, after what shipped rather than before it — the answers are recorded beside the outcome, and the outcome is what someone reads this for. A run with no key adds no line at all.

## Notes

- Never implement or commit directly on the default branch.
- If the criteria are too vague to act on, ask me one focused clarifying question before setting up the workspace — don't spin up a worktree for a guess.
- **Never wait by sleeping.** A foreground `sleep` is blocked by the harness, and so is polling with `sleep N && <check>`. Wait on a condition with the `Monitor` tool and an until-loop, or with the tool that blocks properly (`gh pr checks --watch`). Inside T3 Code the thread's run waits with `watch_pull_request` instead.
- <!-- include: shared/approval-own-call.md -->**A command that may need approval goes in its own Bash call** — `git fetch`, `git config`, and, as a narrow exception to the general rule to chain dependent mutations, branch-lifecycle operations such as checkout/switch, pull, remote-branch inspection, and local branch deletion. Folding one into an `&&` chain escalates approval to the whole compound command and costs a turn plus a retry. Put status output, pipes, and follow-up verification in separate read-only calls.<!-- /include -->
- <!-- include: shared/classifier-refusal.md -->A classifier refusal is not evidence that repository protections should be weakened. Inspect the refused command first; when the intended operation is safe and the refusal looks incidental to the command's shape — an over-broad chain, pipe, or extra flag — retry only the smallest exact command, never an allowlisted Bash pattern or a permission-settings change. **The remedy is always the command's form, and the two common refused shapes each have one:** a chained read-only probe (`head <file>; ls -l <dir>`) is refused as one command and succeeds when reissued as the single bare command you actually needed, so drop the chain rather than the intent — and where the probe was reading a file, `Read` answers it with no shell to judge; a heredoc composing a file is refused wholesale inside an isolated worktree, which is exactly where these runs work, so compose it with `Write` and change it with `Edit` instead of reaching for a quoting trick. **One refusal in this family is correct and stays correct:** a probe that names a `.env` file is refused because of the file, not the shape, and no smaller form of it is the fix — never rewrite it, never allowlist it, and never work around it. If you need a value from `.env`, ask me to run the command myself with `! <command>`.<!-- /include -->
- <!-- include: shared/gh-identity.md -->This device is logged in as more than one GitHub account, and `gh`'s GraphQL-backed writes (`gh pr create`, `gh pr edit`) authenticate as whichever one is active — so on a repo owned by another of them GitHub answers `must be a collaborator`. That is the wrong identity, not a permission to request, and the right account is not a guess: it is the remote's owner. `my-command-tools pr` resolves it internally and reports the `identity` that worked, so nothing extra is needed there. For any other `gh` write, ask the toolkit — `my-command-tools identity` names the `owner`, the `active` account, and the one plain `select` command, and `my-command-tools identity --select` runs it. **Never compose `GH_TOKEN="$(gh auth token --user <login>)" <command>`**: an assignment wrapping a command substitution is refused on shape, and it guesses at a login the remote already states.<!-- /include -->
- **Record the outcome accurately.** Completion means the PR exists and any dedicated worktree is removed. A failed or interrupted run is not complete; say where it stopped and leave `/my-command:revive <thread id>` as the recovery path when the proxy thread id is available.
- Report the branch name up front and the PR number/URL at the end — or, on a no-change run, that no PR was opened and why. That closing report is Step 4, which is a step of this pipeline rather than a note about it. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->
