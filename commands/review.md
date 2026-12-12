---
description: Independently review an open PR, produce /fb-ready structured feedback, and apply it
argument-hint: "[--here|-h] [--target|-t <PR-number-or-branch>]"
---

Review an open PR independently, then apply what the review finds. By default, spawn a **fresh** agent so it has no prior investment in the PR's approach and reviews the diff cold. With `--here`, do the review yourself; the caller is asserting that you are already the fresh, independent agent.

Your input is the text in the `<command-args>` block above. Parse leading flags off the front; anything left over is extra context for the reviewer (e.g. "focus on the auth changes").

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

- `--target <PR-number-or-branch>` / `-t <PR-number-or-branch>` — review this PR/branch instead of the one associated with the current branch. Anything accepted by `gh pr view <target>` works (PR number, branch name, or PR URL).
- `--here` / `-h` — review the current branch's own PR **yourself**, in the current checkout. Do not create a worktree and do not spawn a review agent; this mode expects that you are already running as a fresh, independent agent. It is only valid without `--target`, because reviewing another branch in place would mean checking it out over whatever is already here. If both `--target` and `--here` are given, `--target` wins: ignore `--here`, use the default fresh-worktree/fresh-agent flow, and say why.
- Anything else left over after flags is extra context for the reviewer, not a separate step.

## Step 1 — Resolve the target PR

- `--target` given: `my-command-tools prs view <target>` to resolve it. It is read-only and already asks for every field this command needs — number, title, body, `headRefName`, `baseRefName`, url — so nothing has to name a `--json` field list. It exits 1 when the PR does not exist; on that, stop and tell me rather than guessing a branch name.
- No `--target`: `my-command-tools prs view` for the current branch. If there's no open PR for the current branch, stop and tell me (this command reviews existing PRs, it doesn't open one).

## Step 2 — Set up the workspace

- **Default (no `--here`):** put the review in a fresh worktree on the PR's **existing** branch — `--existing` so the verb checks the branch out rather than creating one over the PR's work:
  1. `my-command-tools worktree begin --branch <headRefName> --existing --bootstrap` (it fetches first, and reports the `path` it created)
  2. `EnterWorktree` with that `path`. <!-- include: shared/enter-worktree.md -->**The `path` `worktree begin` printed is this run's working root: resolve every read, edit, commit and `--cwd` under it as an absolute path, whether or not the session itself ever moves.** That is the documented mode rather than a recovery from something refused. **`EnterWorktree` only moves the session, and only a run you invoked directly, in the repo this session started in, has any reason to call it.** A run dispatched with the `Agent` tool starts with its cwd already *at* a repository root, where the tool refuses — "the current working directory … is the repository root" — so a dispatched run does not call it at all and works by absolute path from its first call (ADR 0023). Where it is called, the form is `EnterWorktree({path: "<absolute path>"})` with the path copied byte for byte from the `path` field — never `name`, which asks for a *new* worktree and is refused for a session that already made one another way, and never a relative or reassembled path, which is not in `git worktree list`. **Decide teardown with entry, because it is not `ExitWorktree({action: "remove"})`:** a worktree `my-command-tools worktree begin` created is not the session tool's to remove, so step out with `ExitWorktree({action: "keep"})` and then run `my-command-tools worktree end --branch <branch>` from outside the path.<!-- /include -->
- **`--here` / `-h`:** stay in the current checkout — do not create a worktree — and confirm `my-command-tools state` reports `branch` equal to the PR's `headRefName`. If it isn't, stop and tell me rather than switching branches for you.

## Step 3 — Perform the review

- **Default:** dispatch a **fresh** agent (not a fork — it must not inherit this conversation's framing of the PR) via the `Agent` tool, with **`subagent_type: "mycommand-reviewer"`**, working in the worktree from Step 2. That definition already carries the reviewer's role and holds it to findings only — it ships without `Edit` or `Write` — so brief it with this PR's material and the rubric below, not with a restatement of what a reviewer is.
- **`--here` / `-h`:** do **not** use the `Agent` tool, and name no `subagent_type`. Apply the material, rubric, and required output shape below directly yourself in the current checkout. The caller chose this mode because this command is already running inside the fresh agent that should perform the independent review.

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

This is a step of the workflow, not a habit to recall. Run it whenever a phase of this command has to look at more than one file.

1. **Enumerate every path, pattern, and probe, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **Re-establish the read-before-write precondition after a compaction.** `Edit` and `Write` reject a file this *session* has not read. Inherited context, a continuation summary, and shell output do not satisfy that precondition, even though the summary reads as though they do. So after any compaction boundary, session continuation, or hand-off into this command, treat the precondition as unmet: enumerate the files the next edit pass will write, `Read` them in one batch (a targeted `offset`/`limit` slice counts), and edit only once that batch returns. Re-running the rejected `Edit` cannot clear the error — the batched `Read` is the fix, and doing it for the whole pass at once is what stops the same rejection repeating file after file.
<!-- /include-block -->

<!-- include-block: shared/one-diff-call.md -->
**One diff call.** `my-command-tools scope --diff` returns every hunk with its line numbers, so read `diff.committed` and `diff.workingTree` off that result and open a file only when a hunk is not enough. There is no second diff call; a `PreToolUse` gate refuses one and explains why when it does.
<!-- /include-block -->

Review material:
- PR number, title, body, base branch, head branch, and URL from Step 1.
- Task: verify the PR does what it claims, and compare it against the existing codebase for discrepancies.
  - Read the actual diff in one call: `my-command-tools scope --diff --branch <headRefName>` from the Step 2 worktree, which returns every changed file's hunks with their line numbers already attached. Where the branch is not checked out, `gh pr diff <number>` is the single-call equivalent.
  - Check the diff against the PR's own title/description — does the code match what's claimed?
  - Run the repo's own verification with `my-command-tools verify` and report failures — it discovers the repo's gates itself and returns a bounded log for each one that failed. Start it with `--background` and block on the `wait.blocking` command it returns (`my-command-tools verify --wait <verdict>`, sent as a foreground `Bash` call with `timeout: 600000`); never poll the report, which does not exist until the run is over.
  - Compare against surrounding code and this repo's own conventions (`AGENTS.md`/`CLAUDE.md`, existing patterns in touched files) for things that clash: inconsistent style, skipped repo-specific steps (e.g. a missing feature doc, an out-of-sync generated file), missed edge cases, dead code, anything the PR description doesn't mention but the diff does.
  - Fold in the extra context from `<command-args>` (if any) as additional review focus.
  - **The spec pass, when the repo asks for it.** Run `my-command-tools workflow` in the Step 2 checkout. When its `contract.review.format` is `buckets` and the diff touches, or the PR body links, a folder under `contract.spec.dir`, read that folder's `spec.md` and check every acceptance scenario and functional requirement against the code. Sort each mismatch into exactly one bucket:
    - **Intentional deviation** — the code departs from the spec on purpose, and the diff or PR body says why. Report it; never fix it.
    - **Minor finding** — the code falls short of the spec and should change. It goes into the `/my-command:fb` line like any other finding.
    - **Spec gap** — the code is right and the spec is silent or stale. It goes into the `/my-command:fb` line as an edit to that `spec.md`, on this branch.
  - The diff's file list is the enumeration the batched-discovery step above asks for: read those files and their neighbours in one turn. Walking the diff one probe per turn is the shape the one-diff-call rule above, and the gate behind it, exist to stop (ADR 0025).
- Required output shape — the review report MUST end with:
  1. A short bullet list of concrete findings (or a single line stating none were found). After a spec pass, group them under `Intentional deviations`, `Minor findings`, `Spec gaps`, and other findings, and name an empty bucket as empty.
  2. If there are findings: a fenced code block containing **exactly one** ready-to-run `/my-command:fb` line that folds every finding into a single imperative feedback request, e.g.:
     ```
     /my-command:fb fix the off-by-one in the pagination cursor at src/list.ts:42, add the missing docs/features/review.md entry, and drop the leftover console.log in src/commands/review.md
     ```
     No `--target` in that line — it's meant to run **inside this same worktree/checkout**, which is already the PR's branch.
  3. If there are no findings: state clearly that no `/my-command:fb` is needed.

## Step 4 — Report and apply

1. Show me the review findings and the `/my-command:fb` block verbatim — this is the copy-pasteable output the wish asked for, so it must be visible even though the next step also applies it. In `--here` mode, emit your own report in exactly the same shape.
2. If the review found nothing to fix: don't invoke `/my-command:fb` for a clean PR — go straight to (4).
3. If the review produced an `/my-command:fb` line: run it **inline in this session** via the `Skill` tool (`skill: "fb"`, `args:` the feedback text after `/my-command:fb`). Never dispatch `/my-command:fb` to a subagent via the `Agent` tool — the independence a subagent buys is the *reviewer's*, and Step 3 already spent it; running `/my-command:fb` here keeps the findings you just read in context. This runs inside the same worktree/checkout from Step 2, so `/my-command:fb`'s default (current branch, no `--target`) is correct — do not add `--target` yourself.
   - `/my-command:fb` wraps `/my-command:task --here`, which implements the fix, commits, then runs `/my-command:clean` and `/my-command:pr` — `/my-command:pr` updates the **same** PR (same branch, already pushed).
4. **Tear down the Step 2 worktree yourself** (default mode only — under `--here` there is no worktree, so touch nothing), whether or not `/my-command:fb` ran. `/my-command:pr` does **not** remove it: it skips teardown for any worktree its session didn't create. <!-- include: shared/worktree-ownership.md -->**Remove a worktree through the same mechanism that created it.** One created by `git worktree add` or `my-command-tools worktree begin` is not owned by the session worktree tool merely because the session later entered it via `EnterWorktree({path})` — `ExitWorktree` refuses to remove it. Step back out with `action: "keep"`, then run `my-command-tools worktree end --branch <branch>` from outside the worktree; it re-verifies the branch reached origin before removing, so push rather than forcing if it refuses. If it refuses because another live session still holds the worktree, stop and report the path as left in place — never force past a live lock. **Whatever removes the worktree, stop the processes rooted in it first.** `worktree end` does this itself, and `ExitWorktree` does not: a dev server or watcher started inside a worktree outlives the directory, and where the repo symlinks shared state into each worktree, a survivor writing through the dangling path can empty the shared store (ADR 0027). Run `my-command-tools worktree reap --path <worktree path>` immediately before `ExitWorktree({action: "remove"})`, and pass `--no-reap` to `end` only when a survivor is deliberate.<!-- /include -->
5. Report the verdict, what `/my-command:fb` applied (or that the PR was clean), and the PR. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Notes

- This command never merges or approves the PR — it only reviews, then fixes what it finds. Merging is a separate, human decision.
- This command doesn't post the review as a GitHub PR comment/review (`gh pr review`) — its output is the `/my-command:fb`-ready text, both shown to me and applied locally.
- If `--here` is used and the current branch has uncommitted changes unrelated to the PR, stop and tell me rather than mixing them into the review.

## Close the run in a text-only turn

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
