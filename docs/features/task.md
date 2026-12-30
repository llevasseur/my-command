---
type: feature
title: task
description: Carry a plain-language task from criteria to an open PR — isolated worktree, bootstrap, implement, verify, then clean + PR.
tags: [command, workflow, git]
timestamp: 2026-07-15
updated: 2026-12-30
dirty: true
---

# task

## Summary

Takes free-text criteria and drives the whole pipeline: set up an isolated
branch/worktree, bootstrap it, implement, verify, then run `/clean` and `/pr` —
inline in the calling session by default, or in one fresh subagent with `--sub`.
The end goal is always an open PR.

In T3, Codex adopts the thread’s worktree or hands off before starting a new branch. Use `--mc-worktree` for a separate checkout outside the diff panel. The report carries model and fallback details through the handoff to the caller.

## Flags / Parameters

- `--here` / `-h` — no worktree; work on the **current branch**. If `state` reports
  `onDefaultBranch`, a `<type>/<kebab-summary>` branch is cut in place first and
  reported — never implement on `main`.
- `--worktree <path>` — the workspace already exists and belongs to the dispatcher.
  No `worktree begin`, no `EnterWorktree`, no Step 1.5; every toolkit verb takes
  `--cwd <path>` and every file path is absolute beneath it, and teardown is skipped
  so the path is reported as still standing. Set by `/manage` and `/work` when they
  dispatch a unit, so the subagent never has to make a worktree from a repo root.
- `--base <branch>` — branch off `<branch>` instead of `main`, and open the PR against
  it. Ignored with `--here`.
- `--mc-worktree` — inside T3 Code, make the worktree with `my-command-tools worktree begin`
  instead of moving the thread into a T3 worktree. See [Running inside T3 Code](../specs/t3-host.md).
- `--spec <dir>` — build from a spec folder the team's spec tooling wrote. Its
  acceptance scenarios are the criteria and its `tasks.md` is the plan. The run
  stops while `[NEEDS CLARIFICATION]` markers remain. Under a `stacked` workflow
  contract the spec branch is the base and the PR targets it. See
  [Command toolkit](../specs/command-toolkit.md#workflow-contract).
- `--draft` / `-d` — open the resulting PR as a draft (passed through to `/pr`). Does
  not preserve the worktree; teardown still runs.
- `--sub` / `-s` — run the `/clean` + `/pr` stage in one fresh subagent. Off by
  default: the only subagents are then Step 2.6's verifier and Step 3's claim checker.
- `--no-verify` — skip Step 2.6's check against the running app.
- `--defer-checks` — skip the claim check, because the caller checks this run's report later.
  Passed by `/god`, `/manage`, `/work` and `/dev`, directly or through `/fb` and `/review`; not typed.
- `--no-implement` — the mirror of `--no-verify`: skip Step 2 and implement nothing.
  Steps 1, 1.5, 2.5, 2.6, 3 and 4 run unchanged over what the branch already carries.
  The criteria become what the verifier should prove and are optional — Step 2.6 hands
  them to the verifier as the intent to demonstrate, or lets it infer intent from the
  diff and PR body when none were given. Step 3's `hasWork` check stays the only guard
  against an empty PR. Normally reached through [fb](fb.md) `--no-implement`, since only
  `fb --target` checks an existing branch out into a worktree; `task` can only cut a new
  branch or stay on the current one. With `--no-verify` as well, the run is `/clean` and
  `/pr` alone. Teardown ownership does not change.
- `--add` / `-a <list>` — comma-separated `command + prompt` entries to weave extra
  commands into the run; the leading token names the command, the rest is its prompt.
- Everything after the flags is the **task criteria**.

## Behavior

Default: `worktree begin --bootstrap` (which fetches first, so the branch lands on the
freshest `origin/main` rather than a stale local ref) then `EnterWorktree` at the path it
reports, implement against the criteria with targeted tests, `commit` in logical
commits, `verify` the repo's own gates once, then clean + PR + teardown.

**One full sweep per change.** While code is changing, only the tests that cover the change run;
a risky change or a bug that is hard to reproduce is checked as much as it needs. One full
`verify` runs at the start of Step 3, after the last code change and before the PR, and names
the commit it passed on. A later step reuses it while the code is unchanged. Once the branch has
an open PR whose checks run the repo's tests, which is the case for an [fb](fb.md) after a
review, targeted tests are enough and CI does the full run. A repo with no such CI gets one more
full sweep after the last fix. The rule lives in `src/shared/full-sweep.md`.

The entry call is **prescribed rather than left to the run**: `EnterWorktree({path:
"<absolute path>"})`, with the path copied byte for byte from what `worktree begin` printed
— an existing checkout entered, never a new one requested by `name`, and never a relative or
reconstructed path. Left unstated, every such call in one recorded window was refused, 3 of
3, and each run independently reinvented the same absolute-path workaround. The tool is not
banned, because the `path` form demonstrably works; it is simply spelled out so the first
call is the right one, and a refusal is read as a statement about how the worktree was made
rather than something to retry. Teardown is decided with entry for the same reason.

Teardown removes the worktree whether or not
the PR is a draft — the branch is on origin either way. A worktree `worktree begin` created
is not the session tool's to remove, so both paths end in
`worktree end --branch <branch>` run from outside it, which re-verifies the branch reached
origin: same-repo, `ExitWorktree` with `action: "keep"` steps the session back out first;
cross-repo, the session was never inside it. A refusal there means HEAD is ahead of origin —
push and re-run rather than forcing, and never route around it with `discard_changes`, which
throws away the commits the refusal is protecting. Never
implements or commits on `main`; `commit` refuses the default branch outright.

The deterministic plumbing runs through the [command toolkit](../specs/command-toolkit.md)
rather than ad-hoc `git` calls, which is also where the guards live: staging is always an
explicit path list, so carryover files from a shared worktree or dirty checkout stay put
instead of riding along.

Discovery is a step of Step 2 rather than a habit the agent has to recall: the shared
`batched-discovery` snippet makes every implement phase enumerate its paths first, send the
whole enumeration as parallel read-only calls in one turn, read each file once at the targeted
region, and — after a compaction or continuation — re-`Read` the files the next edit pass will
write, because `Edit` rejects a file the *session* has not read no matter what the summary
carries. `check-commands.sh` invariant 8 keeps the snippet in every command that sweeps files.
Read-only probes that can legitimately miss handle that one
nonzero exit explicitly and quote program-owned globs for zsh. Relative commands are rooted
in the latest toolkit state/worktree result; missing paths trigger one cwd/worktree
re-resolution rather than a blind retry. Dev servers and watchers run in the background with
startup logs and a bounded harness wait — never a foreground two-minute timeout or a
resource-burning `until …; do :; done` loop.

Step 2.5 runs the repo's anti-slop lint between implementing and cleanup, and unlike its
previous home it can act on what the lint says. `/clean` carried the check but is barred from
changing code, logic, or behavior and from adding comments, so a finding about a name or a
dead branch had nowhere to land — the signal arrived and was then dropped. Step 2.5 may
change code to clear a finding, and it then runs the tests that cover those fixes; Step 3's
sweep covers the rest. The gate on running at all is unchanged and still the script's existence: no
`lint:anti-slop` in the repo root `package.json` and the step is skipped and reported as
skipped, never made runnable by adding the script, installing a plugin, or editing lint
config. Scope is this run's own changes — a finding on a line the run never touched is named
in the report rather than fixed, so the diff stays the task's.

**A repo with a feature map gets it used and kept true.** Step 2.6 hands the verifier the files
in `docs/verify/features/` that match the change, as [verify](verify.md#the-feature-map)
describes. When the change alters how a mapped feature is reached, driven or proved, Step 2
updates that file in the same PR, and a new user-facing feature gets its own file and index
row. A step the verifier could not follow, because Step 2.6 was skipped, is marked **Not
checked** in the file. A repo with no map runs as before, with at most one line in the report
suggesting `/task-bootstrap`.

Step 2.6 ends by recording the verifier's screenshots, and **every one needs a label and a
sentence before it can be recorded.** The run saves the verifier's replies to a file and passes
it to `shots record --saw-file`, so each `saw:` line arrives as written rather than retyped. In
one run the verifier read back 27 screenshots, the run retyped 12 of them, and 15 went onto the
PR with no caption. `shots record` refuses while an image has no line and names each one by its
path in the shots folder, where the run opens it, looks, and writes the line. A green round on a browser
tier also leaves one video of the whole feature, which `/pr` publishes; see
[The clean pass video](verify.md#the-clean-pass-video). Under `--sub`,
Step 3 hands the same file to the finisher, so a `shotsUnlabelled` pass in `/pr` starts from
the verifier's own words.

In Claude Code, delegation is opt-in. Step 3 runs `/clean` then `/pr` inline in the calling session unless
`--sub` is given, in which case both go to **one** fresh subagent — never one each, so
`/pr`'s description picks up whatever `/clean` touched without a second handoff. That
subagent runs on the cheap tier: it reshapes comments under a rule `/clean` already
states and writes a description from what is on the branch, rather than deciding any of
the work itself. The
commands, their order, and teardown are identical in both modes; only the execution locus
moves, and a Step 0 added command scheduled at that point runs wherever the pair does —
its own prompt, not this command, decides the order. `--sub` buys a fresh
context (both commands re-derive their inputs from git, so nothing is lost by shedding the
implementation's file reads) at the cost of a handoff, which is why [god](god.md) always
sets it. The finisher runs those two commands only; `god`'s review is a separate step. Teardown never belongs to the
subagent: [pr](pr.md) skips it whenever an invoking command owns it — dispatched as a
subagent and inline alike — and Step 3 removes the worktree itself once the pair returns.

**On Codex, `$task` always uses the finisher,** with or without `--sub`, and runs it on the
newest Luna. Its verifier runs on the newest Terra, and coding stays on the main thread's
model. The report names the models used. See
[Codex model families](../specs/subagent-definitions.md#codex-model-families).

**Criteria can put a check between `/clean` and `/pr`.** It runs once `/clean`'s edits are
committed, and the PR waits until it passes. It runs again before any later `/pr` in the same
run. The pair then runs inline even under `--sub`, because the finisher implements nothing.
[correct](correct.md) uses this to prove its checks on the cleaned code.

Step 3 is gated on the run having produced something: `state`'s `hasWork` answers it in
one call — with `--base <ref>` when the run didn't branch off the default, since otherwise
it is measured against the wrong base — counting this run's commits and tracked edits
while deliberately excluding
untracked strays. When it comes back false the command skips `/clean` and `/pr` entirely,
tears the worktree down, and reports that the criteria were already satisfied — no push,
no empty PR. Conditional criteria ("do X if it isn't already the case") therefore
terminate without inventing edits. `worktree end` refuses a branch that was never pushed, so on
this path alone, with a clean tree, teardown uses `--force` and deletes the empty branch. A
worktree with a commit or any changed file stays. On every path, `worktree end` also refuses
uncommitted changes: `/task` commits the ones that belong to the work, or leaves the worktree and
reports its path.

**The report's claims are checked in Step 3,** after `/pr` and before the teardown. A fresh
read-only agent compares the draft with a record of what the run's calls returned, and each claim
the record does not back is checked, removed or reworded, in one round. The PR is still open, so
when the check shows the code is wrong, `/task` fixes it once on the same branch and updates the
PR. This happens whether a person starts `/task` or `/fb`, `/docs`, `/truncate` or `/improve` does. See
[Checking a run's claims and deploy](../specs/run-checks.md).

A T3 Code worktree is left standing. T3 does not remove it when the thread is deleted, so the
report gives its path and says to remove it by hand.

Step 4 is the terminal report. The proxy records `- done: <outcome>` only from an assistant
message that carries text and no tool call, so a run that ends on a tool call — or bundles
its report into one — records no outcome and reads as interrupted. Every exit routes
through Step 4, not just the shipped one: no-change, still-failing verification, blocked,
refused, abandoned. `--sub` does not move it, because the subagent's report is not the
calling session's message. Step 1 anchors it by putting the closing turn in the todo list
as its own final item before the first tool call — the todo list survives a compaction
that drops this prompt. That anchor is resolved **in the same tool-call turn as the run's
last real work**, not as a bookkeeping call after it: the earlier wording asked for the mark
to be the run's final tool call, and across four recorded buckets the mark landed every time
while the message that was supposed to follow it did not. An instruction whose terminal step
is a tool call ends on a tool call, so the affordance is gone rather than restated — the list
is already clean when the work's last turn returns, and the only thing the run has left is to
speak. A compaction boundary is itself a checkpoint rather than an
ending: a recap prompt, a background-task notification, or a continuation preamble each
get answered in text alone, saying where the run stands, because a session is likeliest to
die just after a compaction and that answer is often the only outcome it ever records — and
each side of the boundary records its own standing, since a run split across two transcripts
is two runs to the record. A reply to another session is not the closing turn either: a
message-sending call is a tool call, so a run whose whole job was answering another agent
still owes a text-only turn of its own.
Both halves live in one shared snippet, `src/shared/closing-turn.md`, that every command
carries, and the Stop hook asks once for a missing `RETURN /<command>` line. "Complete" is still reserved for an
existing PR plus finished worktree teardown; a run that stops earlier reports the stop
accurately and points to `/revive <thread id>` when its proxy thread id is available.

## Related

- Command source: `src/commands/task.md`
- Chains: [clean](clean.md), [pr](pr.md); wraps into [fb](fb.md), [god](god.md)
- Resumed by: [revive](revive.md), when a run is interrupted before reaching its PR
- Spec: [Adding a command](../specs/adding-a-command.md), [Command toolkit](../specs/command-toolkit.md) for the workflow contract
