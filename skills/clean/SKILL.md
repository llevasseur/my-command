---
name: clean
description: Clean up comments across a branch's committed and uncommitted changes without altering behavior.
---

# Clean Comments

Only touch comments—never code, logic, formatting, or behavior.

1. Resolve the target branch from the request or use the current branch. Do not switch branches.
2. Get the scope and the diff content in a single read-only call — merge base, commits, changed files, and the hunks themselves — covering the branch's commits plus staged and unstaged changes when the target is current. There is no second diff call, and above all no diff call per changed path. Each hunk line carries its own line number, so a comment's location is known before any file is opened.
3. That diff is the comment context — never re-fetch it a file at a time. Every line this skill may touch is already in the hunks it returned, so the changed-file list is not something to walk: a scope call returning eighteen paths followed by a diff call each is the failure this step replaces. From the hunks, select the files that actually carry a comment in scope, and open exactly that subset in one batched read, since editing needs the file read first. A changed file with no comment in its hunks is never opened at all, and a file discovered mid-edit joins the next batch rather than taking a turn of its own. This governs a list that arrived complete; a probe whose target is chosen by the previous result is a real dependency and is unaffected.
4. Inspect only comments on added or modified lines; ignore generated files and out-of-scope earlier work. Markdown prose is always out of scope because `$truncate` owns density with claim-preservation rules; comments inside fenced code blocks are out of scope too.
5. Delete comments that restate code or narrate steps. Tighten verbose comments to the essential fact. Preserve licenses, directives, annotations, non-obvious constraints, JSX structural labels, and load-bearing empty-block comments.
6. Never add comments. Report removed and tightened counts by file.
7. Do not commit — a rule scoped to this skill, not to whatever invoked it. The edits are left for the invoking workflow to commit as part of its own run; when one invoked you, hand back and continue it at its next step instead of stopping at uncommitted cleanup. If the invoker never says who commits, flag the uncommitted edits in the summary.
8. Teardown is never yours. Never remove a worktree here, by any route — whoever invoked this skill owns that workspace and its teardown.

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
