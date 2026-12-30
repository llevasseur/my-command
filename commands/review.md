---
description: Independently review an open PR, check each finding against the code, and apply the valid ones via /my-command:fb
argument-hint: "[--here|-h] [--target|-t <PR-number-or-branch>] [--worktree <path>] [--defer-checks]"
---

Review an open PR independently, check what the review finds, then apply the findings that hold. By default, spawn a **fresh** agent so it has no prior investment in the PR's approach and reviews the diff cold. With `--here`, do the review yourself; the caller is asserting that you are already the fresh, independent agent.

Your input is the text in the `<command-args>` block above. Parse leading flags off the front; anything left over is extra context for the reviewer (e.g. "focus on the auth changes").

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

Inside T3 Code (this session can call `mcp__t3-code__*` tools), run `my-command-tools section t3-host` before the first step and follow it alongside this command.

## Flags

- `--target <PR-number-or-branch>` / `-t <PR-number-or-branch>` — review this PR/branch instead of the one associated with the current branch. Anything accepted by `gh pr view <target>` works (PR number, branch name, or PR URL).
- `--here` / `-h` — review the current branch's own PR **yourself**, in the current checkout. Do not create a worktree and do not spawn a review agent; this mode expects that you are already running as a fresh, independent agent. It is only valid without `--target`, because reviewing another branch in place would mean checking it out over whatever is already here. If both `--target` and `--here` are given, `--target` wins: ignore `--here`, use the default fresh-worktree/fresh-agent flow, and say why.
- `--worktree <path>` — the PR's branch is already checked out at `<path>`, and whoever invoked this run owns that checkout. Review and fix there by absolute path, create nothing, and tear down nothing. The reviewer is still a fresh `mycommand-reviewer`. Set by an invoking command such as `/my-command:god`, not typed. It wins over `--here`.
- `--defer-checks` — added to the Step 4 `/my-command:fb` line, so the command that invoked this one checks the claims instead. Not typed.
- Anything else left over after flags is extra context for the reviewer, not a separate step.

## Step 1 — Resolve the target PR

- `--target` given: `my-command-tools prs view <target>` to resolve it. It is read-only and already asks for every field this command needs — number, title, body, `headRefName`, `baseRefName`, url — so nothing has to name a `--json` field list. It exits 1 when the PR does not exist; on that, stop and tell me rather than guessing a branch name.
- No `--target`: `my-command-tools prs view` for the current branch. If there's no open PR for the current branch, stop and tell me (this command reviews existing PRs, it doesn't open one).

## Step 2 — Set up the workspace

- **Default (no `--here`):** put the review in a fresh worktree on the PR's **existing** branch — `--existing` so the verb checks the branch out rather than creating one over the PR's work:
  1. `my-command-tools worktree begin --branch <headRefName> --existing --bootstrap` (it fetches first, and reports the `path` it created)
  2. `EnterWorktree` with that `path`. <!-- include: shared/enter-worktree.md -->**The `path` `worktree begin` printed is this run's working root: resolve every read, edit, commit and `--cwd` under it as an absolute path, whether or not the session itself ever moves.** That is the documented mode rather than a recovery from something refused. **`EnterWorktree` only moves the session, and only a run you invoked directly, in the repo this session started in, has any reason to call it.** A run dispatched with the `Agent` tool starts with its cwd already *at* a repository root, where the tool refuses — "the current working directory … is the repository root" — so a dispatched run does not call it at all and works by absolute path from its first call (ADR 0023). Where it is called, the form is `EnterWorktree({path: "<absolute path>"})` with the path copied byte for byte from the `path` field — never `name`, which asks for a *new* worktree and is refused for a session that already made one another way, and never a relative or reassembled path, which is not in `git worktree list`. **Decide teardown with entry, because it is not `ExitWorktree({action: "remove"})`:** a worktree `my-command-tools worktree begin` created is not the session tool's to remove, so step out with `ExitWorktree({action: "keep"})` and then run `my-command-tools worktree end --branch <branch>` from outside the path.<!-- /include -->
- **`--worktree <path>`:** use `<path>` as it stands, and confirm `my-command-tools state --cwd <path>` reports `branch` equal to the PR's `headRefName` with no unrelated uncommitted changes. If not, stop and report it.
- **`--here` / `-h`:** stay in the current checkout — do not create a worktree — and confirm `my-command-tools state` reports `branch` equal to the PR's `headRefName`. If it isn't, stop and tell me rather than switching branches for you.

## Step 3 — Perform the review

- **Default:** dispatch a **fresh** agent (not a fork — it must not inherit this conversation's framing of the PR) via the `Agent` tool, with **`subagent_type: "mycommand-reviewer"`**, working in the worktree from Step 2. That definition already carries the reviewer's role and holds it to findings only — it ships without `Edit` or `Write` — so brief it with this PR's material and the rubric below, not with a restatement of what a reviewer is.
- **`--here` / `-h`:** do **not** use the `Agent` tool, and name no `subagent_type`. Apply the material, rubric, and required output shape below directly yourself in the current checkout. The caller chose this mode because this command is already running inside the fresh agent that should perform the independent review.

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

Whenever a phase of this command looks at more than one file:

1. **List every path, pattern, and probe first, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **After a compaction, continuation, or hand-off, `Read` every file the next edit pass will write, in one batch, before editing** (an `offset`/`limit` slice counts). `Edit` and `Write` reject a file this session has not read, and a summary or shell output does not count as a read. Re-running the rejected `Edit` cannot clear the error.
<!-- /include-block -->

<!-- include-block: shared/one-diff-call.md -->
**One diff call.** `my-command-tools scope --diff` returns every hunk with its line numbers, so read `diff.committed` and `diff.workingTree` off that result and open a file only when a hunk is not enough. There is no second diff call; a `PreToolUse` gate refuses one and explains why when it does.
<!-- /include-block -->

Review material:
- PR number, title, body, base branch, head branch, and URL from Step 1.
- Task: verify the PR does what it claims, and compare it against the existing codebase for discrepancies.
  - Read the actual diff in one call: `my-command-tools scope --diff --branch <headRefName>` from the Step 2 worktree, which returns every changed file's hunks with their line numbers already attached. Where the branch is not checked out, `gh pr diff <number>` is the single-call equivalent.
  - Check the diff against the PR's own title/description — does the code match what's claimed?
  - **Do not repeat a full run that already covers the PR's head commit.** Read `gh pr checks <number>`, and any passing sweep the extra context names with its commit. Report a failing check as a finding, and leave a pending one to CI. Run only the tests that settle a doubt about a specific finding. When nothing covers the head commit and the repo has no CI that runs its tests, run `my-command-tools verify --background` once and block on the `wait.blocking` command it returns (`my-command-tools verify --wait <verdict>`, sent as a foreground `Bash` call with `timeout: 600000`); never poll the report, which does not exist until the run is over.
  - Compare against surrounding code and this repo's own conventions (`AGENTS.md`/`CLAUDE.md`, existing patterns in touched files) for things that clash: inconsistent style, skipped repo-specific steps (e.g. a missing feature doc, an out-of-sync generated file), missed edge cases, dead code, anything the PR description doesn't mention but the diff does.
  - Fold in the extra context from `<command-args>` (if any) as additional review focus.
  - **The spec pass, when the repo asks for it.** Run `my-command-tools workflow` in the Step 2 checkout. When its `contract.review.format` is `buckets` and the diff touches, or the PR body links, a folder under `contract.spec.dir`, read that folder's `spec.md` and check every acceptance scenario and functional requirement against the code. Sort each mismatch into exactly one bucket:
    - **Intentional deviation** — the code departs from the spec on purpose, and the diff or PR body says why. Report it; never fix it.
    - **Minor finding** — the code falls short of the spec and should change. It is checked in Step 4 like any other finding.
    - **Spec gap** — the code is right and the spec is silent or stale. It is checked in Step 4 as an edit to that `spec.md`, on this branch.
  - The diff's file list is the enumeration the batched-discovery step above asks for: read those files and their neighbours in one turn. Walking the diff one probe per turn is the shape the one-diff-call rule above, and the gate behind it, exist to stop (ADR 0025).
- Required output shape: a short list of concrete findings, each with its file, line, and what would go wrong, or a single line stating none were found. After a spec pass, group them under `Intentional deviations`, `Minor findings`, `Spec gaps`, and other findings, and name an empty bucket as empty. The reviewer returns findings only: no fixes and no `/my-command:fb` line.

## Step 4 — Check, apply, and report

1. **Show me the findings verbatim.** In `--here` mode, emit your own in the same shape.
2. **Check every finding against the code before anything is changed.** This session does it, by opening the cited lines and enough around them to confirm or refute the failure the finding describes; batch the reads. A reviewer's confidence is not evidence. Sort each one:
   - **Valid** — the code does what the finding says, and changing it is right for this PR.
   - **Rejected** — the finding misreads the code, describes a case that cannot happen, contradicts the repo's conventions, or asks for work outside this PR. Write one line saying why.
   - An intentional deviation is reported and is neither.
   - When the code does not settle it, run the one test that would. If it is still unsettled, reject it as unconfirmed and say what would settle it.
3. **No valid finding: skip `/my-command:fb`** and go to (5).
4. **Otherwise fold the valid findings, and only those, into one `/my-command:fb` line**, a single imperative request that names every fix in full with its file and line, and show it to me:
   ```
   /my-command:fb fix the off-by-one in the pagination cursor at src/list.ts:42, and add the missing docs/features/review.md entry
   ```
   **A fresh agent applies it.** Dispatch one `Agent` with `subagent_type: "mycommand-delegate"`, in the foreground. It is neither the reviewer nor a fork of this session, and it does not carry the context that built the change. Its brief holds:
   - `Run` and that `/my-command:fb` line, with `--worktree <path>` in front of the feedback, naming the Step 2 checkout. Never add `--target`: the branch is already checked out;
   - `Work through absolute paths under that worktree. Do not create a worktree and do not call EnterWorktree.`;
   - *The handoff note* below, filled in. Start from the builder's note when this session has one. Otherwise write it from the PR and its commits, with `not known` where they do not say.

   `/my-command:fb` wraps `/my-command:task`, which implements, commits, then runs `/my-command:clean` and `/my-command:pr`, updating the **same** PR. When the agent returns, confirm with `my-command-tools state --cwd <path>` that its commits are there and nothing is left uncommitted, and take what was tested from its report, with the commit. Under `--here`, or with no `Agent` tool, run the line in this session with the `Skill` tool instead (`skill: "fb"`), without `--worktree` under `--here`.
5. **Tear down the Step 2 worktree yourself** (default mode only — `--here` made none, and a `--worktree` path belongs to the invoking run, so touch nothing), whether or not `/my-command:fb` ran. `/my-command:pr` does **not** remove it: it skips teardown for any worktree its session didn't create. <!-- include: shared/worktree-ownership.md -->**Remove a worktree through the same mechanism that created it.** One created by `git worktree add` or `my-command-tools worktree begin` is not owned by the session worktree tool merely because the session later entered it via `EnterWorktree({path})` — `ExitWorktree` refuses to remove it. Step back out with `action: "keep"`, then run `my-command-tools worktree end --branch <branch>` from outside the worktree; it re-verifies the branch reached origin before removing, so push rather than forcing if it refuses. If it refuses uncommitted changes, commit and push the ones that belong to the work, or leave the worktree and report its path. If it refuses because another live session still holds the worktree, stop and report the path as left in place — never force past a live lock. **Whatever removes the worktree, stop the processes rooted in it first.** `worktree end` does this itself, and `ExitWorktree` does not: a dev server or watcher started inside a worktree outlives the directory, and where the repo symlinks shared state into each worktree, a survivor writing through the dangling path can empty the shared store (ADR 0027). Run `my-command-tools worktree reap --path <worktree path>` immediately before `ExitWorktree({action: "remove"})`, and pass `--no-reap` to `end` only when a survivor is deliberate.<!-- /include -->
6. Report the verdict; what `/my-command:fb` applied, or that no finding was valid or none were found; **every rejected finding with its one-line reason**; and the PR. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

<!-- include-block: shared/handoff-note.md -->
### The handoff note

An agent that takes over a branch gets this note and the branch, and none of the earlier conversation. Keep the note under 60 lines, with these headings in this order. Write `none` under an empty one and `not known` for a missing fact. Never guess one.

- **Where:** the branch, the worktree's absolute path, the base, the merge target, the PR's number and URL, and who removes the worktree.
- **Asked:** the criteria word for word, or the path of the file that holds them, and the paths this work must not touch.
- **Built, and why:** what changed, by file, and each decision with its reason, including an approach that was tried and dropped.
- **Proved:** each check that ran, its result, and the commit it ran on, taken from the command's output. Then what was not run.
- **Open:** what is left to do, known gaps, and each finding already rejected, with its reason.

Three rules go with it:

- **One owner at a time.** Whoever sends the note makes no edit, commit or push on that branch until the receiver has returned.
- **A check covers only the commit it ran on.** The receiver reports what it ran on the final commit apart from what the note says ran earlier.
- **The branch wins.** The note is a starting point. Where it and the code disagree, go by the code and say so in the report.
<!-- /include-block -->

## Notes

- This command never merges or approves the PR — it only reviews, then fixes what it finds. Merging is a separate, human decision.
- This command doesn't post the review as a GitHub PR comment/review (`gh pr review`) — its output is the findings, the verdict on each, and the `/my-command:fb` line, shown to me and applied locally.
- If `--here` is used and the current branch has uncommitted changes unrelated to the PR, stop and tell me rather than mixing them into the review.

## Close the run in a text-only turn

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
