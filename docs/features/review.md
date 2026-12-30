---
type: feature
title: review
description: Independently review an open PR against the codebase, check each finding, then apply the valid ones via fb.
tags: [command, workflow, git]
timestamp: 2026-07-22
updated: 2026-12-29
dirty: true
---

# review

## Summary

Reviews an open PR with an independent agent — no prior investment in the PR's
approach. By default the command spawns that fresh reviewer; `--here` means the
current agent is already fresh and performs the review itself. The reviewer
verifies the PR does what it claims, compares the diff against the surrounding
codebase for discrepancies, and hands back
findings only. The session that dispatched it checks each finding against the code,
folds the valid ones into one `/fb` line, and applies it by invoking [fb](fb.md), which chains into [task](task.md), `/clean`,
and `/pr` — updating the same PR.

In T3, Codex reuses the matching checkout for an existing PR and leaves it to its owner. The reviewer inherits the session model. Review passes the model and any verification gaps back to its caller.

## Flags / Parameters

- `--target` / `-t <PR-number-or-branch>` — review this PR/branch instead of the
  one associated with the current branch. Accepts anything `gh pr view` does
  (PR number, branch name, PR URL).
- `--here` / `-h` — review the current branch's PR directly in the current
  checkout: no worktree and no new review agent. This expects the command to
  already be running inside a fresh, independent agent. Ignored (with a note)
  if `--target` is also given. Requires the current checkout to already be on the
  PR's `headRefName` with no unrelated uncommitted changes — either mismatch is a
  stop, not a checkout.
- `--worktree <path>` — the PR's branch is already checked out at `<path>` and the invoking
  run owns it. A fresh reviewer still does the review; nothing is created or torn down.
  Set by [god](god.md), not typed.
- `--defer-checks` — added to the `/fb` line, so the command that invoked this one makes the
  [claim check](../specs/run-checks.md). Set by [god](god.md), not typed.
- Anything left after flags is extra review context/focus passed to the reviewer.

## Behavior

Resolves the target PR via `gh pr view`; an unresolvable `--target` or a current
branch with no open PR is a stop, never a guessed branch or a newly opened PR. By
default it checks the branch out in a
fresh worktree with `worktree begin --branch <headRefName> --existing --bootstrap`
and dispatches a **fresh**
(non-fork) agent to review it. With `--here`, it stays in the current checkout and
the current agent runs the same review rubric directly, without spawning another
agent. The review reads the diff, checks it against the PR's own description, runs
only the tests that settle a doubt about a finding, and compares against
existing conventions. Its report is findings, or a line saying there are none.

**A finding is a claim until it is checked.** A reviewer can misread code, and applying a wrong
finding turns that into a code change. So `/review` shows the findings verbatim, then opens the
cited code for each one. A valid finding goes into one `/fb` line. A rejected one is listed in
the final report with a one-line reason. When none are valid, `/fb` is skipped. Otherwise
`/review` runs the line via the `fb` skill with `--worktree <path>` naming that
checkout, so the fix lands on the PR's branch even when the session is standing
elsewhere. That `fb` run is always **inline**, never handed to another agent: the
independence a spawned agent buys belongs to the review itself and was already
spent, while applying known findings is ordinary work on the branch. It never merges or approves the PR, and never posts a GitHub PR
review/comment — its only output is the findings, the verdict on each, and the `/fb` line it applies.

The review does not repeat a full test run. It reads the PR's checks, and any passing sweep
the caller names, and runs a full `verify` only when nothing covers the PR's head commit and
the repo has no CI that runs its tests.

When the repo's workflow contract sets `review.format` to `buckets` and the PR touches
or links a spec folder, the review also checks every acceptance scenario in that
`spec.md` against the code and sorts each mismatch into one bucket. An intentional
deviation the PR justifies is reported and left alone. A minor finding is
checked like any other. A spec gap is checked as an edit to `spec.md` on the PR's
branch. See [Command toolkit](../specs/command-toolkit.md#workflow-contract).

In default mode `/review` removes its own worktree at the end, clean PR or not:
[pr](pr.md) tears down only worktrees its own session created, and one entered via
`EnterWorktree({path})` can only be left with `action: "keep"` — so `/review` steps back
out and removes it with `worktree end --branch <headRefName>`. Under `--here` there is no
worktree to remove and the checkout is left alone. Either way the run closes with a
text-only turn carrying the verdict, what `/fb` applied or that nothing needed it, the rejected findings, and
the PR.

## Related

- Command source: `src/commands/review.md`
- Applies findings via: [fb](fb.md), which wraps [task](task.md) and chains into
  [pr](pr.md) for the actual PR update
- Run by: [god](god.md), in its own session after `task` returns, so the reviewer is
  separate from the finisher that cleaned the branch and opened the PR
- Spec: [Adding a command](../specs/adding-a-command.md)
