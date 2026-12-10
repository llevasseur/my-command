---
name: mc
description: Merge each pull request's own base branch into its head branch, resolve conflicts, verify, and push.
---

# Merge Each Branch's PR Base

Parse `--here` / `-h`, `--target <branch>` / `-t <branch>`, or default to every same-repository open PR, whatever branch each one bases off. Announce the mode. Target mode does its merge in an isolated worktree; the other two modes work in the current checkout.

**The branch to merge in is resolved per branch, from that branch's own open pull request — never assumed to be the default branch.** Ask the forge for the head branch's open PR and read its base branch off the answer; with the GitHub CLI that is `gh pr list --state open --head <branch> --json baseRefName --limit 1`. A branch with no open PR falls back to the repository's default branch, and that fallback is the only case where the default branch is the right answer. Wherever the steps below say the base, they mean the value resolved for the branch being processed — a different value per branch in the all-PRs mode, and a remote-tracking ref (`origin/<base>`) at merge time, so a base with no local branch still works and nothing local has to be fast-forwarded.

Merging anything other than a branch's own base is the defect this rule exists to prevent: a pull request stacked on another feature branch that gets the default branch merged into it conflicts against changes that were never in its base, and the resolution is discarded when the stack lands. Announce each branch's resolved base and where it came from before merging it.

1. Use `my-command-tools doctor` and `state` when available to confirm the
   repository and record the starting branch. For the current-branch and all-PRs
   modes, require a clean working tree after first checking for an in-progress
   merge; finish only a pending merge that exactly matches this invocation.
   Target mode skips that requirement — it never touches this checkout, so
   uncommitted work here stays exactly as it is. A pending merge matches only when
   it is this branch's resolved base merging in, so resolve the base before
   comparing — not against the default branch.
2. Discover the remote default branch (the fallback base) and fetch all remotes.
   The fetch is unconditional, because every base is read through its
   remote-tracking ref. **Fast-forward the local default branch only when a branch
   in this run actually resolved to it**, and then only in the current-branch and
   all-PRs modes; stop if local history diverged, which blocks just the branches
   whose base is the default branch. A non-default base is never checked out or
   fast-forwarded — it is merged from its remote-tracking ref. Target mode does
   none of this and leaves every local branch alone.
3. Resolve the branch list, pairing each branch with its own base. **List every open
   pull request without filtering by base** — filtering to the default branch drops
   every stacked pull request silently, and the listing already reports each PR's
   base branch, which answers the resolution for all-PRs mode in one call. Exclude
   forks. Where one listed PR's base is another listed PR's head, merge the lower
   branch first so the upper one merges a base that already carries it. In target
   mode, confirm the branch exists locally or on the remote and stop if it does not
   — do not create a tracking branch by hand, since step 3a checks it out for you.
   - 3a. **Target mode only.** Check the branch out into its own worktree —
     `my-command-tools worktree begin --branch <branch> --existing --bootstrap`
     when the toolkit is available, otherwise `git worktree add`. Checking out an
     **existing** branch is the safe part: creating a new one would abandon the
     work you are merging into. Do not move the session into the worktree; run
     every git call against it (`git -C <path>`) and read and edit conflicted
     files under that path, because this workflow is often a step inside another
     one and relocating would move the ground under its caller. If the branch is
     already held by another worktree, inspect the registered list and use that
     checkout rather than forcing or removing it. If a previous run left a merge
     in progress there, finish it rather than aborting.
4. For each branch, pull it with `--ff-only`. In target mode the worktree checks out the local branch, which can be behind its remote, so fast-forward it instead with `git -C <path> merge --ff-only origin/<branch>` before merging anything; if that fails because the branch diverged from its remote, stop and report it rather than merging onto a stale branch. Then merge **that branch's own base** from its remote-tracking ref with a merge commit, and resolve conflicts one file at a time. The incoming side of every conflict marker is that base, which is another feature branch for a stacked pull request rather than the default branch. Preserve both sides' intent; regenerate lockfiles, generated indexes, and snapshots instead of hand-merging them, taking the incoming base's version first.
5. If a conflict is genuinely ambiguous, abort that branch's merge and report it for a human. Never leave a branch mid-merge.
6. Run `my-command-tools verify --fast` when available — in target mode with the
   worktree as the working directory, or it grades the wrong checkout, and treat
   a failure caused by an uninstalled dependency there as environment rather than
   as your resolution. When it reports no recognized verification gate to run,
   that is not a pass: fall back to the repository's own documented gates, such
   as its test command, because a clean textual merge can still combine the two
   sides into code that fails. Then push without force.
7. Finish. The current-branch and all-PRs modes return to the starting branch.
   Target mode has nothing to return to and instead removes its worktree from
   outside it (`my-command-tools worktree end --branch <branch>`), on every exit
   path including the aborted one. That removal is refused while the branch has
   commits the remote lacks: push them, or if they predate this run leave the
   worktree in place and report its path — never force it away. Report clean
   merges, resolved conflicts with file names, and human-blocked branches, **naming
   the base each branch was merged with** and marking the ones that fell back to the
   default branch for want of an open pull request.

Use `git merge-tree --write-tree origin/<base> <branch>` for conflict prechecks — against the base that branch's own pull request names, since a precheck against the default branch answers a question nobody asked for a stacked pull request — rather than GitHub's lazy mergeability state. The base is read, never chosen: it comes from the branch's open pull request, and the only substitute is the default branch for a branch that has none. Never rewrite history, stash user work, or discard a side merely to compile.

## Git call shape

- Issue a command that may need approval as its own shell call — fetch, config,
  and the branch-lifecycle operations steps 2-4 depend on: checkout/switch, pull,
  and remote-branch inspection. Folding one into a chain escalates approval to the
  whole compound command and costs a turn plus a retry. Put status output, pipes,
  and follow-up verification in separate read-only calls.
- A classifier refusal is not evidence that repository protections should be
  weakened. Inspect the refused command first; when the intended operation is
  safe and the refusal looks incidental to the command's shape — an over-broad
  chain, pipe, or extra flag — retry only the smallest exact command, never a
  permission-settings change.

## Closing turn

Close the run in a text-only turn: one final message carrying text and zero tool
calls, sent after the last tool call returns rather than alongside it. A run's
outcome is recorded only from a message with no tool call in it, so ending on one
— or bundling the report into one — records no outcome at all. Every ending owes
that turn, including one that stops early, is blocked or refused, or hands work
back to an invoking workflow.

Which turn that is depends on how this run was invoked, and there are exactly
three cases. Invoked directly by the user, this is the outermost run and it
closes in a text-only turn as above. Invoked inline by another command in the
same session, as a step of that invoker's own pipeline, it hands back without
spending a text-only turn: the report and the return marker go out as text in
the same message that carries the invoker's next tool call, so the turn
continues into the invoker's next step instead of returning control to the user.
A text-only turn there ends the whole assistant turn and strands every step the
invoker still owes, which is how a live pipeline comes to read as abandoned.
Dispatched as a subagent, it closes in its own text-only turn like an outermost
run, because its final message is a report to the parent session rather than a
turn in the parent's conversation. The return marker is written exactly once in
all three cases, alone on the last line of the message that hands control back —
never weakened, deferred to a later message, or dropped because the turn
continues.

Anchor that turn before the first tool call: put "close the run in a text-only
turn" in the todo list as its own final item, because the todo list is live
session state that a compaction carries forward and this prompt is not. Resolve it in the same tool-call turn as the run's last piece of real work,
so the list is already clean when that turn returns and the only thing left
to do is speak. Never leave marking it as a call of its own after the work
ends: a run whose last scheduled action is a bookkeeping tool call ends on
that call — the mark lands every time, and the message meant to follow it
never arrives. A
compaction boundary is a checkpoint, not an ending — a recap prompt, a
background-task notification, or a session-continuation preamble each mean the
run is still owed its turn, so answer in text alone, say where the run stands,
and restore the todo item if it did not survive. Each side of a boundary
records its own standing, because a run split across two transcripts is two
runs to the record. Every message from the
user opens a task in the same transcript, and only a reply carrying text
and no tool call closes it, so answer a mid-run question, correction, or
recap in text before returning to tool calls. A reply to another session is
not that turn either: SendMessage is a tool call, so send the reply, let it
return, then close in text alone.
