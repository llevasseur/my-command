---
name: review
description: Independently review an open pull request, produce actionable feedback, and apply validated findings on its existing branch.
---

# Review and Apply Feedback

Parse `--target <PR-number-or-branch>`, `--here`, `--worktree <path>`, `--defer-checks` (add it to the `$fb` request, so the invoking workflow checks the claims instead), and optional focus. Resolve the PR with `gh`; never approve, comment on, or merge it.

1. With `--worktree <path>`, the PR's branch is already checked out there and the invoking run owns it: confirm the branch, work by absolute path, create nothing, and tear down nothing. Otherwise, unless valid here mode targets the current branch's PR, fetch and use a fresh existing-branch worktree under `.codex/worktrees/`. Address that checkout by the absolute path the helper reported, copied byte for byte — an existing checkout entered, never a new one requested by name, and never a relative or reconstructed path. A refusal there describes how the worktree was created, so do not retry it and do not reinvent a workaround; work through absolute paths under the reported path instead.
2. Outside here mode, give the review to a fresh reviewer subagent (the reviewer agent where installed) that did not write, clean, or open this PR, and that returns findings only. Independently inspect the PR body, full diff, repository instructions, surrounding code, and relevant checks. Verify every finding and cover correctness, regressions, security, reliability, conventions, generated output, and docs.
   - **Fetch the diff once, with its content.** One scope-and-diff call returns every changed file's hunks with their line numbers attached, so a finding's file and line are known before anything is opened. There is no second diff call — not one narrowed to a path, not one per entry of the file list; walking the diff one probe per turn is the loop this replaces (ADR 0025). Open a file only when the hunk is not enough, as a batched read rather than a diff.
   - **The spec pass, when the repository asks for it.** When `my-command-tools workflow` reports `contract.review.format` as `buckets` and the diff touches, or the PR body links, a folder under `contract.spec.dir`, check every acceptance scenario and functional requirement in its `spec.md` against the code. Sort each mismatch into one bucket: an **intentional deviation** the diff or PR body justifies is reported and never fixed; a **minor finding** is checked in step 3 like any other; a **spec gap**, where the code is right and the spec is silent or stale, is checked in step 3 as an edit to that `spec.md` on this branch. Report findings under those three headings, naming an empty one as empty.
3. Show the path-anchored findings verbatim, then check each one against the code
   in this session before anything is changed: open the cited lines and confirm or
   refute the failure described, running the one test that settles it when reading
   does not. A finding is **valid** when the code does what it says and the change
   is right for this pull request. Otherwise it is **rejected**, with a one-line
   reason; one that stays unsettled is rejected as unconfirmed. Fold only the valid
   findings into one `$fb` request that names each file and line. Give it to a
   fresh subagent (the delegate agent where installed), neither the reviewer nor a
   fork of this session, as `$fb --worktree <path>` with the handoff note below, and
   tell it to work by absolute path and make no worktree. Start the note from the
   builder's when this session has one, and otherwise from the pull request and its
   commits. When it returns, confirm that its commits are on the branch and nothing
   is uncommitted. In here mode, or when no subagent can be dispatched, run `$fb` in
   this session. With no valid finding, skip `$fb`.
4. Let `$fb`/`$task` own commits, cleanup, and the PR update. Tear down the step 1
   worktree yourself, whether or not feedback ran, unless it came in through
   `--worktree`.
   - Remove a worktree through the same mechanism that created it. One this
     session merely entered is not owned by the session worktree tool; step back
     out, then remove it through the repository helper from outside the worktree,
     which re-verifies the branch reached origin — push rather than forcing if it
     refuses. If another live session still holds it, stop and report the path as
     left in place.
5. Report what was applied, every rejected finding with its reason, and the final
   PR state in a text-only outcome.

**The handoff note.** The receiver gets this note and the branch, and none of the earlier
conversation. Under 60 lines, with `none` for an empty heading and `not known` for a missing
fact, never a guess:

- **Where:** branch, the worktree's absolute path, base, merge target, pull request number and URL, and who removes the worktree.
- **Asked:** the criteria word for word, or the path of the file that holds them, and the paths this work must not touch.
- **Built, and why:** what changed, by file, and each decision with its reason, including an approach tried and dropped.
- **Proved:** each check that ran, its result, and the commit it ran on, from the command's output. Then what was not run.
- **Open:** what is left, known gaps, and each finding already rejected, with its reason.

One owner at a time: the sender makes no edit, commit or push on that branch until the receiver
has returned. A check covers only the commit it ran on, so the receiver reports what it ran on
the final commit apart from what the note says. Where the note and the code disagree, the code
is right, and the report says so.

Use `my-command-tools state`, `verify`, and worktree operations when available.
Do not repeat a full run that already covers the pull request's head commit: read
its checks, and any passing sweep the caller names with its commit, and run only
the tests that settle a doubt about a finding. Run one full `verify` only when
nothing covers that commit and no CI runs the repository's tests. Wait for `verify` with one call rather than by polling: start it with
`--background`, then send the `my-command-tools verify --wait <verdict>` command
it reports under `wait.blocking` as a foreground shell call with a 600-second
timeout. The report is written atomically at exit, so reading it while the run is
going returns the same nothing every time.

## Closing turn

Close the run in a text-only turn: one final message with text and zero tool
calls, sent after the last tool call returns. Only such a message records an
outcome. How the run ends depends on how it was invoked:

- Invoked directly by the user, or dispatched as a subagent: close in a
  text-only turn.
- Invoked inline by another workflow in the same session: this run hands back
  without spending a text-only turn. Write the report and the return marker as
  text in the same message as the invoker's next tool call; a text-only turn
  there would strand the invoker's remaining steps.

In every case:

- Anchor the ending before the first tool call: add "close the run in a
  text-only turn" (inline: "hand back to the invoking workflow in its next
  turn") to the todo list as its own last item. Mark it done in the same turn as
  the last real work, never in a tool call of its own.
- Every exit goes through this step: shipped, nothing to do, a gate failing,
  blocked, refused, or waiting for an answer. A run that stopped early says
  where it stopped and what is on the branch.
- The first line states the outcome on its own. Detail follows.
- The last line, alone and written exactly once, is `RETURN` and the name this
  run was invoked under.
- User messages, and recap prompts or notices after a compaction, get a
  text-only reply before any more tool calls. A compaction boundary is a
  checkpoint, not an ending: say where the run stands, and restore the anchor
  if it was lost.
- After a message to another agent or a subagent's result returns, close in a
  message of your own. Their output is not this turn.
