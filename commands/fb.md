---
description: Implement a feedback request via /my-command:task — on the current branch by default, or inside a worktree of a named existing branch with --target; --no-implement verifies, cleans and PRs existing work without implementing
argument-hint: "[--target|-t <branch>] [--no-implement] [<feedback request>]"
---

Implement a feedback request. This is a thin wrapper around `/my-command:task`: it decides **where** the work happens, then hands the feedback to `/my-command:task` to take it from criteria to a PR.

Your input is the text in the `<command-args>` block above. Parse leading flags off the front; everything else is the **feedback request** (the task criteria for `/my-command:task`).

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

- `--target <branch>` / `-t <branch>` — apply the feedback onto an **existing** branch inside a fresh worktree.
- `--worktree <path>` — that worktree already exists; whoever invoked this run made it and owns it. Work through absolute paths under `<path>`, create nothing, enter nothing, and skip teardown, reporting the path as still standing. Set by a dispatching command rather than typed by hand.
- `--no-implement` — implement nothing. Passed straight through to `/my-command:task --here`, which then skips its Step 2 and runs the rest of its pipeline — anti-slop lint, the verify loop against the running app, `/my-command:clean`, `/my-command:pr` — over the work the branch already carries. Composes with both modes below: on the current branch by default, or on the existing branch `--target <branch>` checks out. **The feedback request changes meaning under this flag:** it is no longer what to build but what the verifier should prove, and `/my-command:task` Step 2.6 hands it to the `mycommand-verifier` subagent as the intent to demonstrate. It is optional here — with none supplied, the verifier infers intent from the diff and the PR body, as `/my-command:verify` does. This is the wrapper the flag lives on because only `/my-command:fb` can check an *existing* branch out into a worktree; `/my-command:task` alone can cut a new branch or stay on the current one.
- Anything not a recognized flag is part of the feedback request.

## Behavior

<!-- include-block: shared/one-diff-call.md -->
**One diff call.** `my-command-tools scope --diff` returns every hunk with its line numbers, so read `diff.committed` and `diff.workingTree` off that result and open a file only when a hunk is not enough. There is no second diff call; a `PreToolUse` gate refuses one and explains why when it does.
<!-- /include-block -->

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

This is a step of the workflow, not a habit to recall. Run it whenever a phase of this command has to look at more than one file.

1. **Enumerate every path, pattern, and probe, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **Re-establish the read-before-write precondition after a compaction.** `Edit` and `Write` reject a file this *session* has not read. Inherited context, a continuation summary, and shell output do not satisfy that precondition, even though the summary reads as though they do. So after any compaction boundary, session continuation, or hand-off into this command, treat the precondition as unmet: enumerate the files the next edit pass will write, `Read` them in one batch (a targeted `offset`/`limit` slice counts), and edit only once that batch returns. Re-running the rejected `Edit` cannot clear the error — the batched `Read` is the fix, and doing it for the whole pass at once is what stops the same rejection repeating file after file.
<!-- /include-block -->

### Default (no `--target`)

Run `/my-command:task --here <feedback request>` on the **current branch**.

- `/my-command:task -h` stays on the current branch and does not create a worktree.
- If the current branch is `main` (or the repo's default branch), `/my-command:task` will create a feature branch in place — that's expected; let it.
- With `--no-implement`, run `/my-command:task --here --no-implement <feedback request>` instead. `/my-command:task` skips its Step 2, verifies, cleans and PRs what the branch already holds, and its Step 3 `hasWork` check is the only guard: a branch with commits gets `/my-command:clean` and `/my-command:pr`, which is what attaches the screenshots the verify loop recorded, and a branch with none stops without opening an empty PR. Nothing owns teardown in this mode, exactly as without the flag.

### `--target <branch>` / `-t <branch>` given

**Read `~/.claude/my-command/references/fb.md` only when `worktree begin` refuses the branch, the target repo is not the repo this session started in, or `worktree end` refuses the teardown.** It holds what to do in each case.

1. `my-command-tools worktree begin --branch <branch> --existing --bootstrap`. It fetches first, then checks out that **existing** branch into a worktree and reports the `path`. `--existing` is what makes this safe: without it the verb would create a new branch, silently abandoning the work already on `<branch>`.
2. When the target and session-start repo are the same, switch into the reported `path` with the `EnterWorktree` tool. For a cross-repo run, stay outside it and use absolute paths under `path`. <!-- include: shared/enter-worktree.md -->**The `path` `worktree begin` printed is this run's working root: resolve every read, edit, commit and `--cwd` under it as an absolute path, whether or not the session itself ever moves.** That is the documented mode rather than a recovery from something refused. **`EnterWorktree` only moves the session, and only a run you invoked directly, in the repo this session started in, has any reason to call it.** A run dispatched with the `Agent` tool starts with its cwd already *at* a repository root, where the tool refuses — "the current working directory … is the repository root" — so a dispatched run does not call it at all and works by absolute path from its first call (ADR 0023). Where it is called, the form is `EnterWorktree({path: "<absolute path>"})` with the path copied byte for byte from the `path` field — never `name`, which asks for a *new* worktree and is refused for a session that already made one another way, and never a relative or reassembled path, which is not in `git worktree list`. **Decide teardown with entry, because it is not `ExitWorktree({action: "remove"})`:** a worktree `my-command-tools worktree begin` created is not the session tool's to remove, so step out with `ExitWorktree({action: "keep"})` and then run `my-command-tools worktree end --branch <branch>` from outside the path.<!-- /include -->
3. Run `/my-command:task --here <feedback request>` against the reported worktree: from inside it for a same-repo run, or through its absolute paths for a cross-repo run. `-h` keeps `/my-command:task` on the checked-out branch — no nested worktree, no new branch. Under `--no-implement`, the call is `/my-command:task --here --no-implement <feedback request>`: `/my-command:task` skips implementation and verifies, cleans and PRs the work already on `<branch>`, with the request, if any, handed to the verifier as what to prove. The worktree is still this run's to remove in step 4 — the flag changes what `/my-command:task` does inside it, not who tears it down.
4. Tear the worktree down yourself once `/my-command:task` reports the PR — **`/my-command:pr` will not do it for you.** It skips teardown for any worktree its session didn't create, and this one is yours.
   - **Same repo:** you entered it with `EnterWorktree({path})`, so `ExitWorktree` refuses to remove it. Call `ExitWorktree` with `action: "keep"` to step back out to the original checkout, then run `my-command-tools worktree end --branch <branch>` from there.

## Notes

- Either path ends by delegating to `/my-command:task`, so `/my-command:task`'s own rules apply.
- If the feedback request is too vague to act on, ask me one focused clarifying question before setting anything up. Under `--no-implement` an empty request is not vague — it means the verifier infers intent from the diff and the PR body.
- Report the branch name up front and the PR number/URL at the end (from `/my-command:task`/`/my-command:pr`). <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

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
