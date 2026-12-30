---
type: feature
title: fb
description: Implement a feedback request — a thin wrapper around task, current branch by default or a worktree of an existing branch.
tags: [command, workflow, git]
timestamp: 2026-07-15
updated: 2026-12-29
dirty: true
---

# fb

## Summary

Applies a plain-language feedback request. Thin wrapper around [task](task.md):
by default it works on the current branch (via `/task --here`), or targets an
existing branch in a fresh worktree.

Codex in T3 reuses an available checkout of the target branch. Feedback removes only a checkout it created and passes task models and verification gaps back to the caller.

## Flags / Parameters

- `--target` / `-t <branch>` — apply the feedback onto **existing** `<branch>` in a
  fresh worktree, instead of the current branch.
- `--worktree <path>` — the workspace was already made by the dispatcher; make none,
  work through absolute paths beneath it, pass it to `/task` as `--worktree <path>` in place
  of `--here`, and leave it standing.
- `--no-implement` — implement nothing; passed straight through to `/task --here`, which
  skips its Step 2 and runs lint, the verify loop, `/clean` and `/pr` over the work the
  branch already carries. Composes with both modes. The feedback text becomes what the
  verifier should prove and is optional — with none, the verifier infers intent from the
  diff and the PR body. With `--no-verify` as well, the run is `/clean` and `/pr` alone.
- `--defer-checks` — added to the `/task` call, which then leaves the
  [claim check](../specs/run-checks.md) to the command that dispatched this run. Not typed.
  Without it `/task` checks its report, and `fb` passes those statements on unchanged.
- Everything after the flags is the **feedback text**.

## Behavior

No flag: feedback is applied on the current branch through `/task --here`; if that
branch is the default branch, `/task` creates a feature branch in place. With
`--target`, `worktree begin --branch <branch> --existing --bootstrap` checks that
branch out in a worktree — the `--existing` flag is what keeps it from creating a new
branch over work that already exists, and a `branch does not exist locally or on
origin` error is a stop, never a reason to create one — and the feedback is applied
there, then cleaned and PR'd like a normal task run. On a branch whose PR already has CI that
runs the tests, `task` runs only the tests covering the feedback and leaves the full run to CI.
If Git reports that the branch is already owned by a worktree, `fb` does not retry the same
creation or force-remove the owner: it resolves the existing worktree list, validates that
checkout when it is the target, and stops when another live session owns it.
That worktree is `/fb`'s to remove once `/task` reports the PR: [pr](pr.md) skips teardown
for any worktree its session didn't create. Same-repo runs step out with `ExitWorktree`
(`action: "keep"`, the only action allowed for a worktree entered by path) and finish
with `worktree end --branch <branch>`. Cross-repo runs never enter it — a new session in
the target repo is preferred, and otherwise all work goes through absolute paths under
the reported `path` and teardown runs from outside. Either way `worktree end` re-verifies
the branch reached origin first.

The edge cases in this paragraph (a missing branch, a branch another worktree holds, a
cross-repo target, a refused teardown) are not in the command body. `/fb` reads them from
`~/.claude/my-command/references/fb.md` (source `src/references/fb.md`; Codex
`skills/fb/references/edge-cases.md`) only when one of them happens, so a clean `--target` run
loads none of it. See
[Commands as skills](../specs/commands-as-skills.md#reference-files-give-commands-the-same-gain).

`--no-implement` lives on `fb` rather than `task` because `task` can only cut a new branch
or stay on the current one, and verifying existing work means checking an existing branch
out into a worktree — which `--target` already does, teardown included. `task`'s `hasWork`
check is the only guard: a branch with commits is cleaned and its PR updated, which is what
publishes the screenshots the verify loop recorded, and a branch with none stops without an
empty PR. The flag changes what `task` does inside the worktree, not who removes it.

## Related

- Command source: `src/commands/fb.md`
- Wraps: [task](task.md)
- Spec: [Adding a command](../specs/adding-a-command.md)
