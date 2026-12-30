---
type: feature
title: god
description: Carry a plain-language task all the way to merged — /task, an independent /review, /mc on conflict, wait for CI, merge the PR into main, pull main, then check its own report and the deploy. No human in the loop.
tags: [command, workflow, git, merge]
timestamp: 2026-07-24
updated: 2026-12-30
dirty: true
---

# god

## Summary

`/task`'s pipeline plus the last mile. `/task` takes the criteria to an open
PR; `god` then has that PR reviewed by an agent that did not write it, makes it mergeable, gets it green, merges it into its
merge target — `main` by default, any branch under `--into` — and pulls that
branch into the local checkout. Before it reports, a separate agent checks the report's
claims and a script reads the deploy. Designed to run unattended —
invoking it is standing permission to merge this run's own PR.

## Flags / Parameters

Forwarded to `/task` untouched:

- `--here` / `-h` — no worktree; work on the current branch.
- `--worktree <path>` — the dispatcher's checkout; `/task` works there, the review runs in it
  too, and it is left standing.
- `--mc-worktree` — forwarded to `/task`: inside T3 Code, use MyCommand's own worktree.
- `--base <branch>` — the **cut point**: branch off `<branch>` instead of `main`.
  It says nothing about where the PR lands; use `--into` for that.
- `--add` / `-a <list>` — extra commands to weave into the `/task` run. Entries are
  forwarded untouched with one exception: a `ticket` entry is rewritten to invoke
  `/ticket --yes`. That is a guarantee, not a fix for a live prompt — an `--add`
  entry reaches [ticket](ticket.md) through `/task`, where it runs adopt-only and
  never creates, so the creation approval `--yes` skips is not on that path today.
  The flag is appended anyway because `god` never asks a question and the cost is
  asymmetric: a forgotten flag hangs an unattended run, a redundant one costs
  nothing. It does **not** reach `/ticket`'s `never` list, which refuses a
  forbidden transition whatever flags it is handed.

Set unconditionally on the `/task` invocation:

- `--sub` — `/task` runs `/clean` + `/pr` inline by default; `god` always asks for
  the subagent form, which keeps that stage's context off an unattended run. The
  finisher subagent runs those two commands and nothing else. Passing `--sub` / `-s` yourself is accepted and redundant.
- `--defer-checks` — on `/task`, `/review` and `/fb`, because `god` checks its own report at the end.

Owned by `god`:

- `--into <branch>` — the **merge target**: the branch the PR is merged into and
  the branch pulled at the end. Independent of `--base` and **never inherited from
  it** — `--base` is where the branch is cut, `--into` is where it lands, and a run
  that wants both states both (`--base release/2.0 --into release/2.0`). Omitted,
  the merge target is the default branch, so every invocation written before this
  flag behaves exactly as before.
- `--squash` (default) / `--merge` / `--rebase` — method handed to `gh pr merge`.
  Mutually exclusive.
- `--auto` — don't wait on CI; enable GitHub auto-merge and finish. Waits anyway when no
  required check runs the repo's tests. The `main`
  pull is skipped and the PR is reported as queued.
- `--fix <n>` — auto-repair rounds spent on red CI before giving up. Default `1`;
  `0` disables repair.
- `--no-review` — skip the independent review.
- `--defer-checks` — skip the claim check and the deploy check, and return as soon as the PR is
  merged and the target pulled. The report gives the merge commit and says both are not checked
  yet. The worktree step still runs, and leaves a checkout passed with `--worktree`. Set by a command that checks them itself, such as `/manage`; not typed.
- `--draft` / `-d` — **rejected**; a draft PR cannot be merged.
- Everything after the flags is the **task criteria**, passed to `/task` verbatim.

## Behavior

Preconditions come from the toolkit: `doctor` confirms `git` and `gh` are present, and
`state` records the starting branch and the **main checkout path** up front, because
`/task` tears down the worktree it creates before the merge stage runs. The **merge
target** is resolved once here too — `<branch>` from `--into`, or the default
branch — and the conflict test, the merge, and the final pull all act on that one
branch.

`/task` is then invoked with `--sub` and the forwarded flags. `--sub` gives `/clean` and
`/pr` to one finisher subagent.

**A dispatched run gives the build to a fresh agent.** When `god` is itself a subagent, such as a
`/dev` ticket or a `/manage` unit, it makes the worktree and hands `/task` to a
`mycommand-delegate`. The builder ends its report with a handoff note, and `god` works from that
note. The review, the CI wait and the merge then run in a small context. A `god` you type runs
`/task` in its own session, and so does one under `--here`. See
[ADR 0037](../adrs/0037-each-stage-of-a-ticket-gets-a-fresh-agent.md).

**The review is independent.** Once the PR is resolved, and unless `--no-review`, `god` runs
[review](review.md) inline in its own session. That dispatches a separate
`mycommand-reviewer`. `god`'s session checks each finding, and a fresh agent applies the valid
ones through [fb](fb.md), starting from the handoff note. The finisher
never reviews: it has just run `/clean` and `/pr` on the branch, it is on the cheap tier, and it
has no `Agent` tool to dispatch a reviewer or a verifier with. `/review` normally makes its own
worktree. When the branch is still checked out (`--here`, a dispatcher's `--worktree`, a T3 Code
worktree) it works in that checkout instead. A review that cannot run does not stop the run: the
closing report says the merge was **unreviewed** and why.

A `/task` run that produced no changes ends the whole
command — no PR, no merge.

The merge stage re-resolves the PR from `gh` and refuses any PR whose head is not
this run's branch. Its base is then made true: `/pr` opens every PR against the
default branch by design and is left untouched as the PR wrapper, so a PR whose
base is not the merge target is retargeted with `gh pr edit <number> --base
<merge target>`. That happens before the conflict stage, because `/mc` resolves a
branch's base from its own open PR. Conflicts are detected locally with
`git merge-tree --write-tree <merge target> <branch>` (GitHub's `mergeable` is
lazy and reports `UNKNOWN` for fresh branches) and delegated to `/mc -t <branch>`;
a branch `/mc` lands in its 🔴 list stops the run. Checks are watched with
`gh pr checks --watch --fail-fast`, and a red result spends up to `--fix <n>`
rounds of `/fb` against the failure log before stopping, each in a fresh agent that gets the handoff note. The merge is
`gh pr merge` with the chosen method and no `--delete-branch` — the PR's base is
already the merge target, so nothing extra is passed — falling back to `--auto`
when GitHub blocks on pending checks and looping back to the conflict stage once
if the merge target moved underneath. Finally the merge target is checked out and
fast-forward pulled in the main checkout, and the branch retired with
`my-command-tools cleanup --branch <branch>`. That is a verb rather than a
`git branch -d` because both halves of the hand-run form fail on states this stage
produces: a squash merge leaves the branch with no commits on the target, so git
calls it unmerged and refuses, and GitHub's auto-delete has usually already taken
the remote ref, so deleting it again errors. The verb decides each half against the
merged PR and reports which was already done.

**Nothing merges without a passing full run on the exact commit being merged.** That is green
CI whose checks run the repo's tests. Where the repo has none, it is one full local `verify` on
the PR's head, reusing `/task`'s when it ran on the same commit. `--auto` skips the wait only
when a required check runs the tests, because GitHub merges at once without one.

`/task`'s verify verdict does not stop the run. It is advisory, so a red verdict
merges once CI is green, and the closing report names it as **merged red** with
its tier and round count. That is what lets `/manage` list red merges for a human.

**The report is checked before it is sent.** `god` drafts it to a file, and a fresh read-only agent
compares it with a record of what the run's calls returned. Each claim the record does not back is
checked, removed or reworded, in one round. When the merged code turns out to be wrong, the report
says so and gives a `/god` command to copy, which must reproduce the problem before it changes
anything. `god` never starts it. When the check cannot run, the report says the claims were not
checked.

**The deploy is read from GitHub.** `my-command-tools deploy-check` waits until five minutes after
the merge and reports the deploy as passed, failed with the failed step, replaced by a newer one
that contains the commit, still running, or not checked. Nothing is called live without that
answer. A queued PR, a repo with no deploy workflow, and a branch that does not deploy take one
line. Neither check blocks or undoes the merge. See [Checking a run's claims and deploy](../specs/run-checks.md).

**The worktree goes last.** `/task` removes a worktree it made, but leaves a T3 Code worktree, and
the later steps still use it. After a confirmed merge, `god` removes the one this run worked in as
its last action before the report, in one call from the main checkout. Then it deletes the local
branch, which git keeps while a worktree holds it. `worktree end` stops leftover processes such as
dev servers and spares the session itself. It accepts a branch GitHub already deleted when the
worktree is on the merged PR's final commit.

The report says the worktree was removed, or which case kept it:

- Nothing merged: the PR is queued, the run stopped, or there was no change. An empty worktree that
  `god` made for a builder is removed with its unpushed branch, so the ticket can run again.
- It came in with `--worktree`. The command that made it, such as `/manage`, removes it.
- It has uncommitted changes or a later commit, or its PR could not be read. `god` never forces it.
- There was none left to remove, as with `--here` in the main checkout.

It goes even when another command such as `/dev` started the run. That command carries on from the
main checkout. In a test, a Claude Code session whose folder was deleted had one shell call refused
and then worked as before.

For a T3 Code worktree the report adds that another message in the same thread can bring the folder
and the branch back. This was seen once, on PR #236. T3 Code appears to recreate them because the
thread is still tied to them, which is not confirmed.

Four situations stop the run rather than being driven through: an unresolvable
`/mc` conflict, CI still red after the repair budget, a diverged local merge
target, and a PR that isn't this run's. Nothing is ever merged with `--admin`, the
merge target is never pushed to directly, and nothing is force-pushed. A refused merge or remote-ref
deletion is final — it is surfaced, not re-expressed through `gh api`; `cleanup`'s
remote half is the second place that can fire.

## Related

- Command source: `src/commands/god.md`
- Wraps: [task](task.md) — which itself chains [clean](clean.md) and [pr](pr.md)
- Chains: [review](review.md) for the independent review, [mc](mc.md) for conflicts, [fb](fb.md) for CI repair
- Specs: [Adding a command](../specs/adding-a-command.md), [Checking a run's claims and deploy](../specs/run-checks.md)
